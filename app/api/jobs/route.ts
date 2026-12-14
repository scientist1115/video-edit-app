import type { NextRequest } from "next/server";
import { listJobs } from "@/lib/server/queue";
import { guard, json } from "@/lib/server/http";

export async function GET(req: NextRequest) {
  const pid = req.nextUrl.searchParams.get("projectId");
  const active = req.nextUrl.searchParams.get("active") === "1";
  return guard(async () => {
    const jobs = await listJobs((j) => (!pid || j.projectId === pid) && (!active || !["done", "failed", "canceled"].includes(j.status)));
    return json({ jobs: jobs.slice(0, 100).map((j) => ({ ...j, log: j.log.slice(-20) })) });
  });
}
