# CareerLens — Job Market & Career Intelligence Platform

CareerLens is an end-to-end data platform and web application built to ingest, process, and analyze real-world job market data at scale. It handles everything from raw multi-source data ingestion, cleaning, deduplication, and salary modeling to backend microservices, background job workers, AI agents, and an interactive analytics frontend.

The goal was to build a realistic, production-style system where each architectural choice is deliberate: the data pipeline runs independently to build an analytics warehouse, while lightweight backend services serve live search, insights, and AI workflows to the client.

**In brief:**
- **Data Engineering:** PySpark & Hadoop ingest and process raw data; dbt transforms and tests the star schema in PostgreSQL / Snowflake.
- **Backend & APIs:** FastAPI microservices behind an API gateway handle auth, search, analytics, and Celery background tasks.
- **AI Agents:** LangGraph / tool-calling agents query live warehouse metrics and generate tailored career insights.
- **Frontend:** Next.js application with interactive dashboards, real-time analytics, and search.

---

## Verified Results (Measured Benchmarks)

These are benchmark metrics measured across pipeline runs and services:

| Metric / Component | Measured Result |
|---|---|
| **Pipeline Throughput** | 204,909 raw records processed → **4,909** unique postings (4,041 duplicates removed) |
| **Real-world Postings** | **4,909** live postings ingested via Adzuna API (India + USA); synthetic generator used for high-volume load testing |
| **Spark vs. MapReduce** | **PySpark ran 57.1% faster (2.33× speedup)** over Hadoop MapReduce (median of 3 runs on identical aggregation) |
| **MLlib Salary Model** | Trained on real salary postings: Gradient Boosted Trees achieved **R² = 0.617** (vs. 0.475 baseline) |
| **Data Warehouse** | 200,868 records + **737,525** extracted skill rows stored in structured schemas |
| **dbt Transformations** | 5 dimensional models with **17/17 data-quality tests passing** |
| **Search Latency** | **2.0s → 0.52s** query latency after schema optimization & indexing (3.8× faster) |
| **Pipeline Orchestration**| Airflow DAG with 7 modular tasks running with 0 import errors |
| **Event Streaming** | Kafka event bus verified with **25 `posting.discovered` events** published & consumed |
| **Container & K8s Health**| **14/14 pods healthy** on a 3-node Kubernetes cluster with verified pod self-healing |
| **Test Suite** | **33 automated tests passing** across security, parsing, and pipeline modules |

*Raw benchmark outputs are stored in `pipeline/data/benchmark_results.json` and `pipeline/data/model_metrics.json`.*

---

## System Architecture

The client interacts with a unified API gateway that handles routing, rate limiting, and auth validation across internal microservices. The offline data pipeline operates independently to feed the analytical data warehouse.

```text
Next.js Frontend  ──►  API Gateway  ──►  ┌─ auth-service      (JWT, cookie session, RBAC, profiles)
  (Analytics & UI)     (Auth & Limits)   ├─ jobs-service      (Search + 6 warehouse analytics APIs)
                                         ├─ agent-service     (6 agents, tool calling, LangGraph)
                                         ├─ worker-service    (Celery background tasks & ingest)
                                         └─ notification-service
                                                │
                                    Postgres + Redis + Kafka
                                                ▲
                          ┌─────────────────────┴──────────────────────┐
                          │  DATA PIPELINE (Independent)               │
                          │  API Ingestion + Volume Generator          │
                          │      → HDFS / Raw Parquet Storage          │
                          │      → PySpark ETL (Clean, Dedupe, Agg)    │
                          │      → Spark MLlib (Salary Prediction)     │
                          │      → Postgres & Snowflake Warehouse      │
                          │      → dbt (Star Schema + 17 Data Tests)   │
                          │  Orchestrated by Apache Airflow            │
                          └────────────────────────────────────────────┘
```

---

## Quick Start

### 1. Run Services with Docker Compose

```bash
# Set up environment variables
cp infra/.env.example infra/.env

# Start core containers (Postgres, Redis, 6 FastAPI services, Next.js)
cd infra && docker compose up -d

# Start the frontend dev server (optional if running locally outside Docker)
cd ../frontend && npm install && npm run dev
```

