# Release verification — 15 December 2026

Production: https://careerlens-workspace-hv.vercel.app
Source: https://github.com/HarishVijayV/PersonalPilot

- 78 Python tests and four subtests passed; frontend lint, typecheck, seven session tests and production build passed. GitHub Actions also runs on the pushed source.
- Live synthetic tests passed: SQL model preference, collection membership, empty collection isolation, local BGE indexing/retrieval, Standard cited answer, protected reviewed answer/remapping and account isolation. Disposable cloud accounts were removed after testing.
- The real Modal Qwen proposal failed source alignment on the tested task. The application blocked it. A reviewed correction then passed alignment and the shared protected runner returned a cited answer. This is evidence for the guard/review workflow, not a claim of perfect masking accuracy.
- Real image upload extracted the synthetic 45-day policy using bundled PP-OCRv4 English; retrieval scored 0.7686 and produced a cited answer. No raw image vision call was used.
- A normal user's Integrations page displayed 19 live Fireworks catalogue models. A separate read-only developer probe initialized GitHub hosted MCP, discovered tool schemas and retrieved the repository README as an embedded MCP resource.
- Google/Contacts/Calendar/Gmail-send and per-user GitHub OAuth setup/consent remain necessary. External write tests used mocked providers: no real email, document edit, calendar event, repository rename or PR was created by release tests.
- GitHub-to-Vercel automatic deployments still require repository access for the existing installation. Production was deployed through the CLI; both Vercel projects have commit/PR comments disabled.
- Vercel's first backend build exceeded the 500 MB bundle cap. Build-only pruning removes unused dependency tests and default OCR weights while preserving the explicit English OCR/embedding assets. Subsequent deployments passed the same hosting limit without changing plans.
- Original Electron source/repository and the retained migration backup were preserved.

See [setup steps](CONNECTOR_SETUP.md), [demo/code map](DEMO_AND_WIRING.md) and [50 interview questions](INTERVIEW_50.md).
