# Security: controls and limits

Updated: 15 December 2026. These are application controls using existing hosting, PostgreSQL and Python libraries. They do not require Redis, a paid identity provider or extra servers. They are not a security certification.

## Trust boundaries

- The browser is untrusted. Server-side identity, ownership and permissions decide access; hiding a button is not authorization.
- Our Python backend, database, masking processor and authorized tool execution are trusted. The reasoning provider receives originals in Standard mode and reviewed aliases in Privacy Lab.
- Qwen on Modal receives original text to mask. This moves the trusted processing boundary to that hosted service; it is not equivalent to keeping all raw data on a laptop.
- A connected provider receives the real values necessary to perform an explicitly approved operation, such as the actual recipient when sending mail. “Hidden from the reasoning model” does not mean hidden from that provider.

## Implemented protections

| Area | Control | Code |
|---|---|---|
| Passwords | SHA-256 prehash then salted bcrypt; stored hash cannot be decrypted | `core/security.py` |
| Our access JWT | HS256 signature; pinned configured algorithm; required subject/type/issued-at/expiry/issuer/audience; 15-minute default | `create_access_token()`, `decode_access_token()` |
| Verified identity | Token verification followed by active-user lookup; role comes from current SQL user record, not a UI header | `deps.get_current_claims()` |
| Session cookies | HttpOnly, SameSite=Lax, Secure in production; tokens not put in localStorage | `routers/auth.py` |
| Refresh token | High-entropy opaque token; only SHA-256 hash stored; 7-day default; atomic single-use rotation and revocation on logout | `routers/auth.refresh()`, `RefreshToken` |
| Login throttling | SQL-backed maximum 10 attempts per normalized email per fixed 15-minute window; email hashed in counter keys | `core/usage.reserve_login()` |
| Model cost controls | Persistent per-user budgets for asking, previews, tests and OCR; document/chunk/upload limits | `core/usage.py`, relevant routers |
| Browser request boundary | Explicit frontend allowlist, cross-site write rejection, same-origin proxy and production HTTPS | `main.py`, `core/origins.py`, Next API proxy |
| Browser response headers | Anti-framing, no MIME sniffing, same-origin referrers, no camera/microphone/location; CSP blocks framing/objects/foreign base URLs | `frontend/next.config.ts` |
| Google identity | Verify RS256 against Google's public JWKS; expected audience/issuer/nonce/expiry and verified email | `routers/google_login.verify_identity()` |
| Service OAuth | Random single-use expiring state, PKCE for Google, exact registered callback and scope checks; per-user grants | `routers/drive.py`, `connectors.py` |
| Recoverable secrets | Fernet authenticated encryption for provider tokens, keys, maps and action payloads; independent production encryption secret | `core/crypto.py` |
| SQL access | Parameterized ORM queries, verified user filters, collection/document ownership checks and TLS database connection | `db.py`, routers/services |
| Private reasoning | Exact source-alignment validation, narrow self-introduction review guard, explicit coverage review, encrypted 20-minute run maps, unknown-alias rejection and remasked tool outputs | `services/privacy.py`, `routers/lab.py`, `assistant.py` |
| Tool authority | Allowlisted names, JSON schemas, user-specific grants, bounded iterations/calls; retrieved content treated as untrusted data | `services/tools.py`, `connector_tools.py` |
| Writes | Immutable encrypted proposals; user/account/expiry/revision checks and atomic approval claim; no writes just because an LLM requested one | `services/connectors.py` |
| GitHub | Enabled-repository allowlist, bounded reads, source SHA checks, new branch + draft PR; protected path restrictions | `services/connectors.py` |
| MCP | Revocable bearer tokens stored only as hashes; our server exposes just two read tools | `mcp_server.py` |
| Rendering/logging | ReactMarkdown without raw-HTML execution; minimized tool traces and generic exception references; secrets kept out of source | UI and `main.py` |

The response CSP is a useful baseline, not a full nonce-based script policy. The SQL login limit is basic abuse protection, not a DDoS defence. It can temporarily throttle a repeatedly targeted email. Provider/platform limits still matter.

## Public/private signing keys: what is actually used?

Our own JWT currently uses a **shared server-only HS256 signing secret**. The same FastAPI service issues and verifies it. The browser never receives that secret. A long random secret, fixed algorithm, signature verification and required claims are suitable for this small architecture.

Google identity tokens already use **asymmetric RS256**: Google holds the private signing key and we verify with its public JWKS. These are separate token systems.

