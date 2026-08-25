# CareerLens — Job Market & Career Intelligence Platform

CareerLens is a full-stack project I built to work with job-market data end-to-end — from data ingestion and distributed processing all the way to backend services, analytics APIs, and an AI-assisted web application.

The goal wasn't just to stitch tools together, but to understand what problem each technology solves, how they communicate, and how real-world data flows through a production-style architecture. The data pipeline can run completely standalone to process raw postings and build warehouse models, while the application layer serves search, analytics, and career intelligence tools to the user.

**In short:** A PySpark/Hadoop data pipeline cleans and models job data into a dbt star schema, exposed via FastAPI microservices and an API Gateway, with LangGraph/tool-calling AI agents and a Next.js web client.

> 💡 **New to the project?** Check out [HANDBOOK.md](HANDBOOK.md) for an in-depth breakdown of every technology and design choice, or [SETUP_CHECKLIST.md](SETUP_CHECKLIST.md) to get your environment up and running in minutes.

---

## Measured Benchmarks & Results

These are actual numbers measured while building and benchmarking the pipeline and services on realistic workloads:

| Metric | Result | Context / Details |
|---|---|---|
| **Raw Ingestion & Dedup** | **204,909 → 4,909** | 4,041 duplicates removed across ingested sources |
| **Real Postings** | **4,909 live postings** | Sourced via Adzuna API (India + USA); synthetic data used to test volume scaling |
| **Spark vs MapReduce** | **Spark is 2.33× faster** | 57.1% faster execution time (median of 3 runs comparing identical aggregations) |
| **MLlib Salary Model** | **GBT R² = 0.617** | Gradient Boosted Trees trained on real salary data vs baseline R² = 0.475 |
| **Warehouse Scale** | **200,868 rows** | Postings + 737,525 skill association rows stored in PostgreSQL warehouse |
| **dbt Analytics Models** | **17/17 tests passing** | 5 star-schema dimensional models with strict data-quality tests |
| **Query Performance** | **2.0s → 0.52s (3.8× faster)** | Latency drop after indexing the analytics schema |
| **Test Suite** | **33 tests passing** | Unit and integration tests covering security, parsing, and pipeline steps |
| **Event Streaming** | **25 events** | `posting.discovered` events published and consumed via Kafka |
| **Orchestration** | **7 Airflow tasks** | Clean DAG execution with zero import or parsing errors |
| **Container Cluster** | **14/14 pods healthy** | Verified on a local 3-node `kind` Kubernetes cluster with self-healing |

*Benchmark data and raw outputs are stored in `pipeline/data/benchmark_results.json` and `pipeline/data/model_metrics.json`.*

---

## Architecture & How It Works

The system is separated into two distinct sides: the **Application Layer** (interactive web app and microservices) and the **Data Pipeline** (batch processing and warehouse modeling).

```text
Next.js Frontend (App Router)
       │ (REST / JSON)
       ▼
  API Gateway (FastAPI)  ──►  Auth, CORS, Rate Limiting, Route Forwarding
       │
       ├──► auth-service        (JWT + Refresh Token rotation, bcrypt, RBAC)
       ├──► jobs-service        (Job search, skill analytics, Redis caching)
       ├──► agent-service       (LangGraph & tool-calling AI agents)
       ├──► worker-service      (Celery background jobs, Gmail sync, Kafka consumer)
       └──► notification-service
                 │
      Postgres + Redis + Kafka
                 ▲
                 │ (reads curated warehouse tables)
  ┌──────────────┴───────────────────────────────────────────────────────┐
  │                           DATA PIPELINE                              │
  │                                                                      │
  │  1. Ingestion: Adzuna API + Synthetic generator → Raw layer (HDFS)   │
  │  2. Processing: PySpark ETL (cleaning, deduplication, skill parsing)  │
  │  3. Modeling: Spark MLlib salary predictor                           │
  │  4. Warehousing: PostgreSQL + Snowflake load                         │
  │  5. Transformation: dbt (star schema models + data quality tests)   │
  │  6. Orchestration: Apache Airflow DAGs (or standalone Python runner) │
  └──────────────────────────────────────────────────────────────────────┘
```

---

## Quick Start

### 1. Prerequisites & Environment
Copy the sample environment file and add your LLM API key (e.g. Gemini, OpenAI, Anthropic, or Fireworks):
```bash
cp infra/.env.example infra/.env
```

### 2. Launch Core Services
Start the core database, cache, and backend microservices using Docker Compose:
```bash
cd infra
docker compose up -d
```