The web application will be accessible at `http://localhost:3000`.

### 2. Run the Data Pipeline

To trigger the full data engineering pipeline (ingestion → PySpark ETL → MLlib → dbt transformations):

```bash
cd pipeline && python run_pipeline.py
```

### 3. Optional Big Data Services

Kafka, Airflow, and HDFS are configured under Docker Compose profiles to keep local RAM usage lightweight:

```bash
# Spin up Kafka, Airflow, and HDFS (~1.2 GB additional RAM)
docker compose --profile bigdata up -d
```

| Service | URL / Port | Purpose |
|---|---|---|
| Web App | `http://localhost:3000` | Main application UI & dashboards |
| Kafka UI | `http://localhost:8085` | Inspect event topics, partitions & messages |
| Database Admin | `http://localhost:8081` | Adminer interface for PostgreSQL |
| Airflow UI | `http://localhost:8080` | DAG scheduler and workflow monitoring |

---

## Repository Structure

```text
services/            Microservices layer
  gateway/             Public entrypoint: JWT validation, reverse proxy, rate limiting
  auth-service/        User authentication, bcrypt, rotating refresh tokens, profiles
  jobs-service/        Job queries, faceted search, analytics against star schema
  agent-service/       AI agent loop, warehouse tool registry, LangGraph flows
  worker-service/      Celery background workers & Kafka event consumers
  notification-service/ Alert triggers & notification dispatch
  mcp-server/          Model Context Protocol (MCP) server for external AI tooling
pipeline/            Data engineering & analytics pipeline
  ingestion/           Adzuna API ingest + synthetic dataset generator + loader
  spark_jobs/          PySpark ETL cleaning, deduping, and MLlib salary modeling
  mapreduce_demo/      Hadoop MapReduce jobs & comparative Spark benchmarks
  airflow/dags/        DAG definitions for automated pipeline scheduling
  dbt/                 dbt project, dimension/fact models, schema tests
  run_pipeline.py      Unified CLI runner for pipeline execution
frontend/            Next.js web application (TypeScript, Tailwind, responsive charts)
infra/               Docker Compose configs and environment templates
k8s/                 Kubernetes manifests & Helm charts for 3-node cluster
tests/               Automated test suite (unit, integration, security)
```

---

## Documentation

Comprehensive guides covering system design, data engineering, deployment, and security are available in the repository:

| Guide | Description |
|---|---|
| [CHEATSHEET.md](CHEATSHEET.md) | High-level summary of architecture, pipeline stages, and key technical trade-offs |
| [HANDBOOK.md](HANDBOOK.md) | Deep dive into every component, design decisions, and operational details |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Step-by-step production deployment guide (Docker, Cloud, Reverse Proxy, SSL) |
| [SETUP_CHECKLIST.md](SETUP_CHECKLIST.md) | Environment setup instructions and required API keys |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | In-depth architecture breakdown, data models, and request flows |
| [docs/DATA_ENGINEERING.md](docs/DATA_ENGINEERING.md) | PySpark ETL, MapReduce vs Spark benchmarks, dbt models, Snowflake sync |
| [docs/AGENTIC_AI.md](docs/AGENTIC_AI.md) | Agent architecture, tool orchestration, LangGraph state machines |
| [docs/AUTH_AND_SECURITY.md](docs/AUTH_AND_SECURITY.md) | Token lifecycle, cookie security, RBAC policies, and rate limits |
| [docs/KUBERNETES.md](docs/KUBERNETES.md) | Helm chart setup, resource constraints, and cluster verification |

---

## Tech Stack

**Data Engineering & Analytics:** PySpark · Apache Hadoop · Apache Kafka · Apache Airflow · dbt · PostgreSQL · Snowflake · Parquet  
**Backend & Microservices:** Python · FastAPI · Redis · Celery · Pydantic · Docker  
**AI & Agent Frameworks:** LangGraph · Tool Calling · MCP (Model Context Protocol) · Fireworks / OpenAI / Anthropic  
**Frontend:** Next.js · React · TypeScript · Tailwind CSS  
**Infrastructure & DevOps:** Kubernetes · Helm · Docker Compose · GitHub Actions