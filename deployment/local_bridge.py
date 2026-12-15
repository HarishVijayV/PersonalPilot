"""Only this authenticated model bridge is exposed through the laptop tunnel."""

import os
import secrets
import threading
from pathlib import Path

from fastapi import FastAPI, Header, HTTPException, Depends
from pydantic import BaseModel, Field
from masking_runtime import MaskingRuntime

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
lock = threading.Lock()
MODEL = "/models/pii-masking-Q4_K_M.gguf"
SHA256 = "13f99dceb9939ca384c93b997fca9462baf2e4702dafae32fb424ea95edb626e"


def authenticated(authorization: str = Header(default="")):
    token = os.environ.get("LOCAL_MASKER_TOKEN", "")
    if not token or not secrets.compare_digest(authorization, "Bearer " + token):
        raise HTTPException(401, "Model bridge authentication required")


@app.get("/health", dependencies=[Depends(authenticated)])
def health():
    return {
        "device": "local-masker",
        "weights_available": Path(MODEL).is_file(),
        "gpu_layers": int(os.environ.get("MASKER_GPU_LAYERS", "0")),
    }


class Mask(BaseModel):
    text: str = Field(min_length=1, max_length=1800)


@app.post("/mask", dependencies=[Depends(authenticated)])
def mask(payload: Mask):
    if not lock.acquire(blocking=False):
        raise HTTPException(429, "Laptop masker is busy; try again shortly")
    try:
        with MaskingRuntime(
            "/app/llama-server",
            MODEL,
            "/srv/system_prompt.txt",
            SHA256,
            gpu_layers=int(os.environ.get("MASKER_GPU_LAYERS", "0")),
        ) as runtime:
            return {
                "masked_text": runtime.mask(payload.text, 1024),
                "provider": "laptop",
            }
    except ValueError as error:
        raise HTTPException(400, str(error)) from None
    except Exception:
        raise HTTPException(
            503, "Local model did not start or finish; check Docker/GPU availability"
        ) from None
    finally:
        lock.release()
