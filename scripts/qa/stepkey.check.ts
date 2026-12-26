// stepKey self-check: node --no-warnings --import ./scripts/voice/register.mjs scripts/qa/stepkey.check.ts
// A review of a step holds until what that step shows changes: not when another step, or only numbering, does.
import assert from "node:assert";
import { catalogSpec } from "@/lib/catalog";
import { withRecipe } from "@/lib/recipes";
import { buildPlan } from "@/lib/plan";
import { stepKey } from "@/lib/plan/stepkey";

const spec = withRecipe(catalogSpec("coat-rack-egtved-9-hooks-bamboo"))!;
const keys = (edit?: (s: NonNullable<typeof spec.custom>) => void) => {
  const s = structuredClone(spec);
  edit?.(s.custom!);
  const plan = buildPlan(s);
  return plan.steps.map((_, i) => stepKey(plan, i));
};
const was = keys();
const changed = (now: string[]) => now.flatMap((k, i) => (k === was[i] ? [] : [i + 1]));
assert.deepStrictEqual(changed(keys()), []);
assert.deepStrictEqual(changed(keys((c) => (c.steps[3].from = { R3: [0, 200, 0] }))), [4], "a rail's way in is its own step's");
assert.deepStrictEqual(changed(keys((c) => (c.steps[4].page = 3))), [], "a page number shows nothing");
assert.deepStrictEqual(changed(keys((c) => (c.steps[6].fix = c.steps[6].fix!.slice(1)))), [6, 7, 8, 9, 10], "a hook left out takes its hole with it, on view from step 6 on");
assert.deepStrictEqual(changed(keys((c) => (c.parts.find((p) => p.id === "R3")!.holes = []))), [4, 5, 6, 7, 8, 9, 10], "a part's holes are on view from its step on");
console.log("stepKey ok");
