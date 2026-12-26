import "server-only";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Someone's verdict on a step beside its manual page. `key`: the step as it was then (stepKey), so a later change shows. */
export interface Review {
  ok: boolean;
  note?: string;
  key: string;
  at: string;
  /** what was on screen: how far the view was turned from the step's own (radians), and the moment in its motion (s) */
  view?: { az: number; el: number; t: number };
}
export type Reviews = Record<string, Review>; // by step, from 1

// our own words only (never the manual's), so these are kept in git
const file = (slug: string) => path.join(/* turbopackIgnore: true */ process.cwd(), "scripts/qa/reviews", `${slug}.json`);

/** `slug`: a guide's, or "slug@B" for one of its manual's layouts; already checked to be a plain name. */
export function readReviews(slug: string): Reviews {
  try {
    return JSON.parse(readFileSync(/* turbopackIgnore: true */ file(slug), "utf8")) as Reviews;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
}

export function saveReview(slug: string, step: number, review: Review): Reviews {
  const all = { ...readReviews(slug), [step]: review };
  mkdirSync(path.dirname(file(slug)), { recursive: true });
  writeFileSync(/* turbopackIgnore: true */ file(slug), JSON.stringify(all, null, 2) + "\n");
  return all;
}
