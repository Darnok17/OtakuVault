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
  const detailsStation = phone ? still([0, 3.2, 13], [0, 3.4, 0]) : still([0, 3.4, 10.5], [0.9, 3.2, 0], [0.5, 0.25]);
  return { doors, core, station, detailsStation };
}

/* ---------- the core's readout (Details) ---------- */

export type Readout = {
  genres: { target: Target; y: number; radius: number }[]; // bands circling the monolith
  gauges: { target: Target; value: number }[]; // vertical gauges; value 0..1 fills them
  blocks: { target: Target; radius: number; phase: number; y: number }[]; // data blocks that orbit
  tags: { target: Target }[]; // faint glyph strings farther out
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

export function readoutLayout(details: Hub, print: boolean): Readout {
  const of = (cluster: string) => details.nodes.filter((n) => n.group === cluster);
  const genres = of("Genres").map((node, i, all) => {
    const y = MONOLITH.base + 0.5 + ((i + 0.5) / all.length) * (MONOLITH.height - 0.8);
    const radius = 2.5 + (i % 2) * 0.35;
    // Each band's label hangs on its front, alternating sides so neighbours don't collide.
    const a = (i % 2 ? 0.55 : -0.55);
    return { target: { id: node.id, pos: [Math.sin(a) * radius, y, Math.cos(a) * radius] as V3, half: [0.6, 0.14] as [number, number], node }, y, radius };
  });
  const stats = of("Stats");
  const gauges = stats.map((node, i) => {
    const a = -1.05 - i * 0.32; // a fan on the left of the monolith
    const value = gaugeValue(node.label);
    return { target: { id: node.id, pos: [Math.sin(a) * 3.9, MONOLITH.base + 1.4, Math.cos(a) * 3.9] as V3, half: [0.22, 1.4] as [number, number], node }, value };
  });
  const blockNodes = print ? of("Publication") : of("Studios");
  const blocks = blockNodes.map((node, i) => ({
    target: { id: node.id, pos: [0, 0, 0] as V3, half: [0.5, 0.22] as [number, number], node },
    radius: 4.6, phase: 0.9 + (i / Math.max(blockNodes.length, 1)) * 1.6, y: MONOLITH.base + 3.6 - (i % 3) * 0.9,
  }));
  const tags = of("Tags").map((node, i) => {
    const a = -1.4 + (i / Math.max(of("Tags").length - 1, 1)) * 2.8;
    const r = 6.4 + (i % 3) * 0.7;
    return { target: { id: node.id, pos: [Math.sin(a) * r, 0.9 + (i % 4) * 1.25, Math.cos(a) * r - 2.5] as V3, half: [0.7, 0.12] as [number, number], node } };
  });
  // Print: a column of slabs beside the monolith, one per volume (or ten chapters).
  const count = (sub: string) => Number(details.nodes.find((n) => n.sub === sub)?.label.replace(/,/g, "").match(/\d+/)?.[0] ?? 0) || null;
  const slabs = print ? volumeSlabs(count("Volumes"), count("Chapters")) : 0;
  const volumes = slabs ? { count: slabs, base: [2.9, MONOLITH.base, 0.6] as V3, unit: count("Volumes") ? "volume" as const : "ten chapters" as const } : null;
  return { genres, gauges, blocks, tags, volumes };
}

// An orbiting data block's position at time t (seconds).
export function blockAt(b: Readout["blocks"][number], t: number): V3 {
  const a = b.phase + t * 0.06;
  return [Math.sin(a) * b.radius, b.y, Math.cos(a) * b.radius];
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
  | { kind: "relay"; rings: { language: string; radius: number; center: V3 }[]; streams: Stream[]; anchors: Target[] }
  | { kind: "source"; columns: { label: string; x: number; top: number }[] } // x, top: world
  | { kind: "rail"; rails: { y: number; from: number; to: number; z: number; main: boolean }[]; show: Target }
  | { kind: "adjacent"; window: { center: V3; size: [number, number] } }
  | { kind: "exits"; wall: { center: V3; size: [number, number] } };

// The room's place: far beyond and below its doorway (desktop), or under the shaft (phones).
export function roomOrigin(door: Door, phone: boolean): V3 {
  if (phone) return [0, door.pos[1] - 40, -60];
  // Out past the door and down, fanned wider than the doors so neighbouring rooms stand apart.
  const a = Math.atan2(door.pos[0], -(door.pos[2] - 2)) * 1.5;
  return [Math.sin(a) * 80, -30, -Math.cos(a) * 80];
}

const shift = (o: V3, ts: Target[]): Target[] => ts.map((t) => ({ ...t, pos: add(o, t.pos) }));

// Characters: the Memory Hall. Mains on raised pedestals in a semicircle facing the camera,
// supporting characters in receding rows of smaller pedestals behind; on phones one carousel.
export function hallLayout(hub: Hub, phone: boolean) {
  const mains = hub.nodes.filter((n) => n.group === "main");
  const rest = hub.nodes.filter((n) => n.group !== "main");
  const targets: Target[] = [];
  const pedestals: { id: string; main: boolean; top: number }[] = [];
  if (phone) {
    hub.nodes.forEach((node, i) => {
      const main = node.group === "main";
      const top = main ? 0.55 : 0.25;
      const h = main ? 1.5 : 1.15;
      targets.push({ id: node.id, pos: [i * 1.9, top + h / 2, 0], half: [h / 3, h / 2], node });
      pedestals.push({ id: node.id, main, top });
    });
    const last = Math.max(0, hub.nodes.length - 1) * 1.9;
    return { targets, pedestals, station: { rail: [[0, 1.7, 5.2], [last, 1.7, 5.2]], look: [[0, 1.2, 0], [last, 1.2, 0]], dolly: 0, cone: [0.3, 0.2] } as Station };
  }
  const rm = Math.max(4.2, mains.length * 0.75);
  const arc = Math.min(Math.PI * 0.85, 0.5 + mains.length * 0.3);
  mains.forEach((node, i) => {
    const a = mains.length === 1 ? 0 : -arc / 2 + (arc * i) / (mains.length - 1);
    const top = 0.6, h = 1.7;
    targets.push({ id: node.id, pos: [Math.sin(a) * rm, top + h / 2, -Math.cos(a) * rm + rm * 0.35], half: [h / 3, h / 2], node });
    pedestals.push({ id: node.id, main: true, top });
  });
  const perRow = 9;
  rest.forEach((node, i) => {
    const row = Math.floor(i / perRow), k = i % perRow;
    const inRow = Math.min(perRow, rest.length - row * perRow);
    const x = (k - (inRow - 1) / 2) * 1.35 + (row % 2 ? 0.35 : 0);
    const z = -rm * 0.65 - 2.2 - row * 1.9;
    const top = 0.25 + row * 0.12, h = 1.15;
    targets.push({ id: node.id, pos: [x, top + h / 2, z], half: [h / 3, h / 2], node });
    pedestals.push({ id: node.id, main: false, top });
  });
  const back = rest.length ? -rm * 0.65 - 2.2 - Math.floor((rest.length - 1) / perRow) * 1.9 : -rm;
  const station: Station = {
    rail: [[0, 2.1, rm * 0.35 + 5.8], [0, 2.0, Math.max(back + 6, 1.5)]], look: [[0, 1.3, -rm * 0.4], [0, 1.0, back]], dolly: 0, cone: [0.5, 0.22],
  };
  return { targets, pedestals, station };
}

// Cast: the Relay. Voice actors in one ring per language around the characters they voice, who
// stand at the centre; streams arc from each actor to their characters.
export function relayLayout(hub: Hub) {
  const actors = hub.nodes.filter((n) => !n.anchor);
  const anchorsIn = hub.nodes.filter((n) => n.anchor);
  const languages = [...new Set(actors.map((a) => a.group ?? "Other"))];
  const rings = languages.map((language, i) => ({ language, radius: 5.2 + i * 2.6, center: [0, 0, 0] as V3 }));
  const targets: Target[] = [];
  for (const ring of rings) {
    const list = actors.filter((a) => (a.group ?? "Other") === ring.language);
    list.forEach((node, i) => {
      // Start in front (toward the camera, +z) and go round, so the leads face you.
      const a = Math.PI / 2 + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI * 2) / Math.max(list.length, 1);
      targets.push({ id: node.id, pos: [Math.cos(a) * ring.radius, 1.9, Math.sin(a) * ring.radius], half: [0.45, 0.55], node });
    });
  }
  const anchors: Target[] = anchorsIn.map((node, i) => {
    // A small sunflower of dormant holograms in the middle.
    const r = 0.55 * Math.sqrt(i + 0.5), a = i * 2.39996;
    return { id: node.id, pos: [Math.cos(a) * r * 1.4, 1.1, Math.sin(a) * r * 1.4], half: [0.25, 0.4], node };
  });
  const at = new Map(anchors.map((t) => [t.id, t.pos]));
  const streams: Stream[] = [];
  for (const t of targets) for (const to of t.node?.links ?? []) {
    const end = at.get(to);
    if (!end) continue;
    const mid: V3 = [(t.pos[0] + end[0]) / 2, Math.max(t.pos[1], end[1]) + 1.6, (t.pos[2] + end[2]) / 2];
    streams.push({ from: t.id, to, points: [t.pos, mid, end], language: t.node?.group ?? "Other" });
  }
  const outer = rings.length ? rings[rings.length - 1].radius : 5;
  const station: Station = {
    rail: [[0, 6.5, outer + 8], [0, 3.4, outer * 0.55 + 2]], look: [[0, 0.8, 0], [0, 1.2, -1]], dolly: 0, cone: [0.6, 0.3],
  };
  return { targets, anchors, rings, streams, station };
}

// Staff: the Source. One process column per staff group, a vertical stack of text slabs; key
// creators sit at eye level. Long groups wrap into more columns of at most PER_COLUMN.
export const SLAB: [number, number] = [1.7, 0.44];
const PER_COLUMN = 9;
export function sourceLayout(hub: Hub, print: boolean, phone: boolean) {
  const order: readonly string[] = print ? PRINT_STAFF_GROUPS : STAFF_GROUPS;
  const groups = order.map((g) => ({ label: g, nodes: hub.nodes.filter((n) => n.group === g) })).filter((g) => g.nodes.length);
  const cols: { label: string; nodes: WebNode[] }[] = [];
  for (const g of groups) {
    for (let i = 0; i < g.nodes.length; i += PER_COLUMN) cols.push({ label: i ? "" : g.label, nodes: g.nodes.slice(i, i + PER_COLUMN) });
  }
  const gap = phone ? 2.1 : 2.3;
  const targets: Target[] = [];
  const columns: { label: string; x: number; top: number }[] = [];
  cols.forEach((c, ci) => {
    const x = (ci - (cols.length - 1) / 2) * gap;
    // Key people first in AniList's order already (title-graph sorts them); they take eye level,
    // the rest stack upward.
    let top = 0;
    c.nodes.forEach((node, k) => {
      const y = EYE - 0.2 + k * (SLAB[1] + 0.16);
      top = Math.max(top, y);
      targets.push({ id: node.id, pos: [x, y, -Math.abs(x) * 0.18], half: [SLAB[0] / 2, SLAB[1] / 2], node });
    });
    columns.push({ label: c.label, x, top: top + 0.6 });
  });
  const span = Math.max(0, (cols.length - 1) / 2) * gap;
  const station: Station = phone
    ? { rail: [[-span, 2.4, 6.5], [span, 2.4, 6.5]], look: [[-span, 2.3, 0], [span, 2.3, 0]], dolly: 0.5, cone: [0.3, 0.35] }
    : { rail: [[0, 2.6, Math.max(9, span * 1.5 + 4)], [0, 2.2, 5]], look: [[0, 2.3, 0], [0, 2.2, -1]], dolly: 0, cone: [0.55, 0.35] };
  return { targets, columns, station };
}

// Franchise: the Timeline Rail. Entries in story order (by start date); this show on the main
// rail at x = 0, prequels and sequels on it, side stories on thinner rails above and below.
export const RAIL_STEP = 2.3;
export function railLayout(hub: Hub, graph: TitleGraph) {
  type Item = { node: WebNode | null; start: number | null; spine: boolean };
  const items: Item[] = [{ node: null, start: graph.start, spine: true }, ...hub.nodes.map((n) => ({ node: n, start: n.start ?? null, spine: n.group === "spine" }))];
  // Undated entries keep their graph order at the end of the line.
  const dated = items.filter((i) => i.start != null).sort((a, b) => a.start! - b.start!);
  const sorted = [...dated, ...items.filter((i) => i.start == null)];
  const showAt = sorted.findIndex((i) => i.node == null);
  const targets: Target[] = [];
  let side = 0;
  let show: Target = { id: "show", pos: [0, 1.2, 0], half: [0.65, 0.95], node: null };
  const lanes = new Map<number, [number, number]>();
  sorted.forEach((it, i) => {
    const x = (i - showAt) * RAIL_STEP;
    const y = it.spine ? 0 : (side++ % 2 ? -2.2 : 2.2);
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
  const station: Station = { rail: [[lo, 1.5, 9.6], [hi, 1.5, 9.6]], look: [[lo, 1.0, 0], [hi, 1.0, 0]], dolly, cone: [0.5, 0.35] };
  return { targets, show, rails, station };
}

// Similar: Adjacent Constructs, other monoliths on the horizon beyond a wide window. Distance is
// the rank: the top recommendations are close enough to read.
export function adjacentLayout(hub: Hub) {
  const targets: Target[] = hub.nodes.map((node, i) => {
    const d = 5.5 + i * 1.7;
    const x = (i % 2 ? 1 : -1) * (1.2 + ((i * 0.618) % 1) * (2.5 + i * 0.55));
    const h = 2.4;
    return { id: node.id, pos: [i === 0 ? 0 : x, h / 2 + 0.2, -d], half: [h / 3, h / 2], node };
  });
  const station: Station = { rail: [[0, 1.9, 5.5], [0, 1.8, 0.5]], look: [[0, 1.5, -10], [0, 1.5, -12]], dolly: 0, cone: [0.6, 0.2] };
  return { targets, window: { center: [0, 2.4, -2.5] as V3, size: [14, 4.2] as [number, number] }, station };
}

// Watch / Read: Exit Nodes, luminous ports in a wall, Trailer first.
export function exitsLayout(hub: Hub, phone: boolean) {
  const per = phone ? 3 : 6;
  const rows = Math.ceil(hub.nodes.length / per);
  const targets: Target[] = hub.nodes.map((node, i) => {
    const row = Math.floor(i / per), k = i % per;
    const inRow = Math.min(per, hub.nodes.length - row * per);
    return { id: node.id, pos: [(k - (inRow - 1) / 2) * 1.9, 2.9 - row * 1.5 + (rows > 2 ? (rows - 2) * 0.75 : 0), -4], half: [0.6, 0.55], node };
  });
  const width = Math.max(8, Math.min(per, hub.nodes.length) * 1.9 + 2);
  const station: Station = { rail: [[0, 2.2, phone ? 8 : 6.5], [0, 2.1, 2.5]], look: [[0, 2.2, -4], [0, 2.2, -4]], dolly: 0, cone: [0.45, 0.3] };
  return { targets, wall: { center: [0, 2.6, -4.2] as V3, size: [width, Math.max(4.5, rows * 1.5 + 2)] as [number, number] }, station };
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
      const l = relayLayout(hub);
      return {
        hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets),
        extras: { kind, rings: l.rings.map((r) => ({ ...r, center: o3(r.center) })), anchors: shift(origin, l.anchors),
          streams: l.streams.map((s) => ({ ...s, points: s.points.map(o3) })) },
      };
    }
    case "source": {
      const l = sourceLayout(hub, print, phone);
      return { hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets),
        extras: { kind, columns: l.columns.map((c) => ({ ...c, x: c.x + origin[0], top: c.top + origin[1] })) } };
    }
    case "rail": {
      const l = railLayout(hub, graph);
      return {
        hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets),
        extras: { kind, rails: l.rails.map((r) => ({ ...r, y: r.y + origin[1], from: r.from + origin[0], to: r.to + origin[0], z: origin[2] })), show: { ...l.show, pos: o3(l.show.pos) } },
      };
    }
    case "adjacent": {
      const l = adjacentLayout(hub);
      return { hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets), extras: { kind, window: { ...l.window, center: o3(l.window.center) } } };
    }
    case "exits": {
      const l = exitsLayout(hub, phone);
      return { hub: hub.id, kind, origin, station: st(l.station), targets: shift(origin, l.targets), extras: { kind, wall: { ...l.wall, center: o3(l.wall.center) } } };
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
