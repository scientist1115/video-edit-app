import { registerHandler, bootQueue } from "./queue";
import { analyzeMediaJob } from "./analyze";
import { renderJob } from "./render";
import { musicAnalyzeJob } from "./music";

const g = globalThis as unknown as { __acsBooted?: boolean };

/** Registers job handlers once per server process and resumes queued jobs. */
export function ensureBooted() {
  registerHandler("analyze", analyzeMediaJob);
  registerHandler("render", renderJob);
  registerHandler("music-analyze", musicAnalyzeJob);
  if (!g.__acsBooted) {
    g.__acsBooted = true;
    void bootQueue();
  }
}
