# CareerLens — Quick Reference: Files, Flows & Endpoints

---

## 1. Key Files At A Glance

### Frontend (`frontend/src/`)
| File | What It Is |
|:---|:---|
| `lib/api.ts` | Central HTTP client — all fetch calls go here; handles 401 → silent refresh |
| `app/signup/page.tsx` | Signup form |
| `app/login/page.tsx` | Login form |
| `app/dashboard/page.tsx` | Home overview after login |
| `app/jobs/page.tsx` | Job search & filters |
| `app/applications/page.tsx` | Kanban board + Gmail sync |
| `app/analytics/page.tsx` | Market charts |
| `app/resume/page.tsx` | Resume upload, edit, AI rewrite |
| `app/copilot/page.tsx` | AI chat assistant |

### Gateway (`services/gateway/app/`)
| File | What It Is |
|:---|:---|
| `main.py` | Wires all middlewares |
| `middleware/auth_middleware.py` | Validates JWT cookie, injects X-User-Id |
| `middleware/rate_limit.py` | Redis sliding window, 300 req/min |
| `routers/proxy.py` | _SERVICE_MAP — forwards to right service |

### Auth-Service (`services/auth-service/app/`)
| File | What It Is |
|:---|:---|
| `routers/auth.py` | Login, signup, refresh, logout, /me |
| `routers/google_oauth.py` | Gmail OAuth connect/callback/disconnect |
| `routers/profile.py` | User profile CRUD |
| `routers/resume.py` | Resume upload, versioning, download |
| `routers/applications.py` | Application tracking + Gmail sync trigger |
| `routers/notifications.py` | In-app bell notifications |
| `core/security.py` | SHA-256 + bcrypt, JWT, refresh token |

### Jobs-Service (`services/jobs-service/app/`)
| File | What It Is |
|:---|:---|
| `routers/jobs.py` | Job search, filters, job detail |
| `routers/analytics.py` | Market charts data (Redis cached) |

### Agent-Service (`services/agent-service/app/`)
| File | What It Is |
|:---|:---|
| `routers/agents.py` | /agents/ask — single AI entrypoint |
| `agents/definitions.py` | 6 agents + their tools |
| `agents/base.py` | The tool-calling loop |
| `agents/orchestrator.py` | explicit / routing / orchestration modes |
| `langgraph_impl/graph.py` | LangGraph version (comparison) |

### Worker & Notifier (`services/worker-service/app/`)
| File | What It Is |
|:---|:---|
| `celery_app.py` | Celery config + 6h beat schedule |
| `tasks/email_sync.py` | Gmail sync Celery task |
| `consumers/match_notifier.py` | Kafka consumer — writes bell notifications |

### Pipeline (`pipeline/`)
| File | What It Is |
|:---|:---|
| `airflow/dags/job_pipeline_dag.py` | 8-step DAG orchestration |
| `ingestion/fetch_adzuna.py` | Fetches jobs from Adzuna API |
| `spark_jobs/process_jobs.py` | PySpark ETL — cleans, extracts skills |
| `dbt/models/marts/` | Star schema (fact_job_posting, dim_skill, etc.) |
| `events.py` | Publishes posting.discovered to Kafka |

---

## 2. Feature Flows — UI to Endpoint to What Happens

### Signup
```
app/signup/page.tsx
  → POST /api/auth/signup  [PUBLIC — no JWT check]
  → Gateway → auth-service /auth/signup
  → routers/auth.py::signup()
  → Hashes password (SHA-256 + bcrypt), saves User to Postgres
  → Sets access_token + refresh_token as httpOnly cookies
```

### Login
```
app/login/page.tsx
  → POST /api/auth/login  [PUBLIC]
  → Gateway → auth-service /auth/login
  → routers/auth.py::login()
  → Verifies bcrypt hash → sets cookies → returns user
```

