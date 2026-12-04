import { PRINT_STAFF_GROUPS, STAFF_GROUPS, type Hub, type HubId, type TitleGraph, type WebNode } from "@/lib/title-graph";

// Where everything stands in the Matrix world, "The Construct" (docs/theme-worlds/themes/matrix.md).
// Pure, deterministic math on plain tuples, like lib/title-graph-layout.ts for the web: the
// experience (app/_components/world/experiences/matrix) only draws what this places.
//
// One unit is about a metre; the floor is y = 0 and eyes are at about 1.6. The atrium holds the
// memory monolith at its centre with one doorway per sector on an arc in front of the camera (on
// phones, the sectors are floors of a vertical shaft under it). Each sector's room stands far off
// below its doorway, in its own space, with local coordinates around its `origin`; rooms are never
// rotated, and their cameras look down -z.

export type V3 = [number, number, number];

export const EYE = 1.6;
export const MONOLITH = { width: 3.2, height: 4.8, base: 0.7 }; // the cover is 2:3
export const MONOLITH_CENTER: V3 = [0, MONOLITH.base + MONOLITH.height / 2, 0];

// Where the camera may be in a place: it dollies along a rail from `rail[0]` (dolly 0) to
// `rail[1]` (dolly 1) while looking at the matching point on `look`, and the viewer's head turns
// within `cone` (yaw, pitch; radians) of that.
export type Station = { rail: [V3, V3]; look: [V3, V3]; dolly: number; cone: [number, number] };

export type Target = {
  id: string; // the location's node id ("core", "hub:cast", a node id, a work id)
  pos: V3; // world position of the target's centre
  half: [number, number]; // half width and height in world units: the reticle's box
  node: WebNode | null;
};

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

// The camera pose on a station at some dolly.
export function stationPose(s: Station, dolly = s.dolly): { pos: V3; look: V3 } {
  const t = clamp(dolly, 0, 1);
  return { pos: lerp3(s.rail[0], s.rail[1], t), look: lerp3(s.look[0], s.look[1], t) };
}

// A fixed point of view (no rail).
const still = (pos: V3, look: V3, cone: [number, number] = [0.35, 0.2]): Station => ({ rail: [pos, pos], look: [look, look], dolly: 0, cone });

// The camera framing one target: in front of it, a little to its left so the record pane fits on
// its right, looking at it. `back` is how far in front.
export function focusStation(t: Target, back = 3.2, toward: V3 = [0, 0, 1], phone = false): Station {
  const [hx, hy] = t.half;
  // Phones: the record is a bottom sheet, so the target is centred, a step farther off, and
  // framed high (the camera looks a little below it).
  const d = Math.max(back, Math.max(hx * 2.2, hy * 2.6) + 1.2) * (phone ? 1.45 : 1);
  const n = Math.hypot(toward[0], toward[2]) || 1;
  const dir: V3 = [toward[0] / n, 0, toward[2] / n];
  // Right of the view direction (dir points back at the camera): (-dir.z, 0, dir.x) is to the left.
  const right: V3 = [dir[2], 0, -dir[0]];
  const side = phone ? 0 : Math.min(1.1, d * 0.28);
  const look = add(t.pos, [right[0] * side, phone ? -hy * 1.1 : 0, right[2] * side]);
  // A little above the target's centre, wherever its floor is (rooms sit far below the atrium).
  const pos = add(t.pos, [right[0] * side + dir[0] * d, 0.25 + hy * 0.15, right[2] * side + dir[2] * d]);
  return still(pos, look, [0.3, 0.18]);
}

/* ---------- the atrium ---------- */

export type Door = { hub: HubId; pos: V3; yaw: number; size: [number, number]; target: Target };
export type Atrium = { doors: Door[]; core: Target; station: Station; detailsStation: Station };

export const DOOR_SIZE: [number, number] = [2.2, 3.4];
export const ATRIUM_RADIUS = 11;
const ARC = (140 * Math.PI) / 180; // the doorways' spread, centred in front of the camera
const GAP = (22 * Math.PI) / 180; // kept clear either side of the centre: the monolith stands there
export const FLOOR_GAP = 4.6; // between the shaft's floors on phones

// The sectors in their atrium order (the graph's, without the core).
export const sectorsOf = (graph: TitleGraph): Hub[] => graph.hubs.filter((h) => h.id !== "details");

export function atriumLayout(graph: TitleGraph, phone: boolean): Atrium {
  const sectors = sectorsOf(graph);
  const n = sectors.length;
  const core: Target = { id: "core", pos: MONOLITH_CENTER, half: [MONOLITH.width / 2, MONOLITH.height / 2], node: null };
  const doors: Door[] = sectors.map((h, i) => {
    let pos: V3, yaw: number;
    if (phone) {
      // An elevator: every sector is a floor of the shaft, the first right under the monolith.
      pos = [0, -(i + 1) * FLOOR_GAP + DOOR_SIZE[1] / 2, -1.5];
      yaw = 0;
    } else {
      // Two wings either side of the monolith, never behind it.
      const span = ARC - 2 * GAP;
      let a = n === 1 ? -ARC / 2 + span / 2 : -ARC / 2 + (span * i) / (n - 1);
      if (a > -GAP + 1e-6) a += 2 * GAP;
      pos = [Math.sin(a) * ATRIUM_RADIUS, DOOR_SIZE[1] / 2, -Math.cos(a) * ATRIUM_RADIUS + 2];
      yaw = -a; // the frame faces the centre
    }
    return { hub: h.id, pos, yaw, size: DOOR_SIZE, target: { id: `hub:${h.id}`, pos, half: [DOOR_SIZE[0] / 2, DOOR_SIZE[1] / 2], node: null } };
  });
  const station: Station = phone
    ? { rail: [[0, 3.3, 12.5], [0, doors.length ? doors[doors.length - 1].pos[1] + 0.6 : 3.3, 9]],
      look: [[0, 2.9, 0], [0, doors.length ? doors[doors.length - 1].pos[1] : 2.9, -1.5]], dolly: 0, cone: [0.25, 0.25] }
    : { rail: [[0, 3.1, 16.5], [0, 2.6, 9.5]], look: [[0, 3.4, -2], [0, 3, -2]], dolly: 0, cone: [0.45, 0.22] };
  // Details: the monolith with its readout. Desktop: gauges on its left, the synopsis pane on its
  // right. Phones: the monolith high in the frame, the pane under it.
  const detailsStation = phone ? still([0, 3.1, 15.5], [0, 2.1, 0], [0.25, 0.2]) : still([0, 3.3, 11.2], [0.2, 2.9, 0], [0.5, 0.25]);
  return { doors, core, station, detailsStation };
}

