"""Contract checks for errors that must never produce a usable masking result."""

import unittest
from unittest.mock import Mock, patch
from types import SimpleNamespace

from masking_runtime import CONTEXT_TOKENS, MaskingRuntime, validate_request


class RuntimeContractTests(unittest.TestCase):
    def runtime_with(self, result, prompt_tokens=10):
        runtime = MaskingRuntime("unused", "unused", "unused", "unused")
        runtime.system_text = "Mask private data."

        def fake_request(path, payload=None, timeout=10):
            if path == "/apply-template":
                return {"prompt": "rendered"}
            if path == "/tokenize":
                return {"tokens": [1] * prompt_tokens}
            return result

        runtime._request = fake_request
        return runtime

    def test_truncated_output_is_not_returned(self):
        runtime = self.runtime_with({
            "choices": [{"finish_reason": "length", "message": {"content": "partly masked"}}],
        })
        with self.assertRaisesRegex(RuntimeError, "incomplete"):
            runtime.mask("private source", 128)

    def test_context_overflow_does_not_reach_generation(self):
        runtime = self.runtime_with(None, prompt_tokens=CONTEXT_TOKENS)
        with self.assertRaisesRegex(ValueError, "context"):
            runtime.mask("private source", 128)

    def test_empty_output_is_rejected(self):
        runtime = self.runtime_with({
            "choices": [{"finish_reason": "stop", "message": {"content": ""}}],
        })
        with self.assertRaisesRegex(RuntimeError, "empty"):
            runtime.mask("private source", 128)

    def test_runtime_failure_does_not_fall_back_to_original(self):
        runtime = self.runtime_with(None)
        runtime._request = lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("unavailable"))
        with self.assertRaisesRegex(RuntimeError, "unavailable"):
            runtime.mask("private source", 128)

    def test_missing_template_is_rejected(self):
        runtime = self.runtime_with(None)
        runtime._request = lambda *args, **kwargs: {}
        with self.assertRaisesRegex(RuntimeError, "chat-template"):
            runtime.mask("private source", 128)

    def test_validated_result_is_not_modified(self):
        expected = "\nContact [EMAIL_1].\n"
        runtime = self.runtime_with({
            "choices": [{"finish_reason": "stop", "message": {"content": expected}}],
        })
        self.assertEqual(runtime.mask("private source", 128), expected)

    def test_empty_and_oversized_requests_are_rejected(self):
        for value in ("", " ", "x" * 6001, None):
            with self.subTest(value_type=type(value).__name__), self.assertRaises(ValueError):
                validate_request(value, 128)
        with self.assertRaises(ValueError):
            validate_request("text", True)

    def test_requested_gpu_layers_alone_do_not_verify_gpu(self):
        runtime = MaskingRuntime("unused", "unused", "unused", "unused", gpu_layers=999)
        runtime.process = Mock(pid=321)
        runtime.process.poll.return_value = None
        with patch("masking_runtime.subprocess.run", return_value=SimpleNamespace(stdout="999, GPU-other, 4000")):
            self.assertEqual(runtime.compute_info()["compute"], "unverified")

    def test_gpu_name_requires_matching_live_process_and_memory(self):
        runtime = MaskingRuntime("unused", "unused", "unused", "unused", gpu_layers=999)
        runtime.process = Mock(pid=321)
        runtime.process.poll.return_value = None
        with patch("masking_runtime.subprocess.run", side_effect=[
            SimpleNamespace(stdout="321, GPU-test, 3500"),
            SimpleNamespace(stdout="GPU-test, NVIDIA GeForce RTX 3060 Laptop GPU"),
        ]):
            self.assertEqual(runtime.compute_info(), {
                "compute": "gpu", "gpu_verified": True,
                "gpu_name": "NVIDIA GeForce RTX 3060 Laptop GPU",
            })

    def test_cpu_configuration_does_not_probe_nvidia(self):
        runtime = MaskingRuntime("unused", "unused", "unused", "unused", gpu_layers=0)
        with patch("masking_runtime.subprocess.run") as probe:
            self.assertEqual(runtime.compute_info()["compute"], "cpu")
            probe.assert_not_called()

    def test_windows_gpu_evidence_needs_matching_pid_and_dedicated_memory(self):
        runtime = MaskingRuntime("unused", "unused", "unused", "unused", gpu_layers=999)
        runtime.process = Mock(pid=321)
        runtime.process.poll.return_value = None
        runtime._windows_gpu_memory_mib = lambda: 2963
        with patch("masking_runtime.subprocess.run", side_effect=[
            SimpleNamespace(stdout="321, GPU-test, [N/A]"),
            SimpleNamespace(stdout="GPU-test, NVIDIA GeForce RTX 3060 Laptop GPU"),
        ]):
            self.assertTrue(runtime.compute_info()["gpu_verified"])

    def test_cuda_context_without_model_memory_is_not_verified(self):
        runtime = MaskingRuntime("unused", "unused", "unused", "unused", gpu_layers=999)
        runtime.process = Mock(pid=321)
        runtime.process.poll.return_value = None
        runtime._windows_gpu_memory_mib = lambda: 20
        with patch("masking_runtime.subprocess.run", return_value=SimpleNamespace(stdout="321, GPU-test, [N/A]")):
            self.assertFalse(runtime.compute_info()["gpu_verified"])


if __name__ == "__main__":
    unittest.main()
