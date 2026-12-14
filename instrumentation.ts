export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { ensureBooted } = await import("./lib/server/boot");
    ensureBooted();
  }
}