/* ---------- the core's readout (Details) ---------- */

// Matrix 1d: one plain arrangement round the monolith, nothing orbiting and no rings. The stats
// stand as a row of gauges on its left with the studios (or the publication run) as data blocks
// above them; the genres are a row of chips along its base; the synopsis pane takes the right;
// the tags are faint strings behind it, read only up close. On phones the same groups stack
// under and over the monolith so they fit a narrow screen.
export type Readout = {
  genres: { target: Target }[]; // chips in a row along the monolith's base
  gauges: { target: Target; value: number }[]; // vertical gauges; value 0..1 fills them
  blocks: { target: Target }[]; // studios / publication: data blocks in a row
  tags: { target: Target }[]; // faint glyph strings behind the monolith
  volumes: { count: number; base: V3; unit: "volume" | "ten chapters" } | null; // the print volume stack
};

// How full a stat's gauge stands: a score by itself, the rest by a gentle log so a 1,000-chapter
// run and a 12-episode season both read as something.
export function gaugeValue(label: string): number {
  const pct = label.match(/^(\d+)%$/);
  if (pct) return clamp(Number(pct[1]) / 100, 0.05, 1);
  const num = label.replace(/,/g, "").match(/\d+/);
  if (num) return clamp(Math.log10(Number(num[0]) + 1) / 3.2, 0.12, 1);
  return 0.55; // a word (TV, Manga, Spring 2023): half a gauge
}

// The volume stack: one slab per volume, or per ten chapters when only chapters are known, capped.
export function volumeSlabs(volumes: number | null, chapters: number | null): number {
  if (volumes && volumes > 0) return Math.min(volumes, 40);
  if (chapters && chapters > 0) return Math.min(Math.ceil(chapters / 10), 40);
  return 0;
}

// Items in a centred row: their x, `step` apart.
const row = (n: number, step: number, at = 0) => Array.from({ length: n }, (_, i) => at + (i - (n - 1) / 2) * step);

export const GAUGE_H = 2.2;
export const GAUGE_STEP = 0.74;
export function readoutLayout(details: Hub, print: boolean, phone = false): Readout {
  const of = (cluster: string) => details.nodes.filter((n) => n.group === cluster);
  const genreNodes = of("Genres"), stats = of("Stats"), blockNodes = print ? of("Publication") : of("Studios"), tagNodes = of("Tags");
  const base = MONOLITH.base;
  const fact = (node: WebNode, pos: V3, half: [number, number]): Target => ({ id: node.id, pos, half, node });
  let genres: Readout["genres"], gauges: Readout["gauges"], blocks: Readout["blocks"];
  if (phone) {
    // A narrow screen: the genres run along the base in two short rows, the gauges stand in a
    // low row in front of them, the blocks crown the monolith.
    const perRow = 3;
    genres = genreNodes.map((node, i) => {
      const r = Math.floor(i / perRow), inRow = Math.min(perRow, genreNodes.length - r * perRow);
      return { target: fact(node, [row(inRow, 1.25)[i % perRow], base + 0.45 - r * 0.42, 1.6], [0.56, 0.15]) };
    });
    const gx = row(stats.length, 0.62);
    gauges = stats.map((node, i) => ({ target: fact(node, [gx[i], 0.05 + 0.6, 2.6], [0.14, 0.6]), value: gaugeValue(node.label) }));
    const bx = row(blockNodes.length, 1.15);
    blocks = blockNodes.map((node, i) => ({ target: fact(node, [bx[i], base + MONOLITH.height + 0.45 + (i % 2) * 0.5, 0.2], [0.52, 0.2]) }));
  } else {
    const gx = row(stats.length, GAUGE_STEP, -2.55 - ((stats.length - 1) / 2) * GAUGE_STEP - 0.45);
    gauges = stats.map((node, i) => ({ target: fact(node, [gx[i], base + GAUGE_H / 2, 0.8], [0.15, GAUGE_H / 2]), value: gaugeValue(node.label) }));
    const left = gx.length ? (gx[0] + gx[gx.length - 1]) / 2 : -4;
    // The data blocks over the gauges, three to a row (a long row would run off the screen).
    blocks = blockNodes.map((node, i) => {
      const r = Math.floor(i / 3), inRow = Math.min(3, blockNodes.length - r * 3);
      return { target: fact(node, [row(inRow, 1.25, left)[i % 3], base + GAUGE_H + 0.95 + r * 0.55, 0.8], [0.55, 0.22]) };
    });
    genres = row(genreNodes.length, 1.3).map((x, i) => ({ target: fact(genreNodes[i], [x, 0.32, 2.3], [0.58, 0.15]) }));
  }
  // Tags: faint strings on an arc behind the monolith, labelled only up close.
  const tags = tagNodes.map((node, i) => {
    const a = (tagNodes.length === 1 ? 0 : -1 + (i / (tagNodes.length - 1)) * 2) * (phone ? 0.9 : 1.15);
    const r = 3.6 + (i % 2) * 0.6;
    return { target: fact(node, [Math.sin(a) * r, 1.1 + (i % 4) * 1.05, -Math.cos(a) * r * 0.8 - 0.8], [0.7, 0.12]) };
  });
  // Print: a column of slabs beside the monolith, one per volume (or ten chapters).
  const count = (sub: string) => Number(details.nodes.find((n) => n.sub === sub)?.label.replace(/,/g, "").match(/\d+/)?.[0] ?? 0) || null;
  const slabs = print ? volumeSlabs(count("Volumes"), count("Chapters")) : 0;
  const volumes = slabs
    ? { count: slabs, base: (phone ? [MONOLITH.width / 2 + 0.55, base, 0.4] : [-MONOLITH.width / 2 - 0.65, base, 0.4]) as V3, unit: count("Volumes") ? "volume" as const : "ten chapters" as const }
    : null;
  return { genres, gauges, blocks, tags, volumes };
}

