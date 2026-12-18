import * as THREE from "three";
import type { HwItem, PartItem, PartState, PartType, Plan, Step, Vec3 } from "@/lib/types";
import { POSE_EULER, clamp, insidePart, stateAt } from "@/lib/plan/math";
import { STEP_CAM } from "@/lib/plan/sight";
import { wallAway } from "@/lib/plan/wallaway";
import { Drawable, hwDrawable, partDrawable, pencilLine, wallDrawable } from "./drawable";
import type { Look } from "./thumbs";
import { INK, INK_OLD } from "./materials";

/** Part names can come from a shared scan link: never let them through as markup. */
/** A pointer that moves no more than this (px) between down and up is a tap, not a drag. */
const TAP_PX = 4;
const esc = (t: string) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export type StageMode =
  | { kind: "intro"; dims?: boolean }
  | { kind: "assembled"; turntable?: boolean; dims?: boolean; view?: { az: number; el: number }; frame?: Vec3[] }
  | { kind: "layout" }
  | { kind: "step"; index: number }
  | { kind: "part"; ref: string };

export interface StageOptions {
  callout?: boolean;
  interactive?: boolean;
  labels?: boolean;
  offscreen?: boolean;
  loop?: boolean;
  onIntroDone?: () => void;
  onHover?: (ref: string | null) => void;
  /** something was opened or closed on the preview: is anything open now */
  onOpen?: (anyOpen: boolean) => void;
  onUserView?: (changed: boolean) => void;
  margins?: { t: number; r: number; b: number; l: number };
}

const easeOut = (x: number) => 1 - Math.pow(1 - x, 4);
/** Parts coming in: quick to start, then a long soft landing with no visible stop. */
const easeLand = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** How long turning the model over takes: a quarter turn a little under a second, a half turn a little more. */
const poseDur = (angle: number) => Math.min(1.2, Math.max(0.6, 0.45 + angle * 0.32));

const PART_DUR = 0.95;
const HW_DUR = 0.6;
const CAM_TURN = 0.62;
const HOLD = 2.4;
const ZOOM_HOLD = 3; // seconds the close-ups stay on once a step has played, before it starts over
const FADE = 0.35;
/** A wall step's piece standing aside while the plugs go into the bare wall (wallAway): how far off the wall (mm: clear
 *  of a plug's 40 mm way in, and of the 120 mm a zoom circle sees in front of its fitting) and how long each way takes (s). */
const AWAY = { gap: 160, dur: 0.7 };
const tmpM = new THREE.Matrix4(), tmpM2 = new THREE.Matrix4();

interface PNode {
  item: PartItem;
  type: PartType;
  d: Drawable;
  node: THREE.Group;
  corners: THREE.Vector3[]; // local box corners
  pencil: { step: number; mesh: THREE.Mesh }[]; // pencil lines drawn on it, each shown from its step on
  ghosted?: boolean; // drawn as a ghost now: last, after what stands behind it (it writes no depth)
}
interface HNode {
  item: HwItem;
  d: Drawable;
  holder: THREE.Group;
  inner: THREE.Group;
  parent?: PNode;
  /** how far it stands out of the surface it goes into (mm): the top of its drawing, modelled along +Y from that surface */
  out: number;
  /** a hinge's second drawing, open flat, for while its door isn't hung yet (see `isLoose`) */
  loose?: { d: Drawable; out: number };
}

interface Xf {
  p: THREE.Vector3;
  q: THREE.Quaternion;
}

const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);
const IDENTITY = new THREE.Quaternion();
const ONE = new THREE.Vector3(1, 1, 1);
const tmpScale = new THREE.Vector3();

function quatFromEuler(e: Vec3) {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2], "XYZ"));
}

type Pt = { x: number; y: number };

/** A fitting type's close-up: where its first fitting ends up, which way it goes in, and how wide to look (mm). A
 *  step's `looks` have no fitting: a circle on a part's detail, with no arrows. */
interface Focus {
  local: THREE.Vector3;
  dir: THREE.Vector3;
  size: number;
  hw?: HNode;
  /** the part it is on or in */
  parent?: PNode;
  /** when it comes in (s), and how far the fitting stands out of its surface (mm) */
  delay: number;
  out: number;
  /** the other fittings of its type that its leader also points to (root frame): every wall fixing, as a manual's
   * anti-topple step draws a line to each bracket */
  also?: THREE.Vector3[];
  /** it moves with a wall step's piece while that stands aside for the plugs (Stage.away) */
  rides?: boolean;
  /** what its circle sees, kept while the camera and the step's parts stay put (Stage.blockers) */
  seen?: { key: string; v: ReturnType<Stage["blockersNow"]> };
}

/** A zoom circle: its own canvas and arrows, the leader line to its fitting, and where it sits beside it. */
interface Callout {
  wrap: HTMLDivElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  svg: SVGSVGElement;
  leader: SVGPathElement;
  /** the dot on each fitting the leader points to */
  dot: SVGPathElement;
  visible: number;
  /** angle and distance (px) of the circle's centre from its fitting's spot on screen, kept while it still works */
  at?: { a: number; d: number };
}

/** The way to the camera from what it looks at, for an azimuth and elevation. */
const camDir = (az: number, el: number) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));

