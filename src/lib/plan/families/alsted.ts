import type { ProductSpec, Vec3 } from "../../types";
import { type FitOpts, type HwDef, type PlanBuilder } from "../builder";
import { wallFix } from "./_wall";
import type { Family } from "./family";

/*
 * ALSTED sideboard, 3 doors (JYSK 3650322), read from JYSK's 26-page manual.
 * A 1600 x 600 x 400 box on a separate wooden leg frame. Inside, from the left: a compartment with a loose shelf (7) on
 * pins, the tall divider (3), then a long half-height shelf (8) standing on a short divider (6) to the right side. Three
 * inset doors on cup hinges, opened by push latches (no knobs). The box is built upside down on its top (1): the cam
 * bolts, wall brackets and latches go under the top, the sides (2, 4) and the divider with shelf 8 already on it stand
 * on it and lock, the two hardboard backs (9, 10) slide down their grooves, the bottom (5) is screwed on and the backs
 * held by corner blocks. The leg frame (4 legs 13, rails 14 and 12, corner angles) is made apart and bolted on. Stood up
 * and fixed to the wall, the shelf and the doors go in.
 * Panel numbers are the manual's; sizes from its parts page (11). Hole positions are read off that page's vector
 * drawing, which draws each panel to scale: x across (left to right seen from the front), y up from the floor, z to the
 * front. The top's drawing is its underside, the back edge up, so the page's left is our right.
 */

// the manual's fittings by letter (page 9; K, the 4 mm allen key, and S, the 6 mm one, are tools)
const A: HwDef = { kind: "camScrew", len: 38, dia: 6 };
const B: HwDef = { kind: "cam", len: 12, dia: 15 };
const C: HwDef = { kind: "dowel", len: 30, dia: 8 };
const D: HwDef = { kind: "bolt", len: 50, dia: 7, name: "Connector screw", flush: true };
const E: HwDef = { kind: "screw", len: 20, dia: 3.5 };
const F: HwDef = { kind: "bolt", len: 25, dia: 8 };
const G: HwDef = { kind: "screw", len: 14, dia: 4 };
const H: HwDef = { kind: "bolt", len: 15, dia: 6, form: "button" };
const J: HwDef = { kind: "wedge", len: 13, dia: 15, name: "Back panel block" };
const L: HwDef = { kind: "pin", len: 17, dia: 6 };
const M: HwDef = { kind: "screw", len: 12, dia: 4 };
const N: HwDef = { kind: "bracket", len: 110, dia: 25, name: "Wall bracket" };
const P: HwDef = { kind: "hinge", len: 50, dia: 35, name: "Hinge (FK 17)" };
const Q: HwDef = { kind: "hinge", len: 50, dia: 35, name: "Hinge (FK 9)" };
const R: HwDef = { kind: "bolt", len: 50, dia: 6, form: "countersunk" };
const T: HwDef = { kind: "clip", len: 78, dia: 49, name: "Push latch", form: "latch" };
const V: HwDef = { kind: "angle", len: 55, dia: 40, name: "Corner angle" };

