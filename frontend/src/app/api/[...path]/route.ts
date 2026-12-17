import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

// A same-origin streaming proxy keeps HttpOnly cookies on the website and gives
// cold CPU model calls the same time budget as the Python backend.
async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const backend = (
    process.env.API_BACKEND_URL || "http://127.0.0.1:8000"
  ).replace(/\/$/, "");
  const suffix = path.length === 1 && path[0] === "mcp" ? "/" : "";
  const url =
    backend +
    "/api/" +
    path.map(encodeURIComponent).join("/") +
    suffix +
    request.nextUrl.search;
  const headers = new Headers();
  headers.set("x-workspace-origin", request.nextUrl.origin);
  for (const key of [
    "authorization",
    "cookie",
    "content-type",
    "origin",
    "accept",
    "sec-fetch-site",
    "mcp-protocol-version",
    "mcp-session-id",
    "last-event-id",
  ]) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  try {
    const body = ["GET", "HEAD"].includes(request.method)
      ? undefined
      : await request.arrayBuffer();
    const upstream = await fetch(url, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(285000),
    });
    const responseHeaders = new Headers();
    for (const key of [
      "content-type",
      "content-disposition",
      "location",
      "mcp-session-id",
      "www-authenticate",
      "x-resume-renderer",
      "x-resume-warning",
    ]) {
      const value = upstream.headers.get(key);
      if (value) responseHeaders.set(key, value);
    }
    for (const cookie of upstream.headers.getSetCookie())
      responseHeaders.append("set-cookie", cookie);
    responseHeaders.set("cache-control", "no-store");
    responseHeaders.set("x-content-type-options", "nosniff");
    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return Response.json(
      {
        detail:
          "The backend is temporarily unavailable. Retry, or start the complete local app with start-personalpilot.bat.",
      },
      { status: 503 },
    );
  }
}

export {
  proxy as GET,
  proxy as HEAD,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
  proxy as OPTIONS,
};