/* ---------- rooms ---------- */

export type RoomKind = "hall" | "relay" | "source" | "rail" | "adjacent" | "exits";
export const ROOM_KIND: Record<Exclude<HubId, "details">, RoomKind> = {
  characters: "hall", cast: "relay", staff: "source", franchise: "rail", similar: "adjacent", watch: "exits",
};

export type Room = {
  hub: HubId;
  kind: RoomKind;
  origin: V3; // the room's own space, far below its doorway
  station: Station;
  targets: Target[]; // local positions already offset by origin
  // Per-kind extras (local coordinates are already in world space here).
  extras: RoomExtras;
};

export type Stream = { from: string; to: string; points: V3[]; language: string };
export type RoomExtras =
  | { kind: "hall"; pedestals: { id: string; main: boolean; top: number }[] }
  // The Relay: one row per language behind the row of the characters they voice.
  | { kind: "relay"; rows: { language: string; z: number; y: number; from: number; to: number }[]; streams: Stream[]; anchors: Target[] }
  | { kind: "source"; columns: { label: string; x: number; top: number; z: number }[] } // one caption per staff group; x, top, z: world
  | { kind: "rail"; rails: { y: number; from: number; to: number; z: number; main: boolean }[]; show: Target }
  | { kind: "adjacent" }
  | { kind: "exits" };

// The room's place: far beyond and below its doorway (desktop), or under the shaft (phones,
// each floor's room well off to the side of the others', so no room shows through another).
export function roomOrigin(door: Door, phone: boolean): V3 {
  if (phone) {
    const floor = Math.round(-(door.pos[1] - DOOR_SIZE[1] / 2) / FLOOR_GAP); // 1, 2, 3…
    return [(floor - 1) * 160 - 400, door.pos[1] - 40, -60];
  }
  // Out past the door and down, fanned wider than the doors so neighbouring rooms stand apart.
  const a = Math.atan2(door.pos[0], -(door.pos[2] - 2)) * 1.5;
  return [Math.sin(a) * 80, -30, -Math.cos(a) * 80];
}

const shift = (o: V3, ts: Target[]): Target[] => ts.map((t) => ({ ...t, pos: add(o, t.pos) }));

// A horizontal rail across a row of things from x0 to x1 that a camera `halfView` wide (at the
// things' depth) frames: it stops `halfView` in from either end, or stays central on a short row.
function sweep(x0: number, x1: number, halfView: number): [number, number] {
  const a = x0 + halfView, b = x1 - halfView;
  return a <= b ? [a, b] : [(x0 + x1) / 2, (x0 + x1) / 2];
}

// Characters: the Memory Hall. The mains stand in a raised arc in front, large; the supporting
// cast in stepped tiers behind them, smaller (an amphitheatre: every row sees over the one in
// front). On phones, one carousel, mains first.
export function hallLayout(hub: Hub, phone: boolean) {
  const mains = hub.nodes.filter((n) => n.group === "main");
  const rest = hub.nodes.filter((n) => n.group !== "main");
  const targets: Target[] = [];
  const pedestals: { id: string; main: boolean; top: number }[] = [];
  if (phone) {
    [...mains, ...rest].forEach((node, i) => {
      const main = node.group === "main";
      const top = main ? 0.55 : 0.25;
      const h = main ? 1.5 : 1.15;
      targets.push({ id: node.id, pos: [i * 1.9, top + h / 2, 0], half: [h / 3, h / 2], node });
      pedestals.push({ id: node.id, main, top });
    });
    const last = Math.max(0, hub.nodes.length - 1) * 1.9;
    return { targets, pedestals, station: { rail: [[0, 1.7, 5.2], [last, 1.7, 5.2]], look: [[0, 1.2, 0], [last, 1.2, 0]], dolly: 0, cone: [0.3, 0.2] } as Station };
  }
  const rm = Math.max(3.6, mains.length * 0.85);
  const arc = Math.min(Math.PI * 0.8, 0.45 + mains.length * 0.28);
  mains.forEach((node, i) => {
    const a = mains.length === 1 ? 0 : -arc / 2 + (arc * i) / (mains.length - 1);
    const top = 0.7, h = 1.8;
    targets.push({ id: node.id, pos: [Math.sin(a) * rm, top + h / 2, -Math.cos(a) * rm + rm * 0.35], half: [h / 3, h / 2], node });
    pedestals.push({ id: node.id, main: true, top });
  });
  const perRow = 8;
  const front = mains.length ? -rm * 0.65 - 1.6 : 0;
  rest.forEach((node, i) => {
    const r = Math.floor(i / perRow), k = i % perRow;
    const inRow = Math.min(perRow, rest.length - r * perRow);
    const x = (k - (inRow - 1) / 2) * 1.3 + (r % 2 ? 0.3 : 0);
    const top = 0.55 + r * 0.5, h = 1.15;
    targets.push({ id: node.id, pos: [x, top + h / 2, front - r * 1.5], half: [h / 3, h / 2], node });
    pedestals.push({ id: node.id, main: false, top });
  });
  const back = rest.length ? front - Math.floor((rest.length - 1) / perRow) * 1.5 : -rm;
  const station: Station = {
    rail: [[0, 2.7, rm * 0.35 + 6.4], [0, 2.3, Math.max(back + 5, 1.8)]], look: [[0, 1.5, -rm * 0.45], [0, 1.4, back]], dolly: 0, cone: [0.5, 0.22],
  };
  return { targets, pedestals, station };
}

