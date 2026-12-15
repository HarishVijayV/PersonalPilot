"""Small BGE ONNX adapter, with the same tokenization and CLS pooling as FastEmbed."""

import hashlib
import json
import shutil
import lzma
import tempfile
import os
from pathlib import Path

import httpx
import numpy as np
import onnxruntime as ort
from tokenizers import AddedToken, Tokenizer

MODEL = "BAAI/bge-small-en-v1.5"
SOURCE = "https://huggingface.co/qdrant/bge-small-en-v1.5-onnx-q/resolve/main/"
FILES = {
    "model_optimized.onnx": "51f1bd0addd6e859e42c2c8021a5e5461385bb676a649f4b269aa445449f2431",
    "config.json": "13582bcf2effc85b7bf3d3f5532e686bc1c9ce86bb009d10f0ec33cbe92299dd",
    "special_tokens_map.json": "5d5b662e421ea9fac075174bb0688ee0d9431699900b90662acd44b2a350503a",
    "tokenizer_config.json": "0b29c7bfc889e53b36d9dd3e686dd4300f6525110eaa98c76a5dafceb2029f53",
    "tokenizer.json": "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66",
}


def prepare_assets(target, cache=None):
    target = Path(target)
    target.mkdir(parents=True, exist_ok=True)
    candidates = (
        list(Path(cache).rglob("model_optimized.onnx"))
        if cache and Path(cache).exists()
        else []
    )
    cached = next(
        (path.parent for path in candidates if "bge-small-en-v1.5" in str(path)), None
    )
    for filename, expected in FILES.items():
        path = target / filename
        if path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == expected:
            continue
        if (
            cached
            and (cached / filename).is_file()
            and hashlib.sha256((cached / filename).read_bytes()).hexdigest() == expected
        ):
            shutil.copyfile(cached / filename, path)
        else:
            response = httpx.get(SOURCE + filename, follow_redirects=True, timeout=120)
            response.raise_for_status()
            if hashlib.sha256(response.content).hexdigest() != expected:
                raise ValueError("Public embedding artifact checksum mismatch")
            path.write_bytes(response.content)
    (target / "manifest.json").write_text(
        json.dumps({"model": MODEL, "files": FILES}, indent=2), encoding="utf-8"
    )


def unpack_verified(archive, destination, expected):
    destination = Path(destination)
    if destination.is_file():
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256()
    with tempfile.NamedTemporaryFile(
        dir=destination.parent, suffix=".part", delete=False
    ) as temporary:
        temporary_path = Path(temporary.name)
        try:
            with lzma.open(archive, "rb") as source:
                for block in iter(lambda: source.read(1024 * 1024), b""):
                    digest.update(block)
                    temporary.write(block)
        except Exception:
            temporary.close()
            temporary_path.unlink(missing_ok=True)
            raise
    if digest.hexdigest() != expected:
        temporary_path.unlink(missing_ok=True)
        raise ValueError("Bundled model archive checksum mismatch")
    os.replace(temporary_path, destination)


def read_asset(folder, filename):
    source = Path(folder) / filename
    if source.is_file():
        payload = source.read_bytes()
    else:
        with lzma.open(str(source) + ".xz", "rb") as archive:
            payload = archive.read(70 * 1024 * 1024 + 1)
    if (
        len(payload) > 70 * 1024 * 1024
        or hashlib.sha256(payload).hexdigest() != FILES[filename]
    ):
        raise ValueError("Bundled embedding artifact checksum mismatch")
    return payload


class BGEEmbedding:
    def __init__(self, folder):
        folder = Path(folder)
        config = json.loads(read_asset(folder, "config.json"))
        tokenizer_config = json.loads(read_asset(folder, "tokenizer_config.json"))
        tokens = json.loads(read_asset(folder, "special_tokens_map.json"))
        self.tokenizer = Tokenizer.from_str(
            read_asset(folder, "tokenizer.json").decode("utf-8")
        )
        maximum = min(
            tokenizer_config.get("max_length", 512),
            tokenizer_config.get("model_max_length", 512),
            512,
        )
        self.tokenizer.enable_truncation(max_length=maximum)
        self.tokenizer.enable_padding(
            pad_id=config.get("pad_token_id", 0),
            pad_token=tokenizer_config["pad_token"],
        )
        for token in tokens.values():
            self.tokenizer.add_special_tokens(
                [AddedToken(**token) if isinstance(token, dict) else token]
            )
        options = ort.SessionOptions()
        options.intra_op_num_threads = options.inter_op_num_threads = 2
        self.session = ort.InferenceSession(
            read_asset(folder, "model_optimized.onnx"),
            sess_options=options,
            providers=["CPUExecutionProvider"],
        )
        self.inputs = {item.name for item in self.session.get_inputs()}

    def passage_embed(self, texts):
        texts = [texts] if isinstance(texts, str) else list(texts)
        for start in range(0, len(texts), 16):
            encoded = self.tokenizer.encode_batch(texts[start : start + 16])
            ids = np.asarray([item.ids for item in encoded], dtype=np.int64)
            values = {
                "input_ids": ids,
                "attention_mask": np.asarray(
                    [item.attention_mask for item in encoded], dtype=np.int64
                ),
                "token_type_ids": np.zeros_like(ids),
            }
            output = self.session.run(
                None,
                {key: value for key, value in values.items() if key in self.inputs},
            )[0]
            vectors = output[:, 0] if output.ndim == 3 else output
            norms = np.linalg.norm(vectors, ord=2, axis=1, keepdims=True)
            yield from vectors / np.maximum(norms, 1e-12)

    def query_embed(self, texts):
        # BGE-small v1.5's former adapter applies no additional query prefix.
        yield from self.passage_embed(texts)
