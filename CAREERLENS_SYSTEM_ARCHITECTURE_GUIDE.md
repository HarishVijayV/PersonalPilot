# CareerLens — Complete System Architecture, File Mapping & End-to-End Walkthrough

This is a **verified, accurate** guide built by reading every router and docker-compose file directly. Every endpoint listed here exists exactly as written in the actual code.

---

## 1. System Overview & Docker Container Architecture

All services are orchestrated by **Docker Compose** ([infra/docker-compose.yml](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/infra/docker-compose.yml)).

```
                       [ Browser / Desktop UI (Next.js :3000) ]
                                          │
                                          ▼ (http://localhost:8000/api/...)
 ┌─────────────────────────────────────────────────────────────────────────────────────────┐
 │                               GATEWAY (Host Port: 8000)                                 │
 │  Step 1 — CORS Middleware       → Validates browser origin; allows credentials          │
 │  Step 2 — Logging Middleware    → Records start time, logs request duration on return   │
 │  Step 3 — Auth Middleware       → Reads JWT httpOnly cookie → injects X-User-Id/Role   │
 │  Step 4 — Rate Limit Middleware → Redis sliding-window counter per user_id or IP       │
 │  Step 5 — Proxy Router          → Looks up service in _SERVICE_MAP, forwards request   │
 └──────┬────────────┬────────────────┬───────────────────┬──────────────────┬─────────────┘
        │            │                │                   │                  │
        ▼            ▼                ▼                   ▼                  ▼
  auth-service   jobs-service   agent-service   notification-service   mcp-server
  (Port 8001)    (Port 8003)    (Port 8002)        (Port 8004)         (Port 8005)
        │            │
        └────────────┴──────────────────────┐
                                            ▼
                    ┌────────────────────────────────────────────┐
                    │              INFRASTRUCTURE                │
                    │  PostgreSQL (:5432) — Relational DB        │
                    │  Redis (:6379)      — Cache + Celery Queue │
                    │  Kafka (:9092)      — Event broker         │
                    └──────────────────┬─────────────────────────┘
                                       │
              ┌────────────────────────┴────────────────────────┐
              ▼                                                 ▼
   worker-service (Celery)                     match-notifier container
   • Pulls tasks from Redis queue              • Separate container, same image as worker
   • Gmail background sync                    • Consumes Kafka topic: posting.discovered
   • LLM email classifier                     • Writes bell notifications to Postgres
   • ONLY starts with bigdata profile: NO     • ONLY runs under --profile bigdata (needs Kafka)
```

### Key Network Security Fact
`mcp-server` runs on an **isolated `mcp-net` network** shared only with `jobs-service`. It has **zero network access** to `auth-service`, `postgres`, or `redis`. This is enforced at the Docker network level, not just by code — so even if mcp-server were compromised, it cannot reach any user data.

---

## 2. Gateway — Middleware & Proxy Layer (`services/gateway/`)

### Files:
- [gateway/app/main.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/gateway/app/main.py): Attaches middlewares (added in reverse execution order — last added runs first).
- [gateway/app/middleware/auth_middleware.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/gateway/app/middleware/auth_middleware.py):
  - **PUBLIC_PATHS** (skip auth check): `/health`, `/docs`, `/openapi.json`, `/api/auth/signup`, `/api/auth/login`, `/api/auth/refresh`, `/api/auth/google/callback`.
  - Every other path: reads `access_token` httpOnly cookie, decodes JWT, sets `request.state.user_id`.
  - New routes are **secure by default** — you must explicitly add them to PUBLIC_PATHS to opt out.
- [gateway/app/middleware/rate_limit.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/gateway/app/middleware/rate_limit.py):
  - Uses Redis with a sliding time window:
    ```python
    identity = request.state.user_id  OR  request.client.host  # (IP for unauthenticated)
    key = f"ratelimit:{identity}:{int(time.time()) // window_seconds}"
    ```
  - If count exceeds the configured limit → returns `HTTP 429 Too Many Requests`.
  - Backed by Redis (not in-memory) so all gateway replicas share the same counter.
