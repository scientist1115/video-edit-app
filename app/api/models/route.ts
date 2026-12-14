import { connection } from "next/server";
import { listModels, candidates, getSettings, saveSettings, ROLE_LABELS, usageSnapshot, hasApiKey, lastAIError, type Role } from "@/lib/server/openrouter";
import { guard, json } from "@/lib/server/http";

export async function GET(req: Request) {
  await connection();
  return guard(async () => {
    const refresh = new URL(req.url).searchParams.get("refresh") === "1";
    const { models, error, fetchedAt } = await listModels(refresh);
    const settings = await getSettings();
    const roles = await Promise.all((Object.keys(ROLE_LABELS) as Role[]).map(async (r) => ({ role: r, label: ROLE_LABELS[r], pinned: settings.roles[r] ?? [], candidates: (await candidates(r)).slice(0, 8).map((m) => m.id) })));
    const free = models.filter((m) => m.free);
    return json({ hasKey: hasApiKey(), error, lastError: recentAIError(), fetchedAt, settings, roles, usage: usageSnapshot(), models: (settings.allowPaid ? models : free).map((m) => ({ id: m.id, name: m.name, context: m.context, input: m.input, free: m.free, structured: m.structured })) });
  });
}

export async function PUT(req: Request) {
  return guard(async () => {
    const body = (await req.json()) as { roles?: Record<string, string[]>; allowPaid?: boolean };
    const s = await getSettings();
    if (body.roles) s.roles = body.roles;
    if (body.allowPaid !== undefined) s.allowPaid = body.allowPaid;
    await saveSettings(s);
    return json({ settings: s });
  });
}

function recentAIError() {
  const e = lastAIError();
  return e && Date.now() - e.at < 6 * 3600_000 ? e : null;
}
