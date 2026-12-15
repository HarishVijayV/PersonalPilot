import math
import logging
from pathlib import Path
import re
import threading
from functools import lru_cache

from fastapi import HTTPException

from app.core.config import settings
from app.workspace_models import Document, DocumentChunk


def chunk_text(text, size=900, overlap=140):
    if not 0 <= overlap < size:
        raise ValueError("Overlap must be smaller than chunk size")
    chunks, start = [], 0
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            boundary = text.rfind(" ", start + size // 2, end)
            if boundary > start:
                end = boundary
        if text[start:end].strip():
            chunks.append((start, end, text[start:end]))
        if end == len(text):
            break
        start = max(start + 1, end - overlap)
    return chunks


def embedding_model():
    with _embedding_lock:
        return _cached_embedding_model()


_embedding_lock = threading.Lock()


@lru_cache(maxsize=1)
def _cached_embedding_model():
    try:
        from app.services.embedding_runtime import (
            BGEEmbedding,
            MODEL,
            prepare_assets,
        )

        packaged = Path(__file__).resolve().parents[2] / "embedding_assets"
        if settings.embedding_model != MODEL:
            raise ValueError("This runtime supports BGE-small-en-v1.5")
        if not (
            (packaged / "model_optimized.onnx.xz").is_file()
            or (packaged / "model_optimized.onnx").is_file()
        ):
            if settings.app_env == "production":
                raise ValueError("Prepare bundled embedding assets before deployment")
            packaged = Path(settings.embedding_cache_dir) / "bge-small-runtime"
            prepare_assets(packaged, settings.embedding_cache_dir)
        return BGEEmbedding(packaged)
    except Exception as error:
        # Initialization has not received any document or query text.
        logging.getLogger("rag").error(
            "Embedding startup: %s: %.500s", type(error).__name__, str(error)
        )
        raise


def embed(texts, query=False):
    try:
        model = embedding_model()
        return [
            value.tolist()
            for value in (
                model.query_embed(texts) if query else model.passage_embed(texts)
            )
        ]
    except Exception:
        raise HTTPException(
            503,
            "The embedding model could not load; retry or explicitly select keyword retrieval",
        ) from None


def cosine(left, right):
    if len(left) != len(right):
        return 0.0
    denominator = math.sqrt(sum(v * v for v in left) * sum(v * v for v in right))
    return sum(a * b for a, b in zip(left, right)) / denominator if denominator else 0.0


def index_document(db, document):
    pieces = chunk_text(document.content_text)
    existing = (
        db.query(DocumentChunk)
        .filter(
            DocumentChunk.user_id == document.user_id,
            DocumentChunk.document_id != document.id,
        )
        .count()
    )
    if existing + len(pieces) > settings.max_chunks_per_user:
        raise HTTPException(413, "Your document collection has reached its chunk limit")
    vectors = embed([piece[2] for piece in pieces])
    db.query(DocumentChunk).filter(DocumentChunk.document_id == document.id).delete()
    for ordinal, ((start, end, text), vector) in enumerate(zip(pieces, vectors)):
        db.add(
            DocumentChunk(
                user_id=document.user_id,
                document_id=document.id,
                ordinal=ordinal,
                start=start,
                end=end,
                text=text,
                embedding=vector,
            )
        )
    document.status = "indexed"
    document.embedding_model = settings.embedding_model
    document.error = None
    db.commit()


def retrieve(
    db, user_id, query, document_ids=None, limit=5, mode="vector", approved_only=False
):
    rows = (
        db.query(DocumentChunk, Document)
        .join(Document, Document.id == DocumentChunk.document_id)
        .filter(
            Document.user_id == user_id,
            DocumentChunk.user_id == user_id,
            Document.status == "indexed",
        )
    )
    if document_ids is not None:
        rows = rows.filter(Document.id.in_(document_ids))
    if approved_only:
        rows = rows.filter(Document.approved.is_(True))
    values = rows.limit(settings.max_chunks_per_user).all()
    if not values:
        return []
    tokens = set(re.findall(r"\w+", query.lower()))
    query_vector = embed([query], query=True)[0] if mode == "vector" else None
    ranked = []
    for chunk, document in values:
        lexical = len(tokens & set(re.findall(r"\w+", chunk.text.lower()))) / max(
            1, len(tokens)
        )
        score = (
            0.85 * cosine(query_vector, chunk.embedding) + 0.15 * lexical
            if query_vector is not None
            else lexical
        )
        if score > (0.18 if query_vector is not None else 0):
            ranked.append(
                {"document": document, "chunk": chunk, "score": round(score, 4)}
            )
    return sorted(ranked, key=lambda value: value["score"], reverse=True)[
        : min(limit, 8)
    ]