- [gateway/app/routers/proxy.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/gateway/app/routers/proxy.py) — The `_SERVICE_MAP` (exact routing table):
  ```python
  _SERVICE_MAP = {
      "auth":          (auth_service_url,  "/auth"),
      "profile":       (auth_service_url,  "/profile"),          # auth-service owns profile
      "applications":  (auth_service_url,  "/applications"),     # auth-service owns applications
      "resume":        (auth_service_url,  "/resume"),           # auth-service owns resume
      "notifications": (auth_service_url,  "/notifications"),    # auth-service owns notifications (in-app bell)
      "agents":        (agent_service_url, "/agents"),
      "jobs":          (jobs_service_url,  "/jobs"),
      "analytics":     (jobs_service_url,  "/analytics"),
  }
  ```
  > **Important:** `/api/notifications/*` routes to **auth-service** (in-app bell notifications stored per-user).
  > **Separate concern:** `notification-service` (Port 8004) is the OUTBOUND email stub — called internally by `match_notifier`, not by browser.

---

## 3. Frontend Architecture (`frontend/src/`)

All API calls go through [frontend/src/lib/api.ts](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/lib/api.ts) which:
1. Sets `credentials: "include"` so the browser sends httpOnly auth cookies cross-origin.
2. On any `401 Unauthorized` response, **silently calls `/api/auth/refresh` once**, then replays the original request. User never notices their token expired.

```typescript
// Exact logic from lib/api.ts
const NO_REFRESH_RETRY = new Set([
  "/auth/login", "/auth/signup", "/auth/refresh", "/auth/logout"
]);

async function refreshSession(): Promise<boolean> {
  // De-duplicated — if 5 requests fire simultaneously and all get 401,
  // only ONE refresh call is made (via shared Promise). Without this,
  // each 401 would start its own refresh, and token rotation would
  // invalidate the others mid-flight, logging the user out.
  if (!refreshInFlight) {
    refreshInFlight = fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST", credentials: "include"
    }).then(r => r.ok).finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}
```

### Frontend Pages:
| File | UI Purpose | Backend Calls |
| :--- | :--- | :--- |
| [app/signup/page.tsx](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/app/signup/page.tsx) | Registration form | `POST /api/auth/signup` |
| [app/login/page.tsx](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/app/login/page.tsx) | Login form | `POST /api/auth/login` |
| [app/jobs/page.tsx](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/app/jobs/page.tsx) | Search & filter jobs | `GET /api/jobs/search`, `GET /api/jobs/filters`, `GET /api/jobs/{posting_id}` |
| [app/applications/page.tsx](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/app/applications/page.tsx) | Kanban board, Gmail sync | `GET /api/applications`, `POST /api/applications`, `PATCH /api/applications/{id}`, `POST /api/applications/sync-inbox`, `GET /api/applications/sync-status/{task_id}` |
| [app/analytics/page.tsx](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/app/analytics/page.tsx) | Market charts | `GET /api/analytics/overview`, `GET /api/analytics/top-skills`, `GET /api/analytics/salary-by-seniority` |
| [app/resume/page.tsx](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/app/resume/page.tsx) | Upload, edit, download resume | `GET /api/resume/active`, `POST /api/resume/upload`, `POST /api/resume/save`, `GET /api/resume/versions`, `POST /api/resume/versions/{id}/activate`, `GET /api/resume/download`, `POST /api/agents/ask` (for AI rewrite) |

---

## 4. Backend Services — All Files & Real Endpoints

---

### Service A: `auth-service` (Host Port: 8001, Internal: 8000)
Owns user identity AND all per-user data: profile, resume, applications, in-app notifications, Gmail OAuth credentials.

#### File: [auth-service/app/routers/auth.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/auth-service/app/routers/auth.py)
Prefix: `/auth`

| Endpoint | What It Does |
| :--- | :--- |
| `POST /auth/signup` | Hash password with bcrypt, create user row in Postgres, issue access + refresh tokens as httpOnly cookies, return user info. |
| `POST /auth/login` | Verify password, return tokens. Error message is deliberately generic ("Invalid email or password") — never reveals if the email exists. |
| `POST /auth/refresh` | Validates the `refresh_token` cookie, **rotates** it (old token revoked, new one issued), issues new access token. If someone steals a refresh token and uses it after rotation, the second use is detectable. |
| `POST /auth/logout` | Deletes both auth cookies. |
| `GET /auth/me` | Returns current logged-in user's info from Postgres using `claims["sub"]`. |

---

#### File: [auth-service/app/routers/google_oauth.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/auth-service/app/routers/google_oauth.py)
Prefix: `/auth/google`

