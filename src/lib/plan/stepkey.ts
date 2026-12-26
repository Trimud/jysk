import type { Plan } from "../types";

/** What a step shows, as a short key: a review of the step (dev's compare view) holds until this changes. Item keys, step
 *  numbers and manual pages are left out, so a change to another step doesn't undo this one's review. */
export function stepKey(plan: Plan, index: number): string {
  const { n, page, minutes, ...step } = plan.steps[index];
  void [n, page, minutes];
  const items = plan.items.flatMap((i): { ref: string; [k: string]: unknown }[] => {
    const { key, ...rest } = i;
    void key;
    if (rest.kind === "hw") return rest.step === index ? [{ ...rest, parent: plan.items.find((p) => p.key === rest.parent)?.ref, step: 0 }] : [];
    // a part counts in every step from the one it first shows in: its holes are on view in all of them
    const states = rest.states.filter((s) => s.step === index).map((s) => ({ ...s, step: 0 }));
    return rest.states.some((s) => s.step <= index) ? [{ ref: rest.ref, states, holes: rest.holes, grooves: rest.grooves }] : [];
  });
  const refs = new Set(items.map((i) => i.ref));
  const types = [...plan.parts, ...plan.hardware].filter((t) => refs.has(t.id)).map((t) => ({ ...t, qty: 0 })); // qty: the box's total, not this step's
  let h = 2166136261; // FNV-1a
  for (const c of JSON.stringify([step, items, types])) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}