### Connect Gmail (OAuth)
```
app/applications/page.tsx (Connect Gmail button)
  → GET /api/auth/google/connect
  → google_oauth.py::connect() → generates CSRF state, returns Google URL
  → Browser redirects to Google → user consents
  → GET /api/auth/google/callback?code=...&state=...
  → google_oauth.py::callback() → exchanges code server-side
  → Encrypts refresh token (Fernet) → stores in google_credentials table
  → Redirects to /applications?gmail=connected
```

### Job Search
```
app/jobs/page.tsx
  → GET /api/jobs/filters  (on load, cached 1hr)
  → GET /api/jobs/search?q=...&skill=...&seniority=...
  → Gateway (JWT check → X-User-Id → rate limit) → jobs-service /jobs/search
  → routers/jobs.py::search_jobs()
  → Bound-param SQL on analytics.fact_job_posting → paginated results
```

### Analytics Dashboard
```
app/analytics/page.tsx  (3 parallel calls)
  → GET /api/analytics/overview
  → GET /api/analytics/top-skills
  → GET /api/analytics/salary-by-seniority
  → Gateway → jobs-service /analytics/*
  → routers/analytics.py → Redis cache check → miss → SQL → cache 5min → return
```

### Manual Apply / Status Dropdown Update
```
app/applications/page.tsx
  → POST /api/applications          (add new)
  → PATCH /api/applications/{id}    (update status)
  → Gateway → auth-service → routers/applications.py
  → Direct Postgres write. NO worker involved.
```

### Gmail Sync
```
app/applications/page.tsx (Sync Gmail button)
  → POST /api/applications/sync-inbox
  → auth-service enqueues Celery task in Redis → returns {task_id} immediately
  → UI polls GET /api/applications/sync-status/{task_id}
  → worker-service (Celery) picks task from Redis:
      → Decrypts Gmail token → calls Gmail API
      → Classifies emails via email_classifier agent (direct to agent-service)
      → Upserts into applications table
```

### Resume Upload + AI Tailor
```
app/resume/page.tsx
  → POST /api/resume/upload
  → auth-service → routers/resume.py → parses file → saves ResumeVersion

  → POST /api/agents/ask  {agent: "resume_tailor", message: "..."}
  → Gateway → agent-service /agents/ask
  → Agent calls get_resume tool (direct HTTP to auth-service, skips gateway)
  → LLM rewrites → calls save_tailored_resume tool
  → POST /resume/agent-save → new ResumeVersion (origin="ai_tailored")
```

### AI Chat / Copilot
```
app/copilot/page.tsx
  → POST /api/agents/ask  {message: "...", mode: "auto"}
  → agent-service → LLM router picks right specialist agent
  → Tool calls as needed → returns answer
```

### Job Match Notification (Kafka to Bell)
```
pipeline/events.py (after ingestion)
  → Publishes to Kafka topic: posting.discovered

match-notifier container (separate, bigdata profile)
  → Consumes posting.discovered
  → POST http://auth-service:8000/notifications/internal  [X-Internal-Call]
  → notifications.py::create_internal() → saves Notification row to Postgres
  → (optionally) POST http://notification-service:8000/notifications/email
     → logs to stdout only (stub)

Browser (every 60s)
  → GET /api/notifications/unread-count → bell badge updates
```

---

## 3. System Flow Diagram

```
  [Browser/Electron :3000]
         |
         | All requests → localhost:8000/api/*
         v
  +---------------------------------------------+
  |              GATEWAY (:8000)                 |
  |  CORS → Logging → Auth(JWT) → RateLimit      |
  |  → _SERVICE_MAP lookup → forward             |
  +--+----------+----------+----------+----------+
     |          |          |          |
     v          v          v          v
  auth-svc   jobs-svc  agent-svc  notif-svc
  (:8001)    (:8003)   (:8002)    (:8004 stub)
     |          |
     +----+-----+
          |
          v
  [Postgres | Redis | Kafka]
          |
    +-----+-------+
    v             v
 worker-svc    match-notifier
 (Celery)      (Kafka consumer)
 Gmail sync    → auth-svc /notifications/internal
               → notif-svc /email (log only)

  [mcp-server :8005] --mcp-net only--> jobs-svc
  (external AI tools, isolated, no user data access)

  [Airflow :8090] --profile bigdata--
  ingest(real+synthetic) → Spark ETL → ML model → warehouse → dbt run/test → indexes
  events.py publishes posting.discovered → Kafka
```