| Endpoint | What It Does |
| :--- | :--- |
| `GET /auth/google/status` | Returns `{configured, connected, google_email}` — so the UI knows whether to show "Connect Gmail" or "Connected as…" |
| `GET /auth/google/connect` | Step 1 of OAuth: generates random `state` token (CSRF protection), returns Google authorization URL. Browser redirects the user to Google's consent page. |
| `GET /auth/google/callback` | Step 2: Google sends the user back with a one-time `code`. Server exchanges code for tokens **server-side** (secret never reaches the browser). Encrypts refresh token, stores in DB, then redirects to `/applications?gmail=connected`. |
| `DELETE /auth/google/disconnect` | Deletes stored encrypted tokens from DB. Tells user to also visit Google's permissions page to fully revoke. |

---

#### File: [auth-service/app/routers/profile.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/auth-service/app/routers/profile.py)
Prefix: `/profile`

| Endpoint | What It Does |
| :--- | :--- |
| `GET /profile` | Returns user profile. If profile doesn't exist yet (first login), **auto-creates an empty one** instead of returning 404. This removes a whole class of UI edge cases. |
| `PATCH /profile` | Updates only the fields that were actually sent (uses `exclude_unset=True`). Writes target skills and region for job-match ranking. |

---

#### File: [auth-service/app/routers/resume.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/auth-service/app/routers/resume.py)
Prefix: `/resume` | **Key design: Nothing is ever overwritten. Every save creates a NEW version row.**

| Endpoint | What It Does |
| :--- | :--- |
| `GET /resume/active` | Returns the currently active resume version (text + LaTeX if available). |
| `GET /resume/versions` | Lists all saved versions for the user, newest first. |
| `POST /resume/upload` | Accepts `.pdf`, `.tex`, or `.docx`. Parses text, stores both original bytes and extracted text. Activates the new version. |
| `POST /resume/save` | Manual edit from the editor. Creates a new version with `origin="manual_edit"`. |
| `POST /resume/agent-save` | Where the AI tailor agent writes its result. Creates a new version with `origin="ai_tailored"`. Separate endpoint so you can always see which versions a model wrote vs. which you wrote. |
| `POST /resume/versions/{version_id}/activate` | Roll back to any previous version. The whole point of version history. |
| `DELETE /resume/versions/{version_id}` | Delete a version. **Blocked** if it's the active version or the last remaining version. |
| `GET /resume/download?fmt=tex\|txt\|pdf` | Download active resume. If `fmt=pdf` and the source was LaTeX, it compiles LaTeX using `tectonic` or `pdflatex` inside the container and streams the PDF. |

---

#### File: [auth-service/app/routers/applications.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/auth-service/app/routers/applications.py)
Prefix: `/applications`

| Endpoint | What It Does |
| :--- | :--- |
| `GET /applications` | Lists user's tracked applications. Optional `?status_filter=applied` query param. |
| `POST /applications` | **Manual entry** — when user clicks "Add Application" or "Apply" on UI. Direct Postgres insert. No worker involved. |
| `PATCH /applications/{id}` | Update status (e.g., drag from "Applied" → "Interview"). Direct Postgres write. |
| `POST /applications/sync-inbox` | Enqueues Celery task `app.tasks.email_sync.sync_inbox` in Redis. **Returns task_id immediately** without waiting. UI polls status. |
| `GET /applications/sync-status/{task_id}` | Polls Celery result backend to check progress (queued/running/completed/failed). |
| `GET /applications/funnel` | Returns conversion rates: how many applications reached interview, offer stages. |

---

#### File: [auth-service/app/routers/notifications.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/auth-service/app/routers/notifications.py)
Prefix: `/notifications` — **These are in-app bell notifications, NOT emails.**

| Endpoint | What It Does |
| :--- | :--- |
| `GET /notifications` | Returns list of notifications. `?unread_only=true` to filter. |
| `GET /notifications/unread-count` | Returns just `{"unread": N}` — polled every 60 seconds by the bell icon. Tiny response on a timer, not 30 full rows. |
| `POST /notifications/read-all` | Marks all as read. |
| `POST /notifications/{notification_id}/read` | Marks one notification as read. |
| `POST /notifications/internal` | **Only callable from inside the cluster.** Used by `match_notifier` Kafka consumer to write new job-match notifications. Gateway strips `X-Internal-Call` header from browser requests, so a browser can never reach this. |

---

