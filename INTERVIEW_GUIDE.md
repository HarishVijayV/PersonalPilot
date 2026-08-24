# Interview Guide: All Endpoints, Flow, and Code Path

## Quick Reference: All Endpoints by Service

### 1. GATEWAY (API Entry Point) - Port 8000
**File:** `services/gateway/app/routers/proxy.py`

| Endpoint | Method | Forwards To | Purpose |
|----------|--------|-------------|---------|
| `/api/auth` | POST | auth-service | All auth routes |
| `/api/profile` | GET/POST | auth-service | User profile |
| `/api/applications` | GET/POST/PATCH | auth-service | Application tracking |
| `/api/resume` | GET/POST | auth-service | Resume versioning |
| `/api/agents/ask` | POST | agent-service | Ask an agent something |
| `/api/jobs` | GET | jobs-service | Job listings & search |
| `/api/analytics` | GET | jobs-service | Dashboard analytics |
| `/api/notifications` | POST | auth-service | Send notifications |

**How Gateway Works:**
```python
# services/gateway/app/routers/proxy.py:proxy()
1. Client sends request to /api/{service}/{path}
2. Gateway looks up service in _SERVICE_MAP
3. Gets JWT from access_token cookie
4. Verifies JWT signature ✅
5. Extracts user_id from JWT claims
6. Strips x-user-id header from request (so client can't forge)
7. Adds x-user-id header with verified value
8. Forwards request to upstream service
9. Strips hop-by-hop headers from response
10. Returns to client
```

---

### 2. AUTH SERVICE - Port 8000
**Files:** `services/auth-service/app/routers/{auth,applications,resume,profile}.py`

#### Auth Endpoints
| Endpoint | Method | File | Function | Purpose |
|----------|--------|------|----------|---------|
| `/auth/signup` | POST | auth.py | `signup()` | Create account + issue JWT |
| `/auth/login` | POST | auth.py | `login()` | Verify password + issue JWT |
| `/auth/refresh` | POST | auth.py | `refresh()` | Refresh expired token + rotate |
| `/auth/logout` | POST | auth.py | `logout()` | Clear cookies |
| `/auth/me` | GET | auth.py | `me()` | Get current user info |

#### Profile Endpoints
| Endpoint | Method | File | Function | Purpose |
|----------|--------|------|----------|---------|
| `/profile` | GET/POST | profile.py | `get_profile()`/`update_profile()` | User profile (location, skills) |

#### Applications Endpoints  
| Endpoint | Method | File | Function | Purpose |
|----------|--------|------|----------|---------|
| `/applications` | GET | applications.py | `list_applications()` | All applications |
| `/applications` | POST | applications.py | `create_application()` | Manual add application |
| `/applications/{id}` | PATCH | applications.py | `update_application()` | Change status (applied→interview→offer) |
| `/applications/sync-inbox` | POST | applications.py | `trigger_inbox_sync()` | Kick off Gmail sync (async) |
| `/applications/funnel` | GET | applications.py | `funnel()` | Analytics: applied→interview→offer conversion |

#### Resume Endpoints
| Endpoint | Method | File | Function | Purpose |
|----------|--------|------|----------|---------|
| `/resume/versions` | GET | resume.py | `list_versions()` | All resume versions |
| `/resume/active` | GET | resume.py | `get_active()` | Currently active resume |
| `/resume/upload` | POST | resume.py | `upload_resume()` | Upload .tex or .pdf |
| `/resume/{version_id}/activate` | POST | resume.py | `activate_version()` | Switch active version |
| `/resume/{version_id}/download` | GET | resume.py | `download_version()` | Download PDF |

---

### 3. JOBS SERVICE - Port 8000
**Files:** `services/jobs-service/app/routers/{jobs,analytics}.py`

| Endpoint | Method | File | Function | Purpose |
|----------|--------|------|----------|---------|
| `/jobs/filters` | GET | jobs.py | `filter_options()` | Skill/region/seniority options |
| `/jobs/search` | POST | jobs.py | `search()` | Full-text search + filters |
| `/jobs/{posting_id}` | GET | jobs.py | `get_posting()` | One job details |
| `/analytics/funnel` | GET | analytics.py | `funnel()` | Company pipeline (applied/interviews/offers) |
| `/analytics/resume-performance` | GET | analytics.py | `resume_performance()` | Which resume version converts better |
| `/analytics/salary` | GET | analytics.py | `salary_trend()` | Salary trends by role/region |

