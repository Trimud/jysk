export type Vec3 = [number, number, number];

export type Archetype = "shelf" | "drawers" | "table" | "bed" | "cabinet" | "seat" | "sofa" | "custom";

export interface ShelfParams {
  style: "grid" | "bookcase" | "rack" | "screen" | "hatrack" | "stand" | "airer"; // a rack: two uprights on feet with a rail across the top; a screen: hinged panels; a hat rack on the wall; a coat stand
  cols: number;
  rows: number;
  shelves: number; // adjustable shelves (bookcase)
  fixedShelf: boolean;
  back: boolean;
  plinth: boolean;
  outer: number; // mm panel thickness of frame
  inner: number; // mm thickness of inner shelves/dividers
  wall?: boolean; // hangs on the wall instead of standing on the floor
  underframe?: number; // cm: a cube grid standing on an underframe this tall (size.h takes it in)
  inserts?: number; // a cube grid sold with this many inserts with a door, from the bottom row up
  shoes?: boolean; // a rack with a shoe shelf low down instead of a lower rail
  changing?: boolean; // a changing table: a changing top goes on last (size.h takes it in)
  rail?: boolean; // open shelving with a clothes rail under a shelf near the top
  boxUnder?: number; // cm: open shelving with this much room under the bottom shelf, for a storage box on castors
}

export interface DrawersParams {
  cols: 1 | 2;
  rows: number;
  knobs: "none" | "knob" | "bar";
  plinth: boolean;
  thickness: number;
  changing?: boolean; // a changing table: a changing top goes on last (size.h and size.d take it in)
  castors?: boolean; // stands on castors (size.h takes them in)
  free?: boolean; // low enough to stand free: not fixed to the wall (a TV bench with drawers)
  modules?: number; // a modular chest (NORDLI): this many columns of `rows` slots, split by dividers
  count?: number; // modular chests: drawers in the slots, from the bottom row up; the rest stay open
}

export interface TableParams {
  topThickness: number;
  legs: "square" | "round";
  legSize: number;
  shelf: boolean;
  attach: "screw" | "plate" | "apron";
  round?: boolean; // round top, size.w is the diameter
  leaves?: number; // a drop-leaf table: 1 or 2 hinged leaves; size.w is the width with them up
  leaf?: number; // cm, width of each leaf
  gate?: boolean; // a gateleg table: each leaf rests on a gate leg that swings out from the frame
  hinges?: boolean; // the leaves come loose and are screwed on with hinges
  ell?: number; // cm: a corner desk, an L-shaped top this deep along each wall (size.w and size.d are its legs)
  drawers?: number; // drawers side by side under the top, in guides between the rails
  knobs?: "none" | "knob" | "bar"; // on the drawer fronts
  mirror?: number; // cm: a dressing table's mirror, standing at the back of the top (size.h takes it in)
  frame?: number; // cm: a low desk whose top sits between two storage frames this wide (TROFAST)
  boxes?: number; // boxes in each of those frames
  shelvesIn?: boolean; // shelves in the frames instead of boxes
  levels?: number; // shelves under the top, evenly up the legs (a trolley's tiers); one when it isn't set
  riser?: boolean; // a laptop or monitor stand: a top on two side panels
  rack?: number; // cm: a rack rising from the back of the top, two posts and a rail with hooks (size.h takes it in)
  seat?: boolean; // a bench or stool built like a table: the top is its seat
  inner?: boolean; // the shelf fits between the legs, screwed through them
}

export interface BedParams {
  mattressW: number; // cm
  mattressL: number; // cm
  headH: number; // cm
  footH: number; // cm, 0 for none
  slats: number;
  centerBeam: boolean;
  type?: "cot" | "bunk" | "loft" | "daybed"; // a cot with barred sides, two beds stacked on posts, one bed up high, or a day-bed
  drawer?: boolean; // a cot with a drawer under the base
  under?: "pullout" | "trundle" | "boxes"; // day-beds: a bed that pulls out (with drawers), a trundle, or storage boxes on castors
  drawers?: number; // day-beds: drawers in the pull-out bed
  knobs?: "none" | "knob" | "bar"; // day-beds: on the drawer fronts
  mattresses?: number; // day-beds: mattresses that come in the box
}

