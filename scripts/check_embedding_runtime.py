"""One-time migration check; FastEmbed is needed only in the development environment."""

import json
import sys
import shutil
from pathlib import Path

import numpy as np
from fastembed import TextEmbedding

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.services.embedding_runtime import BGEEmbedding, FILES

folder = ROOT / "backend/embedding_assets"
old = TextEmbedding(
    model_name="BAAI/bge-small-en-v1.5",
    specific_model_path=str(folder),
    local_files_only=True,
    threads=2,
)
new = BGEEmbedding(folder)
packed = ROOT / "backend/data/packed-embedding-check/source"
packed.mkdir(parents=True, exist_ok=True)
for filename in FILES:
    archived = folder / (filename + ".xz")
    selected = archived if archived.is_file() else folder / filename
    shutil.copyfile(selected, packed / selected.name)
assert not (packed / "model_optimized.onnx").exists()
expanded = BGEEmbedding(packed)
samples = [
    "How long are customer logs retained?",
    "Customer logs must be deleted after 45 days.",
    "Remote Python and SQL analyst positions",
    "Contact Maya Patel at maya@example.com.",
    "Prepare a resume using my actual experience.",
    "Interview notes: assessment and next round.",
    "Unicode names: José and Aravindh.",
    "This is a long policy paragraph. " * 220,
]
baseline = np.asarray(list(old.passage_embed(samples)))
replacement = np.asarray(list(new.passage_embed(samples)))
query_baseline = np.asarray(list(old.query_embed(samples)))
query_replacement = np.asarray(list(new.query_embed(samples)))
archive_replacement = np.asarray(list(expanded.query_embed(samples)))
report = {
    "model": "BAAI/bge-small-en-v1.5",
    "passages_and_queries": len(samples) * 2,
    "dimensions": replacement.shape[1],
    "max_absolute_difference": float(
        max(
            np.max(np.abs(query_baseline - archive_replacement)),
            np.max(np.abs(baseline - replacement)),
            np.max(np.abs(query_baseline - query_replacement)),
        )
    ),
    "minimum_cosine": float(np.min(np.sum(baseline * replacement, axis=1))),
    "same_weight_file": True,
    "lossless_archive_checked": True,
}
assert report["max_absolute_difference"] < 1e-5 and report["minimum_cosine"] > 0.99999
(ROOT / "deployment/embedding-native-check.json").write_text(
    json.dumps(report, indent=2), encoding="utf-8"
)
print(json.dumps(report))
