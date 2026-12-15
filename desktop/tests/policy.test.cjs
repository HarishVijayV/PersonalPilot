const test = require("node:test");
const assert = require("node:assert/strict");
const {
  SITE,
  isAppUrl,
  isExternalUrl,
  callbackTicket,
  sessionCookies,
} = require("../policy.cjs");
test("remote content and external protocols stay within approved boundaries", () => {
  assert.equal(isAppUrl(SITE + "/dashboard"), true);
  for (const url of [
    "https://personalpilot-hv.vercel.app.example.org/",
    "https://personalpilot-hv.vercel.app@other.example/",
    "http://personalpilot-hv.vercel.app/",
  ])
    assert.equal(isAppUrl(url), false);
  assert.equal(
    isExternalUrl("https://github.com/HarishVijayV/PersonalPilot"),
    true,
  );
  for (const url of [
    "file:///C:/Windows/",
    "javascript:alert(1)",
    "powershell:run",
    "personalpilot://auth",
  ])
    assert.equal(isExternalUrl(url), false);
});
test("callback accepts only an auth ticket and never embedded session tokens", () => {
  const ticket = "A".repeat(43);
  assert.equal(callbackTicket("personalpilot://auth?ticket=" + ticket), ticket);
  for (const url of [
    "personalpilot://other?ticket=" + ticket,
    "https://auth?ticket=" + ticket,
    "personalpilot://auth/other?ticket=" + ticket,
    "personalpilot://auth?ticket=short",
  ])
    assert.equal(callbackTicket(url), null);
});
test("only complete secure HttpOnly session cookies are installed", () => {
  const cookies = [
    "access_token=test.jwt.token; Path=/; Max-Age=900; HttpOnly; Secure; SameSite=lax",
    "refresh_token=test-refresh; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=lax",
  ];
  const parsed = sessionCookies(cookies);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].httpOnly, true);
  assert.equal(parsed[1].sameSite, "lax");
  assert.throws(() => sessionCookies([cookies[0]]));
  assert.throws(() =>
    sessionCookies(cookies.map((v) => v.replace("; Secure", ""))),
  );
  assert.throws(() =>
    sessionCookies(cookies.map((v) => v + "; Domain=other.example")),
  );
  assert.throws(() => sessionCookies([...cookies, cookies[0]]));
});