### Service B: `jobs-service` (Host Port: 8003, Internal: 8000)
Serves job market data. All queries hit the `analytics.*` dbt star schema — never raw pipeline output.

> **Cache Pattern (cache-aside):** `@cached` decorator checks Redis first → if miss, runs SQL → stores in Redis for 5 minutes (configurable) → returns. Redis failure never crashes the API.

#### File: [jobs-service/app/routers/jobs.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/jobs-service/app/routers/jobs.py)
Prefix: `/jobs`

| Endpoint | What It Does |
| :--- | :--- |
| `GET /jobs/filters` | Cached for 1 hour. Returns all valid filter values: available skills, regions, seniority levels. Exists so the UI offers dropdown choices instead of free-text (free-text means "spark" vs "Spark" would silently return 0 results). |
| `GET /jobs/search` | Full-text search over `analytics.fact_job_posting`. All user values are **bound parameters** (never string-interpolated) — SQL injection is impossible. Supports: `?q=`, `?skill=`, `?region=`, `?seniority=`, `?remote_only=`, `?min_salary=`, `?pay_band=`, `?source_type=real`, `?prioritize_regions=`, `?prioritize_skills=`, `?limit=`, `?offset=`. Real postings always sorted first. |
| `GET /jobs/{posting_id}` | Returns full job detail + list of required skills from bridge table. |

#### File: [jobs-service/app/routers/analytics.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/jobs-service/app/routers/analytics.py)
Prefix: `/analytics`

| Endpoint | What It Does |
| :--- | :--- |
| `GET /analytics/overview` | Headline stats: total job count, average salary, total distinct skills. |
| `GET /analytics/top-skills` | Top N skills by posting count. `?limit=15` (default). |
| `GET /analytics/salary-by-seniority` | Average salary grouped by seniority level (Junior, Mid, Senior, Lead). |

---

### Service C: `agent-service` (Host Port: 8002, Internal: 8000)
AI assistant using LangGraph orchestration and OpenAI / local LLM.

#### File: [agent-service/app/routers/agents.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/agent-service/app/routers/agents.py)
No prefix on router (prefix added via gateway proxy map `/agents`).

| Endpoint | What It Does |
| :--- | :--- |
| `GET /agents` | Lists all available agents, their descriptions, and what tools they are allowed to use. Served as data so the UI can display capabilities without reading source code. |
| `POST /agents/ask` | **Main entrypoint for all AI features.** Body: `{message, agent (optional), mode}`. If `agent` is named → routes directly. If `mode="orchestrate"` → orchestrator may call multiple agents and synthesize. Otherwise → LLM router picks the right agent automatically. Timeout set to 180s at the gateway because LLM chains can be slow. |
| `POST /agents/langgraph/job-match` | Same job-match logic but expressed as a **LangGraph** graph (as opposed to the from-scratch orchestrator). Exists specifically as a comparison talking point. |

> **Note:** Resume critique, tailoring, and career chat are all served through `POST /agents/ask` by specifying `agent: "resume_critiquer"`, `agent: "resume_tailor"`, etc. — not through separate endpoints.

---

### Service D: `worker-service` (Celery worker — no public HTTP endpoints)
Runs as a Celery worker pulling tasks from Redis queue. Not reachable from the browser or gateway.

#### File: [worker-service/app/tasks/email_sync.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/worker-service/app/tasks/email_sync.py)
**Celery task:** `app.tasks.email_sync.sync_inbox`
1. Decrypts the user's Google OAuth refresh token from Postgres.
2. Calls Gmail API with narrow search query (multi-word job-context phrases, not single generic words — earlier version matched "application" which also matched Samsung sale emails and Red Hat API notices).
3. Sends each email to `email_classifier` agent.
4. Upserts into `applications` table with extracted company, role, status.
5. Updates `GoogleCredential.last_synced_at`.

**Who does NOT use the worker for application tracking:**
- Clicking "Apply" on a job card → goes directly to `auth-service` via gateway. No worker.
- Moving a Kanban card → `PATCH /api/applications/{id}` directly. No worker.
- The worker is ONLY used for Gmail background sync.

#### Container: `match-notifier` (separate Docker container, same image as worker-service)
```yaml
# docker-compose.yml — match-notifier
command: python -m app.consumers.match_notifier   # ← different command from worker
profiles: [bigdata]  # Only runs when Kafka is up
```
- Consumes Kafka topic `posting.discovered`.
- Calls `POST http://auth-service:8000/notifications/internal` (with `X-Internal-Call` header) to write bell notifications for matched users.
- **This is a separate container from `worker-service`** — one Celery process, one Kafka consumer. Docker restarts them independently.

