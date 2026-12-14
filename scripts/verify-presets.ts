import { verifyPresets, PRESETS, CATEGORIES } from "../lib/presets";
const problems = verifyPresets();
console.log(`presets: ${PRESETS.length}, categories: ${CATEGORIES.length}`);
for (const c of CATEGORIES) console.log(`  ${c.label}: ${PRESETS.filter((p) => p.category === c.key).length}`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log("OK: every preset has a distinct visual signature");
