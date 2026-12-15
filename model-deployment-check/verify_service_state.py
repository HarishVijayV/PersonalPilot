"""Read control-plane statistics; this does not invoke model inference."""

import json
import time
from pathlib import Path

import modal


def main():
    fn = modal.Function.from_name("private-masker", "mask_text")
    deadline = time.monotonic() + 60
    while True:
        stats = fn.get_current_stats()
        verified = (
            stats.num_total_runners == 0
            and stats.num_running_inputs == 0
            and stats.backlog == 0
        )
        report = {
            "app_name": "private-masker",
            "function_name": "mask_text",
            "function_id": fn.object_id,
            "containers": stats.num_total_runners,
            "running_inputs": stats.num_running_inputs,
            "backlog": stats.backlog,
            "scale_to_zero_verified": verified,
            "inference_invoked_by_this_check": False,
        }
        if verified or time.monotonic() >= deadline:
            break
        time.sleep(5)
    formatted = json.dumps(report, indent=2)
    (Path(__file__).resolve().parent / "deployed_worker_state.json").write_text(
        formatted + "\n", encoding="utf-8",
    )
    print(formatted)
    if not verified:
        raise RuntimeError("Zero workers has not yet been confirmed")


if __name__ == "__main__":
    main()