---

### Service E: `notification-service` (Host Port: 8004, Internal: 8000)
The outbound email stub. Isolated from other services so a broken email provider never takes down login or agents.

#### File: [notification-service/app/routers/notifications.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/notification-service/app/routers/notifications.py)

| Endpoint | What It Does |
| :--- | :--- |
| `POST /notifications/email` | **Currently: logs to stdout. Does NOT send real email.** Called by `match_notifier`. Future: wire to SES/SendGrid. |

**How to see the log:**
```bash
docker compose logs -f notification-service
# Output: [notification-service] would send email to user@example.com: New job match: Senior ML Engineer at Apple
```

---

### Service F: `mcp-server` (Host Port: 8005)
Exposes aggregate job-market data to external MCP clients (Claude Desktop, Cursor, IDE plugins).

#### File: [mcp-server/app/main.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/mcp-server/app/main.py)

**Exposed MCP Tools** (all call `jobs-service` internally):
- `search_jobs` → calls `jobs-service /jobs/search`
- `job_details` → calls `jobs-service /jobs/{posting_id}`
- `market_overview` → calls `jobs-service /analytics/overview`
- `top_skills` → calls `jobs-service /analytics/top-skills`
- `salary_by_seniority` → calls `jobs-service /analytics/salary-by-seniority`
- `skill_premium` → additional analytics endpoint

**Never exposed:** email, resume, applications, user accounts, auth tokens.

---

## 5. Pipeline Architecture (Airflow, Spark, dbt, Kafka)

Defined in [`pipeline/`](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/pipeline/). **Runs under `--profile bigdata` only** (resource-heavy; no point starting while just working on login pages).

```
 [ Adzuna API ]
       │  pipeline/ingestion/fetch_adzuna.py
       ▼
 [ Raw JSONL files ]  →  pipeline/data/raw/
       │
       │  spark-submit pipeline/spark_jobs/process_jobs.py
       ▼
 [ Postgres staging tables ]
       │
       │  dbt run  (pipeline/dbt/)
       ▼
 [ analytics.* star schema tables ]
       │  dim_skill, dim_company, fact_job_posting, bridge_posting_skill
       ▼
 [ jobs-service /analytics/* endpoints query these tables ]
```

### DAG: [pipeline/airflow/dags/job_pipeline_dag.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/pipeline/airflow/dags/job_pipeline_dag.py)
Airflow UI runs at **`http://localhost:8090`** (default Apache Airflow UI — not custom-built).

Each task uses `BashOperator` (the DAG sequences existing scripts; it does NOT reimplement logic):
1. `ingest_jobs` → `python /opt/airflow/pipeline/ingestion/fetch_adzuna.py`
2. `spark_etl` → `spark-submit /opt/airflow/pipeline/spark_jobs/...`
3. `dbt_run` → `/home/airflow/dbt-venv/bin/dbt run` (separate venv because dbt and Airflow pin conflicting jinja2 versions)
4. `dbt_test` → runs dbt data quality assertions

**Retry policy:** 2 retries with 5-minute delay. Because two tasks call third-party APIs (Adzuna), transient network failures are expected, not exceptional.

### Kafka Flow:
- [pipeline/events.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/pipeline/events.py) publishes to topic `posting.discovered` after each ingestion.
- `match-notifier` container consumes events → writes in-app bell notifications → optionally calls `notification-service` for email stub.

---

## 6. End-to-End Feature Walkthroughs

### 1. Signup
1. [app/signup/page.tsx](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/app/signup/page.tsx) → `POST http://localhost:8000/api/auth/signup`
2. **Gateway:** `/api/auth/signup` is in `PUBLIC_PATHS` → skips JWT check. Rate limiter checks IP.
3. **Gateway proxy:** `"auth"` key in `_SERVICE_MAP` → forwards to `http://auth-service:8000/auth/signup`
4. **auth-service** [auth.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/auth-service/app/routers/auth.py): checks duplicate email, hashes password, saves to Postgres, issues access + refresh tokens as `HttpOnly; SameSite=Lax` cookies.

---