---

### 4. AGENT SERVICE - Port 8000
**Files:** `services/agent-service/app/routers/agents.py`

| Endpoint | Method | File | Function | Purpose |
|----------|--------|------|----------|---------|
| `/agents` | GET | agents.py | `list_agents()` | Available agents + what they can do |
| `/agents/ask` | POST | agents.py | `ask()` | Route to agent (orchestrator or LLM) |
| `/agents/langgraph/job-match` | POST | agents.py | `langgraph_job_match()` | LangGraph version (demo/comparison) |

---

### 5. NOTIFICATION SERVICE - Port 8000
**File:** `services/notification-service/app/routers/notifications.py`

| Endpoint | Method | Function | Purpose |
|----------|--------|----------|---------|
| `/notifications/email` | POST | `send_email()` | Send email (currently logs only) |

---

### 6. MCP SERVER - Port 8005
**Purpose:** Model Context Protocol server for Claude/LLM integration (not user-facing REST API)

---

## LOGIN FLOW: Code Path & Execution Order

### Step 1: User Submits Login Form
**Component:** `frontend/src/app/login/page.tsx`
```javascript
// User enters email + password, clicks "Sign In"
const handleSubmit = async (email: string, password: string) => {
    const response = await fetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
        credentials: 'include'  // ← Send cookies
    });
    // Cookies set automatically by browser
}
```

**Flow:** Frontend → Browser → Gateway

---

### Step 2: Gateway Receives Request
**File:** `services/gateway/app/routers/proxy.py` → `proxy()` function

```
POST /api/auth/login
    ↓ [Gateway receives]
    ├─ Is it in _SERVICE_MAP? 
    │  └─ Yes: "auth" → auth-service at :8000
    ├─ Read access_token cookie (if exists) → No, it's login
    ├─ Forward to auth-service/auth/login
    ├─ Auth service responds with tokens
    ├─ Gateway passes response back
    └─ Browser receives it + stores cookies
```

**Code:** `services/gateway/app/routers/proxy.py`
```python
async def proxy(service: str, downstream_path: str, request: Request):
    target = _SERVICE_MAP.get(service)  # Find auth-service URL
    
    # Forward the request to auth-service
    response = await _client.request(
        request.method,
        f"{target[0]}{target[1]}/{downstream_path}",  
        # ↑ "http://auth-service:8000/auth/login"
        ...
    )
    return response
```

---

### Step 3: Auth Service Processes Login
**File:** `services/auth-service/app/routers/auth.py` → `login()` function

```
POST /auth/login { email, password }
    ↓ [Auth Service]
    ├─ Query Postgres: SELECT * FROM users WHERE email = ?
    ├─ Password Hash Validation:
    │  └─ bcrypt.verify(submitted_password, stored_hash)
    │     └─ If NO match → 401 Unauthorized
    ├─ User Found & Password Valid ✅
    │  └─ Call _issue_tokens(db, user, response)
    └─ Return tokens + cookies
```

**Code:** `services/auth-service/app/routers/auth.py`
```python
@router.post("/login", response_model=UserOut)
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)):
    # 1. Find user in Postgres
    user = db.query(User).filter(User.email == payload.email).first()
    
    # 2. Validate password (never compare raw strings)
    if not verify_password(payload.password, user.hashed_password):
        raise HTTPException(401, "Invalid email or password")
    
    # 3. Issue tokens
    _issue_tokens(db, user, response)  # ← See next section
    
    return user
```

---

### Step 4: Auth Service Issues Tokens
**File:** `services/auth-service/app/routers/auth.py` → `_issue_tokens()` & `_set_auth_cookies()`

```
_issue_tokens(db, user, response):
    ├─ ACCESS TOKEN (JWT, 15 min):
    │  ├─ Payload: { "sub": user_id, "role": role, "exp": now+15min }
    │  ├─ Signed with: SECRET_KEY (server-side only)
    │  └─ Validation: only server can verify signature
    │
    ├─ REFRESH TOKEN (random string, 7 days):
    │  ├─ Generated: random 64 bytes
    │  ├─ Stored in Postgres: RefreshToken(token_hash, user_id, expires_at)
    │  └─ Also stored in Redis: REFRESH_TOKEN:raw_token → expires_at
    │
    └─ _set_auth_cookies():
       ├─ Set access_token cookie: httpOnly, Secure, SameSite=Lax, max-age=900s
       ├─ Set refresh_token cookie: httpOnly, Secure, SameSite=Lax, max-age=604800s
       └─ Browser stores both (JavaScript cannot read them — XSS safe!)
```

