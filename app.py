#!/usr/bin/env python3
"""
樂齡臺灣 16 張麻將 (Senior Taiwanese 16-Tile Mahjong)
專為 85 歲長輩設計的防失智、大字體、Android 平板友善麻將遊戲。
支援本地端開發與 Vercel 雲端無狀態部署，內建 LINE 商家官方帳號動態授權機制。
"""

from __future__ import annotations

import array
import asyncio
import base64
import hashlib
import hmac
import io
import json
import os
import secrets
import time
import urllib.error
import urllib.request
import wave
from functools import lru_cache
from typing import Any

from flask import Flask, Response, jsonify, render_template, request

try:
    import edge_tts
except ImportError:
    edge_tts = None


def _load_local_env() -> None:
    """僅於本地端載入 .env（不覆寫 Vercel / 系統已設定之環境變數）"""
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
    if not os.path.isfile(env_path):
        return
    try:
        with open(env_path, "r", encoding="utf-8") as fh:
            for raw_line in fh:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                key = key.strip()
                val = val.strip().strip('"').strip("'")
                if key and key not in os.environ and val != "":
                    os.environ[key] = val
    except OSError:
        pass


_load_local_env()

app = Flask(__name__)

# 安全金庫預設 SHA-256 雜湊值 (與 Pinyin-magic-box / FinanceFree-XQ-Pub 同源，不以明文暴露密鑰)
DEFAULT_VAULT_SHA256 = "bdbb3eb181b1c97639b88949cfc07a7bcbf9137a8a9ec81b7431c77fd0350363"


def _get_token_hmac_secret() -> bytes:
    """取得動態隨機 Token 簽章密鑰"""
    return os.environ.get("TOKEN_HMAC_SECRET", DEFAULT_VAULT_SHA256).strip().encode("utf-8")


def generate_dynamic_vault_token(ttl_seconds: int = 7 * 24 * 3600) -> str:
    """產生具時效性之動態隨機通行 Token (格式: MJG-<exp>-<nonce>-<sig12>)"""
    exp = int(time.time()) + ttl_seconds
    nonce = secrets.token_hex(4)
    payload = f"{exp}.{nonce}"
    sig = hmac.new(_get_token_hmac_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()[:12]
    return f"MJG-{exp}-{nonce}-{sig}"


def verify_dynamic_vault_token(token: str) -> bool:
    """驗證 LINE Webhook 核發之動態隨機 Token 是否有效且未過期"""
    if not token or not token.startswith("MJG-"):
        return False
    parts = token.split("-")
    if len(parts) != 4:
        return False
    _, exp_str, nonce, sig = parts
    try:
        exp = int(exp_str)
    except ValueError:
        return False
    if int(time.time()) > exp:
        return False
    payload = f"{exp}.{nonce}"
    expected_sig = hmac.new(_get_token_hmac_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()[:12]
    return hmac.compare_digest(expected_sig, sig)


def _reply_line_message(reply_token: str, text_message: str) -> bool:
    """呼叫 LINE Messaging API Reply Endpoint 回覆訊息 (完全免費不計入推播額度)"""
    access_token = os.environ.get("LINE_CHANNEL_ACCESS_TOKEN", "").strip()
    if not access_token or not reply_token:
        return False
    url = "https://api.line.me/v2/bot/message/reply"
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {access_token}",
    }
    body = json.dumps({
        "replyToken": reply_token,
        "messages": [{"type": "text", "text": text_message}],
    }).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return 200 <= resp.status < 300
    except (urllib.error.URLError, OSError):
        return False


def _push_line_messages(to_user_id: str, messages: list[dict[str, Any]]) -> bool:
    """呼叫 LINE Messaging API Push Endpoint 主動推播訊息給指定用戶"""
    access_token = os.environ.get("LINE_CHANNEL_ACCESS_TOKEN", "").strip()
    if not access_token or not to_user_id or not messages:
        return False
    url = "https://api.line.me/v2/bot/message/push"
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {access_token}",
    }
    body = json.dumps({"to": to_user_id, "messages": messages}).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return 200 <= resp.status < 300
    except (urllib.error.URLError, OSError):
        return False


def _get_line_user_display_name(user_id: str) -> str:
    """取得 LINE 用戶顯示名稱（失敗時回傳遮罩後之 User ID）"""
    access_token = os.environ.get("LINE_CHANNEL_ACCESS_TOKEN", "").strip()
    if not access_token or not user_id:
        return "訪客"
    url = f"https://api.line.me/v2/bot/profile/{user_id}"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {access_token}"}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=3) as resp:
            info = json.loads(resp.read().decode("utf-8"))
            return str(info.get("displayName") or user_id[:8] + "...")
    except (urllib.error.URLError, OSError, ValueError, KeyError):
        return user_id[:8] + "..."


