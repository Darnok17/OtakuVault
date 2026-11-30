import { hubSize, personIdOf, type Hub, type HubId, type TitleGraph, type WebNode } from "@/lib/title-graph";
import {
  MONOLITH, SLAB, atriumLayout, blockAt, chamberLayout, focusStation, readoutLayout, roomLayout, stationPose,
  type Atrium, type Chamber, type Readout, type Room, type Station, type Target, type V3,
} from "@/lib/construct-layout";
import { glyphSetFor, type GlyphSet } from "@/lib/construct-mosaic";
import type { Location } from "@/lib/world-location";

// The Construct as data: every space (the atrium with its readout, one room per sector, the open
// person's side chamber), what stands in each, where the camera goes for every location, and the
// targets you can aim at from there. Built from the graph by lib/construct-layout.ts; the scene
// only draws it.

// What a thing in the world is drawn as. Image things share one instanced draw (images.tsx),
// glow things another (glow.tsx).
export type ImageMode = "holo" | "panel" | "mosaic"; // hologram placeholder, dithered portrait panel, cover-mosaic monolith
export type ImageItem = {
  id: string; // the target id (several items can't share one)
  space: string;
  mode: ImageMode;
  url: string | null;
  pos: V3; // centre
  size: [number, number]; // world width, height
  lit: number; // 0 dormant .. 1 materialized
  fill?: number; // a mosaic's progress fill 0..1 (franchise)
  wire?: boolean; // a mosaic drawn as wireframe (franchise: not started)
  facing?: "camera" | "front"; // billboard round y, or face +z
};

export type GlowShape = "frame" | "ring" | "gauge" | "bar" | "port";
export type GlowItem = {
  id: string | null; // the target it lights with, if any
  space: string;
  shape: GlowShape;
  pos: V3;
  size: [number, number];
  rot: V3; // euler xyz
  value?: number; // gauge fill, ring thickness
  intensity: number;
  spin?: number; // radians per second round y (transmitters, data blocks orbit separately)
};

export type LabelKind = "door" | "core" | "node" | "fact" | "tag" | "slab" | "caption" | "port";
export type LabelSpec = {
  id: string; // a target id, or a caption's own
  space: string;
  kind: LabelKind;
  text: string;
  sub?: string;
  badge?: string;
  near?: number; // only shown within this distance (tags, crowded rooms)
  pos: V3;
  dy: number; // screen offset below the anchor, in world units under it
};

export type Space = {
  key: string; // "atrium", a hub id, or "person"
  floor: number; // floor height
  center: V3;
  radius: number; // the floor grid's extent
  fog: number;
};

export type ConstructModel = {
  graph: TitleGraph;
  phone: boolean;
  atrium: Atrium;
  readout: Readout;
  rooms: Partial<Record<HubId, Room>>;
  spaces: Space[];
  images: ImageItem[];
  glows: GlowItem[];
  labels: LabelSpec[];
  streams: { from: string; to: string; points: V3[]; set: GlyphSet; space: string }[];
};

const imageOf = (n: WebNode | null) => n?.image ?? null;
const FOG = { atrium: 0.04, room: 0.045, rail: 0.028, adjacent: 0.016, chamber: 0.05 };

