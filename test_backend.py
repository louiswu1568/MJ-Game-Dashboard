#!/usr/bin/env python3
"""MJ-Game 後端與 LINE 動態授權自動化測試"""

import json
import unittest

import app as mj_app


class MJGameBackendTest(unittest.TestCase):
    def setUp(self):
        self.client = mj_app.app.test_client()

    def test_health_endpoint(self):
        resp = self.client.get("/api/health")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["service"], "mj-game")

    def test_index_renders_senior_ui(self):
        resp = self.client.get("/")
        self.assertEqual(resp.status_code, 200)
        html = resp.data.decode("utf-8")
        self.assertIn("樂齡臺灣16張麻將", html)
        self.assertIn("mahjong_engine.js", html)
        self.assertIn("mahjong_ui.js", html)

    def test_dynamic_token_generation_and_verification(self):
        token = mj_app.generate_dynamic_vault_token(ttl_seconds=3600)
        self.assertTrue(token.startswith("MJG-"))
        self.assertTrue(mj_app.verify_dynamic_vault_token(token))

        resp = self.client.post(
            "/api/auth/verify",
            data=json.dumps({"passkey": token}),
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.get_json()["authenticated"])
        self.assertEqual(resp.get_json()["mode"], "dynamic_token")

    def test_invalid_passkey_rejected(self):
        resp = self.client.post(
            "/api/auth/verify",
            data=json.dumps({"passkey": "WRONG-KEY-123"}),
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 403)
        self.assertFalse(resp.get_json()["authenticated"])

    def test_admin_postback_sign_and_verify(self):
        signed = mj_app._sign_admin_postback("approve", "U1234567890abcdef")
        parsed = mj_app._verify_admin_postback(signed)
        self.assertIsNotNone(parsed)
        self.assertEqual(parsed["action"], "approve")
        self.assertEqual(parsed["uid"], "U1234567890abcdef")

        tampered = signed.replace("approve", "reject")
        self.assertIsNone(mj_app._verify_admin_postback(tampered))

    def test_line_webhook_empty_events(self):
        resp = self.client.post(
            "/api/line/webhook",
            data=json.dumps({"events": []}),
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.get_json()["status"], "ok")

    def test_guardrail_gitignore_protects_env(self):
        with open(".gitignore", encoding="utf-8") as fh:
            content = fh.read()
        self.assertIn(".env", content)
        self.assertIn("!.env.example", content)

    def test_guardrail_html_cache_busting_and_dom_ids(self):
        resp = self.client.get("/")
        html = resp.data.decode("utf-8")
        for asset in ("style.css?v=", "audio_tts.js?v=", "tile_svg.js?v=", "mahjong_engine.js?v=", "mahjong_ui.js?v="):
            self.assertIn(asset, html, f"缺少前端資源版本號 ?v=：{asset}")
        for dom_id in ("player-hand", "discard-grid", "action-bar", "result-modal", "settings-modal", "auth-modal"):
            self.assertIn(f'id="{dom_id}"', html, f"缺少必要 DOM ID：{dom_id}")

    def test_legal_pages_accessible(self):
        for path, keyword in (("/privacy", "隱私權政策"), ("/terms", "服務條款")):
            resp = self.client.get(path)
            self.assertEqual(resp.status_code, 200)
            self.assertIn(keyword, resp.data.decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