// Cast: the Relay, as a grid you read both ways. The characters stand in the front row as
// dormant holograms; behind them, one row per language (Japanese nearest), each voice actor
// standing straight behind the character they voice. Down a column: one character's voices;
// along a row: one language's cast. The camera slides along the front row.
export const RELAY_STEP = 1.6;
export function relayLayout(hub: Hub, phone = false) {
  const actors = hub.nodes.filter((n) => !n.anchor);
  const anchorsIn = hub.nodes.filter((n) => n.anchor);
  const languages = [...new Set(actors.map((a) => a.group ?? "Other"))];
  const step = phone ? 1.5 : RELAY_STEP;
  const anchors: Target[] = anchorsIn.map((node, i) => ({ id: node.id, pos: [i * step, 0.35 + 0.65, 0], half: [0.32, 0.65], node }));
  const col = new Map(anchors.map((t) => [t.id, t.pos[0]]));
  const lastX = anchors.length ? anchors[anchors.length - 1].pos[0] : 0;
  const targets: Target[] = [];
  const rows = languages.map((language, r) => {
    const z = -2.1 - r * 1.8, y = 1.75 + r * 0.45;
    const taken: number[] = [];
    let spill = lastX + step;
    for (const node of actors.filter((a) => (a.group ?? "Other") === language)) {
      // Behind their first character; a second voice for the same character in the same
      // language stands half a step aside; someone with no character here waits at the row's end.
      const home = node.links?.map((l) => col.get(l)).find((x) => x != null);
      let x: number;
      if (home == null) { x = spill; spill += step; }
      else {
        x = home;
        for (let k = 1; taken.some((t) => Math.abs(t - x) < step * 0.45) && k < 12; k++) x = home + Math.ceil(k / 2) * (k % 2 ? 1 : -1) * step * 0.5;
      }
      taken.push(x);
      targets.push({ id: node.id, pos: [x, y, z], half: [0.42, 0.52], node });
    }
    const xs = taken.length ? taken : [0];
    return { language, z, y, from: Math.min(...xs, 0) - 0.9, to: Math.max(...xs, lastX) + 0.9 };
  });
  const at = new Map(anchors.map((t) => [t.id, t.pos]));
  const streams: Stream[] = [];
  for (const t of targets) for (const to of t.node?.links ?? []) {
    const end = at.get(to);
    if (!end) continue;
    const top: V3 = [end[0], end[1] + 0.75, end[2]];
    const mid: V3 = [(t.pos[0] + end[0]) / 2, Math.max(t.pos[1], top[1]) + 0.7, (t.pos[2] + end[2]) / 2];
    streams.push({ from: t.id, to, points: [t.pos, mid, top], language: t.node?.group ?? "Other" });
  }
  const xs = [...anchors, ...targets].map((t) => t.pos[0]);
  const [x0, x1] = sweep(Math.min(...xs, 0), Math.max(...xs, 0), phone ? 1.4 : 5.2);
  const cz = phone ? 6.8 : 7.6, cy = phone ? 2.9 : 3.5;
  const station: Station = { rail: [[x0, cy, cz], [x1, cy, cz]], look: [[x0, 1.3, -2.2], [x1, 1.3, -2.2]], dolly: 0, cone: [0.5, 0.3] };
  return { targets, anchors, rows, streams, station };
}

