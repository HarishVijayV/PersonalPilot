"""Call the deployed service using the same async SDK interface as FastAPI."""

import asyncio
import json
import time
from pathlib import Path

import modal

from smoke_check import PUBLIC_SENTENCE, SAMPLE, SENSITIVE_VALUES


async def main():
    fn = modal.Function.from_name("private-masker", "mask_text")
    started = time.perf_counter()
    output = await fn.remote.aio(SAMPLE, max_tokens=256)
    report = {
        "app_name": "private-masker",
        "function_name": "mask_text",
        "authenticated_sdk_call_succeeded": True,
        "wall_seconds_including_cold_start": round(time.perf_counter() - started, 3),
        "input": SAMPLE,
        "output": output,
        "public_sentence_preserved": PUBLIC_SENTENCE in output,
        "known_sensitive_categories_left_visible": [
            name for name, value in SENSITIVE_VALUES.items()
            if value.casefold() in output.casefold()
        ],
        "scope": "one synthetic call; model quality is not certified",
    }
    formatted = json.dumps(report, indent=2, ensure_ascii=True)
    (Path(__file__).resolve().parent / "deployed_service_result.json").write_text(
        formatted + "\n", encoding="utf-8",
    )
    print(formatted)


if __name__ == "__main__":
    asyncio.run(main())
