"""Extract image text in trusted CPU infrastructure, before privacy review."""

import io
import logging
import json
import threading
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError
import numpy as np

from app.core.config import settings

IMAGE_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp")
_lock = threading.Lock()


@lru_cache(maxsize=1)
def ocr_engine():
    from rapidocr import RapidOCR, ModelType, OCRVersion, LangRec

    assets = Path(__file__).resolve().parents[2] / "ocr_assets"
    models = {
        "Det": "ch_PP-OCRv4_det_mobile.onnx",
        "Cls": "ch_ppocr_mobile_v2.0_cls_mobile.onnx",
        "Rec": "en_PP-OCRv4_rec_mobile.onnx",
    }
    params = {
        "Global.log_level": "critical",
        "Global.max_side_len": 1600,
        "EngineConfig.onnxruntime.intra_op_num_threads": 2,
        "EngineConfig.onnxruntime.inter_op_num_threads": 2,
        "Det.ocr_version": OCRVersion.PPOCRV4,
        "Det.model_type": ModelType.MOBILE,
        "Rec.ocr_version": OCRVersion.PPOCRV4,
        "Rec.model_type": ModelType.MOBILE,
        "Rec.lang_type": LangRec.EN,
        "Global.model_root_dir": str(Path(settings.embedding_cache_dir).parent / "ocr"),
    }
    bundled = all(
        (assets / filename).is_file() or (assets / (filename + ".xz")).is_file()
        for filename in models.values()
    )
    if settings.app_env == "production" and not bundled:
        raise HTTPException(
            503,
            "Image text extraction is unavailable. Use a text document or retry later",
        )
    if bundled:
        if not all((assets / filename).is_file() for filename in models.values()):
            from app.services.embedding_runtime import unpack_verified

            manifest = json.loads(
                (assets / "manifest.json").read_text(encoding="utf-8")
            )
            hashes = {item["file"]: item["sha256"] for item in manifest["files"]}
            cache = Path(settings.embedding_cache_dir).parent / "ocr-runtime"
            for filename in models.values():
                unpack_verified(
                    assets / (filename + ".xz"), cache / filename, hashes[filename]
                )
            assets = cache
        params.update(
            {
                f"{kind}.model_path": str(assets / filename)
                for kind, filename in models.items()
            }
        )
    return RapidOCR(params=params)


def extract_image_text(data):
    try:
        with Image.open(io.BytesIO(data)) as opened:
            if (
                opened.format not in {"PNG", "JPEG", "WEBP"}
                or getattr(opened, "n_frames", 1) != 1
            ):
                raise HTTPException(422, "Use a single PNG, JPEG or WebP image")
            if opened.width * opened.height > 12_000_000:
                raise HTTPException(
                    413, "Resize the image below 12 megapixels before uploading"
                )
            image = ImageOps.exif_transpose(opened).convert("RGB")
            image.thumbnail((1600, 1600))
            pixels = np.asarray(image)[:, :, ::-1].copy()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(
            422, "This image could not be read. Use a PNG, JPEG or WebP file"
        ) from None
    try:
        with _lock:
            result = ocr_engine()(pixels)
        lines = result.txts or ()
        text = "\n".join(line.strip() for line in lines if line.strip()).strip()
    except HTTPException:
        raise
    except Exception as error:
        logging.getLogger("ocr").error("OCR failed (%s)", type(error).__name__)
        raise HTTPException(
            503,
            "Image text extraction could not finish. Try a clearer image or upload a text document",
        ) from None
    if not text:
        raise HTTPException(
            422, "No readable text was found. Try a clearer image with English text"
        )
    if len(text) > 200000:
        raise HTTPException(
            413, "This image contains too much text. Split it into smaller pages"
        )
    return text
