// grooves self-check: node --no-warnings --import ./scripts/voice/register.mjs scripts/qa/grooves.check.ts [--list]
// Every hardboard back or drawer bottom that runs into a board gets that board's groove drawn (plan/grooves.ts).
import assert from "node:assert";
import { PRODUCTS, catalogSpec } from "@/lib/catalog";
import { withRecipe } from "@/lib/recipes";
import { buildPlan } from "@/lib/plan";
import { grooves } from "@/lib/plan/grooves";
import type { PartItem, Plan } from "@/lib/types";

const cut = (plan: Plan, label: string) =>
  plan.items.filter((i): i is PartItem => i.kind === "part" && plan.parts.find((t) => t.id === i.ref)?.label === label).reduce((n, i) => n + (i.grooves?.length ?? 0), 0);

// ALSTED: the backs run in grooves in the sides (2, 4), the top (1), the bottom (5) and the divider's (3) face towards
// the long shelf; back 9 only butts against the divider's other face, which has none (p15)
const alsted = buildPlan(withRecipe(catalogSpec("sideboard-alsted-3-doors-natural-oak-colour"))!);
for (const label of ["1", "2", "3", "4", "5"]) assert(cut(alsted, label) >= 2, `ALSTED part ${label} has no groove`);
const div3 = alsted.items.find((i): i is PartItem => i.kind === "part" && alsted.parts.find((t) => t.id === i.ref)?.label === "3")!;
assert(div3.grooves!.every((g) => g.a[0] > 0 && g.b[0] > 0), "ALSTED's divider has a groove on its shelf-pin face");
for (const label of ["6", "7", "8", "11"]) assert.equal(cut(alsted, label), 0, `ALSTED part ${label} has a groove it shouldn't`);

const list: string[] = [];
const skips: string[] = [];
for (const { slug } of PRODUCTS) {
  const spec = withRecipe(catalogSpec(slug));
  if (!spec) continue;
  const plan = buildPlan(spec);
  const n = plan.items.reduce((s, i) => s + (i.kind === "part" ? (i.grooves?.length ?? 0) : 0), 0);
  if (n) list.push(`${slug}: ${n}`);
  // pairs left ungrooved because a part is turned off the quarter turns or is compound
  const skipped: string[] = [];
  grooves(plan, skipped);
  if (skipped.length) skips.push(`${slug}: ${[...new Set(skipped)].join(", ")}`);
}
if (process.argv.includes("--list")) console.log(list.join("\n"));
console.log(`grooves ok: ${list.length} of ${PRODUCTS.length} guides have grooved backs or drawer bottoms`);
if (skips.length) console.log(`${skips.length} guides have a panel running into a part grooves.ts can't cut (turned or compound), drawn without its groove:\n  ${skips.join("\n  ")}`);
