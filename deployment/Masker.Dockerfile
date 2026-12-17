ARG LLAMA_IMAGE=ghcr.io/ggml-org/llama.cpp:server
FROM ${LLAMA_IMAGE}
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/bridge && /opt/bridge/bin/pip install --no-cache-dir fastapi==0.168.0 uvicorn==0.57.0
WORKDIR /app
ENV PYTHONPATH=/srv
COPY model-deployment-check/masking_runtime.py /srv/masking_runtime.py
COPY personal-info-masker/system_prompt.txt /srv/system_prompt.txt
COPY deployment/local_bridge.py /srv/local_bridge.py
COPY deployment/latex_runtime.py /srv/latex_runtime.py
ENTRYPOINT []
HEALTHCHECK NONE
CMD ["/opt/bridge/bin/python", "-m", "uvicorn", "local_bridge:app", "--host", "0.0.0.0", "--port", "8011", "--no-access-log"]
