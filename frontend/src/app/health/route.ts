/**
 * Frontend-only health signal for local or hosted availability checks.
 * Database health is checked separately through FastAPI.
 */
export const dynamic = "force-dynamic"; // never cache or prerender a liveness signal

export async function GET() {
  return Response.json({ status: "ok", service: "frontend" });
}