// Staff: the Source. Each staff group is one block of text slabs (columns of at most six, close
// together), the groups side by side with clear space between them and their name over each;
// key people first, so they take the bottom of the first column, at eye level. Print works get
// Creators, Assistants, Editing and Translation.
export const SLAB: [number, number] = [1.7, 0.44];
const PER_COLUMN = 6;
const SLAB_GAP = 0.16, COL_GAP = 0.14, GROUP_GAP = 1.0;
export function sourceLayout(hub: Hub, print: boolean, phone: boolean) {
  const order: readonly string[] = print ? PRINT_STAFF_GROUPS : STAFF_GROUPS;
  const groups = order.map((g) => ({ label: g, nodes: hub.nodes.filter((n) => n.group === g) })).filter((g) => g.nodes.length);
  const widths = groups.map((g) => { const c = Math.ceil(g.nodes.length / PER_COLUMN); return c * SLAB[0] + (c - 1) * COL_GAP; });
  const total = widths.reduce((s, w) => s + w, 0) + Math.max(0, groups.length - 1) * GROUP_GAP;
  const curve = (x: number) => -x * x * 0.012; // a gentle arc toward the camera
  const targets: Target[] = [];
  const columns: { label: string; x: number; top: number; z: number }[] = [];
  let left = -total / 2;
  groups.forEach((g, gi) => {
    const rows = Math.min(PER_COLUMN, g.nodes.length);
    g.nodes.forEach((node, k) => {
      const c = Math.floor(k / rows), r = k % rows;
      const x = left + c * (SLAB[0] + COL_GAP) + SLAB[0] / 2;
      targets.push({ id: node.id, pos: [x, EYE - 0.2 + r * (SLAB[1] + SLAB_GAP), curve(x)], half: [SLAB[0] / 2, SLAB[1] / 2], node });
    });
    const cx = left + widths[gi] / 2;
    columns.push({ label: g.label, x: cx, top: EYE - 0.2 + (rows - 1) * (SLAB[1] + SLAB_GAP) + 0.62, z: curve(cx) });
    left += widths[gi] + GROUP_GAP;
  });
  const span = total / 2;
  const station: Station = phone
    ? (() => { const [a, b] = sweep(-span, span, 1.3); return { rail: [[a, 2.5, 6.6], [b, 2.5, 6.6]], look: [[a, 2.3, 0], [b, 2.3, 0]], dolly: 0, cone: [0.3, 0.35] } as Station; })()
    : { rail: [[0, 2.6, Math.max(9, span * 1.25 + 3)], [0, 2.3, 4.6]], look: [[0, 2.4, 0], [0, 2.3, -1]], dolly: 0, cone: [0.55, 0.35] };
  return { targets, columns, station };
}

// Franchise: the Timeline Rail. Entries in story order (by start date); this show on the main
// rail at x = 0, prequels and sequels on it, every side story on one thinner rail below.
export const RAIL_STEP = 2.3;
export function railLayout(hub: Hub, graph: TitleGraph) {
  type Item = { node: WebNode | null; start: number | null; spine: boolean };
  const items: Item[] = [{ node: null, start: graph.start, spine: true }, ...hub.nodes.map((n) => ({ node: n, start: n.start ?? null, spine: n.group === "spine" }))];
  // Undated entries keep their graph order at the end of the line.
  const dated = items.filter((i) => i.start != null).sort((a, b) => a.start! - b.start!);
  const sorted = [...dated, ...items.filter((i) => i.start == null)];
  const showAt = sorted.findIndex((i) => i.node == null);
  const targets: Target[] = [];
  let show: Target = { id: "show", pos: [0, 1.2, 0], half: [0.65, 0.95], node: null };
  const lanes = new Map<number, [number, number]>();
  sorted.forEach((it, i) => {
    const x = (i - showAt) * RAIL_STEP;
    const y = it.spine ? 0 : -2.3;
    const span = lanes.get(y) ?? [x, x];
    lanes.set(y, [Math.min(span[0], x), Math.max(span[1], x)]);
    const half: [number, number] = it.node ? [0.45, 0.68] : [0.65, 0.95];
    const t: Target = { id: it.node?.id ?? "show", pos: [x, y + half[1] + 0.1, 0], half, node: it.node };
    if (it.node) targets.push(t); else show = t;
  });
  const rails = [...lanes].map(([y, [from, to]]) => ({ y, from: from - 1.5, to: to + 1.5, main: y === 0 }));
  const xs = sorted.map((_, i) => (i - showAt) * RAIL_STEP);
  const lo = Math.min(...xs, 0), hi = Math.max(...xs, 0);
  const dolly = hi - lo > 0 ? (0 - lo) / (hi - lo) : 0;
  const station: Station = { rail: [[lo, 1.2, 9.6], [hi, 1.2, 9.6]], look: [[lo, 0.4, 0], [hi, 0.4, 0]], dolly, cone: [0.5, 0.35] };
  return { targets, show, rails, station };
}

// Similar: Adjacent Constructs. Distance is the rank, in tiers: the top recommendation alone and
// largest in front, then a tier of three, then four, five… each a step farther back and a step
// higher (so every tier shows over the one in front), evenly spaced so no two names collide.
export function adjacentTiers(n: number, phone = false): number[] {
  const sizes: number[] = [];
  let left = n;
  for (let r = 0; left > 0; r++) {
    // Desktop: 1, 2, 3, 4…, so no tier has a cover straight behind the one in front of it.
    const want = r === 0 ? 1 : phone ? 2 + Math.floor(r / 2) : r + 1;
    sizes.push(Math.min(want, left));
    left -= want;
  }
  return sizes;
}
export function adjacentLayout(hub: Hub, phone = false) {
  const tiers = adjacentTiers(hub.nodes.length, phone);
  const targets: Target[] = [];
  let i = 0;
  tiers.forEach((count, r) => {
    const h = 2.4 * Math.max(0.55, 1 - r * 0.11);
    const step = (phone ? 1.55 : 2.15) + r * 0.2;
    const xs = row(count, step);
    for (let k = 0; k < count; k++, i++) {
      targets.push({ id: hub.nodes[i].id, pos: [xs[k], 0.15 + r * (phone ? 0.55 : 0.85) + h / 2, -4.4 - r * 2.8], half: [h / 3, h / 2], node: hub.nodes[i] });
    }
  });
  const station: Station = phone
    ? { rail: [[0, 2.3, 7.5], [0, 2.1, 0.5]], look: [[0, 1.9, -7], [0, 1.9, -9]], dolly: 0, cone: [0.4, 0.2] }
    : { rail: [[0, 3.1, 5.6], [0, 2.6, -0.5]], look: [[0, 2.3, -8], [0, 2.3, -10]], dolly: 0, cone: [0.6, 0.2] };
  return { targets, tiers, station };
}

