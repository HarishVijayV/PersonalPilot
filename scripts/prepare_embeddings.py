"""Bundle checksum-verified public BGE weights, never user content."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from build_assets import prepare_embeddings

if __name__ == "__main__":
    prepare_embeddings()