export function buildModel(graph: TitleGraph, phone: boolean): ConstructModel {
  const atrium = atriumLayout(graph, phone);
  const details = graph.hubs.find((h) => h.id === "details")!;
  const print = graph.entryType !== "anime";
  const readout = readoutLayout(details, print);
  const rooms: Partial<Record<HubId, Room>> = {};
  for (const door of atrium.doors) rooms[door.hub] = roomLayout(graph, graph.hubs.find((h) => h.id === door.hub)!, door, phone);

  const spaces: Space[] = [{ key: "atrium", floor: 0, center: [0, 0, 0], radius: phone ? 30 : 40, fog: FOG.atrium }];
  const images: ImageItem[] = [];
  const glows: GlowItem[] = [];
  const labels: LabelSpec[] = [];
  const streams: ConstructModel["streams"] = [];

  /* the atrium: doorways and the core */
  labels.push({ id: "core", space: "atrium", kind: "core", text: graph.romaji, sub: graph.native ?? undefined, pos: atrium.core.pos, dy: MONOLITH.height / 2 + 0.35 });
  for (const d of atrium.doors) {
    const hub = graph.hubs.find((h) => h.id === d.hub)!;
    glows.push({ id: d.target.id, space: "atrium", shape: "frame", pos: d.pos, size: d.size, rot: [0, d.yaw, 0], intensity: 1 });
    labels.push({ id: d.target.id, space: "atrium", kind: "door", text: hub.label, sub: `${hub.kanji} · ${hubSize(hub)}`, pos: d.pos, dy: -d.size[1] / 2 + 0.9 });
  }
  if (phone) {
    // The shaft's floors: a faint slab under each doorway.
    for (const d of atrium.doors) glows.push({ id: null, space: "atrium", shape: "bar", pos: [0, d.pos[1] - d.size[1] / 2 - 0.05, -1.5], size: [7, 3], rot: [-Math.PI / 2, 0, 0], intensity: 0.25 });
  }

  /* the readout round the monolith (Details) */
  for (const g of readout.genres) {
    glows.push({ id: g.target.id, space: "atrium", shape: "ring", pos: [0, g.y, 0], size: [g.radius * 2, g.radius * 2], rot: [-Math.PI / 2, 0, 0], value: 0.015, intensity: 0.8 });
    labels.push({ id: g.target.id, space: "atrium", kind: "fact", text: g.target.node!.label, sub: g.target.node!.sub ?? undefined, pos: g.target.pos, dy: 0 });
  }
  for (const g of readout.gauges) {
    glows.push({ id: g.target.id, space: "atrium", shape: "gauge", pos: g.target.pos, size: [0.3, g.target.half[1] * 2], rot: [0, Math.atan2(g.target.pos[0], g.target.pos[2]), 0], value: g.value, intensity: 1 });
    labels.push({ id: g.target.id, space: "atrium", kind: "fact", text: g.target.node!.label, sub: g.target.node!.sub ?? undefined, pos: g.target.pos, dy: -g.target.half[1] - 0.25 });
  }
  for (const b of readout.blocks) {
    const at = blockAt(b, 0);
    glows.push({ id: b.target.id, space: "atrium", shape: "frame", pos: at, size: [1.1, 0.44], rot: [0, 0, 0], intensity: 0.9 });
    labels.push({ id: b.target.id, space: "atrium", kind: "fact", text: b.target.node!.label, sub: b.target.node!.sub ?? undefined, pos: at, dy: 0 });
  }
  for (const t of readout.tags) {
    labels.push({ id: t.target.id, space: "atrium", kind: "tag", text: t.target.node!.label, pos: t.target.pos, dy: 0, near: 9 });
  }
  if (readout.volumes) {
    const { count, base } = readout.volumes;
    const h = Math.min(0.16, (MONOLITH.height - 0.4) / count - 0.03);
    for (let i = 0; i < count; i++) {
      glows.push({ id: `vol:${i}`, space: "atrium", shape: "bar", pos: [base[0], base[1] + 0.1 + i * (h + 0.03) + h / 2, base[2]], size: [0.9, h], rot: [0, -0.35, 0], value: 0, intensity: 0.6 });
    }
  }

  /* the rooms */
  for (const room of Object.values(rooms) as Room[]) {
    const s = room.hub;
    const fog = room.kind === "rail" ? FOG.rail : room.kind === "adjacent" ? FOG.adjacent : FOG.room;
    spaces.push({ key: s, floor: room.origin[1], center: room.origin, radius: room.kind === "rail" ? 70 : room.kind === "adjacent" ? 90 : 34, fog });
    const ex = room.extras;
    for (const t of room.targets) {
      const n = t.node!;
      const lbl = (kind: LabelKind, dy: number, extra: Partial<LabelSpec> = {}) =>
        labels.push({ id: t.id, space: s, kind, text: n.label, sub: n.sub ?? undefined, badge: n.badge, pos: t.pos, dy, ...extra });
      switch (ex.kind) {
        case "hall": {
          const ped = ex.pedestals.find((p) => p.id === t.id)!;
          const floorY = room.origin[1];
          images.push({ id: t.id, space: s, mode: "holo", url: imageOf(n), pos: t.pos, size: [t.half[0] * 2, t.half[1] * 2], lit: 0.22, facing: "camera" });
          // The pedestal: a ring of light on the floor and its top plate.
          glows.push({ id: t.id, space: s, shape: "ring", pos: [t.pos[0], floorY + 0.02, t.pos[2]], size: [1.3, 1.3], rot: [-Math.PI / 2, 0, 0], value: 0.06, intensity: 0.9 });
          if (ped.top > 0.3) glows.push({ id: t.id, space: s, shape: "ring", pos: [t.pos[0], floorY + ped.top, t.pos[2]], size: [0.9, 0.9], rot: [-Math.PI / 2, 0, 0], value: 0.5, intensity: 0.45 });
          lbl("node", t.half[1] + 0.2, ped.main ? {} : { near: phone ? 12 : 9 });
          break;
        }
        case "relay": {
          images.push({ id: t.id, space: s, mode: "panel", url: imageOf(n), pos: t.pos, size: [0.7, 1.05], lit: 0.85, facing: "camera" });
          glows.push({ id: t.id, space: s, shape: "ring", pos: [t.pos[0], t.pos[1] - 0.95, t.pos[2]], size: [0.5, 0.5], rot: [0, 0, 0], value: 0.12, intensity: 1, spin: 1.4 });
          lbl("node", 0.75);
          break;
        }
        case "source": {
          glows.push({ id: t.id, space: s, shape: "frame", pos: t.pos, size: SLAB, rot: [0, -Math.atan2(t.pos[0] - room.origin[0], 9) * 0.4, 0], intensity: n.weight >= 0.7 ? 1 : 0.55 });
          images.push({ id: `${t.id}#chip`, space: s, mode: "panel", url: imageOf(n), pos: [t.pos[0] - SLAB[0] / 2 + 0.2, t.pos[1], t.pos[2] + 0.02], size: [0.26, 0.36], lit: n.weight >= 0.7 ? 1 : 0.6, facing: "front" });
          lbl("slab", 0, { near: phone ? 14 : 12 });
          break;
        }
        case "rail": {
          images.push({ id: t.id, space: s, mode: "mosaic", url: imageOf(n), pos: t.pos, size: [t.half[0] * 2, t.half[1] * 2], lit: 0.75, facing: "front" });
          lbl("node", t.half[1] + 0.25);
          break;
        }
        case "adjacent": {
          images.push({ id: t.id, space: s, mode: "mosaic", url: imageOf(n), pos: t.pos, size: [t.half[0] * 2, t.half[1] * 2], lit: 0.85, facing: "front" });
          lbl("node", t.half[1] + 0.3);
          break;
        }
        case "exits": {
          glows.push({ id: t.id, space: s, shape: "port", pos: t.pos, size: [t.half[0] * 2, t.half[1] * 2], rot: [0, 0, 0], intensity: n.weight >= 1 ? 1 : 0.7 });
          lbl("port", t.half[1] + 0.25);
          break;
        }
      }
    }
    // Per-room fixtures.
    if (ex.kind === "relay") {
      for (const a of ex.anchors) images.push({ id: a.id, space: s, mode: "holo", url: imageOf(a.node), pos: a.pos, size: [0.5, 0.75], lit: 0.25, facing: "camera" });
      for (const r of ex.rings) {
        glows.push({ id: null, space: s, shape: "ring", pos: [r.center[0], room.origin[1] + 0.02, r.center[2]], size: [r.radius * 2, r.radius * 2], rot: [-Math.PI / 2, 0, 0], value: 0.006, intensity: 0.5 });
        const set = glyphSetFor(r.language);
        labels.push({ id: `ring:${r.language}`, space: s, kind: "caption", text: r.language, sub: setName(set), pos: [r.center[0], room.origin[1] + 0.3, r.center[2] + r.radius + 0.5], dy: 0 });
      }
      for (const st of ex.streams) streams.push({ from: st.from, to: st.to, points: st.points, set: glyphSetFor(st.language), space: s });
    }
    if (ex.kind === "source") {
      for (const c of ex.columns) if (c.label) labels.push({ id: `col:${c.label}`, space: s, kind: "caption", text: c.label, pos: [c.x, c.top, room.origin[2] - Math.abs(c.x - room.origin[0]) * 0.18], dy: 0 });
    }
    if (ex.kind === "rail") {
      for (const r of ex.rails) glows.push({ id: null, space: s, shape: "bar", pos: [(r.from + r.to) / 2, r.y + 0.03, r.z], size: [r.to - r.from, r.main ? 0.07 : 0.035], rot: [0, 0, 0], intensity: r.main ? 0.9 : 0.5 });
      // This show, lit full height.
      images.push({ id: "show", space: s, mode: "mosaic", url: graph.cover, pos: ex.show.pos, size: [ex.show.half[0] * 2, ex.show.half[1] * 2], lit: 1, facing: "front" });
      labels.push({ id: "show", space: s, kind: "caption", text: "This title", sub: graph.title, pos: ex.show.pos, dy: ex.show.half[1] + 0.3 });
    }
    if (ex.kind === "adjacent") {
      glows.push({ id: null, space: s, shape: "frame", pos: ex.window.center, size: ex.window.size, rot: [0, 0, 0], intensity: 0.5 });
    }
    if (ex.kind === "exits") {
      glows.push({ id: null, space: s, shape: "frame", pos: ex.wall.center, size: ex.wall.size, rot: [0, 0, 0], intensity: 0.25 });
    }
  }

  return { graph, phone, atrium, readout, rooms, spaces, images, glows, labels, streams };
}