export class Stage {
  el: HTMLElement;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 40000);
  root = new THREE.Group();
  plan: Plan | null = null;
  parts: PNode[] = [];
  hws: HNode[] = [];
  /** X-ray preview: see-through panels with every fitting showing, the wall brackets' too. */
  private xray = false;
  /** The chosen colour's tones ("Light oak+White": oak, then white); none: the drawing's own white. */
  private finish: THREE.Color[] = [];
  /** what opens on the preview (drawers, doors): its parts, how it moves, how far open it is (0..1) and where it's going */
  private opens: { slide?: THREE.Vector3; hinge?: { at: THREE.Vector3; axis: THREE.Vector3; angle: number }; k: number; to: number }[] = [];
  /** part key -> the opening it moves with */
  private openOf = new Map<string, number>();
  private openQ = new THREE.Quaternion();
  /** Fittings that stick out of the finished piece (knobs, glides, nail heads on the back). The preview shows only these:
   *  the rest sit inside, and drawn anyway they show through gaps or, as a sliver, through a face at a grazing angle. */
  private outside = new Set<HNode>();
  byKey = new Map<string, PNode>();
  mode: StageMode = { kind: "assembled" };
  opts: StageOptions;

  // overlay
  overlay?: SVGSVGElement;
  labelLayer?: HTMLDivElement;
  tooltip?: HTMLDivElement;
  /** One zoom circle per fitting type: a shared renderer draws each close-up, copied into the circle's own canvas. */
  callout?: {
    renderer: THREE.WebGLRenderer;
    camera: THREE.OrthographicCamera;
    /** the circle's diameter with one fitting type; more circles are drawn smaller (calloutSize) */
    size: number;
    drawn: number;
    items: Callout[];
  };
  arrows: SVGPathElement[] = [];
  labels = new Map<string, HTMLDivElement>();
  squareEls: SVGElement[] = [];
  dimsEl?: SVGGElement;
  /** The side of x the height stands on (-1 or 1), chosen once per product so it never jumps mid-swing. */
  private dimSide?: { plan: unknown; x: number };

  // view state
  w = 1;
  h = 1;
  az = STEP_CAM.az;
  el0 = STEP_CAM.el;
  userAz = 0;
  userEl = 0;
  userZoom = 1;
  dragging = false;
  autoReset = true;
  camTarget = new THREE.Vector3();
  camHalf = 1000;
  camReady = false;
  /** the view's own angles, gliding toward what the mode asks for, so a change of view never cuts */
  camAz = 0.62;
  camEl = 0.46;
  /** seconds the turntable has been turning, so it starts from still instead of wherever the clock was */
  turnT = 0;
  rootQ = new THREE.Quaternion();
  rootReady = false;
  /** turning the model over between steps: a timed glide from where it was, so it starts and stops softly */
  poseFrom = new THREE.Quaternion();
  poseTo = new THREE.Quaternion();
  poseT = 1;
  poseDur = 0.8;
  /** where each part and fitting was when the mode changed, so nothing caught mid-move jumps into place */
  carry = new Map<THREE.Object3D, { p: THREE.Vector3; q: THREE.Quaternion }>();
  carryT = 1;
  t = 0;
  last = 0;
  raf = 0;
  speed = 1;
  paused = false;
  stepEnd = 0;
  private partsEnd = 0; // when the step's parts have all landed
  /** This wall step's piece standing aside for the plugs (wallAway): its parts move by `off` (root frame) from `from` (s)
   *  and come back once the plugs are in, at `to` (plan time). `plugs`: this step's, which come in once it has moved;
   *  `stay`: plugs on those parts, which stay in the wall; `ride`: loose fittings that go with it. `pivot`: a piece already
   *  hanging on earlier wall screws swings out about the line through them by `angle` (radians) instead of sliding off. */
  private away?: {
    parts: Set<PNode>;
    off: THREE.Vector3;
    pivot?: { at: THREE.Vector3; axis: THREE.Vector3; angle: number };
    from: number;
    to: number;
    plugs: Set<HNode>;
    stay: Set<HNode>;
    ride: Set<HNode>;
  };
  /** the move the piece has made off the wall now (root frame), and its turn, worked out once a frame by updateItems */
  private awayM = new THREE.Matrix4();
  private awayQ = new THREE.Quaternion();
  private snapCallouts = false; // a still: the next drawing shows the circles fully in, not fading
  loopCount = 0;
  highlight: Set<string> | null = null;
  hovered: string | null = null;
  wall?: { d: Drawable; node: THREE.Group; on: number };
  shadow: THREE.Mesh;
  disposed = false;
  visible = true;
  introDone = false;
  private io?: IntersectionObserver;
  private ro?: ResizeObserver;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch0 = 0;
  private zoom0 = 1;
  private downAt = { x: 0, y: 0, t: 0 };
  private extents = new Map<string, THREE.Vector3[]>();
  private typeFirst = new Map<string, number>();
  private frameLocal: THREE.Vector3[] = [];
  private stack = new Map<string, Xf>();
  private layout = new Map<string, Xf>();
  /** One zoom target per fitting type in the step, in the order they go in: each gets its own circle as it starts. */
  private focuses: Focus[] = [];
  /** of the fittings going in this step, how many go into a face turned towards the camera (for scripts/qa/callouts.mjs) */
  /** every fitting going in this step (root frame): the circles keep clear of all of them, not just their own */
  private stepFits: THREE.Vector3[] = [];
  /** How long a step holds once played before it starts over (longer when there are close-ups to look at). */
  private get hold() {
    return this.focuses.length ? ZOOM_HOLD : HOLD;
  }
  /** How many fittings the step's corner box lists (it sits over the top left of the drawing). */
  private cornerItems = 0;
  margins?: { t: number; r: number; b: number; l: number };

  constructor(el: HTMLElement, opts: StageOptions = {}) {
    this.el = el;
    this.opts = opts;
    // a handle for checking motion by hand in development
    if (process.env.NODE_ENV === "development" && !opts.offscreen) (window as unknown as { __stage?: Stage }).__stage = this;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: !!opts.offscreen });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0xffffff, 0);
    const c = this.renderer.domElement;
    c.className = "stage-canvas";
    el.appendChild(c);
    this.scene.add(this.root);

    // soft floor shadow
    const cv = document.createElement("canvas");
    cv.width = cv.height = 128;
    const g = cv.getContext("2d")!;
    const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grd.addColorStop(0, "rgba(20,20,20,0.16)");
    grd.addColorStop(0.55, "rgba(20,20,20,0.07)");
    grd.addColorStop(1, "rgba(20,20,20,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = -1;
    this.shadow.renderOrder = -5;
    this.scene.add(this.shadow);

    if (!opts.offscreen) {
      const ns = "http://www.w3.org/2000/svg";
      this.overlay = document.createElementNS(ns, "svg") as SVGSVGElement;
      this.overlay.setAttribute("class", "stage-overlay");
      el.appendChild(this.overlay);
      if (opts.labels !== false) {
        this.labelLayer = document.createElement("div");
        this.labelLayer.className = "stage-labels";
        el.appendChild(this.labelLayer);
      }
      if (opts.callout) this.makeCallout();
      if (opts.interactive) this.bindPointer();
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(el);
      this.io = new IntersectionObserver((e) => {
        this.visible = e[0]?.isIntersecting ?? true;
      });
      this.io.observe(el);
      this.resize();
      this.last = performance.now();
      const loop = (now: number) => {
        if (this.disposed) return;
        this.raf = requestAnimationFrame(loop);
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        if (!this.visible || document.hidden) return;
        this.tick(dt);
        this.render();
      };
      this.raf = requestAnimationFrame(loop);
      // Some embedded webviews pause rAF while still reporting the page as visible: keep a slow fallback clock.
      this.fallback = window.setInterval(() => {
        const now = performance.now();
        if (this.disposed || document.hidden || now - this.last < 120) return;
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        this.tick(dt);
        this.render();
      }, 40);
    }
  }
  private fallback = 0;
  private frameDt = 1 / 60;
  /** where each part starts and ends in the step being shown, worked out once per step instead of every frame */
  private stepXf = new Map<PNode, { st: PartState; prev: PartState | null; fin: Xf; from: Xf | null; off: THREE.Vector3 }>();
  private finalXf = new Map<PNode, Xf>();

  /* ---------------- setup ---------------- */

  /** A phone-sized view: tighter margins, smaller corner box and buttons, smaller zoom circles. */
  private get mob() {
    return this.w < 640;
  }

  /** The step number and fittings box over the top left of a step (their CSS sizes, roughly). */
  private cornerBox() {
    const mob = this.mob, m = this.opts.margins ?? { t: 0, r: 0, b: 0, l: 0 };
    const n = this.cornerItems;
    return { w: (n ? (mob ? 34 + n * 48 : 46 + n * 62) : mob ? 80 : 110) + m.l, h: (mob ? 128 : 200) + m.t };
  }

  /** The buttons along the bottom of a step (play, speed, "drag to turn it around"). */
  private bottomBar() {
    return (this.mob ? 56 : 72) + (this.opts.margins?.b ?? 0);
  }

  private makeCallout() {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0xffffff, 1);
    this.callout = { renderer, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000), size: 200, drawn: 0, items: [] };
  }

  private makeCalloutItem(): Callout {
    const ns = "http://www.w3.org/2000/svg";
    const wrap = document.createElement("div");
    wrap.className = "stage-callout";
    wrap.style.visibility = "hidden";
    const canvas = document.createElement("canvas");
    wrap.appendChild(canvas);
    const svg = document.createElementNS(ns, "svg") as SVGSVGElement;
    svg.setAttribute("class", "stage-callout-svg");
    wrap.appendChild(svg);
    this.el.appendChild(wrap);
    const leader = document.createElementNS(ns, "path") as SVGPathElement;
    leader.setAttribute("class", "leader");
    const dot = document.createElementNS(ns, "path") as SVGPathElement;
    dot.setAttribute("class", "leader-dot");
    this.overlay!.appendChild(leader);
    this.overlay!.appendChild(dot);
    return { wrap, canvas, ctx: canvas.getContext("2d")!, svg, leader, dot, visible: 0 };
  }

  /** The circles' diameter: smaller as there are more of them, so they fit round the drawing. */
  private calloutSize(base: number, n: number) {
    return Math.round(base * [1, 1, 0.85, 0.74, 0.66, 0.6][Math.min(n, 5)]);
  }

  resize(w?: number, h?: number) {
    if (w && h) {
      this.w = w;
      this.h = h;
    } else {
      const r = this.el.getBoundingClientRect();
      this.w = Math.max(1, r.width);
      this.h = Math.max(1, r.height);
    }
    this.renderer.setSize(this.w, this.h, false);
    if (this.callout) {
      const k = this.mob ? 0.85 : 1; // a little smaller on phones, where they crowd the drawing
      const size = Math.round(Math.min(220, Math.max(120 * k, Math.min(this.w, this.h) * 0.34 * k)));
      this.callout.size = size;
    }
  }

  setPlan(plan: Plan) {
    if (this.plan === plan) return;
    this.clear();
    this.plan = plan;
    const types = new Map(plan.parts.map((p) => [p.id, p]));
    for (const it of plan.items) {
      if (it.kind !== "part") continue;
      const type = types.get(it.ref);
      if (!type) continue;
      const d = partDrawable(type, it.holes, it.grooves);
      const node = new THREE.Group();
      node.add(d.root);
      node.userData.key = it.key;
      d.meshes.forEach((m) => {
        m.userData.ref = it.ref;
        m.userData.key = it.key;
      });
      this.root.add(node);
      const [sx, sy, sz] = type.size;
      const corners: THREE.Vector3[] = [];
      for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) corners.push(new THREE.Vector3((a * sx) / 2, (b * sy) / 2, (c * sz) / 2));
      const pencil = (it.pencil ?? []).map(({ step, a, b }) => {
        const mesh = pencilLine(a, b);
        // no depth: still faded out (a drawer waiting to slide in), it would cut its line out of what's behind it; so
        // it is drawn after the (see-through) faces, or its own face, sorted after it, would paint over it
        (mesh.material as THREE.MeshBasicMaterial).depthWrite = false;
        mesh.renderOrder = 1;
        d.root.add(mesh);
        d.decals.push(mesh.material as THREE.MeshBasicMaterial); // fades with the part, and is disposed with it
        return { step, mesh };
      });
      const pn: PNode = { item: it, type, d, node, corners, pencil };
      this.parts.push(pn);
      this.byKey.set(it.key, pn);
    }
    const hwTypes = new Map(plan.hardware.map((h) => [h.id, h]));
    for (const it of plan.items) {
      if (it.kind !== "hw") continue;
      const ht = hwTypes.get(it.ref)!;
      const d = hwDrawable(ht);
      const out = Math.max(0, new THREE.Box3().setFromObject(d.root).max.y); // read before it has a parent
      const ld = ht.kind === "hinge" ? hwDrawable(ht, true) : undefined;
      const loose = ld && { d: ld, out: Math.max(0, new THREE.Box3().setFromObject(ld.root).max.y) };
      const holder = new THREE.Group();
      const inner = new THREE.Group();
      holder.add(inner);
      inner.add(d.root);
      if (ld) inner.add(ld.root);
      holder.position.set(...it.pos);
      const dir = new THREE.Vector3(...it.dir).normalize();
      holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
      if (it.twist) holder.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(dir, it.twist));
      const parent = it.parent ? this.byKey.get(it.parent) : undefined;
      (parent ? parent.node : this.root).add(holder);
      [...d.meshes, ...(ld?.meshes ?? [])].forEach((m) => (m.userData.ref = it.ref));
      this.hws.push({ item: it, d, holder, inner, parent, out, loose });
    }
    this.computeExtents();
    this.computeArrangements();
    this.applyFinish();
    const v = (a: Vec3) => new THREE.Vector3(...a);
    this.opens = (plan.opens ?? []).map((o) => ({ slide: o.slide && v(o.slide), hinge: o.hinge && { at: v(o.hinge.at), axis: v(o.hinge.axis).normalize(), angle: o.hinge.angle }, k: 0, to: 0 }));
    this.openOf = new Map((plan.opens ?? []).flatMap((o, i) => o.parts.map((k) => [k, i] as const)));
    // ponytail: "sticks out" means 3 mm off its entry point lies outside the box round all the parts (not fittings), or
    // its far end (as far as it is drawn standing out) lies more than 3 mm outside it: a peg set into a rail at a slant
    // shows. A fitting on an inner face of an open frame (a bolt on a bench's middle rail) counts as inside. Limits: only
    // its axis is tested, not how wide it is drawn, and the box is the parts' box, not the panels themselves
    const box = new THREE.Box3().setFromPoints(this.extents.get("final") ?? []);
    const wide = box.clone().expandByScalar(3);
    this.outside = new Set(this.hws.filter((h) => {
      if (!h.parent) return false;
      const f = h.parent.item.final, q = quatFromEuler(f.rot), o = new THREE.Vector3(...f.pos);
      const dir = new THREE.Vector3(...h.item.dir).normalize();
      const at = (k: number, b: THREE.Box3) => !b.containsPoint(new THREE.Vector3(...h.item.pos).addScaledVector(dir, -k).applyQuaternion(q).add(o));
      return at(3, box) || at(h.out, wide);
    }));
    this.finalXf.clear();
    for (const p of this.parts) this.finalXf.set(p, { p: new THREE.Vector3(...p.item.final.pos), q: quatFromEuler(p.item.final.rot) });
    this.typeFirst.clear();
    this.introOrderCache.clear();
    for (const p of this.parts) {
      const f = Math.min(...p.item.states.map((x) => x.step));
      this.typeFirst.set(p.type.id, Math.min(this.typeFirst.get(p.type.id) ?? 1e9, f));
    }
    this.camReady = false;
    this.rootReady = false;
  }

  private clear() {
    this.stepXf.clear();
    this.finalXf.clear();
    for (const p of this.parts) {
      this.root.remove(p.node);
      disposeDrawable(p.d);
    }
    for (const h of this.hws) {
      disposeDrawable(h.d);
      if (h.loose) disposeDrawable(h.loose.d);
    }
    this.root.clear();
    this.parts = [];
    this.hws = [];
    this.byKey.clear();
    this.labels.forEach((l) => l.remove());
    this.labels.clear();
    this.arrows.forEach((a) => a.remove());
    this.arrows = [];
    if (this.wall) {
      this.wall.node.removeFromParent();
      disposeDrawable(this.wall.d);
      this.wall = undefined;
    }
  }

  /** A hinge whose door, in this step, isn't yet where it ends up (lying on the floor, or held open to clip on): its
   *  arm is drawn open flat along the door. Once the door is in its last place, the fitted drawing. */
  private isLoose(h: HNode) {
    const st = this.mode.kind === "step" && h.loose && h.parent && this.stepXf.get(h.parent)?.st;
    return !!st && st !== h.parent!.item.states[h.parent!.item.states.length - 1];
  }

  private stateAt(p: PNode, s: number) {
    return stateAt(p.item.states, s);
  }

  private corners(p: PNode, pos: Vec3, rot: Vec3) {
    const q = quatFromEuler(rot);
    const o = new THREE.Vector3(...pos);
    return p.corners.map((c) => c.clone().applyQuaternion(q).add(o));
  }

  private computeExtents() {
    const m = new Map<string, THREE.Vector3[]>();
    for (const p of this.parts) {
      for (const s of p.item.states) {
        const arr = m.get(s.scene) ?? [];
        arr.push(...this.corners(p, s.pos, s.rot));
        m.set(s.scene, arr);
      }
      const fin = m.get("final") ?? [];
      fin.push(...this.corners(p, p.item.final.pos, p.item.final.rot));
      m.set("final", fin);
    }
    this.extents = m;
  }

  private flatQuat(t: PartType) {
    const s = t.size;
    // a part that comes made stays the way it stands
    if (t.made) return { q: new THREE.Quaternion(), thick: s[1], long: s[0], wide: s[2] };
    const idx = [0, 1, 2];
    const mi = idx.reduce((a, b) => (s[b] < s[a] ? b : a));
    const rest = idx.filter((i) => i !== mi);
    const Mi = s[rest[0]] >= s[rest[1]] ? rest[0] : rest[1];
    const ki = rest.find((i) => i !== Mi)!;
    const cols: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    cols[mi].set(0, 1, 0);
    cols[Mi].set(1, 0, 0);
    cols[ki].set(0, 0, 1);
    const m = new THREE.Matrix4().makeBasis(cols[0], cols[1], cols[2]);
    if (m.determinant() < 0) {
      cols[ki].set(0, 0, -1);
      m.makeBasis(cols[0], cols[1], cols[2]);
    }
    return { q: new THREE.Quaternion().setFromRotationMatrix(m), thick: s[mi], long: s[Mi], wide: s[ki] };
  }

  private computeArrangements() {
    this.stack.clear();
    this.layout.clear();
    const items = this.parts.filter((p) => !p.type.extra);
    // stack: biggest at the bottom, and anything that comes made on top of the flat parts (a seat over its legs)
    const sorted = [...items].sort((a, b) => Number(!!a.type.made) - Number(!!b.type.made) || b.type.size[0] * b.type.size[2] + b.type.size[0] * b.type.size[1] - (a.type.size[0] * a.type.size[2] + a.type.size[0] * a.type.size[1]));
    let y = 0;
    const fq = new Map<string, ReturnType<Stage["flatQuat"]>>();
    for (const p of sorted) {
      const f = this.flatQuat(p.type);
      fq.set(p.item.key, f);
      this.stack.set(p.item.key, { p: new THREE.Vector3(0, y + f.thick / 2, 0), q: f.q });
      y += f.thick + 3;
    }
    // layout: grouped by label, rows
    const byType = [...items].sort((a, b) => a.type.label.localeCompare(b.type.label));
    const area = byType.reduce((s, p) => s + fq.get(p.item.key)!.long * fq.get(p.item.key)!.wide, 0);
    const maxLong = Math.max(...byType.map((p) => fq.get(p.item.key)!.long), 1);
    const rowW = Math.max(maxLong, Math.sqrt(area) * 1.7);
    let x = 0, z = 0, rowD = 0;
    const gap = Math.max(50, maxLong * 0.05);
    const placed: { key: string; x: number; z: number; f: ReturnType<Stage["flatQuat"]> }[] = [];
    for (const p of byType) {
      const f = fq.get(p.item.key)!;
      if (x > 0 && x + f.long > rowW) {
        x = 0;
        z += rowD + gap * 1.6;
        rowD = 0;
      }
      placed.push({ key: p.item.key, x: x + f.long / 2, z: z + f.wide / 2, f });
      x += f.long + gap;
      rowD = Math.max(rowD, f.wide);
    }
    const mx = Math.max(...placed.map((p) => p.x + p.f.long / 2));
    const mz = Math.max(...placed.map((p) => p.z + p.f.wide / 2));
    for (const p of placed) this.layout.set(p.key, { p: new THREE.Vector3(p.x - mx / 2, p.f.thick / 2, p.z - mz / 2), q: p.f.q });
  }

  /* ---------------- modes ---------------- */

  setMode(mode: StageMode, o: { instant?: boolean } = {}) {
    const prev = this.mode;
    const poseBefore = this.targetPoseQ();
    this.carry.clear();
    if (!o.instant && this.rootReady) {
      for (const p of this.parts) if (p.node.visible) this.carry.set(p.node, { p: p.node.position.clone(), q: p.node.quaternion.clone() });
      for (const h of this.hws) if (h.holder.visible) this.carry.set(h.inner, { p: h.inner.position.clone(), q: h.inner.quaternion.clone() });
      this.carryT = 0;
    }
    this.mode = mode;
    this.snapCallouts = !!o.instant;
    this.t = o.instant ? 999 : 0;
    // when the model turns over for this step, its parts wait until it has nearly finished turning
    if (!o.instant && this.rootReady) {
      const turn = poseBefore.angleTo(this.targetPoseQ());
      if (turn > 0.1) this.t = -Math.min(0.75, poseDur(turn) * 0.7);
    }
    this.loopCount = 0;
    this.autoReset = true;
    this.introDone = mode.kind !== "intro";
    if (!(prev.kind === "assembled" && mode.kind === "assembled" && prev.turntable && mode.turntable)) this.turnT = 0;
    if (prev.kind === "step" && mode.kind === "step" && this.plan) {
      const a = this.plan.steps[prev.index]?.scene;
      const b = this.plan.steps[mode.index]?.scene;
      if (a !== b) this.flash();
    } else if (prev.kind !== mode.kind && !o.instant && !(prev.kind === "intro" && mode.kind === "assembled")) this.flash();
    this.prepareMode();
    if (o.instant) {
      this.camReady = false;
      this.rootReady = false;
      this.tick(0);
    }
  }

  replay() {
    this.t = 0;
    this.loopCount = 0;
  }

  setPaused(p: boolean) {
    this.paused = p;
  }
  /** Moves the step's animation to `t` seconds in (the scrub slider); the drawing follows on the next frame. */
  seek(t: number) {
    this.t = Math.max(0, Math.min(this.stepEnd, t));
    this.snapCallouts = true; // the circles as they are at that moment, not easing over from where the scrub was
  }
  /** Where the step's motion is, 0 to `stepEnd`: the turn over before it reads 0, the hold after it reads the end. */
  get progress() {
    return { t: Math.max(0, Math.min(this.stepEnd, this.t)), end: this.stepEnd };
  }
  setSpeed(s: number) {
    this.speed = s;
  }

  setXray(on: boolean) {
    this.xray = on;
  }

  /** Opens (or closes) everything that opens on the preview; `instant` skips the swing (a still picture). */
  openAll(open: boolean, instant = false) {
    for (const o of this.opens) {
      o.to = open ? 1 : 0;
      if (instant) o.k = o.to;
    }
    this.opts.onOpen?.(open);
  }

  private toggleOpen(i: number) {
    this.opens[i].to = this.opens[i].to ? 0 : 1;
    this.opts.onOpen?.(this.opens.some((o) => o.to > 0));
  }

  /** The chosen colour's tones, hex without #, in its name's order. */
  setFinish(tones: string[] = []) {
    // taken as-is: the face shader writes its colour straight out, so a colour converted to linear would show too dark
    this.finish = tones.map((t) => new THREE.Color().setStyle("#" + t, THREE.LinearSRGBColorSpace));
    this.applyFinish();
  }

  /** Board and wood panels take their part's tone (the first unless the part says), a metal frame the second. */
  private applyFinish() {
    const [first, second] = this.finish;
    for (const p of this.parts)
      p.d.faces.forEach((f, i) => {
        const m = p.d.mats[i];
        const c = !first ? undefined : m === "board" || m === "wood" ? (this.finish[p.d.tones[i] ?? p.type.tone ?? 0] ?? first) : m === "metal" ? (second ?? first) : undefined;
        f.uniforms.uColor.value.copy(c ?? p.d.base[i]);
      });
  }

  setHighlight(refs: string[] | null) {
    this.highlight = refs && refs.length ? new Set(refs) : null;
  }

  resetView() {
    this.autoReset = true;
    this.opts.onUserView?.(false);
  }

  private flash() {
    const c = this.renderer.domElement;
    // a soft dip rather than a blink: enough to hide parts changing places, never a flash of empty paper
    c.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 460, easing: "cubic-bezier(.22,1,.36,1)" });
  }

  get step(): Step | null {
    if (this.mode.kind !== "step" || !this.plan) return null;
    return this.plan.steps[this.mode.index] ?? null;
  }

  private prepareMode() {
    const plan = this.plan;
    if (!plan) return;
    this.focuses = [];
    this.frameLocal = [];
    this.cornerItems = 0;
    this.stepXf.clear();
    this.away = undefined;
    const m = this.mode;
    for (const p of this.parts) for (const l of p.pencil) l.mesh.visible = m.kind === "step" && m.index >= l.step;
    if (m.kind === "step") {
      const s = m.index;
      const step = plan.steps[s];
      const aw = wallAway(plan, s);
      if (aw) {
        const parts = new Set(aw.parts.map((k) => this.byKey.get(k)!));
        const plug = (h: HNode) => plan.hardware.find((x) => x.id === h.item.ref)?.kind === "plug";
        this.away = {
          parts,
          off: new THREE.Vector3(...aw.dir).multiplyScalar(AWAY.gap),
          // far enough that the nearest plug's spot stands the gap off the wall
          pivot: aw.pivot && { at: new THREE.Vector3(...aw.pivot.at), axis: new THREE.Vector3(...aw.pivot.axis), angle: Math.asin(Math.min(1, AWAY.gap / aw.pivot.r)) },
          from: aw.from,
          to: aw.last + HW_DUR,
          plugs: new Set(this.hws.filter((h) => h.item.step === s && h.item.wall && plug(h))),
          stay: new Set(this.hws.filter((h) => !!h.parent && parts.has(h.parent) && plug(h))),
          ride: new Set(this.hws.filter((h) => !h.parent && !h.item.wall && h.item.scene === step.scene && (h.item.step < s || (h.item.step === s && h.item.delay < aw.from)))),
        };
      }
      let end = 0;
      for (const p of this.parts) {
        const { st, prev } = this.stateAt(p, s);
        if (!st || st.scene !== step.scene) continue;
        // a ghost (a layout's parts shown where they'd go) is no place to come from: they arrive as new
        const moves = st.step === s && prev && prev.scene === st.scene && !prev.ghost;
        this.stepXf.set(p, {
          st,
          prev,
          fin: { p: new THREE.Vector3(...st.pos), q: quatFromEuler(st.rot) },
          from: moves ? { p: new THREE.Vector3(...prev.pos), q: quatFromEuler(prev.rot) } : null,
          off: st.from ? new THREE.Vector3(...st.from) : new THREE.Vector3(),
        });
        this.frameLocal.push(...this.corners(p, st.pos, st.rot));
        if (st.step === s) end = Math.max(end, this.late(st.delay) + PART_DUR + (st.spin ? 0.4 : 0));
      }
      // the piece moving off the wall and back counts as parts moving (the circles' view of it is worked out again)
      this.partsEnd = this.away ? Math.max(end, this.away.to + 2 * AWAY.dur) : end;
      // where a fitting ends up in this step, in the root's frame
      const settled = (h: HNode) => {
        const loc = new THREE.Vector3(...h.item.pos);
        const dir = new THREE.Vector3(...h.item.dir).normalize();
        const st = h.parent && this.stateAt(h.parent, s).st;
        if (st) {
          const q = quatFromEuler(st.rot);
          loc.applyQuaternion(q).add(new THREE.Vector3(...st.pos));
          dir.applyQuaternion(q);
        }
        return { loc, dir };
      };
      // a fitting faces the camera when it goes in away from it: its circle should show one of those, not one on a hidden face
      const { az, el } = this.camAngles();
      const toCam = camDir(az, el).applyQuaternion(this.targetPoseQ().invert());
      const at = new Map(this.hws.filter((h) => h.item.step === s).map((h) => [h, settled(h)] as const));
      const seen = (h: HNode) => at.get(h)!.dir.dot(toCam) < 0.05;
      const fresh = [...at.keys()].filter((h) => !h.item.preset);
      const firsts = new Map<string, HNode>(); // the first of each fitting type to go in, the first in sight when any is
      for (const h of at.keys()) {
        const dur = HW_DUR + (h.item.turn ? CAM_TURN : 0);
        end = Math.max(end, this.delayOf(h) + dur);
        const f = firsts.get(h.item.ref);
        if (h.item.travel > 0 && (!f || (seen(h) === seen(f) ? this.delayOf(h) < this.delayOf(f) : seen(h)))) firsts.set(h.item.ref, h);
      }
      this.stepEnd = Math.max(end, 0.6, this.partsEnd);
      this.cornerItems = Math.min(4, new Set(fresh.map((h) => h.item.ref)).size);
      this.stepFits = this.callout ? fresh.map((h) => at.get(h)!.loc) : [];
      // a wall plug or its screw: the one pair that shares a circle, fanning out to each of its spots
      const kindOf = (h?: HNode) => h && plan.hardware.find((x) => x.id === h.item.ref)?.kind;
      const wallFix = (h?: HNode) => !!h?.item.wall && (kindOf(h) === "plug" || kindOf(h) === "screw");
      for (const first of this.callout ? [...firsts.values()].sort((a, b) => this.delayOf(a) - this.delayOf(b)) : []) {
        const { loc, dir } = at.get(first)!;
        const ht = plan.hardware.find((x) => x.id === first.item.ref)!;
        const size =
          ht.kind === "runner" ? 55 : ht.kind === "hinge" ? 55 : ht.kind === "bracket" ? 50 : ht.kind === "plate" ? 55 : ht.kind === "knob" || ht.kind === "handle" ? 50 : Math.max(17, Math.min(55, Math.max(ht.len, ht.dia * 2) * 0.72));
        // ponytail: only wall plugs and screws fan out; elsewhere (a bracket too) one circle points at the first of its type
        const also = wallFix(first) ? fresh.filter((h) => h !== first && h.item.ref === first.item.ref).map((h) => at.get(h)!.loc) : undefined;
        // on a wall step's piece standing aside, and not going into the wall: its circle goes with the piece
        const aw = this.away, rides = !!aw && (first.parent ? aw.parts.has(first.parent) : aw.ride.has(first)) && ht.kind !== "plug" && dir.dot(aw.off) > -0.7 * AWAY.gap;
        this.focuses.push({ local: loc, dir, size, hw: first, parent: first.parent, delay: this.delayOf(first), out: this.isLoose(first) ? first.loose!.out : first.out, also, rides });
      }
      for (const l of this.callout ? (step.looks ?? []) : []) {
        const p = this.byKey.get(l.on);
        const st = p && this.stateAt(p, s).st;
        if (!st) continue;
        const q = quatFromEuler(st.rot);
        const local = new THREE.Vector3(...l.at).applyQuaternion(q).add(new THREE.Vector3(...st.pos));
        const dir = l.dir ? new THREE.Vector3(...l.dir).normalize().applyQuaternion(q) : toCam.clone().negate();
        this.focuses.push({ local, dir, size: l.size, parent: p, delay: this.late(l.delay), out: 0, rides: !!this.away?.parts.has(p) });
      }
      this.focuses.sort((a, b) => a.delay - b.delay);
      // a wall plug and its screw go in at one spot: one circle shows both (the manual's one detail), the screw's
      // arrows on it, in from when the plug starts
      const one: Focus[] = [];
      for (const f of this.focuses) {
        const g = wallFix(f.hw) && one.find((m) => wallFix(m.hw) && kindOf(m.hw) !== kindOf(f.hw) && m.local.distanceTo(f.local) < 30);
        if (g) Object.assign(g, { ...f, delay: g.delay, size: Math.max(g.size, f.size) });
        else one.push(f);
      }
      this.focuses = one;
      for (const c of this.callout?.items ?? []) c.at = undefined;
      // wall
      if (step.wall) this.ensureWall();
      if (step.check === "square") this.ensureSquare();
    } else if (m.kind === "intro") {
      this.frameLocal = [...(this.extents.get("final") ?? [])];
      for (const [k, xf] of this.stack) {
        const p = this.byKey.get(k)!;
        this.frameLocal.push(...p.corners.map((c) => c.clone().applyQuaternion(xf.q).add(xf.p)));
      }
      // extras land after everything else (see updateItems), so they get one more flight's time
      this.stepEnd = 0.3 + this.parts.length * this.introGap() + PART_DUR + 0.6 + (this.parts.some((p) => p.type.extra) ? PART_DUR : 0);
    } else if (m.kind === "assembled") {
      this.frameLocal = [...(this.extents.get("final") ?? [])];
      for (const f of m.frame ?? []) this.frameLocal.push(new THREE.Vector3(...f));
    } else if (m.kind === "layout") {
      for (const [k, xf] of this.layout) {
        const p = this.byKey.get(k)!;
        this.frameLocal.push(...p.corners.map((c) => c.clone().applyQuaternion(xf.q).add(xf.p)));
      }
    } else if (m.kind === "part") {
      const p = this.parts.find((x) => x.item.ref === m.ref);
      if (p) this.frameLocal = p.corners.map((c) => c.clone());
    }
  }

  private introGap() {
    return Math.min(0.14, 2.0 / Math.max(1, this.parts.length));
  }

  /** When what the plan brings in at `d` (s) comes in: in a wall step whose piece stands aside, the plugs once it has
   *  moved off the wall, everything after them once it is back. */
  private late(d: number, plug = false) {
    const a = this.away;
    return !a || d < a.from ? d : d + AWAY.dur * (plug ? 1 : 2);
  }
  private delayOf(h: HNode) {
    return this.late(h.item.delay, this.away?.plugs.has(h));
  }
  /** How far (0 to 1) a wall step's piece stands off the wall at `t`: none before the plugs, nor once they're in and it's back. */
  private awayK(t: number) {
    const a = this.away;
    return a ? easeInOut(clamp01((t - a.from) / AWAY.dur)) - easeInOut(clamp01((t - a.to - AWAY.dur) / AWAY.dur)) : 0;
  }
  /** Sets awayM and awayQ to the piece's move off the wall `k` of the way: slid along `off`, or swung about its pivot. */
  private awayMove(k: number) {
    const a = this.away!, p = a.pivot;
    this.awayQ.identity();
    if (!p) return this.awayM.makeTranslation(a.off.x * k, a.off.y * k, a.off.z * k);
    this.awayQ.setFromAxisAngle(p.axis, p.angle * k);
    return this.awayM.makeTranslation(p.at.x, p.at.y, p.at.z).multiply(tmpM.makeRotationFromQuaternion(this.awayQ)).multiply(tmpM2.makeTranslation(-p.at.x, -p.at.y, -p.at.z));
  }

  private ensureWall() {
    if (this.wall) return;
    const fin = this.extents.get("final") ?? [];
    const box = new THREE.Box3().setFromPoints(fin);
    // behind it unless the plan stands it with another face to the wall (Plan.view.wall)
    const v = this.plan?.view, side = v?.wall ?? "-z", g = side[0] === "+" ? 1 : -1, onX = side[1] === "x";
    const w = onX ? box.max.z - box.min.z + 700 : box.max.x - box.min.x + 700;
    const h = box.max.y + 420;
    const d = wallDrawable(w, h);
    const node = new THREE.Group();
    node.add(d.root);
    const face = v?.wallZ ?? (onX ? (g > 0 ? box.max.x : box.min.x) : g > 0 ? box.max.z : box.min.z);
    const c = face + g * 20; // the 40 mm wall's face there
    if (onX) {
      node.rotation.y = Math.PI / 2;
      node.position.set(c, h / 2, (box.min.z + box.max.z) / 2);
    } else node.position.set((box.min.x + box.max.x) / 2, h / 2, c);
    this.root.add(node);
    for (const l of d.lines) l.color.copy(INK_OLD);
    this.wall = { d, node, on: 0 };
  }

  private ensureSquare() {
    if (!this.overlay || this.squareEls.length) return;
    const ns = "http://www.w3.org/2000/svg";
    for (let i = 0; i < 2; i++) {
      const p = document.createElementNS(ns, "path");
      p.setAttribute("class", "diag");
      this.overlay.appendChild(p);
      this.squareEls.push(p);
    }
    const eq = document.createElementNS(ns, "g");
    eq.setAttribute("class", "diag-eq");
    eq.innerHTML = '<circle r="17"></circle><path d="M-7 -3.5 H7 M-7 3.5 H7"></path>';
    this.overlay.appendChild(eq);
    this.squareEls.push(eq);
  }

  /* ---------------- per frame ---------------- */

  tick(dt: number) {
    if (!this.plan) return;
    if (!this.paused) {
      this.t += dt * this.speed;
      this.turnT += dt;
    }
    const m = this.mode;
    if (m.kind === "step" && this.opts.loop !== false) {
      const cycle = this.stepEnd + this.hold + FADE;
      if (this.t > cycle) {
        this.t = 0;
        this.loopCount++;
      }
    }
    if (m.kind === "intro" && !this.introDone && this.t > this.stepEnd) {
      this.introDone = true;
      this.opts.onIntroDone?.();
      this.mode = { kind: "assembled", turntable: true, dims: m.kind === "intro" && !!m.dims };
      this.t = 0;
      this.turnT = 0;
      this.prepareMode();
    }
    this.frameDt = dt;
    // drawers and doors ease towards open or shut in about half a second
    for (const o of this.opens) if (o.k !== o.to) o.k = o.to > o.k ? Math.min(o.to, o.k + dt / 0.45) : Math.max(o.to, o.k - dt / 0.45);
    if (this.carryT < 1) this.carryT = dt === 0 ? 1 : Math.min(1, this.carryT + dt / 0.42);
    this.updateRoot(dt);
    this.updateItems();
    if (this.carryT < 1) this.blendCarry();
    this.updateCamera(dt);
  }

  private targetPoseQ() {
    const st = this.step;
    if (st) return quatFromEuler(POSE_EULER[st.pose]);
    return new THREE.Quaternion();
  }

  private sceneName() {
    const st = this.step;
    if (st) return st.scene === "main" ? "final" : st.scene;
    return "final";
  }

  private updateRoot(dt: number) {
    const q = this.targetPoseQ();
    if (!this.rootReady || dt === 0) {
      this.rootQ.copy(q);
      this.poseTo.copy(q);
      this.poseT = 1;
      this.rootReady = true;
    } else {
      if (this.poseTo.angleTo(q) > 1e-4) {
        this.poseFrom.copy(this.rootQ);
        this.poseTo.copy(q);
        this.poseT = 0;
        this.poseDur = poseDur(this.poseFrom.angleTo(q));
      }
      if (this.poseT < 1) {
        this.poseT = Math.min(1, this.poseT + dt / this.poseDur);
        this.rootQ.slerpQuaternions(this.poseFrom, this.poseTo, easeInOut(this.poseT));
      } else this.rootQ.copy(q);
    }
    this.root.quaternion.copy(this.rootQ);
    // ground and centre
    const pts = this.extents.get(this.sceneName()) ?? [];
    if (!pts.length) return;
    let minY = Infinity, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const c of pts) {
      tmpV.copy(c).applyQuaternion(this.rootQ);
      minY = Math.min(minY, tmpV.y);
      minX = Math.min(minX, tmpV.x);
      maxX = Math.max(maxX, tmpV.x);
      minZ = Math.min(minZ, tmpV.z);
      maxZ = Math.max(maxZ, tmpV.z);
    }
    if (this.mode.kind === "layout" || this.mode.kind === "intro") minY = 0;
    this.root.position.set(-(minX + maxX) / 2, -minY, -(minZ + maxZ) / 2);
    if (this.mode.kind === "layout" || this.mode.kind === "intro" || this.mode.kind === "part") this.root.position.set(0, 0, 0);
    // shadow footprint
    const sw = (maxX - minX) * 1.35 + 200, sd = (maxZ - minZ) * 1.35 + 200;
    this.shadow.scale.set(sw, sd, 1);
    this.shadow.visible = this.mode.kind !== "layout" && this.mode.kind !== "part";
    this.root.updateMatrixWorld(true);
  }

  private styleDrawable(d: Drawable, o: { opacity: number; ink: boolean; tint: number; width: number; depth?: boolean }) {
    d.opacity = o.opacity;
    // a part still faded out (a mattress waiting to drop in) must not hide what's behind it
    const depth = o.depth ?? o.opacity > 0.05;
    for (const f of d.faces) {
      f.uniforms.uOpacity.value = o.opacity;
      f.uniforms.uTintAmt.value = o.tint;
      f.depthWrite = depth;
    }
    const col = o.ink ? INK : INK_OLD;
    const lw = this.opts.offscreen ? o.width * 1.15 : o.width;
    // lines too: an outline still waiting to fade in must not write depth, or it cuts its shape out of what's behind
    for (const l of d.lines) {
      l.color.copy(col);
      l.opacity = o.opacity;
      l.linewidth = lw;
      l.depthWrite = depth;
    }
    for (const l of d.thin) {
      l.color.copy(col);
      l.opacity = o.opacity * 0.9;
      l.depthWrite = depth;
      l.linewidth = Math.max(0.8, o.width * 0.62);
    }
    for (const m of d.decals) m.opacity = o.opacity;
    for (const hm of d.hulls) {
      hm.uniforms.uColor.value.copy(col);
      hm.uniforms.uOpacity.value = o.opacity;
      hm.uniforms.uWidth.value = o.width * 0.95;
      hm.depthWrite = depth;
    }
  }

  private updateItems() {
    const m = this.mode;
    const t = this.t;
    const step = this.step;
    const sIdx = m.kind === "step" ? m.index : -1;
    const scene = step?.scene ?? "main";
    const loops = this.opts.loop !== false;
    const fadeOut = loops && m.kind === "step" && t > this.stepEnd + this.hold ? 1 - clamp01((t - this.stepEnd - this.hold) / FADE) : 1;
    const hl = this.highlight;
    const away = m.kind === "step" ? this.awayK(t) : 0;
    if (away) this.awayMove(away);

    const visibleParts = new Set<PNode>();
    for (const p of this.parts) {
      const node = p.node;
      // a ghost writes no depth, so it draws after everything else, or what stands behind it would paint over it
      const ghost = m.kind === "step" && !!this.stepXf.get(p)?.st.ghost;
      if (ghost !== !!p.ghosted) {
        p.ghosted = ghost;
        node.traverse((o) => (o.renderOrder = ghost ? 3 : 0));
      }
      const ref = p.item.ref;
      const hover = this.hovered === ref;
      const lit = hl?.has(ref) ?? false;
      if (m.kind === "step") {
        const x = this.stepXf.get(p);
        if (!x) {
          node.visible = false;
          continue;
        }
        const { st, fin } = x;
        node.visible = true;
        visibleParts.add(p);
        const isNew = st.step === sIdx;
        if (st.ghost) {
          // faded in where it will go, its outline only, so the parts it stands among stay readable
          node.position.copy(fin.p);
          node.quaternion.copy(fin.q);
          this.styleDrawable(p.d, { opacity: 0.32 * easeOut(clamp01((t - st.delay) / 0.4)) * fadeOut, ink: true, tint: 0.5, width: 1.8, depth: false });
        } else if (isNew) {
          const d0 = this.late(st.delay);
          const k = clamp01((t - d0) / (PART_DUR + (st.spin ? 0.4 : 0)));
          const e = easeLand(k);
          let op = easeOut(clamp01((t - d0) / 0.3)) * fadeOut;
          if (x.from) {
            node.position.lerpVectors(x.from.p, fin.p, easeInOut(k));
            node.quaternion.slerpQuaternions(x.from.q, fin.q, easeInOut(k));
            op = 1;
          } else {
            node.position.copy(fin.p).addScaledVector(x.off, 1 - e);
            node.quaternion.copy(fin.q);
            if (st.spin) {
              tmpQ.setFromAxisAngle(Y, -(1 - e) * st.spin * Math.PI * 2);
              node.quaternion.multiply(tmpQ);
            }
          }
          const landed = k >= 1 ? clamp01((t - d0 - PART_DUR) / 0.5) : 0;
          this.styleDrawable(p.d, { opacity: op, ink: true, tint: (hover || lit ? 0.75 : 0.34 - landed * 0.1), width: 2.2 });
        } else {
          node.position.copy(fin.p);
          node.quaternion.copy(fin.q);
          this.styleDrawable(p.d, { opacity: 1, ink: hover || lit, tint: hover || lit ? 0.7 : 0, width: hover || lit ? 1.9 : 1.5 });
        }
        // a wall step: the piece off the wall while the plugs go in
        if (away && this.away!.parts.has(p)) {
          node.position.applyMatrix4(this.awayM);
          node.quaternion.premultiply(this.awayQ);
        }
      } else if (m.kind === "intro") {
        node.visible = true;
        visibleParts.add(p);
        const order = this.introOrder(p);
        const gap = this.introGap();
        // what isn't in the box (a mattress) comes once every part has landed, so it never covers one still arriving
        const delay = p.type.extra ? 0.3 + this.parts.filter((x) => !x.type.extra).length * gap + PART_DUR : 0.3 + order * gap;
        const k = clamp01((t - delay) / PART_DUR);
        const e = easeInOut(k);
        const a = this.stack.get(p.item.key);
        const fin = this.finalXf.get(p)!;
        if (a) {
          node.position.lerpVectors(a.p, fin.p, e);
          node.position.y += Math.sin(Math.PI * e) * 260;
          node.quaternion.slerpQuaternions(a.q, fin.q, e);
          this.styleDrawable(p.d, { opacity: 1, ink: true, tint: k > 0 && k < 1 ? 0.5 : 0, width: 1.9 });
        } else {
          node.position.copy(fin.p);
          node.position.y += 400 * (1 - easeOut(k));
          node.quaternion.copy(fin.q);
          this.styleDrawable(p.d, { opacity: clamp01((t - delay) / 0.3), ink: true, tint: 0, width: 1.9 });
        }
      } else if (m.kind === "layout") {
        const a = this.layout.get(p.item.key);
        if (!a) {
          node.visible = false;
          continue;
        }
        node.visible = true;
        visibleParts.add(p);
        node.position.copy(a.p);
        node.quaternion.copy(a.q);
        this.styleDrawable(p.d, { opacity: hl && !lit ? 0.35 : 1, ink: true, tint: lit || hover ? 0.85 : 0, width: lit || hover ? 2.3 : 1.8 });
      } else if (m.kind === "part") {
        const first = this.parts.find((x) => x.item.ref === m.ref);
        node.visible = first === p;
        if (first === p) {
          visibleParts.add(p);
          node.position.set(0, 0, 0);
          node.quaternion.identity();
          this.styleDrawable(p.d, { opacity: 1, ink: true, tint: 0, width: 2 });
        }
      } else {
        node.visible = true;
        visibleParts.add(p);
        const fin = this.finalXf.get(p)!;
        node.position.copy(fin.p);
        node.quaternion.copy(fin.q);
        const oi = m.kind === "assembled" ? this.openOf.get(p.item.key) : undefined;
        if (oi !== undefined && this.opens[oi].k > 0) {
          const o = this.opens[oi], e = easeInOut(o.k);
          if (o.slide) node.position.addScaledVector(o.slide, e);
          if (o.hinge) {
            const q = this.openQ.setFromAxisAngle(o.hinge.axis, o.hinge.angle * e);
            node.position.sub(o.hinge.at).applyQuaternion(q).add(o.hinge.at);
            node.quaternion.premultiply(q);
          }
        }
        // x-ray: faint panels that don't hide what's behind them, so the fittings inside show
        const x = m.kind === "assembled" && this.xray;
        this.styleDrawable(p.d, { opacity: x ? 0.16 : 1, ink: true, tint: hover || lit ? 0.6 : 0, width: x ? 1.3 : 1.9, depth: x ? false : undefined });
      }
    }

    // hardware
    for (const h of this.hws) {
      const it = h.item;
      let vis = false;
      if (m.kind === "step") {
        vis = it.step <= sIdx && (h.parent ? visibleParts.has(h.parent) : it.scene === scene);
      } else if (m.kind === "assembled") vis = !!h.parent && (this.xray || (!it.wall && this.outside.has(h)));
      else if (m.kind === "intro") vis = t > this.stepEnd - 0.7 && !it.wall && this.outside.has(h);
      h.holder.visible = vis;
      if (!vis) continue;
      const loose = this.isLoose(h);
      if (h.loose) {
        h.d.root.visible = !loose;
        h.loose.d.root.visible = loose;
      }
      const d = loose ? h.loose!.d : h.d;
      const isNew = m.kind === "step" && it.step === sIdx;
      // a new fitting appears at its turn, sliding in when it travels and fading in where it sits when it doesn't
      if (isNew) {
        const d0 = this.delayOf(h);
        const k = clamp01((t - d0) / HW_DUR);
        const e = easeInOut(k);
        h.inner.position.set(0, it.travel * (1 - e), 0);
        let ang = (it.spin ?? 0) * Math.PI * 2 * e;
        if (it.turn) ang += it.turn * easeInOut(clamp01((t - d0 - HW_DUR) / CAM_TURN));
        // clockwise as you look at it: local +Y points out of the surface toward you, so a negative angle
        h.inner.quaternion.setFromAxisAngle(Y, -ang);
        const op = clamp01((t - d0) / 0.15) * fadeOut;
        this.styleDrawable(d, { opacity: op, ink: true, tint: 0, width: 1.6 });
      } else {
        h.inner.position.set(0, 0, 0);
        h.inner.quaternion.setFromAxisAngle(Y, -((it.spin ?? 0) * Math.PI * 2 + (it.turn ?? 0)));
        const lit = this.highlight?.has(it.ref) ?? false;
        // in a step, a fitting already on a part shows only as much as that part does: one fading in (on the step's
        // own pieces, or coming over from the prep table) brings its fittings with it
        const op = m.kind === "intro" ? clamp01((t - this.stepEnd + 0.7) / 0.5) : m.kind === "step" && h.parent && !lit ? h.parent.d.opacity : 1;
        this.styleDrawable(d, { opacity: op, ink: isNew || lit || m.kind !== "step", tint: lit ? 0.8 : 0, width: lit ? 1.7 : 1.25 });
      }
      // a wall step's piece off the wall: plugs on it stay in the wall, loose fittings go with it (in the holder's frame)
      // (P: the holder's place in the root frame with its part unmoved; the inner group gets P^-1 X P, X the move or its undo)
      const stay = !!away && this.away!.stay.has(h);
      if (stay || (away && this.away!.ride.has(h))) {
        const fin = h.parent && this.stepXf.get(h.parent)?.fin;
        h.holder.updateMatrix();
        const P = tmpM.compose(fin ? fin.p : tmpV.set(0, 0, 0), fin ? fin.q : IDENTITY, ONE).multiply(h.holder.matrix);
        const X = stay ? tmpM2.copy(this.awayM).invert() : tmpM2.copy(this.awayM);
        h.inner.updateMatrix();
        X.multiply(P).multiply(h.inner.matrix).premultiply(P.invert());
        X.decompose(h.inner.position, h.inner.quaternion, tmpScale);
      }
    }

    // wall
    if (this.wall) {
      const on = !!step?.wall;
      this.wall.on += ((on ? 1 : 0) - this.wall.on) * (1 - Math.exp(-this.frameDt * 7.5));
      this.wall.node.visible = this.wall.on > 0.02;
      this.styleDrawable(this.wall.d, { opacity: this.wall.on * 0.9, ink: false, tint: 0, width: 1.2 });
    }
  }

  /** Eases anything that was caught mid-move when the mode changed from where it was to where it now belongs. */
  private blendCarry() {
    const e = easeInOut(this.carryT);
    for (const [obj, from] of this.carry) {
      if (!obj.visible) continue;
      obj.position.lerpVectors(from.p, obj.position, e);
      obj.quaternion.slerpQuaternions(from.q, obj.quaternion.clone(), e);
    }
  }

  private introOrderCache = new Map<string, number>();
  private introOrder(p: PNode) {
    if (!this.introOrderCache.size) {
      const sorted = [...this.parts].sort((a, b) => {
        const sa = a.item.states[a.item.states.length - 1].step, sb = b.item.states[b.item.states.length - 1].step;
        return sa - sb || a.item.states[a.item.states.length - 1].delay - b.item.states[b.item.states.length - 1].delay;
      });
      sorted.forEach((x, i) => this.introOrderCache.set(x.item.key, i));
    }
    return this.introOrderCache.get(p.item.key) ?? 0;
  }

  private camAngles() {
    let az = this.az, el = this.el0;
    // the finished piece from its own side (a bed with its drawers on the left)
    if (this.mode.kind === "intro" || this.mode.kind === "assembled") az = this.plan?.view?.az ?? az;
    if (this.mode.kind === "layout") {
      az = 0.22;
      el = 1.0;
    }
    if (this.mode.kind === "assembled" && this.mode.view) {
      az = this.mode.view.az;
      el = this.mode.view.el;
    }
    // eases in from still, so the drawing never jumps when the turning starts
    if (this.mode.kind === "assembled" && this.mode.turntable) az += Math.sin(this.turnT / 3.2) * 0.32 * easeInOut(clamp01(this.turnT / 2.5));
    if (this.mode.kind === "part") {
      az = 0.7;
      el = 0.5;
    }
    if (this.mode.kind === "step") {
      const st = this.plan?.steps[this.mode.index];
      az += st?.turn ?? 0;
      el = st?.el ?? el;
    }
    return { az, el };
  }

  private updateCamera(dt: number) {
    {
      const want = this.camAngles();
      if (!this.camReady || dt === 0) {
        this.camAz = want.az;
        this.camEl = want.el;
      } else {
        const g = 1 - Math.exp(-dt * 5);
        this.camAz += (want.az - this.camAz) * g;
        this.camEl += (want.el - this.camEl) * g;
      }
    }
    if (this.autoReset && !this.dragging) {
      const k = dt === 0 ? 1 : 1 - Math.exp(-dt * 4);
      this.userAz += (0 - this.userAz) * k;
      this.userEl += (0 - this.userEl) * k;
      this.userZoom += (1 - this.userZoom) * k;
    }
    const az = this.camAz + this.userAz, el = Math.max(0.05, Math.min(1.45, this.camEl + this.userEl));
    const dir = camDir(az, el);
    const right = new THREE.Vector3().crossVectors(Y, dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, right).normalize();
    // fit
    const pts = this.frameLocal;
    let minR = Infinity, maxR = -Infinity, minU = Infinity, maxU = -Infinity;
    const center = new THREE.Vector3();
    const w = new THREE.Vector3();
    if (pts.length) {
      for (const c of pts) {
        w.copy(c).applyMatrix4(this.root.matrixWorld);
        const r = w.dot(right), u = w.dot(up);
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
      }
    } else {
      minR = minU = -500;
      maxR = maxU = 500;
    }
    const aspect = this.w / this.h;
    const mob = this.mob;
    const k = this.mode.kind;
    const m = this.opts.margins ?? { t: 0, r: 0, b: 0, l: 0 };
    let mT = 40, mR = 40, mB = 40, mL = 40;
    if (this.opts.offscreen) {
      const pad = Math.round(Math.min(this.w, this.h) * 0.07);
      mT = mR = mB = mL = k === "part" ? 4 : pad;
    } else if (k === "step") {
      const co = this.callout && this.focuses.length ? this.callout.size + (mob ? 24 : 56) : 0;
      mT = (mob ? 70 : 96) + m.t;
      mL = (mob ? 24 : 36) + m.l;
      mB = this.bottomBar();
      mR = Math.max(mob ? 24 : 36, co * (mob ? 0.55 : 1)) + m.r;
    } else if (k === "part") {
      mT = mR = mB = mL = 4;
    } else if (k === "layout") {
      mT = mob ? 30 : 60;
      mB = mob ? 40 : 70;
      mL = mR = mob ? 16 : 40;
    } else {
      mT = (mob ? 36 : 70) + m.t;
      mB = (mob ? 36 : 70) + m.b;
      mL = (mob ? 24 : 70) + m.l;
      mR = (mob ? 24 : 70) + m.r;
    }
    const fit = (l: number, t: number, r: number, b: number) => {
      const aw = Math.max(60, this.w - l - r), ah = Math.max(60, this.h - t - b);
      return { l, t, aw, ah, s: Math.max((maxR - minR) / aw, (maxU - minU) / ah, 0.05) };
    };
    // the fittings box covers the top left: keep the drawing either below it or to its right
    const starts: [number, number][] = [[mL, mT]];
    if (k === "step" && this.cornerItems) {
      const box = this.cornerBox();
      starts.splice(0, 1, [mL, Math.max(mT, box.h)], [Math.max(mL, box.w), mT]);
    }
    let best = fit(mL, mT, mR, mB);
    let first = true;
    for (const [l, t] of starts) {
      const c = fit(l, t, mR, mB);
      if (first || c.s < best.s) best = c;
      first = false;
      if (k === "step" && this.callout && this.focuses.length) {
        // leave the circles room at the top right, or keep the drawing below it
        const below = fit(l, Math.max(t, this.callout.size + 34), (mob ? 24 : 36) + m.r, mB);
        if (below.s < best.s) best = below;
      }
    }
    mL = best.l;
    mT = best.t;
    const availW = best.aw, availH = best.ah;
    const scale = best.s * (k === "part" ? 1.04 : 1.06);
    let halfH = (scale * this.h) / 2;
    const offX = mL + availW / 2 - this.w / 2, offY = mT + availH / 2 - this.h / 2;
    const cr = (minR + maxR) / 2 - offX * scale * this.userZoom, cu = (minU + maxU) / 2 + offY * scale * this.userZoom;
    void aspect;
    halfH = Math.max(halfH, 60) * this.userZoom;
    center.copy(right).multiplyScalar(cr).addScaledVector(up, cu);
    // keep depth component around the bbox centre
    if (pts.length) {
      const box = new THREE.Box3();
      for (const c of pts) box.expandByPoint(w.copy(c).applyMatrix4(this.root.matrixWorld));
      const bc = box.getCenter(new THREE.Vector3());
      center.addScaledVector(dir, bc.dot(dir));
    }
    if (!this.camReady || dt === 0) {
      this.camTarget.copy(center);
      this.camHalf = halfH;
      this.camReady = true;
    } else {
      const k = 1 - Math.exp(-dt * 4.2);
      this.camTarget.lerp(center, k);
      this.camHalf += (halfH - this.camHalf) * k;
    }
    const cam = this.camera;
    cam.left = -this.camHalf * aspect;
    cam.right = this.camHalf * aspect;
    cam.top = this.camHalf;
    cam.bottom = -this.camHalf;
    cam.position.copy(this.camTarget).addScaledVector(dir, 8000);
    cam.up.copy(Y);
    cam.lookAt(this.camTarget);
    cam.near = 10;
    cam.far = 30000;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /* ---------------- render ---------------- */

  private setRes(w: number, h: number) {
    const dpr = this.renderer.getPixelRatio();
    const set = (d: Drawable) => {
      for (const l of d.lines) l.resolution.set(w, h);
      for (const l of d.thin) l.resolution.set(w, h);
      for (const hm of d.hulls) hm.uniforms.uRes.value.set(w, h);
    };
    void dpr;
    this.parts.forEach((p) => set(p.d));
    this.hws.forEach((x) => {
      set(x.d);
      if (x.loose) set(x.loose.d);
    });
    if (this.wall) set(this.wall.d);
  }

  render() {
    this.setRes(this.w, this.h);
    this.renderer.render(this.scene, this.camera);
    if (!this.overlay) return;
    this.updateOverlay();
    this.renderCallout();
  }

  /** Render once at a size and return a PNG data URL (offscreen stages). */
  snapshot(w: number, h: number, o: Pick<Look, "at" | "hideNew"> = {}) {
    this.resize(w, h);
    this.camReady = false;
    this.rootReady = false;
    // `at`: a moment in the step (seconds) instead of its end. `hideNew` leaves out what fades in during the step (new
    // fittings, and parts that arrive rather than move), so scripts/qa/snapshots.mjs can check that it doesn't show yet
    if (o.at !== undefined) this.t = o.at;
    this.tick(0);
    if (o.hideNew && this.mode.kind === "step") {
      const s = this.mode.index;
      for (const h of this.hws) if (h.item.step === s && !h.item.preset) h.holder.visible = false;
      for (const [p, xf] of this.stepXf) if (xf.st.step === s && !xf.from) p.node.visible = false;
    }
    this.setRes(w, h);
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  /** Image coordinates of a point given in the plan's assembled frame, for the last render. */
  locate(p: Vec3) {
    const v = new THREE.Vector3(...p);
    this.root.updateMatrixWorld(true);
    this.root.localToWorld(v);
    return this.project(v);
  }

  private project(v: THREE.Vector3) {
    const p = v.clone().project(this.camera);
    return { x: ((p.x + 1) / 2) * this.w, y: ((1 - p.y) / 2) * this.h };
  }

  private updateOverlay() {
    const plan = this.plan;
    if (!plan || !this.overlay) return;
    const m = this.mode;
    const t = this.t;
    const step = this.step;
    const ns = "http://www.w3.org/2000/svg";
    this.overlay.setAttribute("viewBox", `0 0 ${this.w} ${this.h}`);

    // arrows for parts flying in
    const wanted: { d: string; o: number }[] = [];
    const arrowKeys = new Set<string>();
    const wantedLabels = new Map<string, { x: number; y: number; text: string; sub?: string; o: number; lit: boolean }>();
    if (m.kind === "step" && step) {
      const fade = this.opts.loop !== false && t > this.stepEnd + this.hold ? 1 - clamp01((t - this.stepEnd - this.hold) / FADE) : 1;
      for (const p of this.parts) {
        if (!p.node.visible) continue;
        const { st, prev } = this.stateAt(p, m.index);
        if (!st || st.step !== m.index) continue;
        const akey = st.from ? st.from.join(",") + "@" + st.delay.toFixed(2) : "";
        if (st.from && !(prev && prev.scene === st.scene) && !arrowKeys.has(akey)) {
          arrowKeys.add(akey);
          const fin = new THREE.Vector3(...st.pos);
          const from = new THREE.Vector3(...st.from);
          const len = from.length();
          if (len > 60) {
            const k = (t - this.late(st.delay)) / PART_DUR;
            const o = (k < 0 ? clamp01(1 + k * 4) : k < 0.75 ? 1 : clamp01(1 - (k - 0.75) * 4)) * fade;
            if (o > 0.01) {
              const a = this.root.localToWorld(fin.clone().addScaledVector(from, 1.12));
              const b = this.root.localToWorld(fin.clone().addScaledVector(from, 0.42));
              const pa = this.project(a), pb = this.project(b);
              const dd = Math.hypot(pb.x - pa.x, pb.y - pa.y);
              if (dd > 26) wanted.push({ d: arrowPath(pa, pb, Math.min(1, dd / 60)), o });
            }
          }
        }
        if (this.labelLayer && !p.type.extra && this.typeFirst.get(p.type.id) === m.index) {
          const k = clamp01((t - this.late(st.delay) - PART_DUR * 0.55) / 0.3) * fade;
          if (!wantedLabels.has(p.type.id) && k > 0) {
            const c = new THREE.Vector3();
            p.node.getWorldPosition(c);
            const sp = this.project(c);
            wantedLabels.set(p.type.id, { x: sp.x, y: sp.y, text: p.type.label, o: k, lit: this.highlight?.has(p.type.id) ?? false });
          }
        }
      }
    }
    if (m.kind === "layout" && this.labelLayer) {
      const counts = new Map<string, number>();
      this.parts.forEach((p) => counts.set(p.type.id, (counts.get(p.type.id) ?? 0) + 1));
      for (const p of this.parts) {
        if (!p.node.visible || wantedLabels.has(p.type.id) || p.type.extra) continue;
        const c = new THREE.Vector3();
        p.node.getWorldPosition(c);
        const sp = this.project(c);
        const n = counts.get(p.type.id) ?? 1;
        wantedLabels.set(p.type.id, { x: sp.x, y: sp.y, text: p.type.label, sub: n > 1 ? `${n}×` : undefined, o: 1, lit: this.highlight?.has(p.type.id) ?? false });
      }
    }
    while (this.arrows.length < wanted.length) {
      const a = document.createElementNS(ns, "path") as SVGPathElement;
      a.setAttribute("class", "arrow");
      this.overlay.insertBefore(a, this.overlay.firstChild);
      this.arrows.push(a);
    }
    this.arrows.forEach((a, i) => {
      const w = wanted[i];
      if (!w) {
        a.style.opacity = "0";
        return;
      }
      a.setAttribute("d", w.d);
      a.style.opacity = String(w.o);
    });

    // labels
    if (this.labelLayer) {
      for (const [id, el] of this.labels) {
        if (!wantedLabels.has(id)) {
          el.remove();
          this.labels.delete(id);
        }
      }
      for (const [id, l] of wantedLabels) {
        let el = this.labels.get(id);
        if (!el) {
          el = document.createElement("div");
          el.className = "stage-label";
          this.labelLayer.appendChild(el);
          this.labels.set(id, el);
        }
        const html = `<b>${esc(l.text)}</b>${l.sub ? `<span>${esc(l.sub)}</span>` : ""}`;
        if (el.innerHTML !== html) el.innerHTML = html;
        el.style.transform = `translate(${l.x}px, ${l.y}px) translate(-50%, -50%) scale(${0.7 + 0.3 * l.o})`;
        el.style.opacity = String(l.o);
        el.classList.toggle("lit", l.lit);
      }
    }

    // dimension lines on the cover
    this.updateDims();

    // square check
    if (this.squareEls.length) {
      const on = step?.check === "square";
      const [d1, d2, eq] = this.squareEls;
      if (on && plan) {
        const fin = this.extents.get("final")!;
        const box = new THREE.Box3().setFromPoints(fin);
        const z = box.min.z;
        const cs = [
          new THREE.Vector3(box.min.x + 30, box.min.y + 30, z),
          new THREE.Vector3(box.max.x - 30, box.max.y - 30, z),
          new THREE.Vector3(box.max.x - 30, box.min.y + 30, z),
          new THREE.Vector3(box.min.x + 30, box.max.y - 30, z),
        ].map((v) => this.project(this.root.localToWorld(v)));
        const k = easeInOut(clamp01((t - 0.3) / 1.2));
        const seg = (a: { x: number; y: number }, b: { x: number; y: number }) => {
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          const ax = mx + (a.x - mx) * k, ay = my + (a.y - my) * k, bx = mx + (b.x - mx) * k, by = my + (b.y - my) * k;
          return doubleArrow({ x: ax, y: ay }, { x: bx, y: by });
        };
        d1.setAttribute("d", seg(cs[0], cs[1]));
        d2.setAttribute("d", seg(cs[2], cs[3]));
        const cx = (cs[0].x + cs[1].x) / 2, cy = (cs[0].y + cs[1].y) / 2;
        eq.setAttribute("transform", `translate(${cx} ${cy}) scale(${k})`);
        for (const e of this.squareEls) (e as SVGElement).style.opacity = String(k > 0 ? 1 : 0);
      } else for (const e of this.squareEls) (e as SVGElement).style.opacity = "0";
    }
  }

  private updateDims() {
    const m = this.mode;
    const on = m.kind === "assembled" && !!m.dims && this.plan;
    if (!on) {
      if (this.dimsEl) this.dimsEl.style.opacity = "0";
      return;
    }
    const ns = "http://www.w3.org/2000/svg";
    if (!this.dimsEl) {
      this.dimsEl = document.createElementNS(ns, "g") as SVGGElement;
      this.dimsEl.setAttribute("class", "dims");
      this.overlay!.appendChild(this.dimsEl);
    }
    // what's in the box, as drawn (not a mattress or the wall): the arrows and their numbers measure the same thing
    const fin = this.parts.filter((p) => !p.type.extra).flatMap((p) => this.corners(p, p.item.final.pos, p.item.final.rot));
    if (!fin.length) return;
    const box = new THREE.Box3().setFromPoints(fin);
    const cm = (a: number, b: number) => Math.round((b - a) / 10);
    // the maker's own size when the drawing agrees (within rounding and the glides); the drawing's when it doesn't
    // (a table drawn extended). A recipe's size is the manual's printed one, always shown: it can take in what the
    // body drawn here leaves out (a coat rack's hooks)
    const own = this.plan!.spec.size;
    const printed = !!this.plan!.spec.recipe?.sized;
    const pick = (drawn: number, given: number) => (printed || Math.abs(drawn - given) <= 2 ? given : drawn);
    const size = { w: pick(cm(box.min.x, box.max.x), own.w), h: pick(cm(box.min.y, box.max.y), own.h), d: pick(cm(box.min.z, box.max.z), own.d) };
    const k = easeInOut(clamp01((this.t - 0.2) / 0.9));
    const sz = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
    const off = sz * 0.07;
    const P = (x: number, y: number, z: number) => this.project(this.root.localToWorld(new THREE.Vector3(x, y, z)));
    // four dimension lines, each an extension path, the line with its arrow heads and a label: made once, then
    // only their attributes change as the turntable turns (no new markup every frame)
    if (this.dimsEl.childElementCount !== 12) {
      this.dimsEl.innerHTML = "";
      for (let i = 0; i < 4; i++) {
        for (const cls of ["ext", "dim"]) {
          const el = document.createElementNS(ns, "path");
          el.setAttribute("class", cls);
          this.dimsEl.appendChild(el);
        }
        this.dimsEl.appendChild(document.createElementNS(ns, "text"));
      }
    }
    const kids = this.dimsEl.children;
    const line = (i: number, a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, o: THREE.Vector3Tuple, label: string, side: number, seen = 1) => {
      const a0 = P(...a), b0 = P(...b);
      const a1 = P(a[0] + o[0], a[1] + o[1], a[2] + o[2]), b1 = P(b[0] + o[0], b[1] + o[1], b[2] + o[2]);
      const mx = (a1.x + b1.x) / 2, my = (a1.y + b1.y) / 2;
      const ax = mx + (a1.x - mx) * k, ay = my + (a1.y - my) * k, bx = mx + (b1.x - mx) * k, by = my + (b1.y - my) * k;
      const dx = b1.x - a1.x, dy = b1.y - a1.y, L = Math.hypot(dx, dy) || 1;
      const ux = dx / L, uy = dy / L, h = 7;
      const head = (x: number, y: number, s2: number) => `M${x + s2 * ux * h + uy * h * 0.55} ${y + s2 * uy * h - ux * h * 0.55} L${x} ${y} L${x + s2 * ux * h - uy * h * 0.55} ${y + s2 * uy * h + ux * h * 0.55}`;
      const ext = `M${a0.x} ${a0.y} L${a1.x + (a1.x - a0.x) * 0.25} ${a1.y + (a1.y - a0.y) * 0.25} M${b0.x} ${b0.y} L${b1.x + (b1.x - b0.x) * 0.25} ${b1.y + (b1.y - b0.y) * 0.25}`;
      const lx = mx - uy * 16 * side, ly = my + ux * 16 * side;
      const [e, d, t] = [kids[i * 3], kids[i * 3 + 1], kids[i * 3 + 2]] as SVGElement[];
      e.setAttribute("d", ext);
      e.style.opacity = String(k * 0.6 * seen);
      // the arrow heads grow in with the line instead of popping on at the end
      const hs = clamp01((k - 0.85) / 0.15);
      d.setAttribute("d", `M${ax} ${ay} L${bx} ${by} ${hs > 0 ? head(ax, ay, hs) + head(bx, by, -hs) : ""}`);
      d.style.opacity = String(seen);
      t.setAttribute("x", String(lx));
      t.setAttribute("y", String(ly + 5));
      t.style.opacity = String(clamp01((k - 0.6) / 0.4) * seen);
      if (t.textContent !== label) t.textContent = label;
    };
    const { min, max } = box;
    // the height stands at the taller end (a bed's headboard, at the back); a bed's lower foot board gets its own
    // height, as drawn: the maker's page doesn't give it
    let back = -Infinity, front = -Infinity; // the top of each end
    for (const v of fin) {
      if (v.z - min.z < 40) back = Math.max(back, v.y);
      if (max.z - v.z < 40) front = Math.max(front, v.y);
    }
    const s = back > front + 1 ? -1 : 1; // which end is taller: -1 the back, 1 the front
    const [hi, lo, low] = s < 0 ? [min.z, max.z, front] : [max.z, min.z, back];
    // a line along an edge is behind the product when no face meeting at that edge turns toward the camera: it then
    // runs through the drawing, so it fades out there and back in as the turntable swings or the view is dragged
    const view = this.camera.getWorldDirection(new THREE.Vector3()).negate().applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()).invert());
    const facing = (xSign: number, zSign: number) => Math.max(xSign * view.x, zSign * view.z);
    const shown = (f: number) => clamp01((f + 0.05) / 0.2);
    // the width along the front, the depth down the right (the floor's underside never faces the camera)
    line(0, [min.x, min.y, max.z], [max.x, min.y, max.z], [0, -off * 0.2, off], `${Math.round(size.w)} cm`, 1, shown(view.z));
    line(1, [max.x, min.y, max.z], [max.x, min.y, min.z], [off, -off * 0.2, 0], `${Math.round(size.d)} cm`, 1, shown(view.x));
    // of the taller end's two corners, the one facing the camera when the product first shows (a chair's back right,
    // not its far back left); picked once, then only faded
    if (this.dimSide?.plan !== this.plan) this.dimSide = { plan: this.plan, x: facing(-1, s) >= facing(1, s) ? -1 : 1 };
    const sx = this.dimSide.x, xs = sx < 0 ? min.x : max.x;
    // a corner shows its height only on the outline (one of its faces toward the camera): with neither it is
    // behind the product, with both it is the near corner and the line would cross the product's front
    const seen = (zSign: number) => shown(facing(sx, zSign)) * (1 - shown(Math.min(sx * view.x, zSign * view.z)));
    line(2, [xs, min.y, hi], [xs, max.y, hi], [sx * off, 0, s * off * 0.3], `${Math.round(size.h)} cm`, sx, seen(s));
    if (this.plan!.spec.archetype === "bed" && max.y - low > 50) line(3, [xs, min.y, lo], [xs, low, lo], [sx * off, 0, -s * off * 0.3], `${cm(min.y, low)} cm`, sx, seen(-s));
    else for (const e of [...kids].slice(9)) (e as SVGElement).style.opacity = "0";
    this.dimsEl.style.opacity = "1";
  }

  /**
   * Where the step's zoom circles go (radius r): each fitting type's spot on screen, every fitting of the step, and the
   * circles placed beside their spots. Makes the circles' elements as needed.
   */
  private layoutCallouts(r: number) {
    const co = this.callout!;
    const fs = this.mode.kind === "step" ? this.focuses : [];
    while (co.items.length < fs.length) {
      co.items.push(this.makeCalloutItem());
      co.drawn = 0; // sized on the next render
    }
    const worlds = fs.map((f) => this.root.localToWorld(this.focusAt(f)));
    const spots = worlds.map((w) => this.project(w));
    const fits = this.stepFits.map((v) => this.project(this.root.localToWorld(v.clone())));
    return { worlds, spots, fits, r, ...this.placeCallouts(spots, fits, r) };
  }

  /**
   * How a fitting's circle looks at it: tilted towards the main view, or straight down the fitting's axis when its own
   * part is in the way of that. `depth`: how far in front of the fitting it draws; `hide`: the other parts within it,
   * which the circle leaves out; `own`: its own part still covers it (a counterbore), drawn see-through.
   */
  private blockers(f: Focus) {
    // worked out again only while parts move or fade, or when the camera or the model turns
    const q = this.root.quaternion, look = this.look();
    const key = [look.x, look.y, look.z, q.x, q.y, q.z, q.w].map((v) => v.toFixed(3)).join() + (this.t < this.partsEnd ? this.t : "") + this.solidParts().length;
    if (f.seen?.key !== key) f.seen = { key, v: this.blockersNow(f, look) };
    return f.seen.v;
  }
  private blockersNow(f: Focus, look: THREE.Vector3) {
    const dirW = f.dir.clone().applyQuaternion(this.root.quaternion).normalize();
    const tip = this.root.localToWorld(this.focusAt(f).addScaledVector(f.dir, -f.out));
    const depth = Math.max(120, f.size * 2.2);
    const solid = this.solidParts();
    // a part the tip is inside: the circle draws it from within (a bolt head where two parts meet)
    const within = new Set(solid.filter((p) => insidePart(p.type, p.node.worldToLocal(tip.clone()).toArray(), 0.5)));
    const from = (view: THREE.Vector3) => {
      this.circleRay.set(tip.clone().addScaledVector(view, -depth), view);
      this.circleRay.far = depth - 2;
      const meshes = solid.flatMap((p) => p.d.meshes);
      // both sides: the circle's camera can start inside a part, seeing it from within
      const sides = meshes.map((m) => [m.material as THREE.Material, (m.material as THREE.Material).side] as const);
      for (const [mat] of sides) mat.side = THREE.DoubleSide;
      const hit = new Set(this.circleRay.intersectObjects(meshes, false).map((h) => h.object));
      for (const [mat, side] of sides) mat.side = side;
      const parts = solid.filter((p) => within.has(p) || p.d.meshes.some((m) => hit.has(m)));
      return { view, dirW, depth, own: !!f.parent && parts.includes(f.parent), hide: parts.filter((p) => p !== f.parent) };
    };
    const tilted = from(dirW.clone().multiplyScalar(0.85).addScaledVector(look, 0.55).normalize());
    if (!tilted.own) return tilted;
    const straight = from(dirW);
    return straight.own ? tilted : straight;
  }
  private circleRay = new THREE.Raycaster();
  /** Where a circle's fitting is now (root frame): off the wall with its piece while that stands aside for the plugs. */
  private focusAt(f: Focus) {
    const v = f.local.clone();
    const k = f.rides && this.away ? this.awayK(this.t) : 0;
    return k ? v.applyMatrix4(this.awayMove(k)) : v;
  }
  /** The main camera's looking direction. */
  private look() {
    return new THREE.Vector3().subVectors(this.camera.position, this.camTarget).normalize().negate();
  }
  /** Parts drawn solid: what the pointer picks and what stands in a circle's way. */
  private solidParts() {
    return this.parts.filter((p) => p.node.visible && p.d.opacity > 0.5);
  }

  /** The step's circle layout, for scripts/qa/callouts.mjs (through /dev/og): worked out without drawing anything. */
  calloutLayout(notes = true) {
    const co = this.callout;
    if (!co || this.mode.kind !== "step" || !this.focuses.length) return null;
    this.root.updateMatrixWorld(true);
    const { circles, fits, box, bar, r } = this.layoutCallouts(this.calloutSize(co.size, this.focuses.length) / 2);
    // circles that see their fitting only through its own part, drawn see-through there (any other part in the way is
    // left out of the circle): a counterbore, or a fitting placed inside its part
    const blind = (notes ? this.focuses : [])
      .filter((f) => f.hw && this.blockers(f).own)
      .map((f) => this.plan!.hardware.find((x) => x.id === f.hw!.item.ref)!.name);
    return { w: this.w, h: this.h, r, circles, fits, box, bar, blind };
  }

  private renderCallout() {
    const co = this.callout;
    if (!co) return;
    const t = this.t;
    const fs = this.mode.kind === "step" ? this.focuses : [];
    if (!fs.length) {
      for (const c of co.items) {
        c.visible = 0;
        c.wrap.style.visibility = "hidden";
        c.leader.style.opacity = c.dot.style.opacity = "0";
      }
      return;
    }
    const s = this.calloutSize(co.size, fs.length);
    const { worlds, spots, circles } = this.layoutCallouts(s / 2);
    if (co.drawn !== s) {
      co.drawn = s;
      co.renderer.setSize(s, s, false);
      for (const c of co.items) {
        c.canvas.width = c.canvas.height = co.renderer.domElement.width;
        c.wrap.style.width = c.wrap.style.height = s + "px";
        c.svg.setAttribute("viewBox", `0 0 ${s} ${s}`);
      }
    }

    // switched over for the close-ups on the first circle that shows, and back after the last
    let shadow: boolean | null = null;
    co.items.forEach((c, i) => {
      const f = fs[i];
      // each circle comes in as its fitting starts and stays until the step starts over
      const target = f ? clamp01((t - f.delay + 0.5) / 0.4) : 0;
      c.visible = this.snapCallouts ? target : c.visible + (target - c.visible) * 0.18;
      const show = !!f && c.visible > 0.02;
      c.wrap.style.visibility = show ? "visible" : "hidden";
      c.leader.style.opacity = c.dot.style.opacity = String(show ? c.visible : 0);
      if (!show) return;
      if (shadow === null) {
        shadow = this.shadow.visible;
        this.shadow.visible = false;
        this.setRes(s, s);
        if (this.wall) this.wall.node.visible = this.wall.on > 0.02;
      }
      const sp = spots[i], { x: cx, y: cy } = circles[i];
      c.wrap.style.opacity = String(c.visible);
      c.wrap.style.transform = `translate(${cx - s / 2}px, ${cy - s / 2}px) scale(${0.85 + 0.15 * c.visible})`;

      const world = worlds[i];
      const { view, dirW, depth, hide, own } = this.blockers(f);
      const cam = co.camera;
      const half = f.size;
      cam.left = -half;
      cam.right = half;
      cam.top = half;
      cam.bottom = -half;
      cam.position.copy(world).addScaledVector(view, -900);
      cam.up.copy(Math.abs(view.y) > 0.92 ? new THREE.Vector3(0, 0, -1) : Y);
      cam.lookAt(world);
      cam.near = 900 - depth;
      cam.far = 900 + 900;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      // parts in front of the fitting are left out; its own part, when it covers it (a head sunk in a counterbore), is
      // drawn see-through, and so is the wall for a fitting that goes into it (a plug in its hole)
      for (const p of hide) p.d.root.visible = false; // the part only: the fittings on it stay (a wall bracket under a desk top)
      const d = f.parent ? (own ? f.parent.d : null) : f.hw?.item.wall ? this.wall?.d : null;
      const undo: (() => void)[] = [];
      if (d) {
        for (const m of d.faces) {
          const [o, w] = [m.uniforms.uOpacity.value, m.depthWrite];
          undo.push(() => ((m.uniforms.uOpacity.value = o), (m.depthWrite = w)));
          m.uniforms.uOpacity.value *= 0.3;
          m.depthWrite = false;
        }
        for (const m of [...d.lines, ...d.thin, ...d.decals]) {
          const o = m.opacity;
          undo.push(() => (m.opacity = o));
          m.opacity *= 0.4;
        }
        for (const m of d.hulls) {
          const o = m.uniforms.uOpacity.value;
          undo.push(() => (m.uniforms.uOpacity.value = o));
          m.uniforms.uOpacity.value = 0; // its dark outline shell would show through the faces
        }
      }
      co.renderer.render(this.scene, cam);
      for (const p of hide) p.d.root.visible = true;
      for (const u of undo) u();
      // copied out straight after the render, while the drawing buffer still holds it
      c.ctx.clearRect(0, 0, c.canvas.width, c.canvas.height);
      c.ctx.drawImage(co.renderer.domElement, 0, 0);

      // leader line from the spot in the main view to the circle's edge
      // (and from each other fitting it also points to)
      const ends = [sp, ...(f.also ?? []).map((v) => this.project(this.root.localToWorld(v.clone())))];
      c.leader.setAttribute("d", ends.map((p) => {
        const ang = Math.atan2(p.y - cy, p.x - cx);
        return `M${p.x} ${p.y} L${cx + Math.cos(ang) * (s / 2)} ${cy + Math.sin(ang) * (s / 2)}`;
      }).join(" "));
      c.dot.setAttribute("d", ends.map((p) => `M${p.x - 4} ${p.y} a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0`).join(" "));

      // callout arrows: insertion + rotation (none on a part's detail)
      const it = f.hw?.item;
      if (!it) {
        if (c.svg.innerHTML) c.svg.innerHTML = "";
        return;
      }
      const d0 = this.delayOf(f.hw!);
      const k = clamp01((t - d0) / HW_DUR);
      const proj = (v: THREE.Vector3) => {
        const p = v.clone().project(cam);
        return { x: ((p.x + 1) / 2) * s, y: ((1 - p.y) / 2) * s };
      };
      const a = proj(world.clone().addScaledVector(dirW, -half * 1.15));
      const b = proj(world.clone().addScaledVector(dirW, -half * 0.45));
      let html = "";
      // the push-in arrow goes once it's in; at once for a cam lock, whose turn arrow takes over
      const op1 = k < 1 ? 1 : it.turn ? 0 : clamp01(1 - (t - d0 - HW_DUR) * 2);
      if (Math.hypot(b.x - a.x, b.y - a.y) > 18) html += `<path class="arrow" style="opacity:${op1}" d="${arrowPath(a, b, 0.9)}"/>`;
      if ((it.turn ?? 0) > 0 || (it.spin ?? 0) > 0) {
        // centred on the hole and wide enough to clear what sticks out of it (a cam bolt stands ~23 mm proud)
        const p0 = proj(world), p1 = proj(world.clone().addScaledVector(dirW, -f.out));
        const rr = Math.min(s * 0.45, Math.max(Math.min(34, s * 0.2), Math.hypot(p1.x - p0.x, p1.y - p0.y) + 12));
        const tk = it.turn ? clamp01((t - d0 - HW_DUR) / CAM_TURN) : k;
        const op2 = it.turn ? (tk > 0 ? 1 : 0) : 1;
        html += `<path class="arrow turn" style="opacity:${op2}" d="${arcArrow(p0.x, p0.y, rr, -2.4 + tk * 0.4, 0.9 + tk * 0.4)}"/>`;
      }
      if (c.svg.innerHTML !== html) c.svg.innerHTML = html;
    });
    this.snapCallouts = false;
    if (shadow !== null) {
      this.shadow.visible = shadow;
      this.setRes(this.w, this.h);
    }
  }

  /**
   * Put each circle (radius r) beside its fitting's spot on screen: inside the view, clear of the step number and
   * fittings box (top left) and the buttons along the bottom (whose top is `bar`), of the circles before it and of every
   * fitting in the step. A circle keeps its place (as an offset from its spot, so it follows the drawing round) while
   * that still works. Returns the circles' centres and what they keep clear of.
   */
  private placeCallouts(spots: Pt[], fits: Pt[], r: number) {
    const items = this.callout!.items;
    const pad = 10;
    const box = this.cornerBox();
    const bar = this.h - this.bottomBar(), floor = bar - 4;
    const mid = this.project(this.camTarget);
    const placed: Pt[] = [];
    const outside = (x: number, y: number) => x - r < 0 || x + r > this.w || y - r < 0 || y + r > bar;
    const clash = (x: number, y: number) => {
      let p = Math.max(0, pad + r - x) + Math.max(0, x + r - (this.w - pad)) + Math.max(0, pad + r - y) + Math.max(0, y + r - floor);
      const qx = clamp(x, 0, box.w), qy = clamp(y, 0, box.h);
      p += Math.max(0, r + 8 - Math.hypot(x - qx, y - qy));
      for (const o of placed) p += Math.max(0, 2 * r + 14 - Math.hypot(x - o.x, y - o.y));
      // any fitting under the circle, its own type's others included (its own spot is never under it)
      let cover = 0;
      // (one inside the circle counts as much as 20 px into the margins: a longer leader line, or a circle a little
      // nearer the edge, beats hiding a fitting)
      for (const o of fits) {
        const dist = Math.hypot(x - o.x, y - o.y);
        cover += Math.max(0, r + 14 - dist) + (dist < r ? 1000 : 0);
      }
      return p * 50 + cover;
    };
    spots.forEach((sp, i) => {
      const c = items[i];
      const at = (a: number, d: number) => ({ x: sp.x + Math.cos(a) * d, y: sp.y + Math.sin(a) * d });
      const keep = c.at && at(c.at.a, c.at.d);
      // nearest first, and rather out away from the middle of the drawing than over it
      const out = Math.atan2(sp.y - mid.y, sp.x - mid.x);
      let best = { a: 0, d: 0, cost: 0, score: Infinity };
      // well clear of the piece, so the drawing stays readable; further out (a long leader line), or close in over the
      // drawing, only when every such place covers a fitting, as round a back panel nailed all round on a small screen
      for (const d of [r + 40, r + 70, r + 110, r + 160, r + 220, r + 300, r + 400, r + 520, r + 660])
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2;
          const q = at(a, d);
          const cost = clash(q.x, q.y);
          const score = cost * 10 + d + 40 * (1 - Math.cos(a - out)) + (d < r + 110 ? 250 : 0);
          if (score < best.score) best = { a, d, cost, score };
        }
      // a circle keeps its place (no jumping about as the drawing turns) until that leaves the view, covers more
      // fittings, or a clearly better place opens up: compared with what is free now, not when it was picked, since it may have been picked
      // mid-swing with every place off screen, or in the step before
      const under = (q: Pt) => fits.filter((o) => Math.hypot(q.x - o.x, q.y - o.y) < r).length;
      const bq = at(best.a, best.d);
      if (!keep || outside(keep.x, keep.y) || under(keep) > under(bq) || clash(keep.x, keep.y) > best.cost + 10) c.at = { a: best.a, d: best.d };
      placed.push(at(c.at!.a, c.at!.d));
    });
    return { circles: placed, box, bar };
  }

  /* ---------------- pointer ---------------- */

  private bindPointer() {
    const c = this.renderer.domElement;
    c.style.touchAction = "none";
    c.addEventListener("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (this.pointers.size === 2) {
        const [p1, p2] = [...this.pointers.values()];
        this.pinch0 = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        this.zoom0 = this.userZoom;
      }
      this.dragging = true;
    });
    c.addEventListener("pointermove", (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) {
        this.hoverAt(e.clientX, e.clientY);
        return;
      }
      if (this.pointers.size === 2) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [p1, p2] = [...this.pointers.values()];
        const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        if (this.pinch0 > 0) this.userZoom = Math.max(0.35, Math.min(2.5, (this.zoom0 * this.pinch0) / d));
      } else {
        const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        this.userAz -= dx * 0.0075;
        this.userEl += dy * 0.005;
        this.userEl = Math.max(-0.4, Math.min(0.95, this.userEl));
      }
      if (Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > TAP_PX && this.autoReset) {
        this.autoReset = false;
        this.opts.onUserView?.(true);
      }
      this.setHover(null);
    });
    const up = (e: PointerEvent) => {
      // a tap, not a drag, on the preview opens or closes what it lands on
      if (e.type === "pointerup" && this.pointers.size === 1 && this.mode.kind === "assembled" && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) <= TAP_PX) {
        const i = this.openAt(e.clientX, e.clientY);
        if (i !== undefined) this.toggleOpen(i);
      }
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) this.dragging = false;
      this.pinch0 = 0;
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("pointerleave", () => this.setHover(null));
    c.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey && Math.abs(e.deltaY) < 1) return;
        e.preventDefault();
        this.userZoom = Math.max(0.35, Math.min(2.5, this.userZoom * Math.exp(e.deltaY * 0.0015)));
        if (this.autoReset) {
          this.autoReset = false;
          this.opts.onUserView?.(true);
        }
      },
      { passive: false },
    );
    c.addEventListener("dblclick", () => this.resetView());
    this.tooltip = document.createElement("div");
    this.tooltip.className = "stage-tip";
    this.el.appendChild(this.tooltip);
  }

  private ray = new THREE.Raycaster();
  private pick(x: number, y: number) {
    const r = this.el.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera);
    return this.ray.intersectObjects(this.solidParts().flatMap((p) => p.d.meshes), false)[0]?.object;
  }
  /** The opening under the pointer on the preview, if any. */
  private openAt(x: number, y: number) {
    return this.openOfHit(this.pick(x, y));
  }
  private openOfHit(obj?: THREE.Object3D) {
    return this.mode.kind === "assembled" && obj ? this.openOf.get(obj.userData.key as string) : undefined;
  }
  private hoverAt(x: number, y: number) {
    if (!this.plan || matchMedia("(hover: none)").matches) return;
    const r = this.el.getBoundingClientRect();
    const obj = this.pick(x, y);
    const ref = (obj?.userData.ref as string) ?? null;
    this.setHover(ref);
    // a hand over what opens
    const cursor = this.openOfHit(obj) !== undefined ? "pointer" : "";
    if (this.renderer.domElement.style.cursor !== cursor) this.renderer.domElement.style.cursor = cursor;
    if (this.tooltip) {
      const type = ref ? this.plan.parts.find((p) => p.id === ref) : null;
      if (type && !type.extra) {
        this.tooltip.innerHTML = `<b>${esc(type.label)}</b>${esc(type.name)}`;
        this.tooltip.style.transform = `translate(${x - r.left + 14}px, ${y - r.top + 16}px)`;
        this.tooltip.style.opacity = "1";
      } else this.tooltip.style.opacity = "0";
    }
  }

  private setHover(ref: string | null) {
    if (this.hovered === ref) return;
    this.hovered = ref;
    this.opts.onHover?.(ref);
    if (!ref && this.tooltip) this.tooltip.style.opacity = "0";
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.fallback);
    this.ro?.disconnect();
    this.io?.disconnect();
    this.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    if (this.callout) {
      this.callout.renderer.dispose();
      this.callout.renderer.forceContextLoss();
      for (const c of this.callout.items) c.wrap.remove();
    }
    this.overlay?.remove();
    this.labelLayer?.remove();
    this.tooltip?.remove();
  }
}