### 3. Run the Frontend
Install dependencies and run the Next.js development server:
```bash
cd ../frontend
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Run the Data Pipeline (Standalone)
You can run the entire 7-step data pipeline in one command without needing a running Hadoop/Airflow cluster:
```bash
cd pipeline
python run_pipeline.py
```

For complete step-by-step guidance, see [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md).

---

## Resource Management & Design Decisions

To keep the project lightweight and runnable on a typical developer laptop:

- **Compose Profiles for Big Data Tools**: Kafka, Airflow, and HDFS require significant memory (~1.2 GB+). They are placed under a Docker Compose profile (`bigdata`) so you only launch them when you want to test distributed ingestion or scheduled workflows:
  ```bash
  docker compose --profile bigdata up -d
  ```
- **Graceful Fallbacks**:
  - If Kafka is not running, the ingestion script automatically prints a notice (`Kafka unavailable — events skipped`) and completes the load normally.
  - If Snowflake credentials are not supplied, dbt automatically falls back to PostgreSQL without breaking the data warehouse build.
  - The pipeline runs via standard Python scripts (`python run_pipeline.py`) directly, meaning Airflow is optional for local development.

### Helpful Local URLs

| Service | Address | What it's for |
|---|---|---|
| **Web Application** | [http://localhost:3000](http://localhost:3000) | Next.js frontend UI |
| **Database Browser** | [http://localhost:8081](http://localhost:8081) | Adminer UI for querying PostgreSQL |
| **Kafka UI** | [http://localhost:8085](http://localhost:8085) | Monitor topics, partitions, and message offsets *(when bigdata profile is active)* |

---

## Documentation

I've documented every layer of this project in detail:

| Document | Description |
|---|---|
| 📖 [HANDBOOK.md](HANDBOOK.md) | **Complete Reference** — Why each tool was chosen, how it works, hosting changes, and interview talking points |
| ⚡ [CHEATSHEET.md](CHEATSHEET.md) | **5-Minute Overview** — High-level summary of all components, pipeline steps, and key metrics |
| 🚀 [DEPLOYMENT.md](DEPLOYMENT.md) | Production deployment guide, cloud hosting, domain setup, and TLS configuration |
| ✅ [SETUP_CHECKLIST.md](SETUP_CHECKLIST.md) | Initial setup checklist and API key configuration |
| 🏗️ [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Service topologies, network boundaries, and data flow diagrams |
| 📊 [docs/DATA_ENGINEERING.md](docs/DATA_ENGINEERING.md) | PySpark ETL logic, Hadoop/MapReduce benchmarks, dbt models, and Airflow DAGs |
| 🤖 [docs/AGENTIC_AI.md](docs/AGENTIC_AI.md) | Agent design, LangGraph workflows, and tool definitions |
| 🔐 [docs/AUTH_AND_SECURITY.md](docs/AUTH_AND_SECURITY.md) | JWT auth flow, refresh token rotation, RBAC, and rate limiting |
| 💡 [docs/LESSONS.md](docs/LESSONS.md) | Real engineering issues encountered during development and how they were solved |
| ☸️ [docs/KUBERNETES.md](docs/KUBERNETES.md) | Deploying to Kubernetes using Helm charts on a local `kind` cluster |
| 🗺️ [docs/ROADMAP.md](docs/ROADMAP.md) | Project milestones, future enhancements, and cloud roadmap |

---

## Repository Layout

```text
services/              # Backend microservices (each with its own Dockerfile)
  gateway/             # Public API gateway: CORS, rate limiting, auth routing
  auth-service/        # Authentication, JWT rotation, bcrypt, user profiles
  jobs-service/        # Job search, analytics queries over dbt schema, Redis caching
  agent-service/       # Multi-agent AI system, tool registry, LangGraph workflows
  worker-service/      # Celery async tasks, Gmail synchronization, Kafka consumer
  notification-service/# Alerting and user notifications
  mcp-server/          # Model Context Protocol tools for external AI clients
pipeline/              # Data engineering pipeline (independent of web services)
  ingestion/           # Job APIs (India + USA) + synthetic generator
  spark_jobs/          # PySpark batch ETL + MLlib salary prediction model
  mapreduce_demo/      # Hadoop MapReduce implementation & benchmark against Spark
  airflow/dags/        # Airflow orchestration DAGs
  dbt/                 # Star schema models, marts, and data quality tests
  run_pipeline.py      # Standalone runner for the full 7-step pipeline
frontend/              # Next.js 14 application (TypeScript, Tailwind, responsive UI)
tests/                 # 33 unit and integration tests covering security and data pipelines
infra/                 # Docker Compose configurations (core + bigdata profiles) and envs
k8s/                   # Helm charts and Kind cluster manifests
docs/                  # Detailed architectural and technical guides
```

---

## Tech Stack

**Data Engineering & Big Data**  
`PySpark` · `Apache Hadoop / MapReduce` · `Apache Kafka` · `Apache Airflow` · `dbt` · `PostgreSQL` · `Snowflake` · `Parquet`

**Backend & Microservices**  
`Python` · `FastAPI` · `Redis` · `Celery` · `SQLAlchemy` · `Docker` · `Pydantic` · `Model Context Protocol (MCP)`

**AI & LLM Integration**  
`LangGraph` · `Google Gemini` · `OpenAI` · `Anthropic` · `Fireworks AI` · `Tool Calling`

**Frontend & Styling**  
`Next.js 14` · `React` · `TypeScript` · `Tailwind CSS` · `Lucide Icons`

**DevOps & Infrastructure**  
`Kubernetes` · `Helm` · `Docker Compose` · `GitHub Actions` · `Kind`