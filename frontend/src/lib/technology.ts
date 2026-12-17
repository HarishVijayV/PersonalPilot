import { RESUME_WORKSPACE_ENABLED } from "./features";
export const technologyGroups = [
  { id: "interface", name: "Interface", icon: "panel", x: 50, y: 8 },
  { id: "backend", name: "API & data", icon: "code", x: 85, y: 29 },
  { id: "ai", name: "AI & retrieval", icon: "spark", x: 85, y: 72 },
  { id: "security", name: "Security", icon: "shield", x: 50, y: 92 },
  { id: "connections", name: "Connections", icon: "link", x: 15, y: 72 },
  { id: "hosting", name: "Deployment", icon: "grid", x: 15, y: 29 },
];
export type Technology = {
  id: string;
  name: string;
  group: string;
  role: string;
  runs: string;
  code: string;
  detail: string;
  logo?: string;
  service?: string;
  badge?: string;
};
export const technologies: Technology[] = [
  {
    id: "profile-resumes", name: "Profile resumes", group: "backend", badge: "3 files",
    role: "Three uploads and one Current resume", runs: "Browser + FastAPI + SQL",
    code: "app/profile/page.tsx · ProfileResumes.tsx · routers/profile.py / resume.py",
    detail: "Profile accepts up to three PDF/Word files, 3 MB each. Upload chooses the new file as Current; Make Current switches another owned file. Python mirrors its text for job-fit lookup. Standard Assistant can read Current through get_resume; protected reasoning cannot. Download originals or delete non-current files. Field extraction proposes name/skills for review before Save profile; it does not automatically rewrite user preferences.",
  },
  {
    id: "catalogue-cache", name: "Browser memory cache", group: "interface", badge: "60s",
    role: "Fast model, tool and collection lists", runs: "Browser memory only",
    code: "frontend/src/lib/catalogueCache.ts · browserCatalogues.ts",
    detail: "Account-scoped metadata caching lasts 60 seconds, with at most 32 entries. Concurrent views share a request; Refresh forces a fetch. Mutations, logout, account and connection/model changes invalidate it. Document contents, tokens and tool results are excluded; the backend checks permissions again.",
  },
  {
    id: "word-workspace", name: "Word resume editing", group: "ai", badge: "DOCX",
    role: "PDF viewing, Word edits and reviewed AI drafts", runs: "Browser + FastAPI + SQL",
    code: "app/resume/page.tsx · services/resume_word.py / resume_editor.py · routers/resume.py",
    detail: "Upload PDF or Word (.docx). PDFs keep their original preview/download and are view-only. Word supports manual text edits and AI corrections; Python preserves existing styles, tables and links for small edits where possible. AI saves an inactive Word draft for review; manual Save creates an active version. Download edited .docx files and open them in Word for final layout. docx-preview 0.4.1 renders formatted Word pages in a sandboxed browser iframe, with Fit/100% zoom and an expanded two-page view. Scripts and external resource loading are blocked; macros and embedded HTML are not rendered. Fonts and pagination may differ from Microsoft Word. Preview uses the existing file download, with no extra SQL copy or model call. Keep up to 30 versions; source text is bounded to 50,000 characters. The selected version is sent to the Resume LLM, with up to 6,000 output tokens. Resume needs no local model, tunnel, Docker or LaTeX renderer. Older stored versions remain available as Word copies.",
  },
  {
    id: "next",
    name: "Next.js",
    group: "interface",
    logo: "nextdotjs",
    role: "Website and same-origin API proxy",
    runs: "Frontend Vercel project",
    code: "frontend/src/app/",
    detail:
      "App Router pages render the workspace. /api requests are forwarded to FastAPI while session cookies stay on the website origin.",
  },
  {
    id: "react",
    name: "React",
    group: "interface",
    logo: "react",
    role: "Interactive pages and chat state",
    runs: "Browser",
    code: "frontend/src/components/AssistantWorkspace.tsx",
    detail:
      "Components render chat turns, collection suggestions and review controls. Account-scoped memory retains in-progress chat work across navigation.",
  },
  {
    id: "typescript",
    name: "TypeScript",
    group: "interface",
    logo: "typescript",
    role: "Typed UI and API contracts",
    runs: "Frontend development and build",
    code: "frontend/src/lib/api.ts",
    detail:
      "Types describe model answers, profiles, documents and tool proposals. Type checking catches mismatched frontend data before deployment.",
  },
  {
    id: "tailwind",
    name: "Tailwind CSS",
    group: "interface",
    logo: "tailwindcss",
    role: "Responsive light and dark themes",
    runs: "Frontend build / browser CSS",
    code: "frontend/src/app/globals.css",
    detail:
      "Utility classes and shared CSS variables control layout, colour and accessible focus. This page uses CSS and SVG, without a 3D runtime.",
  },
  {
    id: "python",
    name: "Python",
    group: "backend",
    logo: "python",
    role: "Application and trusted tool logic",
    runs: "FastAPI backend / model runtime",
    code: "backend/app/services/",
    detail:
      "Python handles ingestion, retrieval, alias validation/restoration, provider calls and SQL-backed tools. The planner is implemented directly in Python.",
  },
  {
    id: "fastapi",
    name: "FastAPI",
    group: "backend",
    logo: "fastapi",
    role: "HTTP endpoints and dependencies",
    runs: "Backend Vercel project",
    code: "backend/app/main.py",
    detail:
      "APIRouter modules organise one backend. Depends supplies verified identity and SQL sessions; async endpoints await provider I/O.",
  },
  {
    id: "pydantic",
    name: "Pydantic",
    group: "backend",
    logo: "pydantic",
    role: "Request and action validation",
    runs: "FastAPI backend",
    code: "backend/app/services/connectors.py",
    detail:
      "Typed schemas validate endpoint bodies and proposed actions. Tool arguments also pass explicit JSON-schema validation before execution.",
  },
  {
    id: "sqlalchemy",
    name: "SQLAlchemy",
    group: "backend",
    logo: "sqlalchemy",
    role: "ORM and parameterized SQL",
    runs: "FastAPI backend",
    code: "backend/app/db.py",
    detail:
      "Sessions connect Python models to SQL tables. User filters enforce ownership, and conditional updates protect refresh rotation and action approval.",
  },
  {
    id: "postgres",
    name: "PostgreSQL",
    group: "backend",
    logo: "postgresql",
    role: "Persistent cloud application data",
    runs: "Supabase",
    code: "backend/app/workspace_models.py",
    detail:
      "Stores users, collections, chunk vectors, chat history, model choices and encrypted token/map/proposal payloads and optional full 30-day replay archives. Retrieval scans a bounded personal corpus.",
  },
  {
    id: "sqlite",
    name: "SQLite",
    group: "backend",
    logo: "sqlite",
    role: "Local persistence and isolated tests",
    runs: "Local Docker volume / tests",
    code: "backend/app/db.py",
    detail:
      "Supports the complete local mode without a cloud database. Local and hosted data are separate; Vercel production requires PostgreSQL.",
  },
  {
    id: "qwen",
    name: "Fine-tuned Qwen",
    group: "ai",
    badge: "Qw",
    role: "Sensitive-span masking proposals",
    runs: "Authenticated Modal CPU service",
    code: "model-deployment-check/modal_service.py",
    detail:
      "The supplied Qwen3.5-4B GGUF proposes typed aliases. Python checks exact source alignment and selected missed-name patterns; the user reviews coverage. Detection is not perfect.",
  },
  {
    id: "llamacpp",
    name: "llama.cpp / GGUF",
    group: "ai",
    badge: "L",
    role: "Quantized masking inference",
    runs: "Modal / configured laptop bridge",
    code: "model-deployment-check/masking_runtime.py",
    detail:
      "Runs the Q4_K_M model with bounded context and deterministic request settings. Private model weights are separate from the web bundle.",
  },
  {
    id: "bge",
    name: "BGE-small",
    group: "ai",
    badge: "BGE",
    role: "384-dimensional text embeddings",
    runs: "Inside FastAPI on CPU",
    code: "backend/app/services/embedding_runtime.py",
    detail:
      "BGE-small-en-v1.5 embeds passages and queries locally to the application backend. User text is not sent to a Hugging Face inference endpoint.",
  },
  {
    id: "onnx",
    name: "ONNX Runtime",
    group: "ai",
    logo: "onnx",
    role: "Lightweight CPU model execution",
    runs: "FastAPI backend",
    code: "backend/app/services/embedding_runtime.py",
    detail:
      "Runs the packaged BGE model. OCR also uses ONNX assets. Verified public artifacts are prepared during deployment builds.",
  },
  {
    id: "ocr",
    name: "RapidOCR",
    group: "ai",
    badge: "OCR",
    role: "Printed-image text extraction",
    runs: "FastAPI backend",
    code: "backend/app/services/ocr.py",
    detail:
      "extract_image_text() wraps RapidOCR 3.10.1 / PP-OCRv4 English for PNG, JPEG and WebP. Extracted text can be corrected before indexing; this is not general vision chat.",
  },
  {
    id: "parsing",
    name: "PDF / DOCX parsing",
    group: "ai",
    badge: "TXT",
    role: "Collections and Profile resume ingestion",
    runs: "FastAPI backend",
    code: "backend/app/core/resume_parser.py",
    detail:
      "pypdf and python-docx extract text for Profile resumes and collections. Profile keeps up to three original files, with one Current resume for job-fit lookup. The separate editor is paused. Scanned-PDF OCR is outside this release.",
  },
  {
    id: "rag",
    name: "Hybrid RAG",
    group: "ai",
    badge: "RAG",
    role: "Scoped evidence and citations",
    runs: "Python + SQL chunk rows",
    code: "backend/app/services/rag.py",
    detail:
      "About 900-character chunks with 140 overlap retain offsets. Retrieval combines 85% cosine similarity with 15% keyword overlap, then supplies bounded excerpts and source citations.",
  },
  {
    id: "planner",
    name: "Planner & specialists",
    group: "ai",
    badge: "AI",
    role: "Single planner or coordinator with service specialists",
    runs: "FastAPI + selected reasoning provider",
    code: "backend/app/routers/assistant.py · services/agent_runtime.py",
    detail:
      "Choose Single flow or Agentic flow below. Single uses direct permitted tools. Agentic adds on-demand GitHub, Google files, Gmail/Contacts and Calendar specialists that report to a coordinator. Both Assistant and Privacy Lab use this choice; only Lab adds masking/remapping. The separate Resume editor is paused; Profile manages three files with one Current resume. The selected model serves every role, with shared budgets and no recursive delegation or LangGraph dependency.",
  },
  {
    id: "fireworks",
    name: "Fireworks AI",
    group: "connections",
    service: "fireworks",
    role: "Reasoning and function-call generation",
    runs: "Fireworks serverless API",
    code: "backend/app/services/llm.py",
    detail:
      "Users select and test catalogue models with owner-managed provider keys. A failed request may use another previously tested configuration; provider credits and access still apply.",
  },
  {
    id: "openai",
    name: "OpenAI",
    group: "connections",
    service: "openai",
    role: "Optional reasoning provider / backup",
    runs: "OpenAI API when configured",
    code: "backend/app/services/llm.py",
    detail:
      "Supported as a configured provider. A model must pass chat and tool tests. This card describes supported integration, not a claim that every account has paid credits.",
  },
  {
    id: "mcp",
    name: "MCP",
    group: "connections",
    logo: "modelcontextprotocol",
    role: "External tool discovery and transport",
    runs: "FastAPI server / outbound client",
    code: "backend/app/mcp_server.py",
    detail:
      "Our authenticated server exposes document and job search to external clients. The outbound client calls GitHub's hosted MCP; internal tools are called directly in Python.",
  },
  {
    id: "github",
    name: "GitHub",
    group: "connections",
    service: "github",
    role: "Enabled repositories and reviewed changes",
    runs: "GitHub hosted MCP + REST APIs",
    code: "backend/app/services/connectors.py",
    detail:
      "File/search and approved branch/PR operations use hosted MCP. Repository listing, selected checks and rename use REST. Each user must connect and enable repositories.",
  },
  {
    id: "drive",
    name: "Drive & Docs",
    group: "connections",
    service: "drive",
    role: "Import selected files and propose edits",
    runs: "Google REST APIs",
    code: "backend/app/routers/drive.py",
    detail:
      "One Drive, Docs & Sheets connection card uses drive.file for app-created or explicitly selected files. Their tools remain separately labelled. Imports enter a collection; edits require approval. Google API activation is required as well as OAuth consent.",
  },
  {
    id: "sheets",
    name: "Google Sheets",
    group: "connections",
    service: "sheets",
    role: "Read ranges and propose updates",
    runs: "Google Sheets API",
    code: "backend/app/services/connector_tools.py",
    detail:
      "Shares the Drive/Docs file grant and connection card. Reads spreadsheet/tab metadata and bounded A1 ranges through sheets.googleapis.com. Proposed edits compare previewed cells before approval; the project must have Sheets API enabled.",
  },
  {
    id: "gmail",
    name: "Gmail & Contacts",
    group: "connections",
    service: "gmail",
    role: "Inbox suggestions, contacts and mail drafts",
    runs: "Gmail / People REST APIs",
    code: "backend/app/routers/inbox.py",
    detail:
      "One Connect Gmail consent requests inbox-read, send and contact scopes together. Encrypted per-user records enable the three capabilities; Drive stays separate. Inbox sync proposes tracker updates; emails send only after approval.",
  },
  {
    id: "calendar",
    name: "Google Calendar",
    group: "connections",
    service: "calendar",
    role: "App-calendar events and reminders",
    runs: "Google Calendar API",
    code: "backend/app/routers/connectors.py",
    detail:
      "Uses a dedicated app-created calendar. Creation/updates require approval. In-app notifications refresh while active; this is not an always-running reminder worker.",
  },
  {
    id: "jwt",
    name: "JWT & cookies",
    group: "security",
    logo: "jsonwebtokens",
    role: "Verified application sessions",
    runs: "FastAPI / browser cookie store",
    code: "backend/app/core/security.py",
    detail:
      "Our HS256 access JWT checks issuer, audience and expiry. Refresh tokens are hashed and rotated atomically; production cookies are Secure, HttpOnly and SameSite=Lax.",
  },
  {
    id: "oauth",
    name: "OAuth 2.0 / PKCE",
    group: "security",
    badge: "AUTH",
    role: "Identity and delegated account access",
    runs: "Browser + FastAPI callbacks",
    code: "backend/app/routers/google_login.py",
    detail:
      "Google identity signatures use public JWKS/RS256. Service grants are separate, use expiring state and PKCE, and store encrypted delegated tokens.",
  },
  {
    id: "fernet",
    name: "Fernet & bcrypt",
    group: "security",
    badge: "KEY",
    role: "Stored-secret encryption and password hashing",
    runs: "FastAPI backend",
    code: "backend/app/core/crypto.py",
    detail:
      "Fernet encrypts credentials, private maps, chat payloads and proposals. Passwords use salted bcrypt after prehashing. Original document text is not individually encrypted by this application.",
  },
  {
    id: "guardrails",
    name: "Tool guardrails",
    group: "security",
    badge: "OK",
    role: "Ownership, review and bounded actions",
    runs: "Python tool executor",
    code: "backend/app/services/connector_tools.py",
    detail:
      "Allowlisted tools, schema checks, approved aliases, per-user grants and explicit action approval protect execution. Retrieved text is data, not authority to change tool policy.",
  },
  {
    id: "vercel",
    name: "Vercel",
    group: "hosting",
    logo: "vercel",
    role: "Frontend and Python application hosting",
    runs: "Two Vercel projects",
    code: "frontend/next.config.ts · backend/vercel.json",
    detail:
      "Next proxies to one FastAPI backend. Functions and bundle sizes are bounded. Free usage/policies can change; there is no three-year availability guarantee.",
  },
  {
    id: "supabase",
    name: "Supabase",
    group: "hosting",
    logo: "supabase",
    role: "Hosted PostgreSQL persistence",
    runs: "Supabase project",
    code: "backend/app/db.py",
    detail:
      "The backend opens a private TLS PostgreSQL connection. The free database quota is 500 MB per project; inactivity and other limits apply. No database credential is exposed to the browser.",
  },
  {
    id: "modal",
    name: "Modal",
    group: "hosting",
    badge: "M",
    role: "Scale-to-zero masking compute",
    runs: "Separate authenticated CPU service",
    code: "model-deployment-check/modal_service.py",
    detail:
      "Current deployment uses 2 CPU cores / 8 GiB and no minimum warm container. Cold starts and inference consume compute allowance. GPU inference is not claimed as deployed.",
  },
  {
    id: "huggingface",
    name: "Hugging Face",
    group: "hosting",
    logo: "huggingface",
    role: "Model and public artifact storage",
    runs: "Hugging Face repositories",
    code: "backend/build_assets.py",
    detail:
      "Private Qwen weights are stored separately from the app. Public BGE/OCR artifacts are verified and packaged for local-to-backend inference; repository storage is not a running inference service.",
  },
  {
    id: "docker",
    name: "Docker",
    group: "hosting",
    logo: "docker",
    role: "Complete local app and model fallback",
    runs: "User's laptop",
    code: "deployment/compose.yaml",
    detail:
      "start-personalpilot.bat starts the complete local web/API/model stack; start-masker.bat starts only the model bridge and tunnel for the hosted website. SQLite/model data persist in volumes. The computer must stay awake and reachable. On Windows, GPU mode uses a native CUDA 12.4 bridge while web/API remain in Docker; -Cpu uses the Docker model bridge. Privacy Lab supports Auto, Modal-only and Local-only routing.",
  },
  {
    id: "cloudflare",
    name: "Cloudflare Tunnel",
    group: "hosting",
    badge: "CF",
    role: "No-account fallback model tunnel",
    runs: "Laptop / HTTPS tunnel",
    code: "scripts/register_laptop.py",
    detail:
      "cloudflared provides the no-account fallback when ngrok is not configured. Its temporary HTTPS URL can change on restart or fail DNS. Signed registration and authenticated health verify the bridge before saving an address. Pasting a broken hostname cannot repair DNS. Only the model bridge is exposed.",
  },
  {
    id: "ngrok",
    name: "ngrok",
    group: "hosting",
    badge: "NG",
    role: "Fixed-address authenticated local model tunnel",
    runs: "Windows background agent / HTTPS tunnel",
    code: "scripts/connect-ngrok-masker.ps1",
    detail:
      "The configured free account-assigned address stays the same after restarting start-masker.bat. The official executable signature is verified, the token is protected with Windows DPAPI outside the project, and traffic inspection is disabled. Vercel checks the signed registration and bridge authentication. stop-masker.bat stops only this project's model and tunnel. The laptop must remain awake. Current free limits include 1 GB outgoing traffic and 20,000 requests per month.",
  },
  {
    id: "githubactions",
    name: "GitHub Actions",
    group: "hosting",
    logo: "githubactions",
    role: "Source validation on pushes and PRs",
    runs: "GitHub CI runners",
    code: ".github/workflows/ci.yml",
    detail:
      "Runs Python, frontend session/workspace tests, lint, types and web build checks. Source CI and Vercel's Git installation are separate integrations.",
  },
  {
    id: "pytest",
    name: "pytest",
    group: "hosting",
    logo: "pytest",
    role: "Backend and model-runtime checks",
    runs: "Local development / CI",
    code: "backend/tests/",
    detail:
      "Covers identity, ownership, retrieval scope, aliases, expiry, approval proposals and encrypted Saved chat continuation, including six-pair context and twelve-pair storage. Provider-mocked writes do not replace real consent/end-to-end checks.",
  },
  {
    id: "node",
    name: "Node.js",
    group: "hosting",
    logo: "nodedotjs",
    role: "Frontend runtime, tooling and tests",
    runs: "Frontend Vercel / build machine",
    code: "frontend/package.json",
    detail:
      "Node runs Next.js builds, the frontend server/proxy and session/workspace tests. The Python API runs as a separate Vercel service.",
  },
].filter(item => RESUME_WORKSPACE_ENABLED || item.id !== "word-workspace");