export interface CabinetParams {
  fronts: "doors" | "tilt" | "sliding";
  compartments: number;
  doors: 0 | 1 | 2;
  shelves: number;
  rail: boolean;
  plinth: boolean;
  handles: "knob" | "bar" | "none";
  thickness: number;
  wall?: boolean; // hangs on the wall instead of standing on the floor
  drawers?: number; // drawers as well as doors: full-width drawers, split from the doors by a fixed shelf
  drawerAt?: "top" | "bottom"; // where the drawers are; under the doors unless it says top
  slides?: number; // sliding doors: how many, running in two tracks
  fit?: FitParams; // built around a basin, a sink or an appliance that is fitted afterwards
  corner?: CornerCab; // a kitchen corner cabinet
  lid?: { soft?: boolean }; // a box with a lid on hinges instead (storage benches); a padded lid on a footstool
  castors?: boolean; // stands on castors (size.h takes them in)
  onTop?: "bookcase" | "cabinet"; // a height extension unit: fixed on top of the bookcase or cabinet it extends
  low?: number; // cm: a shelving unit with a cabinet this high at the bottom, doors over it and open shelves above
  upstand?: number; // cm: a back panel standing up from the back of the top (size.h takes it in)
}

/**
 * A kitchen corner cabinet. An L has a leg along each wall, `depth` deep, and a door in two halves that folds at the
 * inner corner (size.w and size.d are the legs). A blind corner is one long carcass with a door at its open end;
 * the rest of its front hides behind the cabinet on the other wall.
 */
export interface CornerCab {
  shape: "l" | "blind";
  depth?: number; // cm: how deep each leg of an L is
  door?: number; // cm: how wide a blind corner's door is
  inner?: "shelf" | "carousel" | "pullout"; // what goes inside, besides the shelves
  drawer?: boolean; // a blind corner: a drawer over the door
}

/** What a fitted cabinet is built around. The guide builds the cabinet only, and says so at the end. */
export type FitUse = "basin" | "sink" | "hob" | "oven" | "ovenhob" | "fridge" | "microwave" | "hood" | "appliance" | "storage";

/** One band of a fitted cabinet's front, from the bottom up. */
export interface FitZone {
  // drawers, doors, a fixed front that doesn't open (in front of a sink), an opening for an appliance,
  // open shelves, or room at the top for a sink's own front
  kind: "drawers" | "doors" | "front" | "gap" | "open" | "apron";
  h: number; // cm of the front; 0 shares out what is left
  n?: number; // drawers in the band, doors side by side (1 or 2), or shelves when open
  shelves?: number; // shelves behind the doors
}

export interface FitParams {
  use: FitUse;
  zones: FitZone[]; // from the bottom up
  basin?: number; // cm: a wash-basin that comes in the box, this thick; size includes it, and it goes on top last
  rails?: boolean; // two rails across the top instead of a top panel
  hangFirst?: boolean; // hung on the wall before the fronts go on (wash-stands)
}

export interface SeatParams {
  kind: "stool" | "chair" | "bench" | "office" | "highchair" | "lounger" | "swivel";
  seat: "round" | "square";
  seatH: number; // cm
  backH: number; // cm (chair total height)
  stretchers: boolean;
  splay: boolean;
  arms?: boolean; // office chairs and chairs: armrests
  tray?: boolean; // highchairs: false when it comes without a tray
  rock?: boolean; // swivel easy chairs: it rocks as well
}

export interface SofaParams {
  seats: number;
  arms: "wide" | "slim" | "none";
  legs: "round" | "block";
  chaise?: "left" | "right" | "both"; // a chaise longue at that end, seen from the front; size.d is its length
  corner?: "left" | "right"; // an L: the return runs forward on that side; size.d is its length
  open?: boolean; // corner sofas: no armrest at the front of the return
  depth?: number; // cm, depth of the seat sections of a corner or chaise sofa
  reach?: number; // cm, how far a U-shaped sofa's chaise longue reaches forward (with both corner and chaise set)
  foot?: boolean; // an armchair that comes with its footstool, built after it and stood in front of it
  pouffe?: boolean; // a pouffe or footstool on its own: a padded block on four legs
  round?: boolean; // a pouffe: a padded drum instead of a block
  bed?: boolean; // a chair-bed: it folds out into a bed
  table?: number; // cm: a side table module at the right-hand end (size.w takes it in)
  // JYSK's own measurements, in cm, where the product has them (see src/lib/plan/sofaDims.ts)
  seatH?: number; // top of the seat cushions
  seatD?: number; // how deep the seat is, from the back cushions to the front edge
  armH?: number; // top of the armrests
  armW?: number; // how wide each armrest is
  backH?: number; // top of the backrest frame, under the back cushions
  legH?: number; // room under the frame
}

