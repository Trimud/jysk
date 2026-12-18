import type { PartItem, PartType, Plan, Vec3 } from "../types";
import { add, rotate, sub, toLocal } from "./math";

/**
 * The grooves (and rebates) the factory cuts for hardboard: wherever a thin fibre panel (a back, a drawer bottom) runs
 * into a board, that board gets the cut's outline on its surface, as the manuals draw it: a groove's two lips along the
 * face and its U notch in the end edges; a rebate at the board's edge shows one line on each face. The cut is as deep
 * as the panel is drawn going in. A panel only butting against a board's face (ALSTED's back 9 against the divider)
 * or lying face on against its edge (nailed on) gets none.
 * ponytail: parts turned by quarter turns only, and boards that are plain boxes (not compound parts); a pair with either part
 * outside that gets no groove, and is listed in `skipped` (read off the boxes round them, so it may list a pair that
 * doesn't quite meet) for grooves.check.ts to show.
 */

/** mm: hardboard and MDF backs and bottoms, which sit in grooves (qa:overlaps lets their edges into other parts) */
export const THIN = 8;
/** mm: the deepest groove a thin panel runs into (and how far qa:overlaps lets it in) */
export const GROOVE = 12;

type Box = { lo: Vec3; hi: Vec3; square: boolean };

/** a part's box in the finished piece; `square` when it's turned by quarter turns, so the box is the part */
function boxOf(it: PartItem, t: PartType): Box {
  const half: Vec3 = [0, 0, 0];
  let square = true;
  for (let k = 0; k < 3; k++) {
    const e: Vec3 = [0, 0, 0];
    e[k] = 1;
    const v = rotate(e, it.final.rot);
    if (v.some((c) => Math.abs(c) > 1e-3 && Math.abs(Math.abs(c) - 1) > 1e-3)) square = false;
    for (let j = 0; j < 3; j++) half[j] += (Math.abs(v[j]) * t.size[k]) / 2;
  }
  return { lo: sub(it.final.pos, half), hi: add(it.final.pos, half), square };
}

/**
 * The cut lines on each board a thin panel runs into, in the board's own frame, keyed by its item key. Pairs left
 * without a groove because a part is turned some other way or is compound go into `skipped` as "panel in board".
 */
export function grooves(plan: Plan, skipped?: string[]): Map<string, { a: Vec3; b: Vec3 }[]> {
  const types = new Map(plan.parts.map((t) => [t.id, t]));
  const isThin = (t: PartType) => (t.material === "fiber" || t.material === "board") && Math.min(...t.size) <= THIN;
  const isBoard = (t: PartType) => (t.material === "board" || t.material === "wood") && Math.min(...t.size) > THIN;
  const parts = plan.items.flatMap((it) => {
    const t = it.kind === "part" ? types.get(it.ref)! : undefined;
    if (!t || !(isThin(t) || isBoard(t))) return [];
    const box = boxOf(it as PartItem, t);
    // a notched panel still runs in on its full box; a board's cut needs its box to be the board
    return [{ it: it as PartItem, t, box, plain: box.square && (isThin(t) || (!t.pieces && t.shape === "box")) }];
  });
  const thin = parts.filter((p) => isThin(p.t));
  const boards = parts.filter((p) => isBoard(p.t));
  const out = new Map<string, { a: Vec3; b: Vec3 }[]>();
  for (const a of thin) {
    const A = a.box;
    const ext = A.hi.map((v, j) => v - A.lo[j]);
    const th = ext.indexOf(Math.min(...ext)); // across its thickness
    for (const b of boards) {
      const B = b.box;
      const lo = A.lo.map((v, j) => Math.max(v, B.lo[j])) as Vec3;
      const hi = A.hi.map((v, j) => Math.min(v, B.hi[j])) as Vec3;
      if (hi.some((v, j) => v - lo[j] < 0.01)) continue;
      // edge on: its whole thickness inside the board's span
      if (hi[th] - lo[th] < 0.9 * ext[th]) continue;
      const along = [0, 1, 2].filter((j) => j !== th);
      const k = along.reduce((m, j) => (hi[j] - lo[j] < hi[m] - lo[m] ? j : m), along[0]); // how far it goes in
      const pen = hi[k] - lo[k];
      // under a mm is a drawing's slack, not a cut; deeper than a groove it lies along the board, not into it
      if (pen < 1 || pen > GROOVE) continue;
      if (!a.plain || !b.plain) {
        skipped?.push(`${a.t.name} in ${b.t.name}`);
        continue;
      }
      // the cut's box edges that lie on one face of the board: the ones on two faces are its own edges
      const half = b.t.size.map((v) => v / 2);
      const corner = Array.from({ length: 8 }, (_, m): Vec3 => toLocal([m & 1 ? hi[0] : lo[0], m & 2 ? hi[1] : lo[1], m & 4 ? hi[2] : lo[2]], b.it.final.pos, b.it.final.rot));
      const lines = out.get(b.it.key) ?? [];
      for (let m = 0; m < 8; m++)
        for (const bit of [1, 2, 4]) {
          if (m & bit) continue;
          const p = corner[m], q = corner[m | bit];
          const faces = [0, 1, 2].filter((j) => Math.abs(p[j] - q[j]) < 0.01 && Math.abs(Math.abs(p[j]) - half[j]) < 0.05);
          if (faces.length !== 1) continue;
          // a hair proud of that face, as a hole's ring is
          const f = faces[0], s = Math.sign(p[f]) * 0.35;
          const lift = (v: Vec3): Vec3 => v.map((c, j) => (j === f ? c + s : c)) as Vec3;
          lines.push({ a: lift(p), b: lift(q) });
        }
      if (lines.length) out.set(b.it.key, lines);
    }
  }
  return out;
}