### 2. Login with Google & Connect Gmail
1. User clicks "Login with Google" → `GET /api/auth/google/connect` → auth-service generates `state` token → returns Google authorization URL.
2. Browser redirects to Google. User consents.
3. Google redirects back to `GET /api/auth/google/callback?code=...&state=...`
4. auth-service exchanges code for tokens **server-to-server** (secret never reaches browser). Encrypts refresh token, stores in `google_credentials` table.
5. User lands on `/applications?gmail=connected`.

---

### 3. Job Search
1. [app/jobs/page.tsx](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/app/jobs/page.tsx) first loads `GET /api/jobs/filters` to populate dropdown options.
2. User types a search term → `GET /api/jobs/search?q=engineer&skill=Python&seniority=mid`
3. **Gateway:** reads cookie → validates JWT → injects `X-User-Id` → rate limit → proxies to `jobs-service`.
4. **jobs-service** [jobs.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/jobs-service/app/routers/jobs.py): builds SQL with bound parameters (no injection risk), prioritizes real postings, returns paginated results.

---

### 4. Analytics Dashboard
1. [app/analytics/page.tsx](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/app/analytics/page.tsx) calls three endpoints in parallel: `GET /api/analytics/overview`, `GET /api/analytics/top-skills`, `GET /api/analytics/salary-by-seniority`.
2. **Gateway proxy:** `"analytics"` key → `jobs-service`.
3. **jobs-service** [analytics.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/jobs-service/app/routers/analytics.py): checks Redis for cache key → if cache miss, runs SQL aggregation over dbt star schema tables → stores result in Redis (5 min TTL) → returns.

---

### 5. Resume Assistant (AI)
1. [app/resume/page.tsx](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/frontend/src/app/resume/page.tsx): User uploads file → `POST /api/resume/upload` → auth-service parses file, extracts text, creates version, stores in DB.
2. User asks AI to critique: `POST /api/agents/ask` with `{message: "critique my resume", agent: "resume_critiquer"}`.
3. **Gateway proxy:** `"agents"` key → `agent-service`.
4. **agent-service** [agents.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/services/agent-service/app/routers/agents.py): routes to `resume_critiquer` agent → uses `get_resume` tool to fetch resume text from `auth-service /profile` → runs LLM → returns critique.
5. User asks to tailor for a specific job: `POST /api/agents/ask` with `{agent: "resume_tailor", message: "tailor for posting_id: xyz"}`.
6. Agent writes tailored version back via `POST /api/resume/agent-save` → new version created with `origin="ai_tailored"`.

---

### 6. Application Tracking — Manual vs. Auto (Gmail Sync)

#### Manual "Apply" Button:
1. User clicks "Add Application" → `POST /api/applications` with `{company, role, status: "applied"}`.
2. **Gateway → auth-service** → direct Postgres insert. Instant. **No worker involved.**

#### Gmail Sync Button:
1. User clicks "Sync Gmail" → `POST /api/applications/sync-inbox` → auth-service enqueues Celery task in Redis → **returns immediately with `{queued: true, task_id: "abc123"}`**.
2. UI polls `GET /api/applications/sync-status/abc123` for a progress bar.
3. **worker-service** picks up the task from Redis:
   - Decrypts Gmail OAuth refresh token.
   - Calls Gmail API for emails matching job-related phrases.
   - Calls AI classifier agent on each email.
   - Upserts new/updated applications into Postgres.
4. When task completes, status endpoint returns `{status: "completed", count: 5}`. UI refreshes.

---

### 7. Real-Time Job Alert (Kafka → Bell Notification)
1. Airflow DAG runs → Adzuna ingests new job postings → [pipeline/events.py](file:///c:/Users/user/Desktop/IMP/3%29Masters-MSDS/Intern-job-resume-advice/prep/Prep%20to%20coree/PROJECTS/_/electron-careerlens/pipeline/events.py) publishes to Kafka topic `posting.discovered`.
2. `match-notifier` container (separate from worker-service) consumes the event.
3. Checks which users have matching target skills in their profile.
4. Calls `POST http://auth-service:8000/notifications/internal` (with `X-Internal-Call` header) → creates bell notification row in Postgres.
5. Optionally calls `POST http://notification-service:8000/notifications/email` → currently prints: `[notification-service] would send email to user@example.com: ...` to stdout.
6. Next time the user's browser polls `GET /api/notifications/unread-count` (every 60s) → count goes up → bell icon shows badge.
