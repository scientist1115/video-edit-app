import { connection } from "next/server";
import { loadLibrary } from "@/lib/server/storage";
import { guard, json } from "@/lib/server/http";

export async function GET() {
  await connection();
  return guard(async () => json({ tracks: (await loadLibrary()).sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.createdAt - a.createdAt) }));
}
