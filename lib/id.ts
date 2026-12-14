export function uid(prefix = ""): string {
  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(9)))
    .map((b) => b.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 12);
  return prefix ? `${prefix}_${rnd}` : rnd;
}
