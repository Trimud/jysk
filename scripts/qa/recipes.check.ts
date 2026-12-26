// withRecipe and buildPlan on the fixture recipe (src/data/recipes/__fixture.json): node --no-warnings --import ./scripts/voice/register.mjs scripts/qa/recipes.check.ts
import assert from "node:assert/strict";
import { withRecipe } from "@/lib/recipes";
import { buildPlan } from "@/lib/plan";
import type { PartItem, ProductSpec } from "@/lib/types";
import { catalogSpec, PRODUCTS } from "@/lib/catalog";

const base: ProductSpec = { name: "FIXTURE", variant: "Test shelf", category: "Shelving unit", archetype: "shelf", size: { w: 40, h: 42, d: 30 }, minutes: 20, people: 1, difficulty: 1, source: "catalog", slug: "__fixture" };

const none = { ...base, slug: "__no-recipe" };
assert.equal(withRecipe(none), none, "a slug with no recipe comes back unchanged");

const spec = withRecipe(base);
assert.ok(spec.custom, "withRecipe sets custom");
assert.equal(spec.custom.parts.length, 2);
assert.equal(spec.minutes, 7, "the recipe's spec overrides the listing's");
assert.equal(spec.archetype, "shelf", "the catalog's archetype stays");
assert.deepEqual(spec.recipe, {}, "a recipe giving no size leaves the cover on its drawn or catalog size (recipe.sized unset)");
const plan = buildPlan(spec);
assert.equal(plan.steps.length, 1, `1 step, got ${plan.steps.map((s) => s.title).join(" / ")}`);
assert.equal(plan.approximate, "unchecked", "an unverified recipe is approximate, unchecked");
assert.equal(buildPlan(withRecipe(none)).approximate, "typical", "a guide with no recipe or family is approximate, typical");

const verified = { ...spec, recipe: { verified: { at: "2026-11-15", model: "claude-opus-5-5" as const, parity: true as const, visual: 0.9 } } };
assert.equal(buildPlan(verified).approximate, undefined, "a verified recipe is not approximate");
// withRecipe skips a slug that isn't plain: every catalog slug must be one, or its recipe would never load
const odd = PRODUCTS.filter((p) => !/^[\w-]+$/.test(p.slug)).map((p) => p.slug);
assert.deepEqual(odd, [], "every catalog slug can name a recipe file");
// EGTVED (manual p10): the bottom rail's nine slat slots along its top edge, and its two countersunk wall screw holes
const rack = buildPlan(withRecipe(catalogSpec("coat-rack-egtved-9-hooks-bamboo"))!);
const rail = rack.items.find((i): i is PartItem => i.kind === "part" && rack.parts.find((t) => t.id === i.ref)?.label === "4")!;
assert.equal(rail.grooves?.length, 9 * 4, "nine slots, four lines each");
assert.ok(rail.grooves!.every((g) => Math.abs(g.a[1] - 35.35) < 0.01 && Math.abs(g.b[1] - 35.35) < 0.01), "the slots are on the rail's top edge");
assert.equal(rail.holes.filter((h) => h.n[2] === 1 && h.r === 5.5).length, 2, "two wall screw holes in the front face");
// EGTVED p11, p12: the middle and top rails come in along the uprights, not through them; p14: the rack hangs on the two
// wall screws, so it starts that step off the wall and the whole of it comes onto them once they are in. Before it, the rack lies on the
// floor: an offset there would float it
for (const label of ["2", "3"]) {
  const it = rack.items.find((i): i is PartItem => i.kind === "part" && rack.parts.find((t) => t.id === i.ref)?.label === label)!;
  assert.ok(it.states[0].from![1] > 0 && !it.states[0].from![0], `rail ${label} comes in from the top end`);
}
// p9, p11, p12: the hook holes are drawn in the rails from the step each comes in, before their hooks (16 lines an oval)
for (const [label, holes] of [["2", 5], ["3", 4]] as const) {
  const it = rack.items.find((i): i is PartItem => i.kind === "part" && rack.parts.find((t) => t.id === i.ref)?.label === label)!;
  assert.equal(it.grooves!.filter((g) => Math.abs(g.a[2] - 10.35) < 0.01 && Math.abs(g.b[2] - 10.35) < 0.01).length, holes * 16, `rail ${label} shows its hook holes`);
}
const lastScrew = Math.max(...rack.items.flatMap((i) => (i.kind === "hw" && i.step === 7 ? [i.delay] : [])));
for (const i of rack.items) {
  if (i.kind !== "part") continue;
  const hung = i.states.at(-1)!;
  assert.ok(hung.step === 7 && hung.delay > lastScrew, `${i.key} is hung after the wall screws`);
  assert.ok(i.states.every((x) => x.pos[2] - i.final.pos[2] === (x.step === 7 && x !== hung ? 160 : 0)), `${i.key} is off the wall only while the screws go in`);
}
console.log("recipes check: ok");