// heights: the legs 200, the bottom (15) on them, the sides 567, the top (18): 800 in all
const YB = 200, Y5 = 215, YT = 782;
// across: the sides (18) at the ends, their inside faces at ±782; the divider (3, 15) 515 from the left side, leaving
// the long shelf (8, 1034) between it and the right side; the short divider (6) under the middle of 8
const XS = 791, XI = 782;
const X3 = -259.5, X3L = X3 - 7.5, X3R = X3 + 7.5;
const X6 = (X3R + XI) / 2;
// depth: the top and the bottom 400 (z ±200); the sides 398 and the divider 380 back flush, so the divider stops 18
// short of the front, behind the doors. The backs (4.8) run in grooves 14 mm in from the back edges; the shelves stand
// in front of them, 8 and 6 to the back, ending just behind the doors
const ZB = -200, ZBK = -183.6, ZBF = ZBK + 2.4, ZD = 183; // the back's middle and front face, the doors' back face
const Y8 = Y5 + 276; // the long shelf on the short divider, 283 up the sides' middles (p11)
// the joints, mm in from the back edge (p11): the sides' cam bolts 56 and 344 under the top (their cam locks 28 down
// from the top end) and their connector screws there in the bottom, the dowels 88 and 312
const sideCam = [56, 344].map((d) => ZB + d), sideDowel = [88, 312].map((d) => ZB + d);
// the divider's: cam bolts 123 and 283 in the top (connector screws in the bottom), dowels 92 and 315
const midCam = [123, 283].map((d) => ZB + d), midDowel = [92, 315].map((d) => ZB + d);
// shelf 8 to the divider and the right side: cam bolts 91 and 315 in (its cam locks 28 in from its ends), dowels 122
// and 282; the short divider to shelf 8: cam bolts 85 and 315 in (cam locks 29 down its top end), dowels 100 and 264 in
// from the shelf's back edge
const shelfCam = [91, 315].map((d) => ZB + d), shelfDowel = [122, 282].map((d) => ZB + d);
const sixCam = [85, 315].map((d) => ZB + d), sixDowel = [100, 264].map((d) => ZBF + d);
// shelf 7's pin holes: three heights, 74 and 330 mm in from the back, in the left side and the divider; the pins in the
// middle row
const pinY = [557, 492, 429], pinZ = [74, 330].map((d) => ZB + d), PIN_Y = 492;
// the hinges: plates 123 mm from the sides' ends (two screws 32 apart), 53 from the front edge; the cups 120 from the
// doors' ends and 20 in from the hinged edge, their screws 26 in and 24 either side
const HY = [YT - 123, Y5 + 123];
const plateZ = 145;
// the doors: 517 x 561, 15 thick, inset between the sides, gaps of about 3 all round
const DW = 517, DH = 561, DY = (Y5 + YT) / 2, DZ = ZD + 7.5;
const doorX = [-(XI - 3.25 - DW / 2), 0, XI - 3.25 - DW / 2];
// the push latches under the top: their two screws 25 apart, 55 mm in from the front edge (p11), the plunger on the
// door's back face
const latchX = [-310.5, 209.5, 311.5], LATCH_Z = 139;
// the wall brackets under the top, through the notches in the backs (p11): 524.5 either side of the middle
const BX = [-524.5, 524.5];
// the leg frame: the long rails (14) 1216 along, their outer faces 286 apart, the short rails (12) between them at the
// ends; a leg (Ø38) in each outside corner, the long rails' ends hollowed round it; the corner angles inside the corners
const RX = 608, RZ = 133, RI = 588, RZI = 123, LZ = 143, RY = YB - 20;