// Watch / Read: Exit Nodes, luminous ports grouped by where they lead: the trailer, then the
// places to watch (or read), then the official channels, then the catalogues, each group its
// own block with space between.
export type LinkKind = "trailer" | "stream" | "official" | "catalogue";
export const LINK_KINDS: LinkKind[] = ["trailer", "stream", "official", "catalogue"];
export function linkKind(site: string): LinkKind {
  if (/^trailer$/i.test(site)) return "trailer";
  if (/anilist|myanimelist|\bmal\b|kitsu|anidb|anime-planet|mangaupdates|baka-updates|wikipedia|animenewsnetwork|\bann\b|livechart|mangadex|novelupdates/i.test(site)) return "catalogue";
  if (/official|twitter|\bx\b|tiktok|youtube|instagram|facebook|weibo|line\b|discord|bluesky|threads/i.test(site)) return "official";
  return "stream";
}
export function exitsLayout(hub: Hub, phone: boolean) {
  const groups = LINK_KINDS.map((k) => hub.nodes.filter((n) => linkKind(n.label) === k)).filter((g) => g.length);
  const targets: Target[] = [];
  const P = 1.6, G = 1.1; // between ports, and extra between groups
  if (phone) {
    // Groups one under another, three ports to a row.
    let y = 0;
    for (const g of groups) {
      for (let i = 0; i < g.length; i += 3) {
        const line = g.slice(i, i + 3), xs = row(line.length, P * 0.95);
        line.forEach((node, k) => targets.push({ id: node.id, pos: [xs[k], y, -4], half: [0.55, 0.5], node }));
        y -= 1.45;
      }
      y -= G * 0.55;
    }
    const top = 2.9, shiftY = top - 0;
    for (const t of targets) t.pos = [t.pos[0], t.pos[1] + shiftY, t.pos[2]];
    const bottom = Math.min(...targets.map((t) => t.pos[1]), top);
    const mid = (top + bottom) / 2;
    const station: Station = { rail: [[0, mid, 6.5 + (top - bottom) * 0.35], [0, mid, 3]], look: [[0, mid, -4], [0, mid, -4]], dolly: 0, cone: [0.4, 0.3] };
    return { targets, station };
  }
  // Desktop: groups side by side, each a block of columns three ports tall.
  const widths = groups.map((g) => Math.ceil(g.length / 3));
  const total = widths.reduce((s, w) => s + w, 0) * P + Math.max(0, groups.length - 1) * G - P;
  let x = -total / 2;
  groups.forEach((g, gi) => {
    const rows = Math.min(3, g.length);
    g.forEach((node, k) => {
      const c = Math.floor(k / rows), r = k % rows;
      targets.push({ id: node.id, pos: [x + c * P, 3.4 - r * 1.45 - (3 - rows) * 0.72, -4], half: [0.55, 0.5], node });
    });
    x += widths[gi] * P + G;
  });
  const station: Station = { rail: [[0, 2.3, Math.max(6.5, total * 0.62 + 2)], [0, 2.2, 2.5]], look: [[0, 2.0, -4], [0, 2.0, -4]], dolly: 0, cone: [0.45, 0.3] };
  return { targets, station };
}

export function roomLayout(graph: TitleGraph, hub: Hub, door: Door, phone: boolean): Room {
  const origin = roomOrigin(door, phone);
  const print = graph.entryType !== "anime";
  const kind = ROOM_KIND[hub.id as Exclude<HubId, "details">];
  const st = (s: Station): Station => ({ ...s, rail: [add(origin, s.rail[0]), add(origin, s.rail[1])], look: [add(origin, s.look[0]), add(origin, s.look[1])] });
  const o3 = (p: V3) => add(origin, p);
  switch (kind) {
    case "hall": {
      const l = hallLayout(hub, phone);
      return { hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets), extras: { kind, pedestals: l.pedestals } };
    }
    case "relay": {
      const l = relayLayout(hub, phone);
      return {
        hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets),
        extras: { kind, rows: l.rows.map((r) => ({ ...r, z: r.z + origin[2], y: r.y + origin[1], from: r.from + origin[0], to: r.to + origin[0] })),
          anchors: shift(origin, l.anchors), streams: l.streams.map((s) => ({ ...s, points: s.points.map(o3) })) },
      };
    }
    case "source": {
      const l = sourceLayout(hub, print, phone);
      return { hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets),
        extras: { kind, columns: l.columns.map((c) => ({ ...c, x: c.x + origin[0], top: c.top + origin[1], z: c.z + origin[2] })) } };
    }
    case "rail": {
      const l = railLayout(hub, graph);
      return {
        hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets),
        extras: { kind, rails: l.rails.map((r) => ({ ...r, y: r.y + origin[1], from: r.from + origin[0], to: r.to + origin[0], z: origin[2] })), show: { ...l.show, pos: o3(l.show.pos) } },
      };
    }
    case "adjacent": {
      const l = adjacentLayout(hub, phone);
      return { hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets), extras: { kind } };
    }
    case "exits": {
      const l = exitsLayout(hub, phone);
      return { hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets), extras: { kind } };
    }
  }
}

/* ---------- person webs: side chambers ---------- */

export type Chamber = { center: V3; station: Station; targets: Target[]; via: V3[] };

