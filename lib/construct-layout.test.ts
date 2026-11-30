import { test } from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import type { Hub, HubId, TitleGraph, WebNode } from "./title-graph";
import {
  ATRIUM_RADIUS, MONOLITH_CENTER, atriumLayout, chamberLayout, focusStation, gaugeValue, neighbor, railLayout, readoutLayout, relayLayout,
  roomLayout, railStops, snapStop, sourceLayout, hallLayout, stationPose, volumeSlabs, FLICK, type V3,
} from "./construct-layout";

const node = (id: string, extra: Partial<WebNode> = {}): WebNode => ({
  id, label: id, sub: null, image: null, tone: "acc-1", weight: 0.5, group: null, detail: { type: "fact", group: "x" }, ...extra,
});
const hub = (id: HubId, nodes: WebNode[]): Hub => ({ id, label: id, kanji: "", tone: "acc-1", nodes });

function graph(entryType: TitleGraph["entryType"] = "anime", hubs: Hub[] = []): TitleGraph {
  const all: Hub[] = [hub("details", []), ...hubs];
  return {
    anilistId: 1, entryType, title: "T", romaji: "T", english: null, native: null, cover: null, color: null, score: null,
    status: null, synopsis: [], start: 202310, hubs: all,
  };
}
const six = ["characters", "cast", "staff", "franchise", "similar", "watch"].map((id) => hub(id as HubId, [node(`${id}:1`)]));

// Where a world point lands on screen (NDC) for a camera at pos looking at look.
function project(pos: V3, look: V3, p: V3, aspect: number) {
  const cam = new PerspectiveCamera(50, aspect, 0.1, 500);
  cam.position.set(...pos);
  cam.lookAt(...look);
  cam.updateMatrixWorld();
  return new Vector3(...p).project(cam);
}

test("atrium: every doorway is on the arc and in view from the overview", () => {
  const a = atriumLayout(graph("anime", six), false);
  assert.equal(a.doors.length, 6);
  const { pos, look } = stationPose(a.station);
  for (const d of a.doors) {
    assert.ok(Math.abs(Math.hypot(d.pos[0], d.pos[2] - 2) - ATRIUM_RADIUS) < 1e-6, "on the arc");
    for (const aspect of [16 / 10, 4 / 3]) {
      const p = project(pos, look, d.pos, aspect);
      assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1, `${d.hub} in view at ${aspect.toFixed(2)}: ${p.x.toFixed(2)}`);
    }
  }
  // Left to right in the graph's order, and the monolith in the middle of the frame.
  const xs = a.doors.map((d) => d.pos[0]);
  assert.deepEqual(xs, [...xs].sort((x, y) => x - y));
  const m = project(pos, look, MONOLITH_CENTER, 16 / 10);
  assert.ok(Math.abs(m.x) < 0.15);
});

test("atrium on phones: an elevator, one floor per sector under the monolith", () => {
  const a = atriumLayout(graph("anime", six), true);
  const ys = a.doors.map((d) => d.pos[1]);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] < ys[i - 1], "each floor below the last");
  assert.ok(a.doors.every((d) => d.pos[0] === 0));
  // The shaft's rail ends at the last floor.
  assert.ok(Math.abs(a.station.look[1][1] - ys[ys.length - 1]) < 1e-6);
});

test("print media: no cast sector, so five doorways", () => {
  const a = atriumLayout(graph("manga", six.filter((h) => h.id !== "cast")), false);
  assert.deepEqual(a.doors.map((d) => d.hub), ["characters", "staff", "franchise", "similar", "watch"]);
});

test("rooms stand apart from each other and from the atrium", () => {
  const g = graph("anime", six);
  const a = atriumLayout(g, false);
  const rooms = a.doors.map((d) => roomLayout(g, g.hubs.find((h) => h.id === d.hub)!, d, false));
  for (const r of rooms) assert.ok(Math.hypot(r.origin[0], r.origin[2]) > 40 && r.origin[1] < -10);
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const [p, q] = [rooms[i].origin, rooms[j].origin];
    assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) > 30, `${rooms[i].hub} vs ${rooms[j].hub}`);
  }
});

test("Memory Hall: mains in a raised semicircle in front, supporting in rows behind", () => {
  const nodes = [
    ...Array.from({ length: 4 }, (_, i) => node(`m${i}`, { group: "main", weight: 1 })),
    ...Array.from({ length: 20 }, (_, i) => node(`s${i}`, { group: "supporting" })),
  ];
  const l = hallLayout(hub("characters", nodes), false);
  const mains = l.targets.filter((t) => t.id.startsWith("m"));
  const rest = l.targets.filter((t) => t.id.startsWith("s"));
  const nearestRest = Math.max(...rest.map((t) => t.pos[2]));
  assert.ok(Math.min(...mains.map((t) => t.pos[2])) > nearestRest, "mains in front of every supporting row");
  assert.ok(l.pedestals.filter((p) => p.main).every((p) => p.top > 0.5));
  assert.ok(mains[0].pos[0] < 0 && mains[3].pos[0] > 0, "the semicircle spans left to right");
  // Phones: a carousel in one line.
  const phone = hallLayout(hub("characters", nodes), true);
  assert.ok(phone.targets.every((t) => t.pos[2] === 0));
});