function build(b: PlanBuilder, s: ProductSpec): boolean {
  if (!/sideboard/i.test(s.variant) || Math.round(s.size.w) !== 160 || Math.round(s.size.h) !== 80) return false;

  /* ---------- parts, the manual's numbers as labels ---------- */
  const part = (name: string, label: string, size: Vec3, o: { material?: "fiber" } = {}) => b.part(name, size, { label, ...o });
  const top = b.place(part("Top", "1", [1600, 18, 400]), [0, YT + 9, 0]);
  const bottom = b.place(part("Bottom", "5", [1600, 15, 400]), [0, YB + 7.5, 0]);
  const side2 = b.place(part("Left side", "2", [18, 567, 398]), [-XS, (Y5 + YT) / 2, ZB + 199]);
  const side4 = b.place(part("Right side", "4", [18, 567, 398]), [XS, (Y5 + YT) / 2, ZB + 199]);
  const div3 = b.place(part("Divider", "3", [15, 567, 380]), [X3, (Y5 + YT) / 2, ZB + 190]);
  const sh8 = b.place(part("Shelf", "8", [1034, 15, 364]), [(X3R + XI) / 2, Y8 + 7.5, ZBF + 182]);
  const div6 = b.place(part("Divider", "6", [15, 276, 362]), [X6, Y5 + 138, ZBF + 181]);
  const sh7 = b.place(part("Shelf", "7", [512, 15, 364]), [(X3L - XI) / 2, PIN_Y + 3 + 7.5, ZBF + 182]);
  // the backs, each with a notch 20 wide in its top edge for a wall bracket (p11). 9 runs 6 into the left side's groove
  // and butts against the divider's face, which has no groove on that side (p15: only its edge line there); 10 runs
  // into the grooves in the divider's other face and the right side
  const back = (label: string, w: number, nx: number) => {
    const h = 575, notch = Array.from({ length: 9 }, (_, i): [number, number] => [nx + 10 * Math.cos(Math.PI - (i * Math.PI) / 8), -h / 2 + 5 + 10 * Math.sin((i * Math.PI) / 8)]);
    const outline: [number, number][] = [[-w / 2, -h / 2], [nx - 10, -h / 2], ...notch, [nx + 10, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    return b.compound("Back panel", [{ shape: "slab", size: [w, 4.8, h], pos: [0, 0, 0], rot: [Math.PI / 2, 0, 0], outline }], { material: "fiber", label }).type;
  };
  const back9 = b.place(back("9", 521, 3), [X3L - 260.5, (Y5 + YT) / 2, ZBK]);
  const back10 = b.place(back("10", 1042, 259), [X3R - 3.5 + 521, (Y5 + YT) / 2, ZBK]);
  const doorT = part("Door", "11", [DW, DH, 15]);
  const doors = doorX.map((x) => b.place(doorT, [x, DY, DZ]));
  // the leg frame
  const rail14 = b.compound("Long rail", [{ shape: "slab", size: [1216, 40, 20], pos: [0, 0, 0], outline: railOutline() }], { label: "14" }).type;
  const rails = [b.place(rail14, [0, RY, RZ]), b.place(rail14, [0, RY, -RZ], [0, Math.PI, 0])];
  const rail12 = part("Short rail", "12", [20, 40, 246]);
  const ends = [-1, 1].map((g) => b.place(rail12, [g * (RI + 10), RY, 0]));
  const legT = b.part("Leg", [38, 200, 38], { shape: "cyl", label: "13" });
  const corners: [number, number][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const legs = corners.map(([gx, gz]) => b.place(legT, [gx * RX, YB / 2, gz * LZ]));
  const railOf = (gz: number) => rails[gz > 0 ? 0 : 1];
  const endOf = (gx: number) => ends[gx > 0 ? 1 : 0];

  /* ---------- helpers ---------- */
  const step = b.step.bind(b);
  // the uprights under the top and on the bottom: each one's cam bolts (connector screws in the bottom)
  const uprights: [string, number, number[]][] = [[side2, -XS, sideCam], [div3, X3, midCam], [side4, XS, sideCam]];
  const fit = (def: HwDef, on: string | undefined, pts: Vec3[], dir: Vec3, o: Partial<FitOpts> = {}) => {
    b.fits(def, pts.map((at) => ({ on, at, dir, ...o })), 0.06);
    b.then(0.1);
  };
  const put = (keys: string[], from: Vec3) => {
    b.stagger(0.25);
    for (const k of keys) b.add(k, from);
    b.then(0.12);
  };
  const upside = { pose: "-y", turn: Math.PI } as const;

  /* ---------- the panels (pp. 12 to 14) ---------- */
  step({ title: "Tap the dowels into the panels", detail: "Twenty 8 mm dowels (C) into the holes in the ends of the sides (2, 4), the dividers (3, 6) and the long shelf (8): four in each. Into the edges, not the faces.", tools: ["hammer"], scene: "prep", pose: "+y", kind: "dowels", warnings: ["floor"] }, () => {
    // laid flat as p12 draws them, the faces with the cam bolt holes up
    b.stagger(0.12);
    b.stage(side2, [-450, 9, -150], [0, 0, Math.PI / 2], [0, 120, 0]);
    b.stage(div3, [150, 7.5, 0], [0, 0, Math.PI / 2], [0, 120, 0]);
    b.stage(side4, [350, 9, -500], [0, 0, -Math.PI / 2], [0, 120, 0]);
    b.stage(div6, [850, 7.5, -150], [0, 0, Math.PI / 2], [0, 120, 0]);
    b.stage(sh8, [450, 7.5, 420], [Math.PI, 0, 0], [0, 120, 0]);
    b.then(0.15);
    for (const [k, x, zs] of [[side2, -XS, sideDowel], [side4, XS, sideDowel], [div3, X3, midDowel]] as const) {
      fit(C, k, zs.map((z): Vec3 => [x, YT, z]), [0, -1, 0], { mate: top });
      fit(C, k, zs.map((z): Vec3 => [x, Y5, z]), [0, 1, 0], { mate: bottom });
    }
    fit(C, div6, sixDowel.map((z): Vec3 => [X6, Y8, z]), [0, -1, 0], { mate: sh8 });
    fit(C, div6, midDowel.map((z): Vec3 => [X6, Y5, z]), [0, 1, 0], { mate: bottom });
    fit(C, sh8, shelfDowel.map((z): Vec3 => [X3R, Y8 + 7.5, z]), [1, 0, 0], { mate: div3 });
    fit(C, sh8, shelfDowel.map((z): Vec3 => [XI, Y8 + 7.5, z]), [-1, 0, 0], { mate: side4 });
  });
  step({ title: "Screw six cam bolts into 3, 4 and 8", detail: "By hand, straight, until the collar sits on the board: two into the divider (3) and two into the right side (4) at mid height, for the long shelf, and two into the underside of the shelf (8) for the short divider.", tools: ["screwdriver"], scene: "prep2", pose: "+y", kind: "cams" }, () => {
    // in together (staged apart): their dowels from the last step already reach into each other where they will go
    b.stagger(0);
    b.stage(div3, [-500, 7.5, 250], [0, 0, Math.PI / 2], [0, 120, 0]);
    b.stage(side4, [-100, 9, -260], [0, 0, -Math.PI / 2], [0, 120, 0]);
    b.stage(sh8, [500, 7.5, 250], [Math.PI, 0, 0], [0, 120, 0]);
    b.then(0.15);
    fit(A, div3, shelfCam.map((z): Vec3 => [X3R, Y8 + 7.5, z]), [-1, 0, 0], { mate: sh8 });
    fit(A, side4, shelfCam.map((z): Vec3 => [XI, Y8 + 7.5, z]), [1, 0, 0], { mate: sh8 });
    fit(A, sh8, sixCam.map((z): Vec3 => [X6, Y8, z]), [0, 1, 0], { mate: div6 });
  });
  const c8: Vec3 = [(X3R + XI) / 2, Y8, 0];
  step({ title: "Lock the short divider (6) onto the long shelf (8)", detail: "Push it onto the shelf's cam bolts and dowels, then turn its two cam locks (B) clockwise with a flat screwdriver until they bite.", tools: ["flathead"], scene: "shelf", ...upside, kind: "cams" }, () => {
    b.stageAround([sh8], c8, [0, 150, 0]);
    b.then(0.12);
    b.stageAround([div6], c8, [0, -200, 0]);
    b.then(0.15);
    fit(B, div6, sixCam.map((z): Vec3 => [X6 - 7.5, Y8 - 29, z]), [1, 0, 0]);
  });
  const cMid: Vec3 = [(X3 + XS) / 2, (Y5 + YT) / 2, 0];
  step({ title: "Join the long shelf to the divider (3) and the right side (4)", detail: "Push the shelf's ends onto their cam bolts and dowels, the short divider pointing the same way as the sides' cam lock ends, and turn the four cam locks (B) in the shelf.", tools: ["flathead"], scene: "mid", ...upside, kind: "cams" }, () => {
    b.stagger(0);
    b.stageAround([sh8, div6], cMid);
    b.then(0.12);
    b.stagger(0.25);
    b.stageAround([div3], cMid, [-250, 0, 0]);
    b.stageAround([side4], cMid, [250, 0, 0]);
    b.then(0.15);
    fit(B, sh8, shelfCam.flatMap((z): Vec3[] => [[X3R + 28, Y8, z], [XI - 28, Y8, z]]), [0, 1, 0]);
  });
  step({ title: "Prepare the top (1): cam bolts and wall brackets", detail: "Lay the top face down on something soft. Six cam bolts (A) into the underside, two over each side and the divider. Screw the two wall brackets (N) on at the back with two short 12 mm screws (M) each, about 80% of the way in so they can still slide. Not the 14 or 20 mm screws.", tools: ["screwdriver"], scene: "top", pose: "-y", turn: Math.PI, kind: "cams", warnings: ["floor"] }, () => {
    b.stageAround([top], [0, YT, 0], [0, -150, 0]);
    b.then(0.15);
    b.fits(A, uprights.flatMap(([mate, x, zs]) => zs.map((z): FitOpts => ({ on: top, at: [x, YT, z], dir: [0, 1, 0], mate }))), 0.06);
    b.then(0.12);
    b.brackets(N, M, BX.map((x): FitOpts => ({ on: top, at: [x, YT, ZB + 18], dir: [0, 1, 0], travel: 60, wall: true })));
    for (const x of BX) for (const z of [ZB + 24, ZB + 74]) b.hole(top, [x, YT, z], [0, -1, 0], 1.5);
  });
  step({ title: "Screw the three push latches (T) under the top", detail: "Near the front edge, plunger to the front, over the pairs of small holes. Two 14 mm screws (G) each, not the 20 mm ones.", tools: ["screwdriver"], scene: "top", pose: "-y", turn: Math.PI, kind: "screws" }, () => {
    fit(T, top, latchX.map((x): Vec3 => [x, YT, LATCH_Z]), [0, 1, 0], { hole: false });
    for (const x of latchX) for (const dx of [-12.5, 12.5]) b.hole(top, [x + dx, YT, LATCH_Z], [0, -1, 0], 1.5);
    fit(G, top, latchX.flatMap((x) => [-12.5, 12.5].map((dx): Vec3 => [x + dx, YT - 2, LATCH_Z])), [0, 1, 0], { hole: false });
  });

  /* ---------- the box, upside down on its top (pp. 15 to 17) ---------- */
  step({ title: "Stand the sides and the divider on the top and lock them", detail: "Top face down. The left side (2), then the divider (3) with the shelf on it and the right side (4), onto the cam bolts and dowels, grooves to the back, the divider's front edge set back from the front. Turn the six cam locks (B) near the top ends.", tools: ["flathead"], ...upside, kind: "cams", people: 2 }, () => {
    put([top], [0, -150, 0]);
    b.stagger(0);
    for (const k of [div3, side4, sh8, div6]) b.add(k, [0, -300, 0]);
    b.then(0.15);
    put([side2], [-250, -150, 0]);
    fit(B, side2, sideCam.map((z): Vec3 => [-XI, YT - 28, z]), [-1, 0, 0]);
    fit(B, side4, sideCam.map((z): Vec3 => [XI, YT - 28, z]), [1, 0, 0]);
    fit(B, div3, midCam.map((z): Vec3 => [X3L, YT - 28, z]), [1, 0, 0]);
  });
  step({ title: "Slide the two back panels (9, 10) into the grooves", detail: "Notches towards the top, round the wall brackets: the narrow one (9) behind the left compartment, the wide one (10) behind the long shelf.", ...upside, kind: "join" }, () => put([back9, back10], [0, -420, 0]));
  step({ title: "Screw the bottom (5) on", detail: "Onto the dowels, groove over the backs. Eight connector screws (D) through it with the 4 mm allen key, two into each side and divider, heads flush.", tools: ["allen"], ...upside, kind: "bolts" }, () => {
    put([bottom], [0, -250, 0]);
    b.fits(D, [...uprights, [div6, X6, midCam] as const].flatMap(([mate, x, zs]) => zs.map((z): FitOpts => ({ on: bottom, at: [x, YB, z], dir: [0, 1, 0], mate }))), 0.06);
    b.then(0.1);
  });
  step({ title: "Square it up and fix the backs with corner blocks", detail: "Measure both diagonals across the back: push it until they match. Then fourteen blocks (J) on the backs, each against a panel, and a 20 mm screw (E) through each at an angle into that panel. Not the 14 mm screws.", tools: ["tape", "screwdriver"], pose: "-y", kind: "screws", check: "square" }, () => {
    // p17: round each back, on its outside face, the upright face of each block against a side, a divider, the top or
    // the bottom; the screw at 45° through its sloped face. twist: 0 faces +y, π/2 -x, π -y, -π/2 +x
    const z = ZBK - 2.4, h = J.len / 2;
    const blocks: [string, string, Vec3, number][] = [
      ...[350, 650].flatMap((y): [string, string, Vec3, number][] => [
        [back9, side2, [-XI + h, y, z], Math.PI / 2],
        [back9, div3, [X3L - h, y, z], -Math.PI / 2],
        [back10, div3, [X3R + h, y, z], Math.PI / 2],
        [back10, side4, [XI - h, y, z], -Math.PI / 2],
      ]),
      [back9, top, [-680, YT - h, z], 0],
      [back9, bottom, [-524.5, Y5 + h, z], Math.PI],
      ...[100, 350].map((x): [string, string, Vec3, number] => [back10, top, [x, YT - h, z], 0]),
      ...[100, 450].map((x): [string, string, Vec3, number] => [back10, bottom, [x, Y5 + h, z], Math.PI]),
    ];
    b.fits(J, blocks.map(([on, , at, twist]): FitOpts => ({ on, at, dir: [0, 0, 1], twist, hole: false })), 0.04);
    b.then(0.1);
    const face = (t: number): Vec3 => [-Math.sin(t), Math.cos(t), 0];
    b.fits(E, blocks.map(([, panel, at, t]): FitOpts => {
      // fixed where it meets the panel, in the corner by the back, its head inside the block (which draws its own)
      const f = face(t);
      return { on: panel, at: [at[0] + f[0] * h, at[1] + f[1] * h, at[2]], dir: [f[0] * Math.SQRT1_2, f[1] * Math.SQRT1_2, Math.SQRT1_2], hole: false };
    }), 0.04);
    b.then(0.1);
  });

  /* ---------- the leg frame (p18) ---------- */
  const cFrame: Vec3 = [0, YB / 2, 0];
  const angleAt = (gx: number, gz: number): FitOpts => ({ on: railOf(gz), at: [gx * (RI - V.len / 2), RY, gz * RZI], dir: [0, 0, gz], twist: gx * (Math.PI / 2), hole: false });
  step({ title: "Join the rails with the four corner angles", detail: "Lay the two long rails (14) and the two short ones (12) upside down in a rectangle, the long rails' hollowed ends outwards. A corner angle (V) inside each corner, two 15 mm bolts (H) through it into each rail with the 4 mm allen key, about 80% tight.", tools: ["allen"], scene: "legs", pose: "-y", turn: Math.PI, kind: "legs", warnings: ["floor"] }, () => {
    b.stagger(0.2);
    b.stageAround([...rails, ...ends], cFrame, [0, -150, 0]);
    b.then(0.15);
    b.fits(V, corners.map(([gx, gz]) => angleAt(gx, gz)), 0.1);
    b.then(0.1);
    b.fits(H, corners.flatMap(([gx, gz]) => [RY - 10, RY + 10].flatMap((y): FitOpts[] => [
      { on: railOf(gz), at: [gx * (RI - 40), y, gz * (RZI - 2)], dir: [0, 0, gz], hole: false },
      { on: endOf(gx), at: [gx * (RI - 2), y, gz * (RZI - 40)], dir: [gx, 0, 0], hole: false },
    ])), 0.04);
    b.then(0.1);
  });
  step({ title: "Bolt the four legs (13) on", detail: "Each leg in a corner, in the hollow of the long rail. Two M8 bolts (F) through the corner angle into it with the 6 mm allen key, about 80% tight.", tools: ["allen"], scene: "legs", pose: "-y", turn: Math.PI, kind: "legs" }, () => {
    b.stagger(0.2);
    b.stageAround(legs, cFrame, [0, -200, 0]);
    b.then(0.15);
    for (const [i, [gx, gz]] of corners.entries()) {
      const d: Vec3 = [gx * Math.SQRT1_2, 0, gz * Math.SQRT1_2];
      for (const y of [RY - 10, RY + 10]) b.hole(legs[i], [gx * (RX - 19 * Math.SQRT1_2), y, gz * (LZ - 19 * Math.SQRT1_2)], d, 4);
    }
    b.fits(F, corners.flatMap(([gx, gz], i) => [RY - 10, RY + 10].map((y): FitOpts => ({ on: legs[i], at: [gx * (RI - 2), y, gz * (RZI - 2)], dir: [gx * Math.SQRT1_2, 0, gz * Math.SQRT1_2], hole: false }))), 0.08);
    b.then(0.1);
  });
  step({ title: "Bolt the leg frame to the bottom", detail: "Still upside down, set the frame on the bottom (5), centred, over the holes. Eight long bolts (R) down through the rails into the bottom with the 4 mm allen key.", tools: ["allen"], ...upside, kind: "legs", people: 2 }, () => {
    b.stagger(0);
    for (const k of [...rails, ...ends, ...legs]) b.add(k, [0, -300, 0]);
    b.then(0.2);
    const pts: [string, Vec3][] = [
      ...[-1, 1].flatMap((gz) => [-400, 0, 400].map((x): [string, Vec3] => [railOf(gz), [x, RY - 20, gz * RZ]])),
      ...[-1, 1].map((gx): [string, Vec3] => [endOf(gx), [gx * (RI + 10), RY - 20, 0]]),
    ];
    b.fits(R, pts.map(([on, at]): FitOpts => ({ on, at, dir: [0, 1, 0], mate: bottom })), 0.06);
    b.then(0.1);
  });
  step({ title: "Tighten every frame bolt fully", detail: "The corner angles' bolts with the 4 mm key, the legs' with the 6 mm one: now all the way.", tools: ["allen"], ...upside, kind: "legs" });

  /* ---------- upright (pp. 20 to 23) ---------- */
  step({ title: "Stand it up and fix it to the wall", detail: "With two people, turn it onto its legs. Push it against the wall and mark through both brackets. Move it away, drill and plug the holes, then push it back, screw the brackets to the wall and tighten their screws under the top fully. Wall screws and plugs aren't included: pick ones made for your wall.", tools: ["pencil", "drill", "hammer", "screwdriver"], pose: "+y", kind: "anchor", wall: true, people: 2, warnings: ["tip", "wall"] }, () =>
    wallFix(b, BX.map((x): [number, number] => [x, YT - 15]), ZB, ZB + 2),
  );
  step({ title: "Push in the four shelf pins and slide the shelf (7) in", detail: "Two pins (L) in the left side and two in the divider, all at the same height. Slide the shelf in on them.", kind: "shelves" }, () => {
    const faces: [string, number, number][] = [[side2, -XI, -1], [div3, X3L, 1]];
    for (const [k, x, d] of faces) for (const y of pinY) for (const z of pinZ) b.hole(k, [x, y, z], [-d, 0, 0], 2.5);
    b.fits(L, faces.flatMap(([on, x, d]) => pinZ.map((z): FitOpts => ({ on, at: [x, PIN_Y, z], dir: [d, 0, 0], hole: false }))), 0.06);
    b.then(0.15);
    put([sh7], [0, 0, 400]);
  });
  // the hinge plates' screw holes, two per hinge, in the sides and the divider (p11)
  for (const [k, x, d, z] of [[side2, -XI, -1, plateZ], [side4, XI, 1, plateZ], [div3, X3R, -1, ZB + 342]] as const) for (const y of HY) for (const dy of [-16, 16]) b.hole(k, [x, y + dy, z], [-d, 0, 0], 2.5);
  /** a door's two hinges (`def`) on its hinged edge (sgn -1 its left): the cups 20 in, their screws 26 in and 24 either side */
  const hinge = (door: string, sgn: number, def: HwDef) => {
    const ex = b.partItem(door).final.pos[0] + (sgn * DW) / 2;
    b.fits(def, HY.map((y): FitOpts => ({ on: door, at: [ex - sgn * 20, y, ZD], dir: [0, 0, 1], twist: sgn > 0 ? Math.PI : 0, hole: 17.5 })), 0.08);
    b.then(0.08);
    b.fits(G, HY.flatMap((y) => [-24, 24].map((dy): FitOpts => ({ on: door, at: [ex - sgn * 26, y + dy, ZD - 3], dir: [0, 0, 1], hole: false }))), 0.05);
    b.then(0.1);
  };
  const hang = (door: string, sgn: number) => {
    const it = b.partItem(door);
    const [x, y, z] = it.final.pos;
    // turned a quarter round its hinged edge at the front face, as openDoor swings it
    b.stage(door, [x + (sgn * (DW - 15)) / 2, y, z + (15 + DW) / 2], [0, (sgn * Math.PI) / 2, 0], [0, 0, 400]);
  };
  const hinged: [string, number, HwDef][] = [[doors[0], -1, P], [doors[2], 1, P], [doors[1], -1, Q]];
  for (const [door, sgn] of hinged) b.openDoor(door, sgn);
  step({ title: "Screw the hinges (P) onto the two outer doors", detail: "Lay both doors face down on a rug. Each hinge's cup into its round hole, two 14 mm screws (G) each. P is the hinge with the deeper arm (FK 17): not Q.", tools: ["screwdriver"], scene: "doors", pose: "-z", kind: "hinges", warnings: ["floor"] }, () => {
    b.stagger(0.25);
    b.stageAround([doors[0], doors[2]], [0, DY, 0], [0, 0, -150]);
    b.then(0.12);
    for (const [door, sgn, def] of hinged.slice(0, 2)) hinge(door, sgn, def);
  });
  step({ title: "Hang the outer doors on the sides", detail: "Left door on the left side, right door on the right. Hold each open at about 90°, put each hinge's plate against the side over its two holes and screw it on.", tools: ["screwdriver"], kind: "doors" }, () => {
    b.stagger(0.25);
    hang(doors[0], -1);
    hang(doors[2], 1);
    b.then(0.12);
  });
  step({ title: "Screw the two smaller hinges (Q) onto the middle door", detail: "Face down, its hinged edge to the left. Two 14 mm screws (G) each. Q is the hinge with the shorter arm (FK 9).", tools: ["screwdriver"], scene: "door2", pose: "-z", kind: "hinges" }, () => {
    b.stageAround([doors[1]], [0, DY, 0], [0, 0, -150]);
    b.then(0.12);
    hinge(...hinged[2]);
  });
  step({ title: "Hang the middle door on the divider", detail: "Its hinges on the right face of the divider (3), the plates over their holes, screwed on.", tools: ["screwdriver"], kind: "doors" }, () => {
    hang(doors[1], -1);
    b.then(0.12);
  });
  step({ title: "Line up the doors", detail: "Shut them and look at the gaps. Turn the hinge screws a little at a time: the front screw moves a door sideways, the back screw in and out, and with the plate screw loosened it slides up and down. Even gaps all round.", tools: ["screwdriver"], kind: "doors" }, () => {
    b.stagger(0.1);
    for (const k of doors) b.add(k);
    b.then(0.12);
  });
  step({ title: "Set the push latches", detail: "Press each door shut: it should catch and pop open again when pressed. If a door won't stay shut or stands open, push the latch's plunger in and turn it to make it longer or shorter.", kind: "doors" });
  step({ title: "Keep to the weight limits", detail: "21 kg on the top, 12 kg on the long shelf (8), 6 kg on the small shelf (7) and on each floor of the cupboard.", kind: "general", warnings: ["tip"] });
  return true;
}

/** the long rail's outline as [x, z] round its middle: its outer edge (+z) hollowed out at each end round a leg */
function railOutline(): [number, number][] {
  const LEG_R = 19.5, out: [number, number][] = [[-RX, -10], [RX, -10]];
  // right end: from the end face up to the hollow, round it to the outer edge
  const n = 7;
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 - (i * Math.PI) / 2 / n;
    out.push([RX + LEG_R * Math.cos(a), 10 + LEG_R * Math.sin(a)]);
  }
  for (let i = 0; i <= n; i++) {
    const a = -(i * Math.PI) / 2 / n;
    out.push([-RX + LEG_R * Math.cos(a), 10 + LEG_R * Math.sin(a)]);
  }
  return out;
}

const family: Family = { names: ["ALSTED"], build };
export default family;
