const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  shell,
} = require("electron");
const { randomBytes, createHash } = require("node:crypto");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  SITE,
  isAppUrl,
  isExternalUrl,
  callbackTicket,
  sessionCookies,
} = require("./policy.cjs");

const offline = pathToFileURL(path.join(__dirname, "offline.html")).href;
let window, pending, exchangeFlight, startFlight;
const site =
  !app.isPackaged &&
  /^http:\/\/localhost:\d+$/.test(process.env.PERSONALPILOT_URL || "")
    ? process.env.PERSONALPILOT_URL
    : SITE;

function trustedSender(event) {
  return (
    window &&
    event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame &&
    (isAppUrl(event.senderFrame.url, site) || event.senderFrame.url === offline)
  );
}
async function api(endpoint, body) {
  return fetch(site + "/api/auth/desktop/" + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: site },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  });
}
async function startSignIn() {
  if (startFlight) return startFlight;
  startFlight = (async () => {
    if (!pending || pending.expires <= Date.now()) {
      const verifier = randomBytes(32).toString("base64url");
      const response = await api("start", {
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      });
      if (!response.ok)
        throw new Error("Browser sign-in could not start. Retry shortly.");
      const result = await response.json();
      if (
        !/^[A-Za-z0-9_-]{43}$/.test(result.ticket) ||
        !isAppUrl(result.approval_url, site) ||
        new URL(result.approval_url).pathname !== "/desktop/connect"
      )
        throw new Error("Unexpected sign-in destination");
      pending = {
        ticket: result.ticket,
        verifier,
        url: result.approval_url,
        expires: Date.parse(result.expires_at),
      };
    }
    await shell.openExternal(pending.url);
  })().finally(() => {
    startFlight = undefined;
  });
  return startFlight;
}
async function finishSignIn() {
  if (exchangeFlight) return exchangeFlight;
  if (!pending || pending.expires <= Date.now()) {
    pending = undefined;
    return false;
  }
  exchangeFlight = (async () => {
    const response = await api("exchange", {
      ticket: pending.ticket,
      verifier: pending.verifier,
    });
    if (response.status === 202) return false;
    if (!response.ok) {
      pending = undefined;
      throw new Error(
        "Browser sign-in expired or was already used. Start again.",
      );
    }
    const cookies = sessionCookies(response.headers.getSetCookie(), site);
    for (const cookie of cookies)
      await window.webContents.session.cookies.set(cookie);
    await window.webContents.session.cookies.flushStore();
    pending = undefined;
    await window.loadURL(site + "/dashboard");
    window.show();
    window.focus();
    return true;
  })().finally(() => {
    exchangeFlight = undefined;
  });
  return exchangeFlight;
}
function warn(error) {
  if (window && !window.isDestroyed())
    void dialog.showMessageBox(window, {
      type: "info",
      title: "PersonalPilot",
      message: error.message || "The request could not finish. Please retry.",
    });
}
async function openApp() {
  try {
    await window.loadURL(site);
  } catch {
    await window.loadFile(path.join(__dirname, "offline.html"));
  }
}
function receiveCallback(value) {
  const ticket = callbackTicket(value);
  if (ticket && pending && ticket === pending.ticket)
    void finishSignIn().catch(warn);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", (_event, argv) => {
    if (window) {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    }
    for (const value of argv)
      if (value.startsWith("personalpilot:")) receiveCallback(value);
  });
  app.on("open-url", (event, url) => {
    event.preventDefault();
    receiveCallback(url);
  });
  app.whenReady().then(() => {
    if (app.isPackaged) app.setAsDefaultProtocolClient("personalpilot");
    window = new BrowserWindow({
      width: 1380,
      height: 900,
      minWidth: 880,
      minHeight: 620,
      title: "PersonalPilot",
      icon: path.join(__dirname, "icon.ico"),
      show: false,
      backgroundColor: "#faf9f7",
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        partition: "persist:personalpilot",
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });
    window.once("ready-to-show", () => window.show());
    window.webContents.session.setPermissionRequestHandler(
      (_contents, _permission, callback) => callback(false),
    );
    window.webContents.session.setPermissionCheckHandler(() => false);
    window.webContents.on("will-attach-webview", (event) =>
      event.preventDefault(),
    );
    window.webContents.on("will-navigate", (event, url) => {
      if (isAppUrl(url, site) || url === offline) return;
      event.preventDefault();
      if (isExternalUrl(url)) void shell.openExternal(url);
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (
        isAppUrl(url, site) ||
        url.startsWith("blob:" + new URL(site).origin + "/")
      )
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            autoHideMenuBar: true,
            webPreferences: {
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
              webSecurity: true,
              partition: "persist:personalpilot",
            },
          },
        };
      if (isExternalUrl(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    window.webContents.on("did-create-window", (child) => {
      child.webContents.on("will-navigate", (event, url) => {
        if (
          !isAppUrl(url, site) &&
          !url.startsWith("blob:" + new URL(site).origin + "/")
        ) {
          event.preventDefault();
          if (isExternalUrl(url)) void shell.openExternal(url);
        }
      });
    });
    window.on("focus", () => {
      if (pending) void finishSignIn().catch(warn);
    });
    for (const [name, handler] of [
      ["sign-in", startSignIn],
      ["finish-sign-in", finishSignIn],
      ["retry", openApp],
    ])
      ipcMain.handle("personalpilot:" + name, (event) => {
        if (!trustedSender(event)) throw new Error("Untrusted desktop request");
        return handler();
      });
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "PersonalPilot",
          submenu: [
            { label: "Home", click: () => void openApp() },
            { role: "reload" },
            { role: "togglefullscreen" },
            { type: "separator" },
            { role: "quit" },
          ],
        },
        {
          label: "Account",
          submenu: [
            {
              label: "Sign in using browser",
              click: () => void startSignIn().catch(warn),
            },
            {
              label: "Finish browser sign-in",
              click: () =>
                void finishSignIn()
                  .then((ok) => {
                    if (!ok)
                      warn(
                        new Error(
                          "Approve the request in your browser first, or start a new sign-in.",
                        ),
                      );
                  })
                  .catch(warn),
            },
          ],
        },
        { role: "editMenu" },
        {
          label: "Help",
          submenu: [
            {
              label: "Open website",
              click: () => void shell.openExternal(SITE),
            },
            {
              label: "About",
              click: () =>
                void dialog.showMessageBox(window, {
                  title: "PersonalPilot",
                  message: "PersonalPilot Desktop " + app.getVersion(),
                  detail:
                    "Uses the same hosted workspace, account and data. Internet connection required.",
                }),
            },
          ],
        },
      ]),
    );
    void openApp();
  });
  app.on("window-all-closed", () => app.quit());
}
