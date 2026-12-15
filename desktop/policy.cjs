const SITE = "https://personalpilot-hv.vercel.app";
function isAppUrl(value, site = SITE) {
  try {
    const url = new URL(value);
    return (
      url.origin === new URL(site).origin && !url.username && !url.password
    );
  } catch {
    return false;
  }
}
function isExternalUrl(value) {
  try {
    const url = new URL(value);
    return (
      value.length < 4096 &&
      ["https:", "mailto:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}
function callbackTicket(value) {
  try {
    const url = new URL(value);
    const ticket = url.searchParams.get("ticket");
    return url.protocol === "personalpilot:" &&
      url.hostname === "auth" &&
      ["", "/"].includes(url.pathname) &&
      !url.username &&
      !url.password &&
      /^[A-Za-z0-9_-]{43}$/.test(ticket || "")
      ? ticket
      : null;
  } catch {
    return null;
  }
}
function sessionCookies(headers, site = SITE) {
  const found = new Map();
  const target = new URL(site);
  for (const header of headers) {
    const parts = header.split(";").map((part) => part.trim());
    const equal = parts[0].indexOf("=");
    const name = parts[0].slice(0, equal),
      value = parts[0].slice(equal + 1);
    if (!["access_token", "refresh_token"].includes(name)) continue;
    const attributes = Object.fromEntries(
      parts.slice(1).map((part) => {
        const at = part.indexOf("=");
        return at < 0
          ? [part.toLowerCase(), true]
          : [part.slice(0, at).toLowerCase(), part.slice(at + 1)];
      }),
    );
    const age = Number(attributes["max-age"]);
    if (
      found.has(name) ||
      !/^[A-Za-z0-9_.-]+$/.test(value) ||
      !attributes.httponly ||
      (target.protocol === "https:" && !attributes.secure) ||
      String(attributes.samesite).toLowerCase() !== "lax" ||
      (attributes.domain && attributes.domain !== target.hostname) ||
      (attributes.path && attributes.path !== "/") ||
      !Number.isFinite(age) ||
      age <= 0
    )
      throw new Error("Invalid desktop session response");
    found.set(name, {
      url: site,
      name,
      value,
      path: "/",
      secure: target.protocol === "https:",
      httpOnly: true,
      sameSite: "lax",
      expirationDate: Date.now() / 1000 + Math.min(age, 31 * 86400),
    });
  }
  if (found.size !== 2) throw new Error("Desktop session cookies were missing");
  return [...found.values()];
}
module.exports = {
  SITE,
  isAppUrl,
  isExternalUrl,
  callbackTicket,
  sessionCookies,
};