function disposeDrawable(d: Drawable) {
  d.faces.forEach((m) => m.dispose());
  d.lines.forEach((m) => m.dispose());
  d.thin.forEach((m) => m.dispose());
  d.hulls.forEach((m) => m.dispose());
  d.decals.forEach((m) => m.dispose());
}

/** Thick manual style arrow from a to b (screen space). */
export function arrowPath(a: { x: number; y: number }, b: { x: number; y: number }, s = 1) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L;
  const px = -uy, py = ux;
  const hw = 4.2 * s + 1.5, head = 16 * s + 4, hl = Math.min(L * 0.55, 18 * s + 6);
  const bx = b.x - ux * hl, by = b.y - uy * hl;
  return [
    `M${a.x + px * hw} ${a.y + py * hw}`,
    `L${bx + px * hw} ${by + py * hw}`,
    `L${bx + (px * head) / 1.6} ${by + (py * head) / 1.6}`,
    `L${b.x} ${b.y}`,
    `L${bx - (px * head) / 1.6} ${by - (py * head) / 1.6}`,
    `L${bx - px * hw} ${by - py * hw}`,
    `L${a.x - px * hw} ${a.y - py * hw}`,
    "Z",
  ].join(" ");
}

function doubleArrow(a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L, px = -uy, py = ux;
  const h = 9;
  return `M${a.x} ${a.y} L${b.x} ${b.y} M${a.x + ux * h + px * h * 0.6} ${a.y + uy * h + py * h * 0.6} L${a.x} ${a.y} L${a.x + ux * h - px * h * 0.6} ${a.y + uy * h - py * h * 0.6} M${b.x - ux * h + px * h * 0.6} ${b.y - uy * h + py * h * 0.6} L${b.x} ${b.y} L${b.x - ux * h - px * h * 0.6} ${b.y - uy * h - py * h * 0.6}`;
}

/** Curved rotation arrow (clockwise on screen). */
export function arcArrow(cx: number, cy: number, r: number, a0: number, a1: number) {
  const w = 3.4;
  const pt = (a: number, rr: number) => `${cx + Math.cos(a) * rr} ${cy + Math.sin(a) * rr}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const tip = a1 + 0.42;
  return [
    `M${pt(a0, r - w)}`,
    `A${r - w} ${r - w} 0 ${large} 1 ${pt(a1, r - w)}`,
    `L${pt(a1, r - w - 6)}`,
    `L${pt(tip, r)}`,
    `L${pt(a1, r + w + 6)}`,
    `L${pt(a1, r + w)}`,
    `A${r + w} ${r + w} 0 ${large} 0 ${pt(a0, r + w)}`,
    "Z",
  ].join(" ");
}