---

## 4. All Endpoints — Category-wise

### Auth (`/api/auth/*` → auth-service)
| Method | Endpoint | What it does |
|:---|:---|:---|
| POST | `/auth/signup` | Register, get tokens |
| POST | `/auth/login` | Login, get tokens |
| POST | `/auth/refresh` | Rotate refresh token, new access token |
| POST | `/auth/logout` | Clear cookies |
| GET | `/auth/me` | Current user info |
| GET | `/auth/google/status` | Is Gmail connected? |
| GET | `/auth/google/connect` | Start Gmail OAuth |
| GET | `/auth/google/callback` | OAuth return (Google redirects here) |
| DELETE | `/auth/google/disconnect` | Remove stored Gmail tokens |

### Profile (`/api/profile/*` → auth-service)
| Method | Endpoint | What it does |
|:---|:---|:---|
| GET | `/profile` | Get profile (auto-creates if first login) |
| PATCH | `/profile` | Update skills, region, preferences |

### Resume (`/api/resume/*` → auth-service)
| Method | Endpoint | What it does |
|:---|:---|:---|
| GET | `/resume/active` | Current active resume |
| GET | `/resume/versions` | All saved versions |
| POST | `/resume/upload` | Upload .pdf/.tex/.docx |
| POST | `/resume/save` | Save manual edit (new version) |
| POST | `/resume/agent-save` | AI agent writes tailored version |
| POST | `/resume/versions/{id}/activate` | Roll back to older version |
| DELETE | `/resume/versions/{id}` | Delete a version |
| GET | `/resume/download?fmt=tex/txt/pdf` | Download active resume |

### Applications (`/api/applications/*` → auth-service)
| Method | Endpoint | What it does |
|:---|:---|:---|
| GET | `/applications` | List tracked applications |
| POST | `/applications` | Manual add application |
| PATCH | `/applications/{id}` | Update status (Status dropdown) |
| POST | `/applications/sync-inbox` | Trigger Gmail sync (returns task_id) |
| GET | `/applications/sync-status/{task_id}` | Poll sync progress |
| GET | `/applications/funnel` | Conversion rates (applied → offer) |

### Notifications (`/api/notifications/*` → auth-service)
| Method | Endpoint | What it does |
|:---|:---|:---|
| GET | `/notifications` | List bell notifications |
| GET | `/notifications/unread-count` | Badge count (polled every 60s) |
| POST | `/notifications/{id}/read` | Mark one read |
| POST | `/notifications/read-all` | Mark all read |
| POST | `/notifications/internal` | Internal only — match-notifier writes here |

### Jobs (`/api/jobs/*` → jobs-service)
| Method | Endpoint | What it does |
|:---|:---|:---|
| GET | `/jobs/filters` | Dropdown values (cached 1hr) |
| GET | `/jobs/search` | Full-text paginated job search |
| GET | `/jobs/{posting_id}` | Single job + skills |

### Analytics (`/api/analytics/*` → jobs-service)
| Method | Endpoint | What it does |
|:---|:---|:---|
| GET | `/analytics/overview` | Total jobs, avg salary, skill count |
| GET | `/analytics/top-skills` | Top N skills by demand |
| GET | `/analytics/salary-by-seniority` | Avg salary by level |

### Agents (`/api/agents/*` → agent-service)
| Method | Endpoint | What it does |
|:---|:---|:---|
| GET | `/agents` | List agents + their tools |
| POST | `/agents/ask` | Main AI entrypoint (all features) |
| POST | `/agents/langgraph/job-match` | LangGraph version (comparison only) |

### Notification-Service (internal only, never from browser)
| Method | Endpoint | What it does |
|:---|:---|:---|
| POST | `/notifications/email` | Logs email to stdout (stub, no real send) |
