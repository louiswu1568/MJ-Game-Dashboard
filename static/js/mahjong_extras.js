/**
 * 樂齡臺灣 16 張麻將 — 進階長輩友善與家屬關懷模組
 * 包含：出牌大字特寫、牌友趣味對話泡泡、吃碰槓胡特大特效、30分鐘護眼提醒、
 * 自訂牌友稱呼與全家福頭像、7日家屬健腦週報 HTML 產生器。
 */
(function (global) {
  "use strict";

  const DEFAULT_NAMES = ["媽媽", "王伯伯", "陳阿姨", "林阿公"];
  const DEFAULT_AVATARS = [
    "/static/img/avatar_mom.jpg",
    "/static/img/avatar_wang.jpg",
    "/static/img/avatar_chen.svg",
    "/static/img/avatar_lin.svg",
  ];

  let spotlightTimer = null;
  let fxTimer = null;
  const bubbleTimers = {};
  let sessionMinutes = 0;
  let restReminderShown = false;

  const $ = (id) => document.getElementById(id);

  // 1. 自訂牌友稱呼與頭像
  function getPlayerNames() {
    try {
      const saved = JSON.parse(localStorage.getItem("mj_custom_names") || "null");
      if (Array.isArray(saved) && saved.length === 4) return saved;
    } catch (_e) {
      // Ignore
    }
    return DEFAULT_NAMES.slice();
  }

  function savePlayerName(idx, name) {
    const names = getPlayerNames();
    names[idx] = (name || DEFAULT_NAMES[idx]).trim().slice(0, 8) || DEFAULT_NAMES[idx];
    try {
      localStorage.setItem("mj_custom_names", JSON.stringify(names));
    } catch (_e) {
      // Ignore
    }
    return names;
  }

  function getPlayerAvatars() {
    try {
      const saved = JSON.parse(localStorage.getItem("mj_custom_avatars") || "null");
      if (Array.isArray(saved) && saved.length === 4) return saved;
    } catch (_e) {
      // Ignore
    }
    return DEFAULT_AVATARS.slice();
  }

  function applyCustomAvatarsToDOM() {
    const avatars = getPlayerAvatars();
    for (let i = 0; i < 4; i++) {
      const img = $(`avatar-${i}`);
      if (img && avatars[i]) img.src = avatars[i];
    }
  }

  function saveCustomAvatar(idx, dataUrl) {
    const avatars = getPlayerAvatars();
    avatars[idx] = dataUrl || DEFAULT_AVATARS[idx];
    try {
      localStorage.setItem("mj_custom_avatars", JSON.stringify(avatars));
    } catch (_e) {
      // Ignore quota errors
    }
    applyCustomAvatarsToDOM();
  }

  function renderCustomPlayersEditor(onNamesUpdated) {
    const grid = $("custom-players-grid");
    if (!grid) return;
    const names = getPlayerNames();
    grid.innerHTML = "";
    const roles = ["下方主玩家", "下家", "對家", "上家"];

    names.forEach((name, idx) => {
      const item = document.createElement("div");
      item.className = "custom-player-item";

      const title = document.createElement("div");
      title.style.fontSize = "14px";
      title.style.color = "#475569";
      title.textContent = roles[idx];

      const input = document.createElement("input");
      input.type = "text";
      input.value = name;
      input.maxLength = 8;
      input.addEventListener("change", () => {
        const updated = savePlayerName(idx, input.value);
        if (onNamesUpdated) onNamesUpdated(updated);
      });

      const fileLabel = document.createElement("label");
      fileLabel.className = "custom-photo-label";
      fileLabel.textContent = "📷 上傳照片換頭像";
      const fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = "image/*";
      fileInput.style.display = "none";
      fileInput.addEventListener("change", () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          // 壓縮成 180x180 避免超出 localStorage 容量
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = 180;
            canvas.height = 180;
            const ctx = canvas.getContext("2d");
            const size = Math.min(img.width, img.height);
            const sx = (img.width - size) / 2;
            const sy = (img.height - size) / 2;
            ctx.drawImage(img, sx, sy, size, size, 0, 0, 180, 180);
            saveCustomAvatar(idx, canvas.toDataURL("image/jpeg", 0.78));
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      });
      fileLabel.appendChild(fileInput);

      item.appendChild(title);
      item.appendChild(input);
      item.appendChild(fileLabel);
      grid.appendChild(item);
    });
  }

  // 2. 中央出牌大字特寫
  function showDiscardSpotlight(whoName, tileCode, createTileElFn) {
    const box = $("discard-spotlight");
    if (!box) return;
    $("spotlight-who").textContent = `${whoName} 打出`;
    const slot = $("spotlight-tile");
    slot.innerHTML = "";
    slot.appendChild(createTileElFn(tileCode, false));
    $("spotlight-name").textContent = global.MahjongEngine.getTileName(tileCode);
    box.classList.add("visible");
    if (spotlightTimer) clearTimeout(spotlightTimer);
    spotlightTimer = setTimeout(() => {
      box.classList.remove("visible");
    }, 1050);
  }

  // 3. 牌友趣味對話泡泡 + 活潑頭像表情動畫與語音反應
  const REACTION_POOL = {
    happy: {
      emoji: "😄",
      lines: [
        "哈哈，這張打得真好！",
        "水啦！好牌一直來！",
        "嘿嘿，這張我正好不要！",
        "讚喔，大家越打越順手！",
      ],
    },
    shock: {
      emoji: "😮",
      lines: [
        "哎喲，差一點我就碰到了！",
        "哇塞，打這張好有魄力喔！",
        "嚇我一跳，還以為要放槍了！",
        "這張也敢打，真厲害！",
      ],
    },
    think: {
      emoji: "🤔",
      lines: [
        "嗯…讓我想想這張安不安全",
        "喔～原來這張已經出現啦！",
        "看來這把大家都在拼大牌喔！",
        "這張我記下來了，嘿嘿！",
      ],
    },
    cheer: {
      emoji: "👏",
      lines: [
        "媽媽這手打得真漂亮！",
        "太厲害了，氣勢十足喔！",
        "這把一定會胡大牌啦！",
      ],
    },
  };

  function showSpeechBubble(playerIdx, text) {
    const el = $(`bubble-${playerIdx}`);
    if (!el || !text) return;
    el.textContent = text;
    el.classList.add("visible");
    if (bubbleTimers[playerIdx]) clearTimeout(bubbleTimers[playerIdx]);
    bubbleTimers[playerIdx] = setTimeout(() => {
      el.classList.remove("visible");
    }, 2600);
  }

  function triggerAvatarReaction(playerIdx, mood, customLine, speakVoice) {
    const pool = REACTION_POOL[mood] || REACTION_POOL.happy;
    const line = customLine || pool.lines[Math.floor(Math.random() * pool.lines.length)];
    showSpeechBubble(playerIdx, line);

    const avatar = $(`avatar-${playerIdx}`);
    if (avatar) {
      avatar.classList.remove("anim-happy", "anim-shock", "anim-think", "anim-cheer");
      void avatar.offsetWidth;
      avatar.classList.add(`anim-${mood}`);
      setTimeout(() => avatar.classList.remove(`anim-${mood}`), 1600);
    }

    const badge = $(`badge-${playerIdx}`);
    if (badge) {
      const oldPop = badge.querySelector(".avatar-emoji-pop");
      if (oldPop) oldPop.remove();
      const pop = document.createElement("span");
      pop.className = "avatar-emoji-pop";
      pop.textContent = pool.emoji;
      badge.appendChild(pop);
      setTimeout(() => pop.remove(), 1550);
    }

    if (global.MahjongAudio && global.MahjongAudio.playReactionSfx) {
      global.MahjongAudio.playReactionSfx(mood);
    }

    if (speakVoice && global.MahjongAudio) {
      global.MahjongAudio.speak(line, false, playerIdx);
    }
  }

  let lastBanterVoiceAt = 0;
  let nextReactorCursor = 0;

  /**
   * 有人出牌時，輪流由旁觀的 AI 牌友做出活潑表情動畫與對話泡泡
   * （輪流點名王伯伯、陳阿姨、林阿公，確保每個人都有表現機會）
   */
  function reactToDiscard(fromIdx, tileCode) {
    const candidates = [1, 2, 3].filter((i) => i !== fromIdx);
    if (candidates.length === 0) return;
    const reactor = candidates[nextReactorCursor % candidates.length];
    nextReactorCursor += 1;
    const moods = fromIdx === 0 ? ["cheer", "happy", "shock", "think"] : ["happy", "shock", "think"];
    const mood = moods[Math.floor(Math.random() * moods.length)];

    const now = Date.now();
    const canSpeakBanter = (now - lastBanterVoiceAt) >= 7500;
    const shouldSpeak = canSpeakBanter && fromIdx === 0;
    if (shouldSpeak) {
      lastBanterVoiceAt = now;
    }
    if (fromIdx === 0 || Math.random() < 0.75) {
      triggerAvatarReaction(reactor, mood, null, shouldSpeak);
    }
  }

  // 4. 吃/碰/槓/胡 特大書法特效動畫
  function triggerActionFX(label) {
    const overlay = $("action-fx-overlay");
    const txt = $("action-fx-text");
    if (!overlay || !txt) return;
    txt.textContent = label;
    overlay.classList.remove("visible");
    void overlay.offsetWidth; // 重新觸發動畫
    overlay.classList.add("visible");
    if (fxTimer) clearTimeout(fxTimer);
    fxTimer = setTimeout(() => {
      overlay.classList.remove("visible");
    }, 980);
  }

  // 5. 每日 7 日健腦紀錄與 30 分鐘護眼提醒
  function getWeeklyHistory() {
    try {
      return JSON.parse(localStorage.getItem("mj_weekly_history") || "{}");
    } catch (_e) {
      return {};
    }
  }

  function recordDailyMetric(deltaGames, deltaWins, deltaMinutes) {
    const today = new Date().toISOString().slice(0, 10);
    const hist = getWeeklyHistory();
    if (!hist[today]) hist[today] = { games: 0, wins: 0, minutes: 0 };
    hist[today].games += deltaGames || 0;
    hist[today].wins += deltaWins || 0;
    hist[today].minutes += deltaMinutes || 0;
    try {
      localStorage.setItem("mj_weekly_history", JSON.stringify(hist));
    } catch (_e) {
      // Ignore
    }
  }

  function startEyeCareTimer() {
    setInterval(() => {
      if (document.hidden) return;
      sessionMinutes += 1;
      recordDailyMetric(0, 0, 1);
      if (sessionMinutes >= 30 && !restReminderShown) {
        restReminderShown = true;
        const modal = $("rest-modal");
        if (modal) modal.classList.add("open");
        if (global.MahjongAudio) {
          global.MahjongAudio.speak("已經玩滿三十分鐘囉，記得喝口水讓眼睛休息一下喔！", true, 0);
        }
      }
    }, 60000);
  }

  // 6. 一鍵產出家屬 7 日健腦週報 HTML
  function openWeeklyReport() {
    const hist = getWeeklyHistory();
    const momName = getPlayerNames()[0];
    const rows = [];
    let totalGames = 0;
    let totalWins = 0;
    let totalMins = 0;

    for (let d = 6; d >= 0; d--) {
      const dt = new Date(Date.now() - d * 86400000);
      const key = dt.toISOString().slice(0, 10);
      const rec = hist[key] || { games: 0, wins: 0, minutes: 0 };
      totalGames += rec.games;
      totalWins += rec.wins;
      totalMins += rec.minutes;
      rows.push(`<tr><td>${key}</td><td>${rec.games} 局</td><td>${rec.wins} 次</td><td>${rec.minutes} 分鐘</td></tr>`);
    }

    const html = `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="UTF-8"><title>${momName}的7日健腦麻將週報</title>
<style>
  body { font-family: "Noto Sans TC", sans-serif; background: #f0fdf4; color: #1e293b; padding: 28px; max-width: 720px; margin: auto; }
  .card { background: #fff; border-radius: 20px; padding: 24px; box-shadow: 0 8px 24px rgba(0,0,0,0.08); border: 2px solid #86efac; }
  h1 { color: #166534; margin-top: 0; }
  .summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 18px 0; }
  .kpi { background: #ecfdf5; border-radius: 14px; padding: 14px; text-align: center; }
  .kpi strong { display: block; font-size: 28px; color: #15803d; }
  table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 18px; }
  th, td { padding: 10px; border-bottom: 1px solid #e2e8f0; text-align: center; }
  th { background: #dcfce7; color: #166534; }
</style></head><body>
<div class="card">
  <h1>🧠 ${momName}的 7 日健腦麻將週報</h1>
  <p>統計期間：最近 7 天（由樂齡臺灣 16 張麻將自動紀錄）</p>
  <div class="summary">
    <div class="kpi"><strong>${totalGames} 局</strong>本週動腦局數</div>
    <div class="kpi"><strong>${totalWins} 次</strong>開心胡牌次數</div>
    <div class="kpi"><strong>${totalMins} 分鐘</strong>累計健腦時間</div>
  </div>
  <table><thead><tr><th>日期</th><th>遊玩局數</th><th>胡牌次數</th><th>動腦時間</th></tr></thead>
  <tbody>${rows.join("")}</tbody></table>
  <p style="margin-top:20px; color:#475569;">💚 適度打麻將能活絡記憶、手眼協調與邏輯思考，陪伴長輩天天開心動腦！</p>
</div></body></html>`;

    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank");
  }

  global.MahjongExtras = {
    getPlayerNames,
    applyCustomAvatarsToDOM,
    renderCustomPlayersEditor,
    showDiscardSpotlight,
    showSpeechBubble,
    triggerAvatarReaction,
    reactToDiscard,
    triggerActionFX,
    recordDailyMetric,
    startEyeCareTimer,
    openWeeklyReport,
  };
})(window);
