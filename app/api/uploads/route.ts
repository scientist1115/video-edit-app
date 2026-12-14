import { initUpload } from "@/lib/server/uploads";
import { guard, json } from "@/lib/server/http";

export async function POST(req: Request) {
  return guard(async () => json({ session: await initUpload(await req.json()) }));
}
