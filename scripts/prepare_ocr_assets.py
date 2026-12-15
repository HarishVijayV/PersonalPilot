"""Bundle small, checksum-verified public OCR weights; no document data is sent."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from build_assets import prepare_ocr

if __name__ == "__main__":
    prepare_ocr()
