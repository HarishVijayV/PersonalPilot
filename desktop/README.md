# PersonalPilot desktop preview

A Windows x64 Electron client of [the hosted workspace](https://personalpilot-hv.vercel.app). It shares the web account, SQL data, tools and backend; it does not include Qwen weights or run another API. Internet is required. This is separate from the preserved `electron-careerlens` application/repository.

[Download the installer](https://github.com/HarishVijayV/PersonalPilot/releases/download/desktop-v1.0.0/PersonalPilot-Setup.exe) · [Release and checksum](https://github.com/HarishVijayV/PersonalPilot/releases/tag/desktop-v1.0.0)

The approximately 100 MB installer is unsigned. Packaging and security-boundary tests passed. Automatic approval review blocked launching Electron with “blocked by policy”; native installation, window behavior and end-to-end desktop login remain unverified. Use the web application for the verified experience. There is no automatic native updater in this preview; hosted UI changes arrive normally.

## Sign-in

Email/password sign-in uses the normal secure cookie flow. For Google, choose Continue with Google, approve in the system browser, then Open PersonalPilot. The Account menu also has Sign in using browser and Finish browser sign-in. Google consent stays in the system browser, rather than an embedded Google login.

1. Electron creates a random verifier and sends its SHA-256 challenge to `/api/auth/desktop/start`.
2. FastAPI stores a five-minute `DesktopLogin` request and returns an opaque ticket/browser URL.
3. The user signs into the website and explicitly approves that account at `/desktop/connect`.
4. A `personalpilot://auth?ticket=...` callback returns control. The URL contains no access/refresh token or password.
5. Electron exchanges ticket plus original verifier once; FastAPI issues an independent HttpOnly session. An unapproved request returns HTTP 202. Wrong proof, expiry and reuse are rejected.

The renderer is sandboxed, context-isolated and has no Node integration. Minimal IPC validates the sending main frame/origin. External navigation is limited to HTTPS/mailto, permissions are denied, and session cookies require expected names, origin and Secure/HttpOnly/SameSite attributes. Cookies persist in Electron's application profile, not in localStorage. Logout revokes that session's refresh token.

## Build

Use Node 22+ on Windows:

```powershell
npm ci
npm test
npm run dist
```

Output: `desktop/dist/PersonalPilot-Setup.exe`. `npm start` is the development entry point. Keep generated installers and `node_modules` out of Git; publish installers as GitHub Release assets. The app ID and cookie partition differ from the old CareerLens client.
