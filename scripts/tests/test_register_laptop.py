"""Pairing recovery and credential-boundary regressions; no network or GPU calls."""

import contextlib
import hashlib
import hmac
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
import urllib.error

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import register_laptop as pairing


class PairingTests(unittest.TestCase):
    def setUp(self):
        self.origin = "https://fictional-test.trycloudflare.com"
        self.values = {
            "LOCAL_MASKER_TOKEN": "test-bridge-token",
            "LOCAL_PAIRING_KEY": "test-pairing-key",
            "DEPLOYED_BACKEND_URL": "https://backend.example",
        }

    def test_rejects_destinations_that_must_not_receive_bridge_credentials(self):
        for url in (
            "http://fictional-test.trycloudflare.com",
            "https://fictional-test.trycloudflare.com.evil.example",
            "https://secret@fictional-test.trycloudflare.com",
            self.origin + "/other",
            self.origin + "?token=test",
            self.origin + "#fragment",
            self.origin + ":8443",
        ):
            with self.subTest(url=url), self.assertRaises(ValueError):
                pairing.tunnel_origin(url)
        self.assertEqual(pairing.tunnel_origin(self.origin + "/"), self.origin)
        self.assertIsNone(pairing.NoRedirect().redirect_request(None, None, 302, "", {}, "https://elsewhere.example"))

    def test_health_requires_the_authenticated_bridge_and_available_weights(self):
        for payload in ({}, {"device": "other", "weights_available": True}, {"device": "local-masker", "weights_available": False}, {"device": "local-masker", "weights_available": "false"}):
            with self.subTest(payload=payload), patch.object(pairing, "request_json", return_value=payload), self.assertRaises(ValueError):
                pairing.check_bridge(self.origin, self.values)
        with patch.object(pairing, "request_json", return_value={"device": "local-masker", "weights_available": True}) as request:
            pairing.check_bridge(self.origin, self.values)
            self.assertEqual(request.call_args.args[0].get_header("Authorization"), "Bearer test-bridge-token")

    def test_fixed_ngrok_origins_keep_the_same_credential_boundaries(self):
        for suffix in ("ngrok-free.app", "ngrok-free.dev"):
            origin = "https://synthetic-model." + suffix
            self.assertEqual(pairing.tunnel_origin(origin), origin)
            with self.assertRaises(ValueError):
                pairing.tunnel_origin(origin + ".evil.example")
            with patch.object(pairing, "request_json", return_value={"device": "local-masker", "weights_available": True}) as request:
                pairing.check_bridge(origin, self.values)
                self.assertEqual(request.call_args.args[0].get_header("Ngrok-skip-browser-warning"), "true")

    def test_signed_registration_binds_the_current_url_and_timestamp(self):
        with patch.object(pairing.time, "time", return_value=1234):
            request = pairing.registration_request(self.origin, self.values)
        body = json.loads(request.data)
        expected = hmac.new(b"test-pairing-key", f"1234\n{self.origin}".encode(), hashlib.sha256).hexdigest()
        self.assertEqual(body, {"url": self.origin, "timestamp": 1234, "signature": expected})
        self.assertNotIn(b"test-bridge-token", request.data)

    def test_transient_502_recovers_and_renews_the_signature(self):
        unavailable = urllib.error.HTTPError(self.origin, 502, "not ready", {}, None)
        with patch.object(pairing, "request_json", side_effect=[unavailable, {"registered": True}]) as request, patch.object(pairing.time, "time", side_effect=[100, 104]), patch.object(pairing.time, "sleep"), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pairing.register(self.origin, self.values), 0)
        bodies = [json.loads(call.args[0].data) for call in request.call_args_list]
        self.assertEqual([body["timestamp"] for body in bodies], [100, 104])
        self.assertNotEqual(bodies[0]["signature"], bodies[1]["signature"])

    def test_persistent_502_tells_the_launcher_to_replace_the_tunnel(self):
        unavailable = urllib.error.HTTPError(self.origin, 502, "not ready", {}, None)
        with patch.object(pairing, "request_json", side_effect=unavailable) as request, patch.object(pairing.time, "sleep"), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pairing.register(self.origin, self.values), 2)
        self.assertEqual(request.call_count, 8)

    def test_wrong_credentials_stop_without_repeated_tunnel_recreation(self):
        denied = urllib.error.HTTPError(self.origin, 401, "denied", {}, None)
        with patch.object(pairing, "request_json", side_effect=denied) as request, patch.object(pairing.time, "sleep") as sleep, contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pairing.register(self.origin, self.values), 3)
        self.assertEqual(request.call_count, 1)
        sleep.assert_not_called()

    def test_hosted_reuse_probe_has_one_attempt_before_fresh_tunnel_recovery(self):
        unavailable = urllib.error.HTTPError(self.origin, 502, "not ready", {}, None)
        with patch.object(pairing, "request_json", side_effect=unavailable) as request, patch.object(pairing.time, "sleep") as sleep, contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pairing.register(self.origin, self.values, attempts=1), 2)
        self.assertEqual(request.call_count, 1)
        sleep.assert_not_called()

    def test_unconfirmed_success_is_not_reported_as_paired(self):
        with patch.object(pairing, "request_json", return_value={"registered": False}), patch.object(pairing.time, "sleep"), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pairing.register(self.origin, self.values), 2)


if __name__ == "__main__":
    unittest.main()
