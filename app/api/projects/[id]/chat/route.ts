import type { NextRequest } from "next/server";
import { handleChat, type ChatEvent, type ChatInput } from "@/lib/server/orchestrator";
import { boot } from "@/lib/server/http";

// Server-sent events. The orchestration keeps running even if the browser
// disconnects; every result is persisted to the project, so reopening the
// conversation restores it.
export async function POST(req: NextRequest, ctx: RouteContext<"/api/projects/[id]/chat">) {
  boot();
  const { id } = await ctx.params;
  const input = (await req.json().catch(() => ({}))) as ChatInput;
  const enc = new TextEncoder();
  let closed = false;
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) { controller = c; },
    cancel() { closed = true; },
  });
  const emit = (e: ChatEvent) => {
    if (closed) return;
    try { controller.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`)); } catch { closed = true; }
  };
  const ping = setInterval(() => { if (!closed) try { controller.enqueue(enc.encode(": ping\n\n")); } catch { closed = true; } }, 15000);
  void handleChat(id, input, emit)
    .catch((e) => emit({ type: "error", error: (e as Error).message }))
    .finally(() => {
      clearInterval(ping);
      emit({ type: "done" });
      if (!closed) try { controller.close(); } catch { /* already closed */ }
    });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
}