const SET_NAMES: Record<GlyphSet, string> = {
  katakana: "カタカナ", digits: "0-9", latin: "LATIN", hangul: "한글", cyrillic: "КИРИЛЛИЦА", greek: "ΕΛΛΗΝΙΚΑ", hanzi: "汉字", arabic: "عربي", thai: "ไทย",
};
const setName = (s: GlyphSet) => SET_NAMES[s];

/* ---------- the open person's side chamber ---------- */

export type ChamberModel = Chamber & { key: string; hub: HubId; images: ImageItem[]; labels: LabelSpec[] };

export function buildChamber(model: ConstructModel, hub: HubId, nodeId: string, works: WebNode[]): ChamberModel | null {
  const room = model.rooms[hub];
  const t = room?.targets.find((x) => x.id === nodeId);
  if (!room || !t) return null;
  const reach = Math.max(...room.targets.map((x) => Math.hypot(x.pos[0] - room.origin[0], x.pos[2] - room.origin[2])));
  const ch = chamberLayout(t, room.origin, works, reach);
  const holo = hub === "cast"; // a voice actor's roles are holograms; staff works are small monoliths
  const images: ImageItem[] = ch.targets.map((w) => ({
    id: w.id, space: "person", mode: holo ? "holo" : "mosaic", url: imageOf(w.node), pos: w.pos, size: [w.half[0] * 2, w.half[1] * 2],
    lit: holo ? 0.6 : 0.85, facing: "camera",
  }));
  const labels: LabelSpec[] = ch.targets.map((w) => ({
    id: w.id, space: "person", kind: "node", text: w.node!.label, sub: w.node!.sub ?? undefined, badge: w.node!.badge, pos: w.pos, dy: w.half[1] + 0.25,
  }));
  return { ...ch, key: `${hub}:${nodeId}`, hub, images, labels };
}