/** A product read from someone's own manual: parts as boxes in the assembled product, steps that add them. */
export interface CustomPart {
  id: string;
  label?: string; // the manual's own part number or letter, when short
  name: string;
  size: Vec3; // mm along x (width), y (height), z (depth) as it sits in the finished product
  pos: Vec3; // mm, centre of the part; y up from the floor, x left to right, z back to front
  shape?: "box" | "cyl";
  material?: PartMaterial;
  rot?: Vec3; // radians, when it doesn't sit square (a leaning back, a splayed leg); size is before turning
  pieces?: PartPiece[]; // drawn as these boxes and cylinders (positions from pos) instead of one box of size
  extra?: boolean; // not in the box (a mattress, the wall)
  // holes the manual draws in it that no fitting drills by itself (a slat's slot, a screw's hole coming out the far
  // side): points in the finished product (mm) on the face `n` points out of, each a ring of radius r, a slot of size,
  // or (`oval`) the oval of that size a slanted hole leaves
  holes?: { at: Vec3[]; n: Vec3; r?: number; size?: Vec3; oval?: boolean }[];
}

export interface CustomFix {
  kind: HwKind;
  count: number;
  len?: number;
  dia?: number;
  to?: string[]; // parts it goes into, when the manual says
  name?: string; // its own name when the kind's general one doesn't fit
  included?: boolean; // wall plugs and screws that come in the box (they're marked not included otherwise)
  // exactly where each one goes, when the joint finder would guess wrong: points in the finished product (mm),
  // the way each one goes in, the part it sits in and the part its other end goes into
  at?: Vec3[];
  dir?: Vec3;
  on?: string;
  mate?: string;
  twist?: number; // radians about the way it goes in (an angle bracket's tab lying flat)
  flush?: boolean; // a bolt whose head sinks level with the surface (a connector screw)
}

export interface CustomStep {
  title: string;
  detail?: string;
  add?: string[];
  fix?: CustomFix[];
  tools?: ToolId[];
  people?: 1 | 2;
  pose?: Pose;
  turn?: number; // radians the view turns round the piece, to see it from the side the manual draws it from
  page?: number; // the manual page it is drawn on
  warnings?: WarnId[];
  from?: Record<string, Vec3>; // part id -> offset it arrives from (mm), when the guess isn't right
  wait?: string[]; // parts that take fittings in this step but are joined in a later one: shown beside the build until then
  repeat?: number; // "do this twice": the same step for the other side
  kind?: StepKind;
  check?: "square";
  wall?: boolean;
  // the piece hangs on this step's wall screws (keyholes in its back): it starts the step off the wall by this much (mm),
  // the step's fittings (each with `at`) go into the bare wall, then the whole piece comes onto them
  hang?: Vec3;
}

export interface CustomParams {
  parts: CustomPart[];
  steps: CustomStep[];
  fromCover?: boolean;
}

export type TipKey =
  | "general"
  | "frame"
  | "back"
  | "shelves"
  | "drawers"
  | "doors"
  | "legs"
  | "slats"
  | "cushions"
  | "anchor";