// A person's side chamber, out through the room's wall behind their node: their works on an arc,
// most popular nearest. `via` is the path the camera rides there (the actor's outgoing stream).
// `reach` is how far the room's own things spread from its origin: the chamber stands beyond it.
export function chamberLayout(node: Target, roomOrigin: V3, works: WebNode[], reach = 0): Chamber {
  const dx = node.pos[0] - roomOrigin[0], dz = node.pos[2] - roomOrigin[2];
  const len = Math.hypot(dx, dz);
  // Out from the room's centre through this node; straight back for a node at the centre line.
  const dir: V3 = len > 1.5 ? [dx / len, 0, dz / len] : [0, 0, -1];
  const floor = roomOrigin[1]; // the chamber stands on its room's floor
  const out = Math.max(16, reach + 9 - (dir[0] * dx + dir[2] * dz));
  const center: V3 = [node.pos[0] + dir[0] * out, floor, node.pos[2] + dir[2] * out];
  // You arrive facing outward, with the works ahead.
  const fwd = dir, right: V3 = [-fwd[2], 0, fwd[0]];
  const targets: Target[] = works.map((w, i) => {
    // Alternate left and right of centre, each step a little farther: the most popular nearest.
    const k = i === 0 ? 0 : Math.ceil(i / 2) * (i % 2 ? 1 : -1);
    // Fanning out to about 70° either side, then only receding.
    const a = Math.sign(k) * 1.25 * (1 - Math.exp(-Math.abs(k) * 0.4));
    const r = 3.4 + Math.abs(k) * 0.85;
    const along = Math.cos(a) * r, across = Math.sin(a) * r;
    const h = 1.2;
    return {
      id: w.id, pos: [center[0] + fwd[0] * along + right[0] * across, floor + 0.35 + h / 2 + (Math.abs(k) % 2) * 0.15, center[2] + fwd[2] * along + right[2] * across],
      half: [h / 3, h / 2], node: w,
    };
  });
  const eye: V3 = [center[0] - fwd[0] * 2.5, floor + 2.1, center[2] - fwd[2] * 2.5];
  const look: V3 = [center[0] + fwd[0] * 4, floor + 1.1, center[2] + fwd[2] * 4];
  const via: V3[] = [
    [node.pos[0], node.pos[1] + 0.4, node.pos[2]],
    [node.pos[0] + dir[0] * 6, node.pos[1] + 1.2, node.pos[2] + dir[2] * 6],
    [node.pos[0] + dir[0] * (out - 5), floor + 2.4, node.pos[2] + dir[2] * (out - 5)],
  ];
  return { center, station: { rail: [eye, [eye[0] + fwd[0] * 1.6, floor + 1.9, eye[2] + fwd[2] * 1.6]], look: [look, look], dolly: 0, cone: [0.7, 0.25] }, targets, via };
}

/* ---------- keyboard: spatial order ---------- */

export type Dir = "left" | "right" | "up" | "down";

// The next target in a direction, from screen positions (x right, y down, as projected): the
// nearest one in that half-plane, with sideways distance counting double so rows stay rows.
// Wraps around to the far end of the line when nothing is that way.
export function neighbor(points: { id: string; x: number; y: number }[], from: string | null, dir: Dir): string | null {
  if (!points.length) return null;
  const at = points.find((p) => p.id === from);
  if (!at) {
    // Nothing aimed yet: start from the side you pressed toward... simply the most central one.
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length, cy = points.reduce((s, p) => s + p.y, 0) / points.length;
    return [...points].sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0].id;
  }
  const horiz = dir === "left" || dir === "right";
  const sign = dir === "right" || dir === "down" ? 1 : -1;
  let best: string | null = null, score = Infinity;
  for (const p of points) {
    if (p.id === at.id) continue;
    const main = (horiz ? p.x - at.x : p.y - at.y) * sign;
    const cross = Math.abs(horiz ? p.y - at.y : p.x - at.x);
    if (main <= 0.5) continue;
    const s = main + cross * 2;
    if (s < score) { score = s; best = p.id; }
  }
  if (best || !horiz) return best;
  // Wrap: the far end of the same row.
  const row = points.filter((p) => p.id !== at.id && Math.abs(p.y - at.y) < 40);
  if (!row.length) return null;
  return row.sort((a, b) => (a.x - b.x) * sign)[0].id;
}

/* ---------- phones: the elevator and the carousel ---------- */

// Where each point sits along a station's rail, as a dolly (0..1): its projection onto the line
// the camera looks along. On phones the atrium is an elevator (the rail runs down the shaft and
// each floor's doorway is a stop) and the Memory Hall a carousel (the rail runs along the
// pedestals and each one is a stop).
export function railStops(s: Station, points: V3[]): number[] {
  const [a, b] = s.look;
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  if (len2 < 1e-9) return points.map(() => 0);
  return points.map((p) => clamp(((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / len2, 0, 1));
}

// The stop a swipe settles on: a flick (|velocity| over FLICK dolly a second) goes on to the next
// stop in its direction, however little it moved; anything slower settles on the nearest.
export const FLICK = 0.6;
export function snapStop(stops: number[], dolly: number, velocity = 0): number {
  if (!stops.length) return -1;
  let near = 0;
  for (let i = 1; i < stops.length; i++) if (Math.abs(stops[i] - dolly) < Math.abs(stops[near] - dolly)) near = i;
  if (Math.abs(velocity) < FLICK) return near;
  const order = stops.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]);
  if (velocity > 0) return (order.find(([v]) => v > dolly + 1e-3) ?? order[order.length - 1])[1];
  return ([...order].reverse().find(([v]) => v < dolly - 1e-3) ?? order[0])[1];
}

/* ---------- the record pane, in the world beside what it describes ---------- */

