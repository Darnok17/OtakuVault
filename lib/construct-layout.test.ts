import { test } from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import type { Hub, HubId, TitleGraph, WebNode } from "./title-graph";
import {
  ATRIUM_RADIUS, MONOLITH, MONOLITH_CENTER, adjacentLayout, adjacentTiers, approachMode, atriumLayout, chamberLayout, exitsLayout, focusStation,
  gaugeValue, lateralVia, linkKind, neighbor, panePose, railLayout, readoutLayout, relayLayout, roomLayout, railStops, snapStop, sourceLayout,
  hallLayout, stationPose, volumeSlabs, zoomPose, FLICK, NEAREST, ZOOM_MAX, type Station, type V3,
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

test("phones: each floor's room stands well apart from the others' (none shows through another)", () => {
  const g = graph("anime", six);
  const a = atriumLayout(g, true);
  const rooms = a.doors.map((d) => roomLayout(g, g.hubs.find((h) => h.id === d.hub)!, d, true));
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const [p, q] = [rooms[i].origin, rooms[j].origin];
    assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 100, `${rooms[i].hub} vs ${rooms[j].hub}`);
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
  // Stepped tiers: each row behind is higher, so it shows over the one in front.
  const rowOf = (t: { pos: V3 }) => Math.round(t.pos[2] * 10);
  const tiers = [...new Set(rest.map(rowOf))].sort((x, y) => y - x);
  assert.ok(tiers.length >= 2);
  const lowest = (z: number) => Math.min(...rest.filter((t) => rowOf(t) === z).map((t) => t.pos[1]));
  for (let i = 1; i < tiers.length; i++) assert.ok(lowest(tiers[i]) > lowest(tiers[i - 1]), "each tier stands higher");
  // Mains are bigger than the supporting cast.
  assert.ok(mains[0].half[1] > rest[0].half[1]);
  // Phones: a carousel in one line.
  const phone = hallLayout(hub("characters", nodes), true);
  assert.ok(phone.targets.every((t) => t.pos[2] === 0));
});

test("Relay: a grid; characters in front, one row per language behind, each actor behind their character", () => {
  const nodes = [
    node("va:1", { group: "Japanese", links: ["cast:char:1", "cast:char:2"] }),
    node("va:2", { group: "English", links: ["cast:char:1"] }),
    node("va:3", { group: "Japanese", links: ["cast:char:3"] }),
    node("va:4", { group: "Japanese", links: ["cast:char:3"] }), // a second Japanese voice for char 3
    node("va:5", { group: "English", links: [] }), // voices no one shown here
    node("cast:char:1", { anchor: true }), node("cast:char:2", { anchor: true }), node("cast:char:3", { anchor: true }),
  ];
  const l = relayLayout(hub("cast", nodes));
  assert.deepEqual(l.rows.map((r) => r.language), ["Japanese", "English"]);
  const t = (id: string) => l.targets.find((x) => x.id === id)!;
  const a = (id: string) => l.anchors.find((x) => x.id === id)!;
  // The characters are the front row; every language row stands behind it, farther and higher.
  assert.ok(l.anchors.every((x) => x.pos[2] === 0));
  assert.ok(l.rows[0].z < 0 && l.rows[1].z < l.rows[0].z && l.rows[1].y > l.rows[0].y);
  assert.equal(t("va:1").pos[2], l.rows[0].z);
  assert.equal(t("va:2").pos[2], l.rows[1].z);
  // Down a column: each actor straight behind their (first) character.
  assert.equal(t("va:1").pos[0], a("cast:char:1").pos[0]);
  assert.equal(t("va:2").pos[0], a("cast:char:1").pos[0]);
  assert.equal(t("va:3").pos[0], a("cast:char:3").pos[0]);
  // Two in one cell: the second steps aside, half a column.
  assert.ok(Math.abs(t("va:4").pos[0] - t("va:3").pos[0]) > 0.5);
  // Nobody to stand behind: at the row's end.
  assert.ok(t("va:5").pos[0] > a("cast:char:3").pos[0]);
  // Streams: one per actor–character link, in the actor's language.
  assert.equal(l.streams.length, 5);
  assert.deepEqual(l.streams.map((s) => s.language).sort(), ["English", "Japanese", "Japanese", "Japanese", "Japanese"]);
  // The camera slides along the front row.
  assert.equal(approachMode(l.station), "zoom");
});

