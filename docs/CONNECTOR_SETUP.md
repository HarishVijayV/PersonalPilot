# Remaining provider setup

These are account permissions, not additional infrastructure. Keep secrets out of chat and Git. Source wiring can be deployed before these grants are completed; cards should show Setup needed or Not connected until then.

## Google

Use the existing OAuth Web application and callback:
`https://personalpilot-hv.vercel.app/api/drive/callback`

1. Enable Google Drive API, Google Docs API, Google Sheets API, Gmail API, People API, Google Calendar API and Google Picker API in that project's API library.
2. Add `https://personalpilot-hv.vercel.app` to authorized JavaScript origins and `https://personalpilot-hv.vercel.app/api/drive/callback` to authorized redirect URIs. Keep the old `https://careerlens-workspace-hv.vercel.app` origin and its `/api/drive/callback` entry while the legacy link is supported. Add the new website to the Picker key’s allowed HTTP referrers too. Keep existing localhost entries for development.
3. Configure the consent screen and add intended users while the app is in Testing. Public sensitive/restricted scopes can require Google verification. Testing-mode refresh tokens for these scopes commonly expire after seven days; this is not a permanent unattended deployment guarantee.
4. In PersonalPilot → Integrations, grant only the services needed. Google identity login alone does not grant them.

| Card / feature | Delegated scope |
|---|---|
| Drive, Docs, Sheets and Picker | `https://www.googleapis.com/auth/drive.file` |
| Inbox suggestions | `https://www.googleapis.com/auth/gmail.readonly` |
| Reviewed email sending | `https://www.googleapis.com/auth/gmail.send` |
| Real contact lookup | `https://www.googleapis.com/auth/contacts.readonly` |
| Dedicated app-created Calendar | `https://www.googleapis.com/auth/calendar.app.created` |

Existing file access is limited to files selected/created for the app. Select a spreadsheet from its card before asking the assistant to read/edit it. Docs/Sheets editing does not grant access to all Drive files. Picker needs the configured browser key/project number, restricted to the website and relevant Google APIs.

Test real operations with a disposable Doc, spreadsheet range, event and an email to your own address. Review each exact proposal first. Do not send to other people merely to test integration wiring.

## GitHub account tools

1. Create an OAuth App under the owner account's developer settings. Homepage is the production website; callback is `https://personalpilot-hv.vercel.app/api/github/callback`.
2. Save Client ID and Client secret in PersonalPilot → Integrations → Advanced → GitHub OAuth application. The secret stays encrypted server-side. Environment variables `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` are also supported.
3. Each user connects their GitHub account, then enables up to 20 repositories. The OAuth `repo` grant can include private repositories; the assistant additionally enforces the user's enabled list.
4. Use a disposable repository to verify read/search, a reviewed README change, new branch and draft PR. GitHub hosted MCP is `https://api.githubcopilot.com/mcp/`; its currently available tools are checked at runtime. Provider availability is not guaranteed forever.
5. Private repository search remains bounded. Editing credentials and `.github` workflows is excluded from the file-edit proposal tool. No arbitrary generated code runs in production FastAPI.

## GitHub → Vercel automatic deployment

This is a different integration from the app's GitHub card. Grant the existing Vercel GitHub installation access to **PersonalPilot**, then link that repository to both existing Vercel projects:

- Frontend root: `frontend`; backend root: `backend`; production branch: `main`.
- Frontend `API_BACKEND_URL`: backend Vercel URL.
- Backend `FRONTEND_URL`: frontend Vercel URL, used for CORS and OAuth redirects.
- Keep existing Supabase/Modal secrets and encryption key stable.
- Vercel project settings disable GitHub commit/PR comments for both services while retaining build/check status.

The previously identified installation configuration is https://github.com/settings/installations/60368970. If that installation no longer exists, install Vercel for the repository from Vercel's Git settings. CLI deployments remain a fallback while Git linking is pending.

## Hosting limits

No paid plan is required by this code. Google/GitHub quotas, Vercel function/bundle limits, Supabase project inactivity/storage limits, Modal credits and LLM credits still apply. Hosting remaining free for three years is not guaranteed. Keep the Docker/local launcher, database export and private model backup usable so the app can move providers.

The backend allows only the explicitly configured primary/legacy frontends. Google login and service grants retain the initiating website in encrypted state, so legacy callbacks keep using the legacy registered URL. Add the new Google entries before testing Google login on the branded URL.