/* ---------- where the camera goes ---------- */

export type Place = {
  space: string; // which space the camera is in
  station: Station;
  targets: Target[]; // what can be aimed at from here
  fog: number;
};

const toward = (t: Target, s: Station): V3 => {
  const p = stationPose(s).pos;
  return [p[0] - t.pos[0], 0, p[2] - t.pos[2]];
};

export function readoutTargets(model: ConstructModel, time = 0): Target[] {
  const r = model.readout;
  return [
    ...r.genres.map((g) => g.target), ...r.gauges.map((g) => g.target),
    ...r.blocks.map((b) => ({ ...b.target, pos: blockAt(b, time) })), ...r.tags.map((t) => t.target),
  ];
}

// The place for a location. `chamber` is the open person's, once their works have loaded.
export function placeFor(model: ConstructModel, loc: Location, chamber: ChamberModel | null): Place {
  const { atrium } = model;
  const atriumTargets = [atrium.core, ...atrium.doors.map((d) => d.target)];
  if (!loc.hub) return { space: "atrium", station: atrium.station, targets: atriumTargets, fog: FOG.atrium };
  if (loc.hub === "details") {
    const targets = readoutTargets(model);
    const t = loc.node ? targets.find((x) => x.id === loc.node) : null;
    return { space: "atrium", station: t ? focusStation(t, 2.6, [t.pos[0], 0, t.pos[2] + 6], model.phone) : atrium.detailsStation, targets, fog: FOG.atrium };
  }
  const room = model.rooms[loc.hub];
  if (!room) return { space: "atrium", station: atrium.station, targets: atriumTargets, fog: FOG.atrium };
  const space = model.spaces.find((s) => s.key === room.hub)!;
  if (loc.person != null && chamber && chamber.hub === loc.hub) {
    const w = loc.work ? chamber.targets.find((x) => x.id === loc.work) : null;
    return { space: "person", station: w ? focusStation(w, 2.4, toward(w, chamber.station), model.phone) : chamber.station, targets: chamber.targets, fog: FOG.chamber };
  }
  const t = loc.node ? room.targets.find((x) => x.id === loc.node) : null;
  // The Relay's transmitters stand close in a ring: framed a step farther off, a focused one
  // doesn't fill the view with its neighbours pressing in.
  const back = room.kind === "adjacent" ? 4.2 : room.kind === "source" ? 2.6 : room.kind === "relay" ? 3.8 : 3;
  return { space: room.hub, station: t ? focusStation(t, back, toward(t, room.station), model.phone) : room.station, targets: room.targets, fog: space.fog };
}

// The person behind a node, if it has a web of works.
export const personOf = (hub: HubId, nodeId: string) => personIdOf(hub, nodeId);

// A hub by id.
export const hubOf = (graph: TitleGraph, id: HubId | null): Hub | null => (id ? graph.hubs.find((h) => h.id === id) ?? null : null);