test("Source: one block per staff group, side by side with space between, key people at eye level", () => {
  const anime = sourceLayout(hub("staff", [node("a", { group: "Direction" }), node("b", { group: "Music & sound" }), node("c", { group: "Direction" })]), false, false);
  assert.deepEqual(anime.columns.map((c) => c.label), ["Direction", "Music & sound"]);
  const t = (id: string) => anime.targets.find((x) => x.id === id)!;
  assert.ok(Math.abs(t("a").pos[1] - 1.4) < 0.01 && t("c").pos[1] > t("a").pos[1], "the first sits at eye level, the next above");
  assert.equal(t("a").pos[0], t("c").pos[0], "a group stacks in one column");
  assert.ok(t("b").pos[0] - t("a").pos[0] > 1.7 + 0.5, "groups stand apart by more than a slab");
  const print = sourceLayout(hub("staff", [node("x", { group: "Creators" }), node("y", { group: "Translation" })]), true, false);
  assert.deepEqual(print.columns.map((col) => col.label), ["Creators", "Translation"]);
  // A long group is one block of several close columns, with one caption.
  const many = sourceLayout(hub("staff", [
    ...Array.from({ length: 14 }, (_, i) => node(`o${i}`, { group: "Animation & art" })), node("d", { group: "Direction" }),
  ]), false, false);
  assert.deepEqual(many.columns.map((c) => c.label), ["Direction", "Animation & art"]);
  const xs = [...new Set(many.targets.filter((x) => x.id.startsWith("o")).map((x) => x.pos[0].toFixed(2)))].map(Number).sort((p, q) => p - q);
  assert.equal(xs.length, 3);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] < 2.0, "the block's columns stand close");
  assert.ok(Math.max(...many.targets.map((x) => x.pos[1])) < 1.4 + 6 * 0.6, "no column taller than six");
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
  assert.ok(y("side") < y("seq") - 1, "the side story is on its own rail, below");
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

test("readout: gauges on the monolith's left, genre chips along its base, no overlaps, a volume stack for print", () => {
  const details = hub("details", [
    ...["g1", "g2", "g3", "g4", "g5", "g6"].map((id) => node(id, { group: "Genres" })),
    ...["88%", "TV", "28 episodes", "Fall 2023", "Manga"].map((label, i) => node(`s${i}`, { group: "Stats", label })),
    node("st1", { group: "Studios" }), node("st2", { group: "Studios" }),
    node("p1", { group: "Publication", sub: "Volumes", label: "12 volumes" }),
    node("t1", { group: "Tags" }), node("t2", { group: "Tags" }),
  ]);
  for (const phone of [false, true]) {
    const r = readoutLayout(details, false, phone);
    assert.equal(r.gauges.length, 5);
    assert.equal(r.genres.length, 6);
    assert.equal(r.blocks.length, 2);
    // Nothing overlaps anything else (boxes in x/y, at about the same depth).
    const all = [...r.genres, ...r.gauges, ...r.blocks].map((x) => x.target);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const [p, q] = [all[i], all[j]];
      const apart = Math.abs(p.pos[0] - q.pos[0]) >= p.half[0] + q.half[0] - 1e-6 || Math.abs(p.pos[1] - q.pos[1]) >= p.half[1] + q.half[1] - 1e-6
        || Math.abs(p.pos[2] - q.pos[2]) > 0.5;
      assert.ok(apart, `${phone ? "phone" : "desktop"}: ${p.id} overlaps ${q.id}`);
    }
    if (!phone) {
      // Desktop: the gauges stand clear left of the monolith (the pane takes its right).
      assert.ok(r.gauges.every((g) => g.target.pos[0] + g.target.half[0] < -MONOLITH.width / 2));
      assert.ok(r.genres.every((g) => g.target.pos[1] < MONOLITH.base), "the genres run along the base");
    }
  }
  const print = readoutLayout(details, true);
  assert.equal(print.blocks.length, 1);
  assert.deepEqual(print.volumes && { count: print.volumes.count, unit: print.volumes.unit }, { count: 12, unit: "volume" });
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

test("Adjacent Constructs: ranked tiers, the top one alone in front, every tier farther and higher", () => {
  assert.deepEqual(adjacentTiers(12), [1, 2, 3, 4, 2]);
  assert.deepEqual(adjacentTiers(12, true), [1, 2, 3, 3, 3]);
  const nodes = Array.from({ length: 12 }, (_, i) => node(`sim:${i}`));
  const l = adjacentLayout(hub("similar", nodes));
  const t = l.targets;
  assert.equal(t[0].pos[0], 0, "the top recommendation stands centre");
  for (let i = 1; i < t.length; i++) assert.ok(t[i].pos[2] <= t[i - 1].pos[2], "rank never comes nearer");
  assert.ok(t[0].half[1] > t[11].half[1], "the top one is the largest");
  // In a tier, no two overlap (their names have room).
  for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
    if (t[i].pos[2] !== t[j].pos[2]) continue;
    assert.ok(Math.abs(t[i].pos[0] - t[j].pos[0]) > t[i].half[0] + t[j].half[0] + 0.6);
  }
});

