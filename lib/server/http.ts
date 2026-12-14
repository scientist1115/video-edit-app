import { ensureBooted } from "./boot";

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
export function fail(message: string, status = 400) {
  return json({ error: message }, status);
}
export function boot() {
  ensureBooted();
}
export async function guard<T>(fn: () => Promise<T>): Promise<T | Response> {
  try {
    boot();
    return await fn();
  } catch (e) {
    const m = (e as Error).message || String(e);
    console.error("[api]", e);
    return fail(m, /not found/.test(m) ? 404 : /invalid id/.test(m) ? 400 : 500);
  }
}