If independent services later verify our JWTs, migrate to an asymmetric signing key and publish a JWKS: only the issuer keeps the private key; verifiers get the public key. That is a scaling/security design option, not a paid hosting requirement and not something claimed as implemented here. A JWT signature gives integrity/authenticity, not secrecy; do not put private data or credentials in its payload.

## Data handling and retention

- Maps, credential tokens, Standard chat payloads and action proposals are encrypted at the application layer. Uploaded original document/chunk text is stored as usable SQL text; this application does not claim field-level encryption for every document column or end-to-end encryption against the database operator.
- Database access stays server-side. Schema setup enables RLS on app tables, without per-user RLS policies. Ordinary public data-API roles cannot read these tables by default; the privileged backend SQL connection can bypass RLS and must enforce ownership in Python.
- Protected maps/conversations and write proposals have 20-minute access limits. Document mappings remain with their documents. Standard conversations have a rolling 30-day access lifetime and bounded exchanges. Expiry is checked when used; physical cleanup is request-driven, not a guaranteed scheduled erasure job.
- Lab displays private map/argument details to their authenticated owner for demonstration. They stay in account/mode-scoped browser memory, survive in-app navigation, and clear on logout/account change or reload. Stale async completions are rejected after an account epoch changes. Do not paste real private details into public screenshots. This is a UI cache, not an authorization check or durable background queue.
- Traces/feedback are separate records; deleting a conversation is not a full account/data-erasure operation. Masked/minimized traces can still contain private text the detector missed. Do not describe them as guaranteed anonymous.
- Feedback is reviewed evidence for future evaluation, not automatic training. Never train on real private conversations without consent and curation.

## Desktop boundary

Electron loads only the trusted hosted app in a sandboxed, context-isolated renderer with Node integration disabled. Minimal preload IPC checks its sending main frame/origin; external links allow HTTPS/mailto, webviews and device permissions are denied. Persistent cookies live in Electron's application profile, not browser localStorage.

System-browser sign-in uses a random verifier/SHA-256 challenge, five-minute SQL ticket, explicit authenticated account approval and a conditional single-use exchange. The deep link has an opaque ticket, not a JWT/refresh token. The original verifier remains in Electron main-process memory. Exchange installs only expected origin-scoped Secure/HttpOnly/SameSite cookies. Wrong proof, replay, expiry and account rebinding have automated coverage.

The preview installer is unsigned. No native auto-updater is configured. Automatic approval review blocked launching Electron (“blocked by policy”); do not claim its native login/window or installer execution was verified. This does not change the browser application's tested flows.

## Action-specific safeguards

Emails are individual sends to at most five explicit recipients; a timeout marks uncertain delivery and stops automatic duplicate retries. Docs use revision checks; Calendar uses ETags; Sheets compare previewed cells but do not guarantee an atomic edit against other users. GitHub creates a branch/draft PR for file edits. Provider failures and partial completion remain visible for review.

MCP is transport, not an authorization boundary by itself. Connecting GitHub does not bypass the repository allowlist. OAuth grants permit the tool to act on behalf of the user; each write still needs exact proposal approval. No generated Python, shell or arbitrary SQL runs in the backend.

## Owner operations and remaining work

1. Keep JWT and encryption secrets separate, long, random and server-only. Back up the encryption key securely: changing it without re-encrypting data makes old encrypted records unreadable. Rotate shared credentials deliberately and retest model connections.
2. Keep Google/GitHub grants narrow and remove unused grants/MCP keys. Finish the registered production redirect URIs, enabled APIs and provider verification/consent requirements.
3. Keep private model weights and training/evaluation records separate. A private Hugging Face repository controls access; it does not prove weights cannot memorize training data.
4. The laptop fallback needs an authenticated HTTPS tunnel/bridge. Never expose an unauthenticated llama.cpp server to the public internet. The laptop must remain on during fallback use.
5. This release does not include MFA for password accounts, verified-email/password-reset workflows, a full WAF, strict script nonces, automatic secret rotation, comprehensive scheduled retention or independent penetration testing. Prefer Google login with the account's own MFA for personal demonstrations.
6. Free tiers may sleep, throttle, pause databases or change policies. Maintain local startup and portable database/model backups. Neither low cost nor encryption guarantees availability.

Tests cover JWT required claims/signatures, cookie flags, replayed refresh rejection, login budgets, account isolation, reviewed maps/expiry, permissions and duplicate approvals. External writes are provider-mocked in tests; real user consent and a controlled end-to-end check are still needed. Use synthetic examples in interviews.