test("Exit Nodes: links grouped by where they lead, the trailer first", () => {
  assert.equal(linkKind("Trailer"), "trailer");
  assert.equal(linkKind("Crunchyroll"), "stream");
  assert.equal(linkKind("Netflix"), "stream");
  assert.equal(linkKind("Official Site (Japanese)"), "official");
  assert.equal(linkKind("Twitter (Japanese)"), "official");
  assert.equal(linkKind("AniList"), "catalogue");
  assert.equal(linkKind("MyAnimeList"), "catalogue");
  const sites = ["Trailer", "Official Site", "Twitter", "Crunchyroll", "Netflix", "AniList", "MyAnimeList"];
  const l = exitsLayout(hub("watch", sites.map((s) => node(`link:${s}`, { label: s }))), false);
  const x = (s: string) => l.targets.find((t) => t.id === `link:${s}`)!.pos[0];
  assert.ok(x("Trailer") < x("Crunchyroll") && x("Netflix") < x("Official Site") && x("Twitter") < x("AniList"));
  // Space between groups is wider than between ports in a group.
  const inGroup = Math.abs(x("AniList") - x("MyAnimeList"));
  assert.ok(x("Crunchyroll") - x("Trailer") > 1.6 + 0.5 && inGroup < 0.01 + 1.6);
  const phone = exitsLayout(hub("watch", sites.map((s) => node(`link:${s}`, { label: s }))), true);
  const y = (s: string) => phone.targets.find((t) => t.id === `link:${s}`)!.pos[1];
  assert.ok(y("Trailer") > y("Crunchyroll") && y("Crunchyroll") > y("Official Site") && y("Official Site") > y("AniList"), "phones: groups one under another");
});

// Where a world rectangle (centre, half sizes on the camera's axes) lands, in pixels.
function rectPx(pos: V3, look: V3, centre: V3, right: V3, up: V3, hw: number, hh: number, w: number, h: number) {
  const pts = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => project(pos, look,
    [centre[0] + right[0] * hw * sx + up[0] * hh * sy, centre[1] + right[1] * hw * sx + up[1] * hh * sy, centre[2] + right[2] * hw * sx + up[2] * hh * sy], w / h));
  const xs = pts.map((p) => ((p.x + 1) / 2) * w), ys = pts.map((p) => ((1 - p.y) / 2) * h);
  return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
}