export interface ProductSpec {
  name: string;
  variant: string;
  category: string;
  archetype: Archetype;
  size: { w: number; h: number; d: number }; // cm
  minutes: number;
  people: 1 | 2;
  difficulty: 1 | 2 | 3;
  material?: string;
  shelf?: Partial<ShelfParams>;
  drawers?: Partial<DrawersParams>;
  table?: Partial<TableParams>;
  bed?: Partial<BedParams>;
  cabinet?: Partial<Omit<CabinetParams, "doors">> & { doors?: number }; // any count as given; builders draw up to 2
  seat?: Partial<SeatParams>;
  sofa?: Partial<SofaParams>;
  custom?: CustomParams;
  brand?: string;
  tips?: Partial<Record<TipKey, string>>;
  watchOut?: string[];
  source: "catalog" | "ai" | "guess" | "scan";
  slug?: string;
  manual?: string; // the maker's own assembly manual (PDF)
  manualPages?: Record<string, number[]>; // the manual's page for each step, per layout (src/data/manual-pages.ts), only this guide's, set by the server
  colours?: Colour[]; // every colour this guide covers
  variants?: { label: string; slug: string }[];
  siblings?: { label: string; slug: string }[];
  row?: { n: number; join?: boolean; of?: string; slide?: number; units?: RowUnit[] }; // several identical units side by side, built one after another, with sliding doors across them all
  layout?: string; // the manual's either/or layouts to build (Plan.layouts), their ids joined by commas ("C,R"); each choice's first when unset
  recipe?: { verified?: RecipeVerified; sized?: true }; // drawn from its recipe (src/data/recipes, `custom`): approximate until verified; sized: its `size` is the manual's printed one
}

/** The models that write and check recipes (the same ids as scripts/manuals/types.ts ModelId). */
export type ModelId = "claude-haiku-5-5" | "claude-sonnet-5-5" | "claude-opus-5-5";

/** A recipe checked against its manual: parity passed and the drawing looked alike (visual, 0 to 1). */
export type RecipeVerified = { at: string; model: ModelId; parity: true; visual: number; reviewer?: string };

/** One frame of a row whose frames aren't all alike, or of a corner: its own size and parameters, and where it stands. */
export interface RowUnit {
  w: number; // cm
  d?: number; // cm, when it isn't as deep as the row
  at?: [number, number]; // cm, the middle of its footprint (x, z); otherwise side by side from the left, backs in line
  turn?: boolean; // stands with its back to the left-hand wall
  corner?: boolean; // the add-on unit that fills the corner
  cabinet?: Partial<Omit<CabinetParams, "doors">> & { doors?: number }; // any count as given; builders draw up to 2
  shelf?: Partial<ShelfParams>;
}

/* ---------- generated plan ---------- */

export type PartMaterial = "board" | "fiber" | "wood" | "metal" | "soft" | "glass";

/** One box or cylinder of a part made of several (a star base, a cot side with bars), in the part's own frame. */
export interface PartPiece {
  shape: "box" | "cyl" | "halfcyl" | "slab" | "arc" | "bent" | "ball"; // halfcyl: half a disc, [dia, thickness, dia / 2], flat edge at the back (-z)
  // ball: a sphere [dia, length, dia] cut flat at its -y end to that length (a knob's ball on its neck)
  // arc: a round tube bent in a half circle standing in the y-z plane, its open ends down: [tube dia, bend radius + dia / 2, 2 x bend radius + dia]
  // bent: a board cut to `outline` and bent round a vertical axis (a chair's backrest); make it with bentPiece (plan/math.ts),
  // which sets size to its bounding box, centred on pos
  outline?: [number, number][]; // slab: its corners as [x, z] (mm, from pos), drawn as one board of size[1] thickness; bent: [along its middle surface, up] from the middle of that surface
  bend?: { r: number; t: number }; // bent: the middle surface's radius (its centre towards +z; negative: towards -z) and the thickness
  round?: number; // slab: corner radius
  size: Vec3; // mm, box extents or cylinder [dia, length, dia]
  foot?: number; // cyl: its diameter at the -y end, when it tapers (a table leg); size[0] is then the +y end's
  pos: Vec3; // mm, from the centre of the part
  rot?: Vec3;
  material?: PartMaterial;
  tone?: number; // which of a colour's tones this piece takes, when it differs from its part's (a table top's apron)
}

export interface PartType {
  id: string;
  label: string; // letter
  name: string;
  size: Vec3; // mm, box extents or cylinder [dia, length, dia]; the bounding box when it has pieces
  shape: "box" | "cyl";
  material: PartMaterial;
  qty: number;
  extra?: boolean;
  made?: boolean; // comes made, not flat (a chair's upholstered body): the box view stands it upright, on top
  tone?: number; // which of a colour's tones it takes, 0 by default (1: the white drawer front of a "Light oak+White" desk) // not in the box (e.g. mattress)
  pieces?: PartPiece[]; // drawn as these boxes and cylinders instead of one
  mark?: PartMark; // text printed on one face, as on the real part ("This side down")
}

