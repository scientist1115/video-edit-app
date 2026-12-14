import { connection } from "next/server";
import { listProjects, createProject } from "@/lib/server/storage";
import { guard, json } from "@/lib/server/http";

export async function GET() {
  await connection();
  return guard(async () => json({ projects: await listProjects() }));
}

export async function POST(req: Request) {
  return guard(async () => {
    const body = (await req.json().catch(() => ({}))) as { name?: string };
    const p = await createProject(body.name);
    return json({ project: p }, 201);
  });
}