test("record pane: in the world beside its target, clear of it, on screen, readable at 1:1", () => {
  const W = 1440, H = 840;
  const target = { pos: [0.3, 1.5, -2] as V3, half: [0.6, 0.9] as [number, number] };
  const st = focusStation({ id: "n", ...target, node: null }, 3, [0, 0, 1]);
  const { pos: eye, look } = stationPose(st);
  const p = panePose({ eye, look, fov: 50, aspect: W / H, viewH: H, target, px: 360, phone: false });
  const pane = rectPx(eye, look, [p.pos[0] - p.up[0] * 0.5, p.pos[1] - p.up[1] * 0.5, p.pos[2] - p.up[2] * 0.5], p.right, p.up, p.width / 2, 0.5, W, H);
  const tgt = rectPx(eye, look, target.pos, [1, 0, 0], [0, 1, 0], target.half[0], target.half[1], W, H);
  assert.ok(pane.l >= tgt.r - 1, `pane right of the target: ${pane.l.toFixed(0)} vs ${tgt.r.toFixed(0)}`);
  assert.ok(pane.r <= W && pane.l >= 0 && pane.t >= 0.15 * H, "on screen, under the HUD");
  assert.ok(Math.abs(pane.r - pane.l - 360 * Math.cos(Math.PI / 15)) < 40, `about 360 px wide: ${(pane.r - pane.l).toFixed(0)}`);
  assert.ok(p.maxHeight > 300 && p.maxHeight < H);
  // Phones: under the target, nearer the camera, the screen's width.
  const PW = 390, PH = 684;
  const pst = focusStation({ id: "n", ...target, node: null }, 3, [0, 0, 1], true);
  const pp = stationPose(pst);
  const q = panePose({ eye: pp.pos, look: pp.look, fov: 50, aspect: PW / PH, viewH: PH, target, px: 340, phone: true });
  const qr = rectPx(pp.pos, pp.look, q.pos, q.right, q.up, q.width / 2, 0.01, PW, PH);
  const qt = rectPx(pp.pos, pp.look, target.pos, [1, 0, 0], [0, 1, 0], target.half[0], target.half[1], PW, PH);
  assert.ok(qr.t >= qt.b - 2, `phone pane under the target: ${qr.t.toFixed(0)} vs ${qt.b.toFixed(0)}`);
  assert.ok(Math.abs(qr.r - qr.l - 340) < 30 && qr.l >= 0 && qr.r <= PW, `phone pane ${qr.l.toFixed(0)}..${qr.r.toFixed(0)}`);
  assert.ok(q.maxHeight > 150 && q.maxHeight < PH * 0.6);
  // A room's own record (no target) stands at the left, on screen.
  const room = panePose({ eye, look, fov: 50, aspect: W / H, viewH: H, target: null, px: 360, phone: false });
  const rr = rectPx(eye, look, room.pos, room.right, room.up, room.width / 2, 0.01, W, H);
  assert.ok(rr.l >= 0 && rr.r < W / 2, `room pane ${rr.l.toFixed(0)}..${rr.r.toFixed(0)}`);
  const right = panePose({ eye, look, fov: 50, aspect: W / H, viewH: H, target: null, px: 360, phone: false, side: "right" });
  const rp = rectPx(eye, look, right.pos, right.right, right.up, right.width / 2, 0.01, W, H);
  assert.ok(rp.l > W / 2 && rp.r <= W, `right pane ${rp.l.toFixed(0)}..${rp.r.toFixed(0)}`);
});

test("moving closer: dolly along a rail that runs inward, zoom elsewhere, never through the target", () => {
  const inward: Station = { rail: [[0, 2, 10], [0, 2, 4]], look: [[0, 1, 0], [0, 1, 0]], dolly: 0, cone: [0.3, 0.2] };
  const sideways: Station = { rail: [[-5, 2, 8], [5, 2, 8]], look: [[-5, 1, 0], [5, 1, 0]], dolly: 0, cone: [0.3, 0.2] };
  const fixed: Station = { rail: [[0, 2, 8], [0, 2, 8]], look: [[0, 1, 0], [0, 1, 0]], dolly: 0, cone: [0.3, 0.2] };
  assert.equal(approachMode(inward), "dolly");
  assert.equal(approachMode(sideways), "zoom");
  assert.equal(approachMode(fixed), "zoom");
  const z = zoomPose([0, 0, 10], [0, 0, 0], 1);
  assert.ok(Math.abs(z[2] - 10 * (1 - ZOOM_MAX)) < 1e-9);
  assert.deepEqual(zoomPose([0, 0, 10], [0, 0, 0], 0), [0, 0, 10]);
  const close = zoomPose([0, 0, 2], [0, 0, 0], 1);
  assert.ok(close[2] >= NEAREST - 1e-9, "never nearer than NEAREST");
});

test("lateral moves glide back through the space, not straight across", () => {
  const via = lateralVia([0, 2, 4], [4, 2, 4], [2, 3, 10]);
  assert.equal(via.length, 1);
  assert.ok(via[0][2] > 4 && via[0][1] > 2, "back toward the room's viewpoint and up");
  assert.deepEqual(lateralVia([0, 2, 4], [0.5, 2, 4], [2, 3, 10]), []);
});