// Matrix 1d: the record (the engine's focus panel) is a pane standing in the world next to the
// thing it describes, placed once from the place's resting camera and then fixed there, so it
// turns, nears and recedes with the world like anything else in it (never pinned to the screen).
// Desktop: on the target's right, its top level with the target's, clear of the HUD. Phones:
// under the target, a little nearer the camera, as wide as the screen allows and readable at
// 1:1. With no target (a room's own record), it stands at the left (desktop) or low in front
// (phones).
//
// pos: the pane's top centre; right, up: its axes (unit); width: in world units, so that at rest
// it shows `px` pixels wide; maxHeight: the pixels it may take and still end on screen at rest.
export type PanePose = { pos: V3; right: V3; up: V3; width: number; maxHeight: number };

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale3 = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const norm3 = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// The resting camera's frame: forward, right, up.
export function cameraBasis(eye: V3, look: V3): { f: V3; r: V3; u: V3 } {
  const f = norm3(sub3(look, eye));
  const r = norm3(cross3(f, [0, 1, 0]));
  return { f, r, u: cross3(r, f) };
}

export const PANE_TILT = (12 * Math.PI) / 180;
export function panePose(o: {
  eye: V3; look: V3; fov: number; aspect: number; viewH: number;
  target: { pos: V3; half: [number, number] } | null;
  px: number; phone: boolean;
  top?: number; // the highest the pane's top may stand, in NDC y (under the HUD)
  side?: "left" | "right"; // with no target, desktop: which side it stands (default left)
}): PanePose {
  const { f, r, u } = cameraBasis(o.eye, o.look);
  const tanV = Math.tan((o.fov * Math.PI) / 360), tanH = tanV * o.aspect;
  const top = o.top ?? (o.phone ? 0.55 : 0.62);
  const t = o.target;
  const c = t ? sub3(t.pos, o.eye) : scale3(f, Math.hypot(...sub3(o.look, o.eye)));
  const z = Math.max(0.5, dot3(c, f)), x = dot3(c, r), y = dot3(c, u);
  let depth: number, cx: number, topY: number;
  const maxNdcBottom = -0.95;
  let width: number;
  if (o.phone) {
    depth = t ? z * 0.62 : z * 0.7;
    width = (o.px * 2 * depth * tanV) / o.viewH;
    // Under the target's projected foot, never above the middle of the screen.
    // A room's own record (no target) keeps low, under the room's lowest row of things.
    const foot = t ? (y - t.half[1]) / (z * tanV) - 0.05 : -0.6;
    const topNdc = Math.min(foot, top, 0.05);
    cx = 0;
    topY = topNdc * depth * tanV;
  } else {
    depth = z;
    const k = (2 * depth * tanV) / o.viewH;
    width = o.px * k;
    const edge = depth * tanH * 0.96;
    // A room's own record (no target) stands at the left, under the HUD's title: the rooms are
    // centred, and their right is where the records of the things in them go. The Details
    // readout keeps its left for the gauges, so its record (the synopsis) asks for the right.
    let left = t ? x + t.half[0] + 28 * k : o.side === "right" ? edge - width - 8 * k : -edge + 8 * k;
    if (left + width > edge) left = Math.max(t ? x - width / 2 : -edge, edge - width);
    cx = left + width / 2;
    const want = t ? y + t.half[1] : top * depth * tanV;
    topY = Math.min(want, top * depth * tanV);
  }
  const topNdc = topY / (depth * tanV);
  const maxHeight = Math.max(80, ((topNdc - maxNdcBottom) / 2) * o.viewH);
  const pos: V3 = add(o.eye, add(scale3(f, depth), add(scale3(r, cx), scale3(u, topY))));
  // Tilted toward the camera: on desktop its outer edge turns in (about the up axis); on phones
  // its top leans back a little, like a console under the hologram.
  let right = r, up = u;
  if (o.phone) {
    const b = PANE_TILT * 0.7;
    up = norm3(add(scale3(u, Math.cos(b)), scale3(f, Math.sin(b))));
  } else {
    const side = cx < 0 ? -1 : 1; // the outer edge turns in, whichever side it stands on
    right = norm3(add(scale3(r, Math.cos(PANE_TILT)), scale3(f, -side * Math.sin(PANE_TILT))));
  }
  return { pos, right, up, width, maxHeight };
}

/* ---------- moving closer: scroll, pinch and the zoom keys ---------- */

// What "closer" means at a station: a rail that runs toward what you're looking at is the way in
// (dolly along it); anywhere else (a fixed point, or a rail that runs sideways along a row) the
// camera closes in along its line of sight (zoom).
export function approachMode(s: Station): "dolly" | "zoom" {
  const d = sub3(s.rail[1], s.rail[0]);
  const len = Math.hypot(...d);
  if (len < 0.5) return "zoom";
  const f = norm3(sub3(s.look[0], s.rail[0]));
  return Math.abs(dot3(d, f)) / len > 0.6 ? "dolly" : "zoom";
}

// Zoom closes in by at most ZOOM_MAX of the way to the look point, and never nearer than NEAREST.
export const ZOOM_MAX = 0.6;
export const NEAREST = 1.4;
export function zoomPose(pos: V3, look: V3, zoom: number): V3 {
  const d = Math.hypot(...sub3(look, pos));
  const most = d > NEAREST ? Math.min(ZOOM_MAX, 1 - NEAREST / d) : 0;
  return lerp3(pos, look, clamp(zoom, 0, 1) * most);
}

/* ---------- lateral moves: a glide through the space ---------- */

// Between two things in the same room the camera doesn't slide straight across: it glides back a
// little toward the room's own viewpoint and up, through the space, and in again. One waypoint;
// none for a short hop.
export function lateralVia(from: V3, to: V3, room: V3): V3[] {
  if (Math.hypot(...sub3(to, from)) < 1.2) return [];
  const mid = lerp3(from, to, 0.5);
  const back = lerp3(mid, room, 0.3);
  return [[back[0], back[1] + 0.35, back[2]]];
}