**Code:** `services/auth-service/app/routers/auth.py`
```python
def _issue_tokens(db: Session, user: User, response: Response) -> None:
    # 1. Create JWT access token
    access_token = create_access_token(user.id, user.role)
    # File: services/auth-service/app/core/security.py
    # Contains: {"sub": user_id, "role": role, "exp": ...}
    
    # 2. Generate refresh token
    raw_refresh = generate_refresh_token()  # 64 random bytes
    
    # 3. Store refresh token hash in Postgres
    db.add(RefreshToken(
        user_id=user.id,
        token_hash=hash_refresh_token(raw_refresh),  # bcrypt
        expires_at=refresh_token_expiry()  # 7 days
    ))
    db.commit()
    
    # 4. Set cookies on response
    _set_auth_cookies(response, access_token, raw_refresh)
```

---

### Step 5: Browser Stores Cookies & User Sees Dashboard
```
Response Headers:
    Set-Cookie: access_token=eyJ0...; HttpOnly; Secure; SameSite=Lax; Max-Age=900
    Set-Cookie: refresh_token=rnd...; HttpOnly; Secure; SameSite=Lax; Max-Age=604800

Browser:
    ✅ Stores both cookies automatically
    ❌ JavaScript CANNOT read them (httpOnly)
    ✅ Automatically sends them on every request
    
User sees:
    ✅ Redirect to /dashboard (or /profile/setup if first time)
```

---

## Subsequent Request: Dashboard Loads Application List

### Frontend Makes Request
**File:** `frontend/src/app/applications/page.tsx`
```javascript
const response = await fetch('/api/applications', {
    credentials: 'include'  // ← Automatically sends access_token cookie
});
```

### Gateway: Verify Token
**File:** `services/gateway/app/routers/proxy.py` → `proxy()` (middleware section)

```
Request: GET /api/applications
    ├─ Cookie Header: access_token=eyJ0...
    ├─ Gateway reads JWT
    ├─ Verify signature with SECRET_KEY:
    │  ├─ Is signature valid? YES ✅
    │  ├─ Is expiry > now? YES ✅
    │  ├─ Extract user_id from "sub" claim
    │  │
    └─ Add x-user-id header: x-user-id: user-123
       └─ Forward to auth-service/applications
```

**Code:** `services/gateway/app/middleware/auth.py` (conceptual)
```python
# Gateway verifies JWT
from jose import jwt

access_token = request.cookies.get("access_token")
claims = jwt.decode(access_token, SECRET_KEY, algorithms=["HS256"])
# ↑ Will raise if signature is invalid or expired

user_id = claims["sub"]
# Add trusted header
request.headers["x-user-id"] = user_id
```

### Auth Service: List Applications
**File:** `services/auth-service/app/routers/applications.py` → `list_applications()`

```
GET /applications
    ├─ Read x-user-id header (from Gateway) ← TRUST it, don't re-verify JWT
    ├─ Query Postgres: 
    │  SELECT * FROM applications 
    │  WHERE user_id = header['x-user-id']
    │  ORDER BY updated_at DESC
    │
    └─ Return applications as JSON
```

**Code:** `services/auth-service/app/routers/applications.py`
```python
@router.get("", response_model=list[ApplicationOut])
def list_applications(
    claims: dict = Depends(get_current_claims),  # ← Reads x-user-id
    db: Session = Depends(get_db),
):
    user_id = claims["sub"]
    
    query = db.query(Application).filter(Application.user_id == user_id)
    return query.order_by(Application.updated_at.desc()).all()
```

### Browser Receives Data
```json
[
  {
    "id": "app-1",
    "company": "Google",
    "role": "Software Engineer",
    "status": "interview_invite",
    "applied_at": "2025-01-15T10:00:00Z"
  },
  ...
]
```

Frontend renders the table.

---

## When Access Token Expires (15 min)

### Frontend Detects 401
```javascript
const response = await fetch('/api/applications');

if (response.status === 401) {
    // Token expired!
    // Call refresh endpoint
}
```

### Frontend Calls Refresh
**File:** `frontend/src/lib/api.ts` (or similar)
```javascript
const refreshResponse = await fetch('/api/auth/refresh', {
    method: 'POST',
    credentials: 'include'  // ← Sends refresh_token cookie
});
```

