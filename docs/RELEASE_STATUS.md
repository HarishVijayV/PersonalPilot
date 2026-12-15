# Release verification — 15 December 2026

Production: https://personalpilot-hv.vercel.app
Source: https://github.com/HarishVijayV/PersonalPilot

- 88 Python tests and four subtests passed; frontend lint, typecheck, seven session tests and production build passed. GitHub Actions also runs on the pushed source.
- Live synthetic tests passed: SQL model preference, collection membership, empty collection isolation, local BGE indexing/retrieval, Standard cited answer, protected reviewed answer/remapping and account isolation. Disposable cloud accounts were removed after testing.
- Latest branded-site test: the real Modal Qwen proposal passed alignment without correction; the protected runner used both `search_documents` and `validate_contact`. The test verified that an email alias became its approved real value only inside Python, while the LLM tool result kept the alias. An earlier wording failed alignment and worked after reviewed correction. These cases demonstrate the guard/review workflow, not perfect masking accuracy.
- Real image upload extracted the synthetic 45-day policy using bundled PP-OCRv4 English; retrieval scored 0.7686 and produced a cited answer. No raw image vision call was used.
- A normal user's Integrations page displayed 19 live Fireworks catalogue models. A separate read-only developer probe initialized GitHub hosted MCP, discovered tool schemas and retrieved the repository README as an embedded MCP resource.
- Google/Contacts/Calendar/Gmail-send and per-user GitHub OAuth setup/consent remain necessary. External write tests used mocked providers: no real email, document edit, calendar event, repository rename or PR was created by release tests.
- GitHub-to-Vercel automatic deployments still require repository access for the existing installation. Production was deployed through the CLI; both Vercel projects have commit/PR comments disabled.
- Vercel's first backend build exceeded the 500 MB bundle cap. Build-only pruning removes unused dependency tests and default OCR weights while preserving the explicit English OCR/embedding assets. Subsequent deployments passed the same hosting limit without changing plans.
- Original Electron source/repository and the retained migration backup were preserved.

See [setup steps](CONNECTOR_SETUP.md), [demo/code map](DEMO_AND_WIRING.md) and [50 interview questions](INTERVIEW_50.md).

The PersonalPilot domain is attached to the Vercel project, public and configured to follow future production deployments. Both branded and legacy API health checks passed; Google authorization URLs used the matching initiating-domain callback. Google Cloud still needs the new origin/callback registration before real Google consent on the new hostname. Service logos were visually verified in the deployed Integrations page.

## Workspace and security refinement

- Assistant has a collapsible open/delete/new-chat history panel, filtered by privacy mode/task. Standard access lasts a rolling 30 days. Resume reads are reserved for Resume; Lab hides unreviewed memory/fresh external reads.
- Documents is collection-first. Earlier unfiled files are kept. Integrations supports focused detail views and permission-specific links; model selection uses a live dropdown without a search form.
- Privacy review moved into the conversation, with real pending indicators, masked-output inspection and a responsive replay without a fixed wide canvas.
- Resume fits the viewport with internal scrolling and focused task instructions. Feedback icons and model labels are shared across workspaces.
- Tested model fallback is bounded to three configurations and remembers a successful personal fallback. No arbitrary untested catalogue model is selected.
- JWT verification now requires issuer/audience/time/type/subject; login attempts use SQL counters and refresh rotation uses a conditional update. Browser security headers were added. See SECURITY.md for limitations.
- Local visual checks verified collection creation, Drive detail linking, /collection in Lab and the Resume viewport (720 px page in a 720 px viewport). Production checks are recorded separately below after deployment.

Production refinement verification: both Vercel deployments are READY and the branded `/api/health` is public. GitHub Actions for runtime source `5cd6cd6` passed. `scripts/check_redesign.py` passed with real BGE retrieval, Fireworks reasoning and Modal Qwen, including approved email restoration inside `validate_contact` and remasked tool output. A second disposable browser account verified live Qwen progress → coverage review → masked reasoning → restored contact response, ordinary-only chat history, new/reopen/close history, 19 catalogue options and response security headers. Replay content width matched its 813 px container, with no horizontal overflow. Both disposable cloud accounts were removed; no external write was executed. Sanitized evidence: `deployment/redesign-check.json` and `deployment/ui-polish-check.json`.