test("Relay: one ring per language, streams from each actor to their characters", () => {
  const nodes = [
    node("va:1", { group: "Japanese", links: ["cast:char:1", "cast:char:2"] }),
    node("va:2", { group: "English", links: ["cast:char:1"] }),
    node("va:3", { group: "Japanese", links: ["cast:char:3"] }),
    node("cast:char:1", { anchor: true }), node("cast:char:2", { anchor: true }), node("cast:char:3", { anchor: true }),
  ];
  const l = relayLayout(hub("cast", nodes));
  assert.deepEqual(l.rings.map((r) => r.language), ["Japanese", "English"]);
  assert.ok(l.rings[1].radius > l.rings[0].radius);
  assert.equal(l.streams.length, 4);
  assert.deepEqual(l.streams.map((s) => s.language).sort(), ["English", "Japanese", "Japanese", "Japanese"]);
  const r = (id: string) => { const t = l.targets.find((x) => x.id === id)!; return Math.hypot(t.pos[0], t.pos[2]); };
  assert.ok(Math.abs(r("va:2") - l.rings[1].radius) < 1e-6);
  assert.ok(l.anchors.every((a) => Math.hypot(a.pos[0], a.pos[2]) < l.rings[0].radius), "characters at the centre");
});

test("Source: a column per staff group, print groups for print works, key people at eye level", () => {
  const anime = sourceLayout(hub("staff", [node("a", { group: "Direction" }), node("b", { group: "Music & sound" }), node("c", { group: "Direction" })]), false, false);
  assert.deepEqual(anime.columns.map((c) => c.label), ["Direction", "Music & sound"]);
  const a = anime.targets.find((t) => t.id === "a")!, c = anime.targets.find((t) => t.id === "c")!;
  assert.ok(Math.abs(a.pos[1] - 1.4) < 0.01 && c.pos[1] > a.pos[1], "the first sits at eye level, the next above");
  const print = sourceLayout(hub("staff", [node("x", { group: "Creators" }), node("y", { group: "Translation" })]), true, false);
  assert.deepEqual(print.columns.map((col) => col.label), ["Creators", "Translation"]);
  // A long group wraps into more columns.
  const many = sourceLayout(hub("staff", Array.from({ length: 20 }, (_, i) => node(`o${i}`, { group: "Other" }))), false, false);
  assert.equal(many.columns.length, 3);
});

test("Timeline Rail: story order, this show at x = 0, side stories off the main rail", () => {
  const nodes = [
    node("seq", { group: "spine", start: 202501 }),
    node("pre", { group: "spine", start: 202001 }),
    node("side", { group: "SIDE_STORY", start: 202402 }),
    node("undated", { group: "spine", start: null }),
  ];
  const l = railLayout(hub("franchise", nodes), graph());
  const x = (id: string) => l.targets.find((t) => t.id === id)!.pos[0];
  assert.equal(l.show.pos[0], 0);
  assert.ok(x("pre") < 0 && x("seq") > x("side") && x("side") > 0 && x("undated") > x("seq"));
  const y = (id: string) => l.targets.find((t) => t.id === id)!.pos[1];
  assert.notEqual(Math.round(y("side")), Math.round(y("seq")), "the side story is on its own rail");
  assert.ok(l.rails.some((r) => r.main) && l.rails.length === 2);
  // The dolly starts at this show.
  const { look } = stationPose(l.station);
  assert.ok(Math.abs(look[0]) < 1e-6);
});

test("side chamber: out through the wall behind the node, most popular nearest", () => {
  const works = Array.from({ length: 7 }, (_, i) => node(`w${i}`));
  const ch = chamberLayout({ id: "va:1", pos: [5, 1.9, 0], half: [0.4, 0.5], node: null }, [0, 0, 0], works);
  assert.ok(ch.center[0] > 15, "outward from the room centre");
  const eye = stationPose(ch.station).pos;
  const d = (id: string) => { const t = ch.targets.find((x) => x.id === id)!; return Math.hypot(t.pos[0] - eye[0], t.pos[2] - eye[2]); };
  assert.ok(d("w0") < d("w5") && d("w1") < d("w6"));
  assert.equal(ch.via.length, 3);
});

