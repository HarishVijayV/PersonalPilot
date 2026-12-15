"""Prepare verified public model artifacts for local and Git-triggered builds."""

import argparse
import hashlib
import json
import lzma
import os
import shutil
from pathlib import Path

import httpx
import rapidocr
import yaml

from app.services.embedding_runtime import prepare_assets

ROOT = Path(__file__).resolve().parent


def prune_cloud_dependencies():
    """Drop unused wheel test data and default OCR weights in Vercel builds only."""
    if os.environ.get("VERCEL") != "1":
        return
    site = Path(rapidocr.__file__).resolve().parent.parent
    targets = []
    for package in ("numpy", "sympy"):
        folder = site / package
        if folder.is_dir():
            targets.extend(path for path in folder.rglob("tests") if path.is_dir())
    removed = 0
    for folder in sorted(targets, key=lambda path: len(path.parts), reverse=True):
        if not folder.exists():
            continue
        if not folder.resolve().is_relative_to(site):
            raise RuntimeError(
                "Dependency cleanup escaped the installed package directory"
            )
        removed += sum(
            path.stat().st_size for path in folder.rglob("*") if path.is_file()
        )
        shutil.rmtree(folder)
    # RapidOCR's wheel ships Chinese PP-OCRv6 defaults. This application supplies
    # all three checksum-verified PP-OCRv4 English model paths explicitly.
    for path in (site / "rapidocr").rglob("*.onnx"):
        if not path.resolve().is_relative_to(site / "rapidocr"):
            raise RuntimeError("Unexpected OCR model path")
        removed += path.stat().st_size
        path.unlink()
    print(
        f"Removed {removed / 1024**2:.1f} MiB of unused dependency tests/default OCR weights",
        flush=True,
    )


def pack_verified(path):
    """Keep lossless archives, rebuilding an absent or stale copy atomically."""
    expected = hashlib.sha256(path.read_bytes()).hexdigest()
    archive = path.with_suffix(path.suffix + ".xz")
    if archive.is_file():
        try:
            with lzma.open(archive, "rb") as source:
                if hashlib.file_digest(source, "sha256").hexdigest() == expected:
                    return archive
        except (lzma.LZMAError, EOFError):
            pass
    temporary = archive.with_suffix(archive.suffix + ".part")
    with path.open("rb") as source, lzma.open(temporary, "wb", preset=6) as output:
        shutil.copyfileobj(source, output)
    with lzma.open(temporary, "rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != expected:
            raise RuntimeError("Lossless model archive verification failed")
    temporary.replace(archive)
    return archive


def prepare_embeddings():
    target = ROOT / "embedding_assets"
    prepare_assets(target, ROOT / "data/embeddings")
    for filename in ("model_optimized.onnx", "tokenizer.json"):
        pack_verified(target / filename)
    (target / "packing.json").write_text(
        json.dumps({"format": "xz", "lossless": True}), encoding="utf-8"
    )
    print("Prepared checksum-verified BGE embedding archives", flush=True)


def prepare_ocr():
    target = ROOT / "ocr_assets"
    target.mkdir(exist_ok=True)
    catalogue = yaml.safe_load(
        (Path(rapidocr.__file__).parent / "default_models.yaml").read_text(
            encoding="utf-8"
        )
    )["onnxruntime"]["PP-OCRv4"]
    manifest = []
    for kind, name in (
        ("det", "ch_PP-OCRv4_det_mobile"),
        ("cls", "ch_ppocr_mobile_v2.0_cls_mobile"),
        ("rec", "en_PP-OCRv4_rec_mobile"),
    ):
        info = catalogue[kind][name]
        path = target / (name + ".onnx")
        if (
            not path.is_file()
            or hashlib.sha256(path.read_bytes()).hexdigest() != info["SHA256"]
        ):
            response = httpx.get(info["model_dir"], follow_redirects=True, timeout=120)
            response.raise_for_status()
            if (
                len(response.content) > 32 * 1024 * 1024
                or hashlib.sha256(response.content).hexdigest() != info["SHA256"]
            ):
                raise RuntimeError("OCR weight size or checksum did not match")
            path.write_bytes(response.content)
        archive = pack_verified(path)
        manifest.append(
            {
                "file": path.name,
                "bytes": path.stat().st_size,
                "sha256": info["SHA256"],
                "source": info["model_dir"],
                "archive_bytes": archive.stat().st_size,
            }
        )
    (target / "manifest.json").write_text(
        json.dumps(
            {
                "runtime": "RapidOCR 3.10.1 / PP-OCRv4 English recognition",
                "license": "Apache-2.0",
                "files": manifest,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print("Prepared checksum-verified OCR archives", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", action="store_true")
    args = parser.parse_args()
    prepare_embeddings()
    prepare_ocr()
    if args.bundle:
        # Only build-generated copies are removed; archives are already verified.
        for filename in ("model_optimized.onnx", "tokenizer.json"):
            (ROOT / "embedding_assets" / filename).unlink()
        for path in (ROOT / "ocr_assets").glob("*.onnx"):
            path.unlink()
        print("Removed duplicate uncompressed build artifacts", flush=True)
        prune_cloud_dependencies()
