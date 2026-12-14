import { connection } from "next/server";
import { ffmpegCapabilities, bins } from "@/lib/server/ffmpeg";
import { hasApiKey } from "@/lib/server/openrouter";
import { STORAGE_ROOT } from "@/lib/server/storage";
import { guard, json } from "@/lib/server/http";

export async function GET() {
  await connection();
  return guard(async () => {
    const caps = ffmpegCapabilities();
    return json({
      ffmpeg: { ...caps, path: bins().ffmpeg },
      ai: { openrouterKey: hasApiKey(), stt: !!process.env.OPENROUTER_STT_MODEL },
      storage: STORAGE_ROOT,
    });
  });
}