test("side chamber and focus framing stay on the room's floor, wherever it is", () => {
  const works = Array.from({ length: 3 }, (_, i) => node(`w${i}`));
  const ch = chamberLayout({ id: "va:1", pos: [5, -28.1, 60], half: [0.4, 0.5], node: null }, [0, -30, 60], works);
  const eye = stationPose(ch.station).pos;
  assert.ok(eye[1] > -30 && eye[1] < -26, `eye at ${eye[1]}`);
  for (const t of ch.targets) assert.ok(Math.abs(t.pos[1] - eye[1]) < 2.5);
  const f = stationPose(focusStation({ id: "n", pos: [0, -28.5, 50], half: [0.5, 0.85], node: null }, 3, [0, 0, 1]));
  assert.ok(f.pos[1] - -28.5 > 0 && f.pos[1] - -28.5 < 1, `focus eye ${f.pos[1]}`);
});

test("readout: genre bands climb the monolith, stats become gauges, print gets a volume stack", () => {
  const details = hub("details", [
    node("g1", { group: "Genres" }), node("g2", { group: "Genres" }),
    node("s1", { group: "Stats", label: "88%" }), node("s2", { group: "Stats", label: "TV" }),
    node("p1", { group: "Publication", sub: "Volumes", label: "12 volumes" }),
  ]);
  const r = readoutLayout(details, true);
  assert.ok(r.genres[1].y > r.genres[0].y);
  assert.equal(r.gauges.length, 2);
  assert.equal(r.blocks.length, 1);
  assert.deepEqual(r.volumes && { count: r.volumes.count, unit: r.volumes.unit }, { count: 12, unit: "volume" });
  assert.equal(readoutLayout(details, false).volumes, null);
});

test("gauge values and volume slabs", () => {
  assert.equal(gaugeValue("88%"), 0.88);
  assert.ok(gaugeValue("1,100 chapters") > gaugeValue("12 episodes"));
  assert.equal(gaugeValue("TV"), 0.55);
  assert.equal(volumeSlabs(12, 100), 12);
  assert.equal(volumeSlabs(null, 95), 10);
  assert.equal(volumeSlabs(null, null), 0);
  assert.equal(volumeSlabs(110, null), 40);
});

test("neighbor: arrows move through a row, wrap at the ends, and step between rows", () => {
  const pts = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 100, y: 0 }, { id: "c", x: 200, y: 0 }, { id: "d", x: 100, y: 100 }];
  assert.equal(neighbor(pts, "a", "right"), "b");
  assert.equal(neighbor(pts, "b", "left"), "a");
  assert.equal(neighbor(pts, "c", "right"), "a", "wraps");
  assert.equal(neighbor(pts, "b", "down"), "d");
  assert.equal(neighbor(pts, "a", "up"), null);
  assert.equal(neighbor(pts, null, "right"), "b", "nothing aimed: the most central");
  assert.equal(neighbor([], "a", "left"), null);
});

test("phones: each floor of the elevator is a stop on its rail, monolith first", () => {
  const a = atriumLayout(graph("anime", six), true);
  const stops = railStops(a.station, [MONOLITH_CENTER, ...a.doors.map((d) => d.pos)]);
  assert.equal(stops[0], 0);
  assert.ok(Math.abs(stops[stops.length - 1] - 1) < 1e-6, "the last floor ends the shaft");
  for (let i = 1; i < stops.length; i++) assert.ok(stops[i] > stops[i - 1], "floors go down the shaft in order");
  // At a floor's stop, the camera looks at that floor's doorway.
  for (const [i, d] of a.doors.entries()) {
    const pose = stationPose(a.station, stops[i + 1]);
    assert.ok(Math.abs(pose.look[1] - d.pos[1]) < 0.6, `floor ${d.hub}`);
  }
});

test("phones: the Memory Hall's carousel stops at every pedestal", () => {
  const hub: Hub = { id: "characters", label: "Characters", kanji: "人物", tone: "acc-1", nodes: Array.from({ length: 7 }, (_, i) => node(`char:${i}`, { group: i < 2 ? "main" : "supporting" })) } as Hub;
  const h = hallLayout(hub, true);
  const stops = railStops(h.station, h.targets.map((t) => t.pos));
  assert.equal(stops.length, 7);
  assert.equal(stops[0], 0);
  assert.ok(Math.abs(stops[6] - 1) < 1e-6);
  for (let i = 1; i < 7; i++) assert.ok(stops[i] > stops[i - 1]);
});

test("snapStop: settles on the nearest stop, or flicks on to the next", () => {
  const stops = [0, 0.25, 0.5, 0.75, 1];
  assert.equal(snapStop(stops, 0.3), 1);
  assert.equal(snapStop(stops, 0.4), 2);
  assert.equal(snapStop(stops, 0.3, FLICK + 0.1), 2, "a flick forward goes on past the nearest");
  assert.equal(snapStop(stops, 0.3, -(FLICK + 0.1)), 1);
  assert.equal(snapStop(stops, 1, 5), 4, "nothing past the end");
  assert.equal(snapStop(stops, 0, -5), 0);
  assert.equal(snapStop([], 0.5), -1);
});
