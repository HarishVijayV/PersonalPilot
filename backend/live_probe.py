"""Optional network probe; synthetic data only. Never displays provider credentials."""
import asyncio
import json
import os
import sys
from pathlib import Path

from app.core.config import settings
from app.services import llm


async def main():
    print("Checking live Fireworks catalogue", flush=True)
    try:
        models = await llm.catalogue("fireworks", settings.fireworks_api_key)
        Path("data").mkdir(exist_ok=True)
        Path("data/provider-catalogue.json").write_text(json.dumps(models), encoding="utf-8")
        print("Available models:", len(models), flush=True)
        print([m["id"] for m in models if any(s in m["id"].lower() for s in ["qwen3", "llama-v3p3", "gpt-oss", "kimi-k2"])][:15], flush=True)
    except Exception as error:
        print("Catalogue:", getattr(error, "detail", type(error).__name__), flush=True)
    print("Loading local embedding weights (raw text stays in this process)", flush=True)
    from app.services import rag
    vectors = rag.embed(["Retention policy: Delete reports after 45 days.", "An interview includes Python and SQL exercises."])
    query = rag.embed(["How long do we keep reports?"], query=True)[0]
    print("Embedding dimensions:", len(query), flush=True)
    print("Cosine scores:", [round(rag.cosine(query, v), 4) for v in vectors], flush=True)


if __name__ == "__main__":
    asyncio.run(main())
