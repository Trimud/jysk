// Every JYSK row must turn into a guide that draws: npm run jysk:check (exits 1 on any failure), then npm run qa:overlaps checks their models
import { JYSK_ROWS } from "@/data/jysk-rows";
import { decodeRows } from "@/lib/jysk";
import { baseSlug, catalogSpec } from "@/lib/catalog";
import { buildPlan } from "@/lib/plan";
import { withRecipe } from "@/lib/recipes";
import { NODES } from "@/lib/categories";
import { readFileSync } from "node:fs";
import { MANUAL_PAGES } from "@/data/manual-pages";

let bad = 0;
for (const r of decodeRows(JYSK_ROWS)) {
  const slug = r.slug ?? baseSlug(r.name, r.variant);
  try {
    const spec = withRecipe(catalogSpec(slug));
    if (!spec) throw new Error("not in the catalog");
    const plan = buildPlan(spec);
    if (!plan.steps.length) throw new Error("no steps");
    console.log(`ok   ${slug}: ${plan.steps.length} steps, ${plan.spec.archetype}`);
  } catch (e) {
    bad++;
    console.log(`FAIL ${slug}: ${(e as Error).message}`);
  }
}
// every saved manual page list (qa:manual) still has a page for each step: a step added or removed since shifts them
for (const [key, pages] of Object.entries(MANUAL_PAGES)) {
  const spec = withRecipe(catalogSpec(key));
  const n = spec && buildPlan(spec).steps.length;
  if (n === pages.length) continue;
  bad++;
  console.log(`FAIL manual pages ${key}: ${pages.length} saved for ${n ?? "no"} steps (rerun npm run qa:manual -- --only ${key})`);
}
// every category sits at JYSK's own address for it: one JYSK product page lives under it
const range = readFileSync(new URL("range.txt", import.meta.url), "utf8");
for (const n of NODES) {
  if (range.includes("jysk.co.uk" + n.href + "/")) continue;
  bad++;
  console.log(`FAIL category ${n.label}: jysk.co.uk${n.href} is not a JYSK address (add its slug to SLUG in src/lib/categories.ts)`);
}
if (bad) process.exit(1);