/** Text printed on a face of a part (in our own words and letters), reading along the face's longer side. */
export interface PartMark {
  text: string;
  face: Pose;
}

export type HwKind =
  | "dowel"
  | "camScrew"
  | "cam"
  | "screw"
  | "nail"
  | "pin"
  | "legScrew"
  | "bolt"
  | "plate"
  | "bracket"
  | "runner"
  | "knob"
  | "handle"
  | "hinge"
  | "glide"
  | "plug"
  | "castor"
  | "gasLift"
  | "connector"
  | "roller"
  | "flatHinge"
  | "hook"
  | "clip"
  | "strap"
  | "nut"
  | "washer"
  | "stud"
  | "rod"
  | "barrel"
  | "clamp"
  | "angle"
  | "wedge"
  | "foot"
  | "cap"
  | "spacer";

/** A fitting's shape where its kind has more than one: a handle that is a curved edge pull, a bolt with a
 *  countersunk head, a washer bent to sit on a tube or split as a spring washer, a rod with a round flange near one end, a
 *  domed cap nut, a square felt pad, a clip that is half a split sleeve round a pole or a back panel clip (a U channel
 *  beside a low boss its nail goes through), a clamp bent round a pole (omega) to fix it to the wall, a drawer runner
 *  screwed under a drawer side's bottom edge instead of to its face, a double cam bolt (a knob on a neck at each end,
 *  a collar part-way along), an open-topped cup (a clothes rail holder) or a cap over a bolt head, a shelf support (an L
 *  plate on a pin, a small clip on its ledge), a castor on a screwed plate, a cross dowel barrel nut, a cam housing, a
 *  grub screw, a leg cup (a flange plate and its socket), an adjustable leg (a shaft with a disc at its foot), a bolt with
 *  a low domed button head; a push latch (a body with a spring plunger at its end, on a flange screwed under a top); a saddle spacer is a block hollowed at its end round a post. */
export type HwForm =
  | "pull" | "countersunk" | "saddle" | "split" | "collar" | "acorn" | "square" | "sleeve" | "channel" | "omega" | "under"
  | "double" | "cup" | "support" | "plate" | "cross" | "housing" | "grub" | "flange" | "disc" | "button" | "euro" | "latch";

export interface HwType {
  id: string;
  kind: HwKind;
  name: string;
  spec: string;
  len: number;
  dia: number;
  qty: number;
  notIncluded?: boolean;
  flush?: boolean;
  form?: HwForm;
  /** a bolt or screw driven by a Torx key (six lobes) instead of a hex key or a cross head */
  drive?: "torx";
  /** a runner with its roller at the back end (most drawer runners); unset, it is at the front */
  roller?: "back";
}

export interface Hole {
  p: Vec3;
  n: Vec3;
  r: number;
}

/** A display state of a part: from `step` on it sits at pos/rot inside `scene`. The last state is the assembled one. */
export interface PartState {
  step: number;
  scene: string;
  pos: Vec3;
  rot: Vec3;
  from?: Vec3; // approach offset in scene frame
  spin?: number; // revolutions about local Y while approaching
  delay: number;
  ghost?: boolean; // only shown, faded, where it will go (a layout being picked): the next step brings it in for real
}

export interface PartItem {
  key: string;
  kind: "part";
  ref: string;
  final: { pos: Vec3; rot: Vec3 };
  states: PartState[];
  holes: Hole[];
  pencil?: { step: number; a: Vec3; b: Vec3 }[]; // pencil lines drawn on it from that step on (its own frame, mm, on its surface)
  grooves?: { a: Vec3; b: Vec3 }[]; // the outline of the groove or rebate cut for a hardboard panel (plan/grooves.ts) or of a recipe's slots, always shown
}

export interface HwItem {
  key: string;
  kind: "hw";
  ref: string;
  parent?: string; // part key (local coords) or none (scene coords)
  scene?: string;
  step: number;
  pos: Vec3;
  dir: Vec3; // insertion direction, pointing into the material
  twist?: number;
  travel: number;
  spin?: number;
  turn?: number;
  delay: number;
  scale?: number;
  preset?: boolean;
  wall?: boolean; // fixes it to the wall (a bracket and its screws): kept out of the preview
  sunk?: boolean; // starts below its part's surface on purpose: a head in a counterbore
}