**Flows to Gateway → Auth Service:**

### Auth Service: Refresh Token
**File:** `services/auth-service/app/routers/auth.py` → `refresh()`

```
POST /auth/refresh
    ├─ Read refresh_token from cookie
    ├─ Query Postgres:
    │  SELECT * FROM refresh_tokens 
    │  WHERE token_hash = bcrypt.hash(raw_refresh)
    │
    ├─ Validate:
    │  ├─ Found? YES ✅
    │  ├─ Expired? NO ✅
    │  ├─ Revoked? NO ✅
    │
    ├─ ROTATION (security feature):
    │  ├─ Mark old refresh token as revoked=True
    │  ├─ Generate NEW refresh token
    │  └─ Store NEW one in Postgres + Redis
    │
    └─ Issue new access token + rotated refresh token
```

**Code:** `services/auth-service/app/routers/auth.py`
```python
@router.post("/refresh", response_model=UserOut)
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    raw_refresh = request.cookies.get(REFRESH_COOKIE)
    
    token_hash = hash_refresh_token(raw_refresh)
    stored = db.query(RefreshToken).filter(
        RefreshToken.token_hash == token_hash
    ).first()
    
    # Validate
    if not stored or stored.revoked or stored.expires_at < datetime.now(timezone.utc):
        raise HTTPException(401, "Refresh token invalid or expired")
    
    # ROTATE: mark old token as revoked
    stored.revoked = True
    db.add(stored)
    db.commit()
    
    # Issue new tokens
    _issue_tokens(db, user, response)
    return user
```

---

## Token Theft Detection

```
NORMAL FLOW:
    Client has refresh token X
    ├─ Time 1: Call /refresh with X
    │  └─ Response: revoke X, issue X'
    │
    └─ Time 2: Call /refresh with X'
       └─ Response: revoke X', issue X''

THEFT DETECTED:
    Attacker stole refresh token X
    ├─ Time 1: Attacker calls /refresh with X
    │  └─ System: revoke X, issue X'
    │  └─ Response sent to attacker
    │
    ├─ Time 2: Real user calls /refresh with X
    │  └─ System: lookup X, FIND: already revoked ❌
    │  └─ Response: 401 Unauthorized
    │  └─ ALERT: possibly compromised, force logout all sessions
```

---

## Summary: Interview Explanation

### 3-Sentence Version
*"Login creates a short JWT (15 min) in a cookie so it's XSS-safe, plus a long refresh token (7 days) stored in Postgres. Every request goes through the Gateway, which verifies the JWT signature and adds a trusted user ID header before forwarding to the right service. When the JWT expires, the frontend calls refresh, which rotates the refresh token (so we can detect theft) and issues a new JWT."*

### Detailed Interview Script

**Q: Walk me through what happens when a user logs in.**

A: *"First, the frontend POSTs email and password to /api/auth/login. The Gateway receives it, doesn't see an access token yet, and just forwards it to auth-service at /auth/login.*

*Auth-service queries Postgres for the user by email, then uses bcrypt to verify the password against the stored hash — we never compare raw strings. If it matches, we generate two tokens:*

*First, an access token — that's a JWT signed with our secret, contains the user ID and role, and expires in 15 minutes.*

*Second, a refresh token — that's a random 64-byte string. We hash it with bcrypt and store the hash in Postgres with a 7-day expiry, plus we store the raw token in Redis for fast lookups. Both tokens get set as httpOnly cookies so JavaScript can never read them even if there's an XSS attack.*

*The browser automatically stores both cookies and redirects to the dashboard.*

*From then on, every request includes the access token cookie. The Gateway reads it, verifies the JWT signature with our secret key — if the signature is invalid or the token is expired, it fails immediately with 401. If it's valid, the Gateway extracts the user ID from the JWT, strips any x-user-id header the client tried to send (so they can't impersonate), adds a new x-user-id header with the verified value, and forwards the request to auth-service.*

*Auth-service receives the x-user-id header and trusts it — it never re-verifies the JWT, because the Gateway already did that. It queries the database filtered by that user ID, and returns the data.*

*When the access token expires after 15 minutes, the frontend gets a 401, calls /auth/refresh with the refresh token cookie, and the same auth-service rotates the refresh token — marks the old one as revoked and issues a new one — so if an attacker stole the token, using it twice is detected. Then we issue a new access token and the user keeps working."*