def _sign_admin_postback(action: str, target_uid: str) -> str:
    """為管理員審核按鈕產生防竄改 HMAC-SHA256 Postback 資料 (含 24 小時時效)"""
    ts = int(time.time())
    payload = f"{action}.{target_uid}.{ts}"
    sig = hmac.new(_get_token_hmac_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()[:12]
    return f"act={action}&uid={target_uid}&ts={ts}&sig={sig}"


def _verify_admin_postback(data_str: str, ttl_seconds: int = 24 * 3600) -> dict[str, str] | None:
    """驗證管理員審核 Postback 簽章與時效性，防止偽造或重放攻擊"""
    params: dict[str, str] = {}
    for item in str(data_str or "").split("&"):
        if "=" in item:
            k, v = item.split("=", 1)
            params[k] = v
    action = params.get("act", "")
    target_uid = params.get("uid", "")
    ts_str = params.get("ts", "")
    sig = params.get("sig", "")
    if action not in ("approve", "reject") or not target_uid or not ts_str or not sig:
        return None
    try:
        ts = int(ts_str)
    except ValueError:
        return None
    if int(time.time()) - ts > ttl_seconds:
        return None
    payload = f"{action}.{target_uid}.{ts}"
    expected_sig = hmac.new(_get_token_hmac_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()[:12]
    if not hmac.compare_digest(expected_sig, sig):
        return None
    return {"action": action, "uid": target_uid}


@app.route("/")
def index():
    """主遊戲畫面（比照 Pinyin-magic-box：Vercel 雲端預設啟用 LINE 授權金庫鎖，本機免鎖）"""
    env_flag = os.environ.get("REQUIRE_LINE_AUTH", "").strip().lower()
    if env_flag in ("true", "1", "yes"):
        require_auth = True
    elif env_flag in ("false", "0", "no"):
        require_auth = False
    else:
        require_auth = bool(os.environ.get("VERCEL"))
    line_oa_url = os.environ.get("LINE_OA_ADD_URL", "").strip()
    return render_template(
        "index.html",
        require_auth=require_auth,
        line_oa_url=line_oa_url,
    )


@app.route("/privacy")
def privacy_policy():
    """隱私權政策頁面（供 LINE Messaging API 與使用者查閱）"""
    return render_template("privacy.html")


@app.route("/terms")
def terms_of_service():
    """服務條款頁面（供 LINE Messaging API 與使用者查閱）"""
    return render_template("terms.html")


@app.route("/api/auth/verify", methods=["POST"])
def verify_vault_passkey():
    """
    安全通行密鑰驗證端點 (與 Pinyin-magic-box 一致)
    支援環境變數 REPORT_SECURITY_KEY 覆寫、SHA-256 雜湊比對，以及 LINE 動態隨機 Token。
    """
    payload = request.get_json(silent=True) or {}
    passkey = str(payload.get("passkey") or "").strip()
    if not passkey:
        return jsonify({"status": "error", "authenticated": False, "message": "請輸入通行密鑰"}), 401

    if verify_dynamic_vault_token(passkey):
        return jsonify({"status": "success", "authenticated": True, "mode": "dynamic_token"})

    custom_key = os.environ.get("REPORT_SECURITY_KEY", "").strip()
    expected_sha256 = (
        hashlib.sha256(custom_key.encode("utf-8")).hexdigest()
        if custom_key
        else os.environ.get("REPORT_SECURITY_KEY_SHA256", DEFAULT_VAULT_SHA256).strip().lower()
    )
    actual_sha256 = hashlib.sha256(passkey.encode("utf-8")).hexdigest().lower()

    if actual_sha256 == expected_sha256:
        return jsonify({"status": "success", "authenticated": True, "mode": "master_key"})
    return jsonify({"status": "error", "authenticated": False, "message": "通行密鑰錯誤"}), 403


@app.route("/api/line/webhook", methods=["POST"])
def line_webhook():
    """
    LINE Messaging API Webhook 接收端點 (免費 Reply API 動態隨機核發密鑰)
    """
    raw_body = request.get_data()
    channel_secret = os.environ.get("LINE_CHANNEL_SECRET", "").strip()
    if channel_secret:
        signature = request.headers.get("X-Line-Signature", "")
        computed = base64.b64encode(
            hmac.new(channel_secret.encode("utf-8"), raw_body, hashlib.sha256).digest()
        ).decode("utf-8")
        if not hmac.compare_digest(computed, signature):
            return jsonify({"status": "error", "message": "Invalid LINE signature"}), 403

    data = request.get_json(silent=True) or {}
    events = data.get("events", [])
    base_url = os.environ.get("PUBLIC_DASHBOARD_URL", "https://mj-dashboard-two.vercel.app").rstrip("/")
    admin_uid = os.environ.get("LINE_ADMIN_USER_ID", "").strip()

    for event in events:
        reply_token = event.get("replyToken", "")
        event_type = event.get("type", "")
        sender_uid = str((event.get("source") or {}).get("userId") or "").strip()
        if not reply_token:
            continue

        if event_type == "follow":
            welcome_msg = (
                "歡迎加入【樂齡臺灣16張麻將 🀄 健腦樂園】官方帳號！\n\n"
                "請直接輸入傳送：\n「申請麻將密鑰」\n管理員審核確認後，系統將為您核發專屬隨機通行密鑰與 1-Click 一鍵免打字解鎖連結！\n\n"
                "⚖️【免責與非商業聲明】\n"
                "本平台為長輩健腦益智專用免費遊戲，嚴禁任何賭博或商業轉售行為。"
            )
            _reply_line_message(reply_token, welcome_msg)
        elif event_type == "postback":
            if not admin_uid or not sender_uid or not hmac.compare_digest(sender_uid, admin_uid):
                _reply_line_message(reply_token, "⛔ 權限不足：僅管理員本人可執行審核操作。")
                continue
            pb_data = str((event.get("postback") or {}).get("data") or "")
            parsed = _verify_admin_postback(pb_data)
            if not parsed:
                _reply_line_message(reply_token, "⚠️ 此審核連結已過期或簽章無效，請請訪客重新申請。")
                continue

            target_uid = parsed["uid"]
            if parsed["action"] == "approve":
                dyn_token = generate_dynamic_vault_token()
                unlock_url = f"{base_url}/?auth={dyn_token}"
                visitor_msg = (
                    "🎉【申請已核准 · 樂齡臺灣16張麻將專屬憑證】\n\n"
                    f"🔑 專屬隨機密鑰：\n{dyn_token}\n\n"
                    f"⚡ 1-Click 一鍵免打字解鎖連結：\n{unlock_url}\n\n"
                    "⏰ 有效期限：7 天內有效\n"
                    "💡 提示：長輩直接點上方藍色網址即可立刻開始打麻將！"
                )
                _push_line_messages(target_uid, [{"type": "text", "text": visitor_msg}])
                _reply_line_message(reply_token, f"✅ 已核准並發送 7 天期專屬隨機密鑰給用戶 ({target_uid[:8]}...)！")
            else:
                _push_line_messages(target_uid, [{
                    "type": "text",
                    "text": "很抱歉，您本次的【樂齡臺灣16張麻將】通行密鑰申請未獲管理員核准，如有疑問請聯繫管理員。"
                }])
                _reply_line_message(reply_token, f"❌ 已婉拒用戶 ({target_uid[:8]}...) 的申請。")
        elif event_type == "message":
            msg = event.get("message", {})
            if msg.get("type") == "text":
                text = str(msg.get("text") or "").strip()
                if text.lower() in ("我的id", "whoami", "myid", "id"):
                    _reply_line_message(
                        reply_token,
                        f"🆔 您的 LINE User ID 為：\n{sender_uid}\n\n（若為管理員，請將此 ID 填入 Vercel 環境變數 LINE_ADMIN_USER_ID）"
                    )
                elif any(kw in text.lower() for kw in ("申請", "密鑰", "解鎖", "key", "token", "密碼", "麻將")):
                    if not admin_uid:
                        _reply_line_message(
                            reply_token,
                            "⚠️ 系統安全鎖定中：管理員尚未設定 LINE_ADMIN_USER_ID，暫時無法受理申請。"
                        )
                        continue
                    display_name = _get_line_user_display_name(sender_uid)
                    approve_data = _sign_admin_postback("approve", sender_uid)
                    reject_data = _sign_admin_postback("reject", sender_uid)
                    admin_card = {
                        "type": "template",
                        "altText": f"🀄 麻將密鑰申請：{display_name}",
                        "template": {
                            "type": "buttons",
                            "title": "🀄 樂齡麻將密鑰申請審核",
                            "text": f"申請人：{display_name}\n訊息：{text[:40]}",
                            "actions": [
                                {"type": "postback", "label": "✅ 核准並發送密鑰", "data": approve_data},
                                {"type": "postback", "label": "❌ 婉拒申請", "data": reject_data},
                            ],
                        },
                    }
                    _push_line_messages(admin_uid, [admin_card])
                    _reply_line_message(
                        reply_token,
                        "⏳ 您的申請已送出！\n管理員審核確認後，系統將立即把專屬隨機密鑰傳送給您，請稍候。"
                    )
                else:
                    guide_msg = (
                        "您好！若要申請【樂齡臺灣16張麻將】通行密鑰，請直接輸入傳送：\n"
                        "👉「申請麻將密鑰」\n"
                        "送出後將由管理員審核並核發專屬隨機解鎖連結！"
                    )
                    _reply_line_message(reply_token, guide_msg)

    return jsonify({"status": "ok"}), 200


# 四位牌友專屬真人神經網路配音員 (Microsoft Neural Human Voices)
SPEAKER_NEURAL_VOICES = {
    0: {"voice": "zh-TW-HsiaoChenNeural", "rate": "-6%", "pitch": "+0Hz"},   # 媽媽：溫柔臺灣女聲
    1: {"voice": "zh-TW-YunJheNeural", "rate": "+0%", "pitch": "+0Hz"},      # 王伯伯：真實臺灣男聲
    2: {"voice": "zh-TW-HsiaoYuNeural", "rate": "+4%", "pitch": "+0Hz"},     # 陳阿姨：活潑臺灣阿姨女聲
    3: {"voice": "zh-CN-YunjianNeural", "rate": "-12%", "pitch": "-4Hz"},    # 林阿公：真實低沉渾厚阿公男聲
}

PRESET_OVERRIDES = {
    "warm_female": {"voice": "zh-TW-HsiaoChenNeural", "rate": "-6%", "pitch": "+0Hz"},
    "bright_auntie": {"voice": "zh-TW-HsiaoYuNeural", "rate": "+2%", "pitch": "+0Hz"},
    "steady_uncle": {"voice": "zh-TW-YunJheNeural", "rate": "-4%", "pitch": "+0Hz"},
    "slow_care": {"voice": "zh-TW-HsiaoChenNeural", "rate": "-22%", "pitch": "+0Hz"},
}


@lru_cache(maxsize=256)
def _synthesize_neural_mp3(text: str, voice: str, rate: str, pitch: str) -> bytes:
    """使用 edge-tts 產生真實人聲 MP3（附記憶體快取，常用台詞毫秒播放）"""
    if edge_tts is None:
        return b""

    async def _run() -> bytes:
        comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
        chunks = []
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                chunks.append(chunk["data"])
        return b"".join(chunks)

    return asyncio.run(_run())


# Gemini 2.5 原生真人語音角色設定 (自然台灣國語聊天口吻，非機器唸稿)
GEMINI_SPEAKER_PROFILES = {
    0: {
        "voice": "Aoede",
        "style": "用溫柔、親切、像跟自己家人聊天一樣自然的台灣國語女聲說",
    },
    1: {
        "voice": "Charon",
        "style": "用爽朗、渾厚、像鄰居熟識中年大叔打麻將聊天的自然台灣國語男聲說",
    },
    2: {
        "voice": "Leda",
        "style": "用熱情、活潑、帶點笑意的自然台灣國語阿姨口吻說",
    },
    3: {
        "voice": "Fenrir",
        "style": "用慈祥、帶笑意、慢條斯理的80歲台灣老阿公自然口吻說",
    },
}


def _get_tts_cache_dir() -> str:
    """取得持久化語音快取目錄（本機優先存於 static/audio/tts_cache 永久複用；Vercel 唯讀環境降級 /tmp）"""
    project_cache = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static", "audio", "tts_cache")
    if not os.environ.get("VERCEL"):
        try:
            os.makedirs(project_cache, exist_ok=True)
            return project_cache
        except OSError:
            pass
    tmp_cache = "/tmp/mj_tts_cache"
    os.makedirs(tmp_cache, exist_ok=True)
    return tmp_cache


def _read_static_tts_cache(filename: str) -> bytes:
    """優先讀取專案內預先快取好的 WAV（本地與 Vercel 皆零 API 延遲）"""
    project_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static", "audio", "tts_cache", filename)
    if os.path.isfile(project_file):
        try:
            with open(project_file, "rb") as fh:
                return fh.read()
        except OSError:
            pass
    tmp_file = os.path.join("/tmp", "mj_tts_cache", filename)
    if os.path.isfile(tmp_file):
        try:
            with open(tmp_file, "rb") as fh:
                return fh.read()
        except OSError:
            pass
    return b""


def _synthesize_gemini_wav(text: str, voice_name: str, style_prompt: str) -> bytes:
    """呼叫 Gemini Native TTS 產生真實人聲 WAV（含磁碟持久化快取 + 429 自動切換備援模型）"""
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return b""

    cache_key = hashlib.sha1(f"{voice_name}|{text}".encode()).hexdigest()
    filename = f"{cache_key}.wav"
    cached = _read_static_tts_cache(filename)
    if cached:
        return cached
    cache_path = os.path.join(_get_tts_cache_dir(), filename)

    models_to_try = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"]
    payload_bytes = json.dumps({
        "contents": [{"parts": [{"text": text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": voice_name}
                }
            },
        },
    }).encode("utf-8")

    for model_name in models_to_try:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model_name}:generateContent?key={api_key}"
        )
        req = urllib.request.Request(
            url,
            data=payload_bytes,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=18) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            candidates = data.get("candidates") or []
            parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
            inline = (parts[0].get("inlineData") or {}) if parts else {}
            b64_audio = inline.get("data", "")
            if not b64_audio:
                continue

            pcm_bytes = base64.b64decode(b64_audio)
            # 對 16-bit PCM 去除直流偏移 (DC offset)、-2dB 峰值正規化與 15ms 頭尾淡入淡出，徹底根除爆音
            samples = array.array("h")
            samples.frombytes(pcm_bytes[: len(pcm_bytes) - (len(pcm_bytes) % 2)])
            total_n = len(samples)
            if total_n > 0:
                mean = sum(samples) / total_n
                peak = max(abs(s - mean) for s in samples) or 1.0
                scale = min(0.82, (32767 * 0.80) / peak)
                fade_n = min(360, total_n // 4)  # 15ms @ 24kHz
                for idx in range(total_n):
                    val = (samples[idx] - mean) * scale
                    if idx < fade_n:
                        val *= idx / fade_n
                    elif idx >= total_n - fade_n:
                        val *= (total_n - 1 - idx) / fade_n
                    samples[idx] = max(-32767, min(32767, int(val)))
            pcm_bytes = samples.tobytes()

            buf = io.BytesIO()
            with wave.open(buf, "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(24000)
                wf.writeframes(pcm_bytes)
            wav_bytes = buf.getvalue()
            try:
                with open(cache_path, "wb") as fh:
                    fh.write(wav_bytes)
            except OSError:
                pass
            return wav_bytes
        except (urllib.error.URLError, OSError, ValueError, KeyError, IndexError):
            app.logger.warning("Gemini TTS model %s failed, trying fallback", model_name)
            continue
    return b""


@app.route("/api/tts", methods=["GET"])
def api_tts():
    """真人語音合成端點：優先使用 Gemini 2.5 原生真人語音，未設 Key 時自動降級 edge-tts"""
    text = str(request.args.get("text") or "").strip()[:120]
    if not text:
        return Response(status=204)
    try:
        speaker = int(request.args.get("speaker", "0"))
    except ValueError:
        speaker = 0
    preset = str(request.args.get("preset") or "").strip()

    # 1. 優先使用 Gemini 2.5 Native TTS (真實自然人聲)
    if os.environ.get("GEMINI_API_KEY", "").strip():
        profile = GEMINI_SPEAKER_PROFILES.get(speaker, GEMINI_SPEAKER_PROFILES[0])
        try:
            wav_bytes = _synthesize_gemini_wav(text, profile["voice"], profile["style"])
            if wav_bytes:
                return Response(
                    wav_bytes,
                    mimetype="audio/wav",
                    headers={"Cache-Control": "public, max-age=604800, s-maxage=604800, stale-while-revalidate=86400"},
                )
        except (urllib.error.URLError, OSError, ValueError):
            app.logger.warning("Gemini TTS unavailable, falling back to edge-tts")

    # 2. 降級使用 edge-tts
    if edge_tts is None:
        return Response(status=204)

    if speaker == 0 and preset in PRESET_OVERRIDES:
        cfg = PRESET_OVERRIDES[preset]
    else:
        cfg = SPEAKER_NEURAL_VOICES.get(speaker, SPEAKER_NEURAL_VOICES[0])

    try:
        audio_bytes = _synthesize_neural_mp3(text, cfg["voice"], cfg["rate"], cfg["pitch"])
        if not audio_bytes:
            return Response(status=204)
        return Response(
            audio_bytes,
            mimetype="audio/mpeg",
            headers={"Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"},
        )
    except (OSError, RuntimeError, ValueError):
        return Response(status=204)


@app.route("/api/health", methods=["GET"])
def health_check():
    """伺服器健康檢查端點"""
    return jsonify({"status": "ok", "service": "mj-game", "version": "1.0.0"})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8001"))
    app.run(host="0.0.0.0", port=port, debug=False)