export type Item = PartItem | HwItem;

export type ToolId =
  | "allen"
  | "screwdriver"
  | "flathead"
  | "hammer"
  | "drill"
  | "level"
  | "tape"
  | "pencil"
  | "wrench"
  | "torx"
  | "knife";

export type WarnId =
  | "two"
  | "loose"
  | "hand"
  | "wall"
  | "square"
  | "floor"
  | "face"
  | "tip";

export type Pose = "+y" | "-y" | "+z" | "-z" | "+x" | "-x";

export type StepKind =
  | "dowels"
  | "bolts"
  | "cams"
  | "nails"
  | "square"
  | "flip"
  | "standup"
  | "shelves"
  | "anchor"
  | "drawer"
  | "runners"
  | "legs"
  | "doors"
  | "hinges"
  | "slats"
  | "join"
  | "screws"
  | "cushions"
  | "general";

export interface Step {
  n: number;
  title: string;
  detail?: string;
  tools: ToolId[];
  people: 1 | 2;
  repeat?: number;
  scene: string;
  pose: Pose;
  warnings: WarnId[];
  kind: StepKind;
  check?: "square";
  wall?: boolean;
  quiet?: boolean;
  minutes: number;
  turn?: number; // radians the view turns round for this step, to look at faces that point away (a part's marking)
  el?: number; // the view's height for this step (radians up), when STEP_CAM.el looks over what it shows
  page?: number; // the manual page it is drawn on (qa:manual pairs by it when it cannot read the step numbers)
  /** zoom circles on a detail of a part rather than a fitting (a keyhole plate, a latch): its frame, mm; `dir` looks
   *  into its face (unset: along the view), `size` the half width the circle sees, `delay` when it comes in */
  looks?: { on: string; at: Vec3; dir?: Vec3; size: number; delay: number }[];
}

export interface ToolNeed {
  id: ToolId;
  included?: boolean;
  optional?: boolean;
  why?: string;
}

/** Something on the finished piece that opens: a drawer slides out, a door swings on its hinge edge. Assembled frame, mm. */
/** A colour a product comes in: its name ("Light oak+White"), its article number, and how each named colour looks in the
 *  drawing, in the name's order (hex, no #). A part takes `tones[part.tone ?? 0]`; a metal frame takes the second. */
export interface Colour {
  name: string;
  sku: string;
  tones?: string[];
}

export interface Opening {
  parts: string[]; // part instance keys that move together; clicking any of them opens it
  slide?: Vec3; // a drawer: how far it comes out
  hinge?: { at: Vec3; axis: Vec3; angle: number }; // a door: a point on its hinge line, the line's direction, radians open
}

export type PlanView = { az?: number; wall?: "+x" | "-x" | "+z" | "-z"; wallZ?: number };

export type LayoutOption ={ id: string; label: string; leaves?: string; first?: boolean }; // first: built by default when not the manual's first (it leaves parts in the box)

export interface Plan {
  spec: ProductSpec;
  parts: PartType[];
  hardware: HwType[];
  items: Item[];
  steps: Step[];
  tools: ToolNeed[];
  opens?: Opening[];
  /** the finished piece's view, round from the front (radians), when STEP_CAM.az looks at its plain side */
  // wall: the face it stands with to the wall (behind, -z, when unset); wallZ: the wall's face on that axis (z, or x for
  // a side wall), when the parts' furthest point that way isn't it
  view?: PlanView;
  /**
   * The manual's either/or choices (shelves on one side or the other, a door hinged left or right), in order, each picked
   * at its step `step`; `pick` is the option this plan builds (spec.layout). Options build the same fittings, placed
   * differently, unless one `leaves` something out (the manual's "without the door"), then it has fewer.
   */
  layouts?: { step: number; pick: string; options: LayoutOption[] }[];
  /**
   * A catalog guide not yet checked against JYSK's manual, labelled approximate: "typical" when no family or recipe
   * draws it from the manual (a typical build of its kind), "unchecked" when it comes from a recipe not yet verified.
   */
  approximate?: "typical" | "unchecked";
}