---

## File Structure for Interview Preparation

### Backend Services (What to Show)
```
services/
├── gateway/
│   └── app/routers/proxy.py                    ← Show: token verification + forwarding
├── auth-service/
│   └── app/routers/
│       ├── auth.py                             ← Show: login + token generation
│       ├── applications.py                     ← Show: application tracking
│       ├── resume.py                           ← Show: versioning strategy
│       └── profile.py                          ← Show: basic CRUD
├── jobs-service/
│   └── app/routers/
│       ├── jobs.py                             ← Show: search + caching
│       └── analytics.py                        ← Show: funnel + SQL
├── agent-service/
│   └── app/routers/agents.py                   ← Show: agent routing
├── worker-service/
│   ├── app/celery_app.py                       ← Show: task queue
│   └── app/tasks/
│       ├── scraping.py                         ← Show: async job boards
│       └── email_sync.py                       ← Show: async Gmail
└── notification-service/
    └── app/routers/notifications.py            ← Show: decoupled design
```

### Frontend (What to Show)
```
frontend/src/
├── app/
│   ├── login/page.tsx                          ← Show: form + fetch with credentials
│   ├── applications/page.tsx                   ← Show: data fetching + error handling
│   ├── profile/page.tsx                        ← Show: form submission
│   ├── resume/page.tsx                         ← Show: file upload + versioning
│   └── dashboard/page.tsx                      ← Show: component composition
└── lib/
    └── api.ts                                   ← Show: API client with retry logic
```

### Database
```
Database schema:
├── User (id, email, hashed_password, role)
├── RefreshToken (id, user_id, token_hash, revoked, expires_at)
├── Application (id, user_id, company, role, status, updated_at)
├── ResumeVersion (id, user_id, is_active, content_latex, content_text)
└── UserProfile (user_id, resume_text, resume_latex)

Indexes:
├── users(email) UNIQUE                          ← For login
├── refresh_tokens(user_id, revoked)             ← For session tracking
├── applications(user_id, updated_at DESC)       ← For listing
└── resume_versions(user_id, is_active)          ← For quick load
```

---

## Interview Talking Points (What They Want to Hear)

### Security
- "We never compare raw passwords; we use bcrypt which is slow by design"
- "JWTs are signed so we can verify them without querying the database every request"
- "Refresh tokens are stored hashed in Postgres so they can be revoked server-side"
- "Cookies are httpOnly so XSS can't steal tokens"
- "The Gateway strips and re-adds the user-id header so clients can't impersonate"
- "Token rotation on refresh detects theft"

### Scalability
- "The Gateway is stateless — you can run 10 of them"
- "Auth-service only reads its own Postgres and Redis — scales independently"
- "Jobs-service caches analytics queries in Redis, not replicated"
- "Worker-service pulls from Redis queue, doesn't need to know about individual users"

### Failure Modes
- "If auth-service is down, login is down but the Gateway still serves cached tokens"
- "If Redis is down, caching breaks but queries still work (slower)"
- "If the worker is down, Gmail sync doesn't happen but the API stays up"
- "If Postgres goes down, everything goes down" (which is why you'd use a managed RDS in prod)

---

## Code to Copy-Paste for Demo

### Show Login Implementation
```bash
# Terminal: show the login code
cat services/auth-service/app/routers/auth.py | grep -A 30 "def login"
```

### Show Token Verification
```bash
# Terminal: show gateway forwarding
cat services/gateway/app/routers/proxy.py | grep -A 20 "async def proxy"
```

### Show Application Listing
```bash
# Terminal: show auth check
cat services/auth-service/app/routers/applications.py | grep -A 15 "def list_applications"
```

### Show Caching
```bash
# Terminal: show cache decorator
cat services/jobs-service/app/routers/jobs.py | grep -A 30 "def cached"
```

---

## Timing for Interview

- **"Tell me about your auth flow"** — 5 min (use 3-sentence version)
- **"How do refresh tokens work?"** — 3 min (mention rotation)
- **"Why two tokens instead of one?"** — 2 min (JWT for speed, refresh for revocation)
- **"Show me the code"** — 10 min (live demo: show login, token verify, application listing)
- **"What about scaling?"** — 3 min (stateless Gateway, separate services)
- **"What's a failure you found?"** — 2 min (mention: Redis down breaks cache but not query)

**Total:** ~25 min = one interview segment
