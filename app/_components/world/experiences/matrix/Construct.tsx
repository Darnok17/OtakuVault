"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, ChromaticAberration, EffectComposer, Noise, Vignette } from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";
import { Euler, Matrix4, PerspectiveCamera, Quaternion, Vector2, Vector3 } from "three";
import { MONOLITH_CENTER, blockAt, neighbor, railStops, snapStop, stationPose, type Dir, type Target, type V3 } from "@/lib/construct-layout";
import { DEPTH_EASE, depthGate, depthMix, realDepth } from "@/lib/construct-depth";
import { HOLO_POINTS, type HoloCloud } from "@/lib/construct-hologram";
import { MOSAIC } from "@/lib/construct-mosaic";
import { RateMeter } from "@/lib/construct-sound";
import { PHONE_WIDTH } from "@/lib/title-graph-layout";
import type { Location } from "@/lib/world-location";
import type { Transition } from "@/lib/world-director";
import { gsap } from "../../engine/gsap-plugins";
import { markFraction, markGlyphs } from "../../engine/list-marks";
import { useDetailedHolograms } from "../../engine/motion";
import { useWorldHover, useWorldPanel } from "../../engine/store";
import { TEST_HOOKS, metric } from "../../engine/test-hooks";
import type { ExperienceProps } from "../../engine/types";
import Governor from "../../gl/governor";
import PlaneSurface, { type PlanePlace } from "../../gl/plane-surface";
import type { SceneTheme } from "../../gl/scene-theme";
import WorldStats from "../../gl/stats";
import { Dissolve, Floor, makeDissolve } from "./fx";
import Glow, { type GlowLook } from "./glow";
import Hologram, { holoCloud, makeHolo, type HoloPlace } from "./hologram";
import { holoDepth } from "./depth";
import type { GlyphAtlas } from "./glyphs";
import Images, { type ImageLook } from "./images";
import Labels, { type LabelFrame, type LabelSync } from "./labels";
import { buildChamber, buildModel, hubOf, personOf, placeFor, readoutTargets, type ChamberModel, type ConstructModel, type GlowItem, type ImageItem, type LabelSpec, type Place } from "./model";
import Monolith, { makeMonolith } from "./monolith";
import Rain, { makeRain } from "./rain";
import { useRecordDecode } from "./record";
import { Rig, flightPath } from "./rig";
import { ImageAtlas, makeShared, palette, put, type Shared } from "./shared";
import { ConstructSound } from "./sound";
import Streams, { makeStreams } from "./streams";

// The Construct (docs/theme-worlds/themes/matrix.md): the Matrix theme's world. A boundless black
// volume with a faint receding floor grid and rain falling through it in 3D; the title's cover
// stands at the centre as a memory monolith, and each sector is a room off the atrium. Everything
// here is drawn from ./model.ts; this file holds the scene together: the camera and its input,
// the director's timelines (intro, dive, surface, lateral, cross-title), the labels and the
// record pane (the engine's focus panel, pinned beside the target).

const FOV = 50;
const RAIN: Record<"high" | "mid" | "low", number> = { high: 40000, mid: 12000, low: 3000 };
const phoneQuery = `(max-width:${PHONE_WIDTH}px)`;
const subscribePhone = (cb: () => void) => { const mq = window.matchMedia(phoneQuery); mq.addEventListener("change", cb); return () => mq.removeEventListener("change", cb); };
const isPhoneNow = () => window.matchMedia(phoneQuery).matches;
const coarseQuery = "(pointer: coarse)";
const subscribeCoarse = (cb: () => void) => { const mq = window.matchMedia(coarseQuery); mq.addEventListener("change", cb); return () => mq.removeEventListener("change", cb); };
const isCoarseNow = () => window.matchMedia(coarseQuery).matches;
// What the browser says about the device's memory and data saving, read once (they don't change
// within a visit).
const deviceNow = () => {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return { memory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null, saveData: nav.connection?.saveData === true };
};

// Which space a location is in, and a key for its station (dolly and head reset when it changes).
const placeKey = (l: Location) => `${l.hub}|${l.node}|${l.person}|${l.work}`;

type Live = {
  location: Location;
  place: Place;
  model: ConstructModel;
  chamber: ChamberModel | null;
  marks: ExperienceProps["marks"];
  reduced: boolean;
  frozen: number | null;
  doorLit: number; // the intro lights the sectors
  coreLit: number;
  paneLit: number;
  flying: boolean;
  holo: string | null; // the target whose dormant placeholder a materialized hologram replaces
  billboard: boolean; // the low tier: holograms are portrait billboards, not points
};

export default function Construct(props: ExperienceProps & { theme: SceneTheme; atlas: GlyphAtlas }) {
  const { graph, location, person, marks, go, back, director, audio, tier, motion, flash, clock, onReady, theme, atlas } = props;
  const phone = useSyncExternalStore(subscribePhone, isPhoneNow, () => false);
  const model = useMemo(() => buildModel(graph, phone), [graph, phone]);
  const chamber = useMemo(() => (location.hub && location.node && location.person != null && person?.works
    ? buildChamber(model, location.hub, location.node, person.works) : null), [model, location.hub, location.node, location.person, person]);
  const place = useMemo(() => placeFor(model, location, chamber), [model, location, chamber]);
  const reduced = motion.reduced;
  const tierName = tier.tier === "none" ? "low" : tier.tier;
  const low = tierName === "low";

  // The hologram standing now (matrix.md "Holograms"): the open character in the Memory Hall, or
  // the open role in a voice actor's side chamber, as a point cloud: 20k points on high, 6k on mid
  // and every phone, fewer once the governor steps quality down. The low tier keeps the
  // scanline-shaded portrait billboard (images.tsx) instead.
  const holoTier = low ? null : phone || tierName === "mid" ? "mid" : "high";
  const holoBudget = holoTier ? Math.round(HOLO_POINTS[holoTier] * (tier.quality >= 1 ? 0.6 : 1)) : 0;
  const { hub: lHub, node: lNode, person: lPerson, work: lWork } = location;
  const holoAt = useMemo(() => {
    let t: Target | undefined;
    if (lHub === "characters" && lNode && lPerson == null) t = model.rooms.characters?.targets.find((x) => x.id === lNode);
    else if (lHub === "cast" && lPerson != null && lWork && chamber) t = chamber.targets.find((x) => x.id === lWork);
    if (!t?.node?.image) return null;
    const base: V3 = [t.pos[0], t.pos[1] - t.half[1], t.pos[2]];
    const cam = stationPose(place.station).pos;
    const at: HoloPlace = { base, height: t.half[1] * 2, rest: Math.atan2(cam[0] - base[0], cam[2] - base[2]) };
    return { id: t.id, url: t.node.image, place: at, center: t.pos };
  }, [lHub, lNode, lPerson, lWork, model, chamber, place.station]);
  const holoKey = holoAt && holoTier ? `${holoAt.id}|${holoAt.url}|${holoTier}|${holoBudget}` : null;
  const [cloud, setCloud] = useState<{ key: string; cloud: HoloCloud } | null>(null);
  useEffect(() => {
    if (!holoAt || !holoTier || !holoKey) return;
    let alive = true;
    holoCloud(holoAt.url, holoTier, holoBudget).then((c) => { if (alive) setCloud({ key: holoKey, cloud: c }); }, () => {});
    return () => { alive = false; };
  }, [holoAt, holoTier, holoBudget, holoKey]);
  const holoNow = cloud && cloud.key === holoKey ? cloud.cloud : null;

  // Model depth (PLAN §4.1): on a desktop `high` device with the "Detailed holograms" setting on,
  // effects on and motion unreduced, the hologram standing gets a real depth map from a model in
  // a worker (./depth.ts), asked for only once the intro is over and the hologram is open: the
  // model downloads on the first one, and never anywhere else. The fake relief draws first; the
  // points ease to the real shape when it arrives.
  const detailed = useDetailedHolograms();
  const coarse = useSyncExternalStore(subscribeCoarse, isCoarseNow, () => true);
  const [device] = useState(deviceNow);
  const gate = useMemo(() => depthGate({
    enabled: detailed, tier: tier.base, coarsePointer: coarse, width: phone ? PHONE_WIDTH : PHONE_WIDTH + 1, phoneWidth: PHONE_WIDTH,
    deviceMemory: device.memory, saveData: device.saveData, fx: motion.fx, reduced,
  }), [detailed, tier.base, coarse, phone, device, motion.fx, reduced]);
  const inIntro = useSyncExternalStore(director.subscribe, director.isIntro, () => true);
  // Test hooks: ?worlddepth=fake keeps the fake relief (for side-by-side frames), and
  // ?worldholoyaw=<degrees> turns the hologram that far past its limit, to look at its depth.
  const [forceFake] = useState(() => testParam("worlddepth") === "fake");
  const [holoYaw] = useState(() => { const v = Number(testParam("worldholoyaw") ?? NaN); return Number.isFinite(v) ? (v * Math.PI) / 180 : 0; });
  const [depth] = useState(holoDepth);
  useEffect(() => depth.acquire(), [depth]);
  useEffect(() => { metric("depthGate", gate); }, [gate]);
  const [real, setReal] = useState<{ key: string; z: Float32Array } | null>(null);
  useEffect(() => {
    if (!gate.ok || forceFake || inIntro || !holoNow || !holoAt || !holoKey) return;
    let alive = true;
    depth.get(holoAt.url).then((map) => {
      if (!alive || !map) return;
      setReal({ key: holoKey, z: realDepth(holoNow.pos, holoNow.count, 2 / 3, map) });
    }, () => {});
    return () => { alive = false; };
  }, [gate.ok, forceFake, inIntro, holoNow, holoAt, holoKey, depth]);
  const realNow = real && real.key === holoKey && holoNow && real.z.length === holoNow.count ? real.z : null;

  // Shared GL state, made once.
  const [pal] = useState(() => palette(theme));
  const [shared] = useState<Shared>(() => {
    const s = makeShared(pal);
    s.uGlyphs.value = atlas.texture; s.uGrid.value = atlas.grid; s.uRamp.value = atlas.ramp;
    return s;
  });
  const [rain] = useState(makeRain);
  const [mono] = useState(makeMonolith);
  const [su] = useState(makeStreams);
  const [du] = useState(makeDissolve);
  const [rig] = useState(() => new Rig());
  // The rain's speed, integrated in the frame loop so speeding up never jumps the columns.
  const [speed] = useState(() => ({ value: 1 }));
  const [holo] = useState(makeHolo);
  const [sound] = useState(() => new ConstructSound(audio));
  useEffect(() => () => sound.dispose(), [sound]);
  const glyphTint = useMemo(() => new Vector3(pal.glyph.r, pal.glyph.g, pal.glyph.b), [pal]);

  // Images: everything in the model in one atlas, the open chamber's in its own.
  const atlasWorld = useMemo(() => new ImageAtlas(model.images.map((i) => i.url).filter((u): u is string => !!u), phone), [model, phone]);
  const atlasChamber = useMemo(() => new ImageAtlas(chamber ? chamber.images.map((i) => i.url).filter((u): u is string => !!u) : [], phone), [chamber, phone]);
  useEffect(() => () => atlasWorld.dispose(), [atlasWorld]);
  useEffect(() => () => atlasChamber.dispose(), [atlasChamber]);
  // Load a space's images the first time it's visited (and the next room's on hover).
  const loadSpace = useCallback((space: string) => {
    atlasWorld.load(model.images.filter((i) => i.space === space).map((i) => i.url));
  }, [atlasWorld, model]);
  useEffect(() => { loadSpace(place.space === "person" ? location.hub ?? "atrium" : place.space); }, [loadSpace, place.space, location.hub]);
  useEffect(() => { if (chamber) atlasChamber.load(chamber.images.map((i) => i.url)); }, [chamber, atlasChamber]);

  // Everything the frame loop and the timelines read, current as of the last commit.
  const live = useRef<Live>({ location, place, model, chamber, marks, reduced, frozen: clock.frozen, doorLit: 1, coreLit: 1, paneLit: 0, flying: false, holo: null, billboard: false });
  useLayoutEffect(() => {
    const l = live.current;
    l.location = location; l.place = place; l.model = model; l.chamber = chamber; l.marks = marks; l.reduced = reduced; l.frozen = clock.frozen;
    l.billboard = low;
    rig.setStation(placeKey(location) + (chamber ? "+c" : ""), place.station);
  }, [location, place, model, chamber, marks, reduced, clock.frozen, rig, low]);

  const setHovered = useWorldHover((s) => s.setHovered);
  const camRef = useRef<PerspectiveCamera | null>(null);

  // Aiming at something: a soft blip pitched by its weight (mains higher), and in the Memory
  // Hall the character's point cloud starts sampling, so opening it is instant.
  const weights = useMemo(() => new Map(graph.hubs.flatMap((h) => h.nodes.map((n) => [n.id, n.weight] as const))), [graph]);
  const images = useMemo(() => new Map(graph.hubs.flatMap((h) => h.nodes.map((n) => [n.id, n.image] as const))), [graph]);
  useEffect(() => useWorldHover.subscribe((st, prev) => {
    const id = st.hovered;
    if (!id || id === prev.hovered) return;
    sound.blip(id === "core" ? 1 : id.startsWith("hub:") ? 0.55 : weights.get(id) ?? 0.4);
    const url = images.get(id);
    if (url && holoTier && id.startsWith("char:")) {
      holoCloud(url, holoTier, holoBudget).catch(() => {});
      // Its depth too, once the model is loaded (a hover never starts the download).
      if (gate.ok) depth.prefetch(url);
    }
  }), [sound, weights, images, holoTier, holoBudget, gate.ok, depth]);
  const labelSync: LabelSync = useRef(null);

  /* ---------- what each thing looks like now ---------- */

  const hubNodeLinks = useMemo(() => {
    // Characters lit by an aimed voice actor (their streams' far ends).
    const m = new Map<string, string[]>();
    for (const h of graph.hubs) for (const n of h.nodes) if (n.links) m.set(n.id, n.links);
    return m;
  }, [graph]);
  const markOfNode = useCallback((id: string) => {
    const node = graph.hubs.flatMap((h) => h.nodes).find((n) => n.id === id) ?? chamber?.targets.find((t) => t.id === id)?.node;
    return node?.detail.type === "title" ? live.current.marks?.[node.detail.anilistId] : undefined;
  }, [graph, chamber]);

  const imageLook = useCallback((it: ImageItem): ImageLook => {
    const l = live.current;
    const hot = useWorldHover.getState().hovered;
    const base = it.id.split("#")[0];
    const sel = l.location.node === base || l.location.work === base;
    const isHot = hot === base;
    let lit = it.lit, fill = 0, wire = false;
    if (it.mode === "holo") {
      // Opened, it lights into the portrait billboard only on the low tier; elsewhere it stays
      // dormant until the point hologram replaces it.
      lit = sel ? (l.billboard ? 1 : Math.max(it.lit, 0.3)) : isHot ? Math.max(it.lit, 0.6) : it.lit;
      // A voice actor in focus lights the characters they voice.
      const va = hot ?? l.location.node;
      if (va && hubNodeLinks.get(va)?.includes(it.id)) lit = Math.max(lit, 0.75);
    }
    if (it.mode === "mosaic" && it.space === "franchise" && it.id !== "show" && l.marks) {
      const m = markOfNode(it.id);
      if (m) fill = markFraction(m); else wire = true;
    }
    if (it.id === "show") {
      const m = l.marks?.[graph.anilistId];
      fill = m ? markFraction(m) : 0;
    }
    const someone = l.location.node != null && it.space === (l.location.hub ?? "");
    // The point hologram takes over from its placeholder as it builds.
    const hide = it.mode === "holo" && l.holo === it.id ? Math.min(1, holo.uBuild.value * 3) : 0;
    // In the Relay, a voice actor in focus stands alone: the transmitters round them step well back.
    const step = it.mode === "panel" && it.space === "cast" ? 0.3 : 0.6;
    return { lit: sel && it.mode !== "holo" ? Math.max(lit, 1) : someone && !isHot && !sel ? lit * step : lit, hot: isHot ? 1 : 0, fill, wire, hide };
  }, [hubNodeLinks, markOfNode, graph.anilistId, holo]);

  const volFill = useMemo(() => {
    const m = marks?.[graph.anilistId];
    const n = model.readout.volumes?.count ?? 0;
    if (!m || !n) return 0;
    return m.status === "completed" ? n : m.total > 0 ? Math.round((m.progress / m.total) * n) : 0;
  }, [marks, graph.anilistId, model]);
  const blocks = useMemo(() => new Map(model.readout.blocks.map((b) => [b.target.id, b])), [model]);
  const time = useCallback(() => shared.uTime.value, [shared]);
  const glowLook = useCallback((it: GlowItem): GlowLook => {
    const l = live.current;
    const hot = useWorldHover.getState().hovered;
    const isHot = it.id != null && (hot === it.id || l.location.node === it.id);
    const door = it.id?.startsWith("hub:");
    const vol = it.id?.startsWith("vol:");
    let intensity = it.intensity;
    // The doorways light up at the end of the intro and step back while you're inside.
    if (door) intensity *= l.doorLit * (l.location.hub && l.location.hub !== "details" ? 0.4 : 1);
    // The readout (bands, gauges, data blocks, the volume stack) wraps the monolith only while you focus it.
    else if (it.space === "atrium" && it.id != null) intensity *= l.location.hub === "details" ? 1 : 0;
    const value = vol ? (Number(it.id!.slice(4)) < volFill ? 1 : 0) : it.value;
    const b = it.id ? blocks.get(it.id) : undefined;
    return { intensity, hot: isHot ? 1 : 0, value, pos: b ? blockAt(b, time()) : undefined };
  }, [volFill, blocks, time]);

  const labelMarks = useMemo(() => {
    const out: Record<string, string | undefined> = {};
    if (!marks) return out;
    for (const n of [...graph.hubs.flatMap((h) => h.nodes), ...(chamber?.targets.map((t) => t.node!) ?? [])]) {
      if (n.detail.type === "title") { const m = marks[n.detail.anilistId]; if (m) out[n.id] = markGlyphs(m); }
    }
    return out;
  }, [marks, graph, chamber]);
  const specs = useMemo<LabelSpec[]>(() => [...model.labels, ...(chamber?.labels ?? [])], [model, chamber]);

  const labelFrame = useRef<LabelFrame>({
    camera: null, goal: () => 0, posOf: (s) => s.pos, hot: null, box: () => null, reduced, fog: 0.04,
  });
  useLayoutEffect(() => {
    const f = labelFrame.current;
    f.reduced = reduced;
    f.goal = (spec) => {
      const l = live.current;
      if (l.flying) return 0;
      const loc = l.location;
      const hot = useWorldHover.getState().hovered;
      if (spec.space !== l.place.space) return 0;
      if (spec.space === "atrium") {
        if (!loc.hub) return spec.kind === "door" ? l.doorLit : spec.kind === "core" ? l.coreLit : 0;
        if (spec.kind === "door") return 0;
        if (spec.kind === "core") return 0.7 * l.coreLit;
        return loc.node && loc.node !== spec.id && hot !== spec.id ? 0.45 : 1;
      }
      if (spec.kind === "caption") return 0.8;
      // A voice actor in focus: the ring's other names fall well back (they crowd the close-up).
      const others = spec.space === "cast" && loc.person == null ? 0.18 : 0.45;
      return loc.node || loc.work ? (spec.id === loc.node || spec.id === loc.work || spec.id === hot ? 1 : others) : 1;
    };
    f.posOf = (spec) => {
      const b = blocks.get(spec.id);
      return b && spec.space === "atrium" ? blockAt(b, shared.uTime.value) : spec.pos;
    };
    f.box = (id) => {
      const t = live.current.place.targets.find((x) => x.id === id);
      if (!t) return null;
      const b = blocks.get(id);
      return { pos: b ? blockAt(b, shared.uTime.value) : t.pos, half: t.half };
    };
  }, [reduced, blocks, shared]);

  /* ---------- aiming, picking and activating ---------- */

  // Screen positions of the current targets, for picking and the arrow keys.
  const projectTargets = useCallback(() => {
    const cam = camRef.current;
    const el = document.querySelector<HTMLElement>(".cx-canvas");
    if (!cam || !el) return [];
    const w = el.clientWidth, h = el.clientHeight;
    const v = new Vector3(), out: { id: string; x: number; y: number; r: [number, number]; d: number }[] = [];
    const focal = h / 2 / Math.tan((cam.fov * Math.PI) / 360);
    const time = shared.uTime.value;
    const targets = live.current.place.space === "atrium" && live.current.location.hub === "details" ? readoutTargets(live.current.model, time) : live.current.place.targets;
    for (const t of targets) {
      v.set(...t.pos).applyMatrix4(cam.matrixWorldInverse);
      const d = -v.z;
      if (d < 0.2) continue;
      v.set(...t.pos).project(cam);
      if (Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue;
      out.push({ id: t.id, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, r: [Math.max(12, (t.half[0] * focal) / d), Math.max(12, (t.half[1] * focal) / d)], d });
    }
    return out;
  }, [shared]);

  const pick = useCallback((x: number, y: number) => {
    let best: string | null = null, score = Infinity;
    for (const p of projectTargets()) {
      const dx = Math.abs(x - p.x) / p.r[0], dy = Math.abs(y - p.y) / p.r[1];
      if (dx > 1 || dy > 1) continue;
      const s = p.d + Math.hypot(dx, dy);
      if (s < score) { score = s; best = p.id; }
    }
    return best;
  }, [projectTargets]);

  // Click or Enter "jacks in": dive into the target. A target already open goes one deeper where
  // there's somewhere to go (a person's web), and an exit node opens its link.
  const activate = useCallback((id: string) => {
    const loc = live.current.location;
    if (id === "core") return go({ hub: "details", node: null, person: null, work: null });
    if (id.startsWith("hub:")) return go({ hub: id.slice(4) as Location["hub"], node: null, person: null, work: null });
    if (!loc.hub) return;
    if (loc.person != null) return go({ ...loc, work: id });
    if (loc.node === id) {
      const p = personOf(loc.hub, id);
      if (p != null) return go({ ...loc, person: p });
      const node = hubOf(graph, loc.hub)?.nodes.find((n) => n.id === id);
      if (node?.detail.type === "link") window.open(node.detail.url, "_blank", "noopener,noreferrer");
      return;
    }
    go({ hub: loc.hub, node: id, person: null, work: null });
  }, [go, graph]);

  const down = useRef<{ x: number; y: number; id: number; moved: boolean; touch: boolean; lx: number; ly: number; t: number; v: number } | null>(null);
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    down.current = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, id: e.pointerId, moved: false, touch: e.pointerType !== "mouse", t: e.timeStamp, v: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const railDir = useCallback(() => {
    // The station's rail on screen: dragging along it dollies (the elevator, the carousel).
    const cam = camRef.current, s = live.current.place.station;
    if (!cam) return null;
    const a = new Vector3(...s.rail[0]).project(cam), b = new Vector3(...s.rail[1]).project(cam);
    const el = document.querySelector<HTMLElement>(".cx-canvas");
    const w = el?.clientWidth ?? 1, h = el?.clientHeight ?? 1;
    const dx = (b.x - a.x) * w / 2, dy = -(b.y - a.y) * h / 2;
    const len = Math.hypot(dx, dy);
    const world = Math.hypot(s.rail[1][0] - s.rail[0][0], s.rail[1][1] - s.rail[0][1], s.rail[1][2] - s.rail[0][2]);
    return world < 0.5 ? null : { x: dx / (len || 1), y: dy / (len || 1), px: Math.max(len, 200) };
  }, []);
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = down.current;
    const rect = e.currentTarget.getBoundingClientRect();
    if (d && d.id === e.pointerId) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true;
      if (d.moved) {
        const mx = e.clientX - d.lx, my = e.clientY - d.ly;
        d.lx = e.clientX; d.ly = e.clientY;
        const rail = d.touch ? railDir() : null;
        // Touch drags along the rail (and swipes up the shaft); a mouse drag turns the head.
        if (rail) {
          const dd = -(mx * rail.x + my * rail.y) / rail.px * 1.4;
          rig.move(dd);
          const dt = Math.max(0.008, (e.timeStamp - d.t) / 1000);
          d.v = d.v * 0.6 + (dd / dt) * 0.4; // dolly per second, smoothed, for the flick
        } else rig.turn(-mx * 0.003, -my * 0.003);
        d.t = e.timeStamp;
      }
      return;
    }
    if (e.pointerType !== "mouse") return;
    const id = pick(e.clientX - rect.left, e.clientY - rect.top);
    if (useWorldHover.getState().hovered !== id) {
      setHovered(id);
      if (id?.startsWith("hub:")) loadSpace(id.slice(4));
    }
    e.currentTarget.style.cursor = id ? "pointer" : "";
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = down.current;
    down.current = null;
    if (d && d.id === e.pointerId && d.moved && d.touch) { swiped(d, e.clientX - d.x, e.clientY - d.y); return; }
    if (!d || d.id !== e.pointerId || d.moved) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const id = pick(e.clientX - rect.left, e.clientY - rect.top);
    if (id) activate(id);
    else back(); // clicking empty space surfaces, as everywhere
  };
  // Phones (matrix.md "Phone"): the atrium is an elevator and the Memory Hall a carousel. A swipe
  // settles on the nearest floor or pedestal (a flick goes on to the next) and aims it, so a tap
  // enters; with a character open, a sideways swipe walks to the next pedestal and the hologram
  // follows.
  const swiped = (d: { v: number }, dx: number, dy: number) => {
    const l = live.current;
    if (!l.model.phone) return;
    const loc = l.location;
    const hall = l.model.rooms.characters;
    if (loc.hub === "characters" && loc.node && loc.person == null && hall && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      const i = hall.targets.findIndex((t) => t.id === loc.node);
      const next = hall.targets[i + (dx < 0 ? 1 : -1)];
      if (next) { activate(next.id); setHovered(next.id); }
      return;
    }
    let stops: { at: V3[]; ids: string[] } | null = null;
    if (!loc.hub) stops = { at: [MONOLITH_CENTER, ...l.model.atrium.doors.map((x) => x.pos)], ids: ["core", ...l.model.atrium.doors.map((x) => x.target.id)] };
    else if (loc.hub === "characters" && !loc.node && hall) stops = { at: hall.targets.map((t) => t.pos), ids: hall.targets.map((t) => t.id) };
    if (!stops) return;
    const at = railStops(l.place.station, stops.at);
    const i = snapStop(at, rig.dolly, d.v);
    if (i < 0) return;
    rig.setDolly(at[i]);
    setHovered(stops.ids[i]);
  };
  const onWheel = useCallback((e: WheelEvent) => { e.preventDefault(); rig.move(e.deltaY * 0.0012); }, [rig]);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [onWheel]);

  // Keys: arrows move the reticle in the room's own spatial order (in the Memory Hall, and
  // anywhere a node is open, they walk to the next one); Enter jacks in; Shift+arrows turn the
  // head. Esc, T, M and S are the engine's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [role=menu], .ow-panel, .ow-hud")) return;
      if (director.isIntro()) return;
      const dirs: Record<string, Dir> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
      const dir = dirs[e.key];
      const loc = live.current.location;
      if (dir) {
        e.preventDefault();
        if (e.shiftKey) { rig.turn(dir === "left" ? 0.12 : dir === "right" ? -0.12 : 0, dir === "up" ? 0.08 : dir === "down" ? -0.08 : 0); return; }
        const pts = projectTargets();
        const open = loc.work ?? (loc.person == null ? loc.node : null);
        const from = useWorldHover.getState().hovered ?? open;
        const next = neighbor(pts, from, dir);
        if (!next) return;
        // With a node open, the arrows walk to the next one (the hologram follows).
        const button = document.querySelector<HTMLElement>(`.ow-a11y [data-target="${CSS.escape(next)}"]`);
        if (open && (dir === "left" || dir === "right")) {
          activate(next); setHovered(next);
          if (button) button.focus(); else wrapRef.current?.focus({ preventScroll: true });
          return;
        }
        setHovered(next);
        button?.focus();
        return;
      }
      // Enter on the open node's own QuickNav button goes one deeper (its person web, or its
      // link), as Enter on the aimed node in the scene does, rather than re-opening the node.
      const btn = target?.closest<HTMLElement>(".ow-a11y [data-target]")?.dataset.target;
      if (e.key === "Enter" && btn && btn === loc.node && loc.person == null) { e.preventDefault(); activate(btn); return; }
      if ((e.key === "Enter" || e.key === " ") && (!target || target === document.body || target.closest(".cx-stage"))) {
        const hot = useWorldHover.getState().hovered;
        if (hot) { e.preventDefault(); activate(hot); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [director, projectTargets, activate, setHovered, rig]);
  // A new place: coming back out aims what you came from; going in aims nothing, except from the
  // keyboard, where the first thing is aimed and its QuickNav button focused, so Tab → arrows →
  // Enter → Esc never strands focus on the page body.
  const keyboard = useRef(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "Tab" || e.key === "Enter" || e.key === "Escape" || e.key.startsWith("Arrow")) keyboard.current = true; };
    const off = () => { keyboard.current = false; };
    window.addEventListener("keydown", on, true);
    window.addEventListener("pointerdown", off, true);
    return () => { window.removeEventListener("keydown", on, true); window.removeEventListener("pointerdown", off, true); };
  }, []);
  const prevLoc = useRef<Location | null>(null);
  useEffect(() => {
    const l = live.current;
    const loc = l.location, prev = prevLoc.current;
    prevLoc.current = loc;
    if (!prev) return;
    let aim: string | null = null;
    if (prev.person != null && loc.person == null) aim = prev.node;
    else if (prev.node && !loc.node && prev.hub === loc.hub) aim = prev.node;
    else if (prev.hub && !loc.hub) aim = prev.hub === "details" ? "core" : `hub:${prev.hub}`;
    else if (loc.node && loc.person == null) aim = loc.work ?? loc.node;
    else if (keyboard.current) aim = l.place.targets[0]?.id ?? null;
    setHovered(aim);
    if (!keyboard.current || !aim) return;
    // The QuickNav lists the new place's buttons once the move has landed: wait for this one.
    const sel = `.ow-a11y [data-target="${CSS.escape(aim)}"]`;
    const until = performance.now() + 6000;
    let raf = 0, landed = 0;
    const tryFocus = () => {
      const busy = director.isBusy();
      const el = document.querySelector<HTMLElement>(sel);
      if (el && !busy) { el.focus(); return; }
      if (!busy) landed++;
      if (landed < 20 && performance.now() < until) { raf = requestAnimationFrame(tryFocus); return; }
      // No button for it here (a node's QuickNav lists what it links to): keep the keys on the
      // stage, where Enter acts on the aimed node, rather than on a stale button.
      const at = document.activeElement;
      if (!at || at === document.body || at.closest(".ow-a11y")) wrapRef.current?.focus({ preventScroll: true });
    };
    raf = requestAnimationFrame(tryFocus);
    return () => cancelAnimationFrame(raf);
  }, [location.hub, location.node, location.person, location.work, setHovered, director]);

  // "Trace signal": a person's web loads after the dive to their node; once it's there the camera
  // rides their outgoing stream out through the wall into the side chamber.
  const rodeTo = useRef<string | null>(null);
  useEffect(() => {
    if (!chamber || location.person == null) { rodeTo.current = null; return; }
    if (rodeTo.current === chamber.key) return;
    rodeTo.current = chamber.key;
    if (reduced || director.isBusy()) return;
    const f = flightPath(rig.pos, rig.look, chamber.via, stationPose(chamber.station));
    rig.fly(f);
    live.current.flying = true;
    const tw = gsap.to(f, {
      t: 1, duration: 1.3, ease: "power2.inOut",
      onComplete: () => { rig.fly(null); live.current.flying = false; },
    });
    gsap.timeline().to(rain.uStreak, { value: 0.7, duration: 0.45 }).to(rain.uStreak, { value: 0, duration: 0.6 }, 0.7);
    return () => { tw.progress(1); };
  }, [chamber, location.person, reduced, director, rig, rain]);

  /* ---------- overlays the timelines drive ---------- */

  const fadeRef = useRef<HTMLDivElement>(null);
  const irisRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<HTMLDivElement>(null);

  const terminal = useMemo(() => {
    const d = graph.hubs.find((h) => h.id === "details")!;
    const fact = (sub: string) => d.nodes.find((n) => n.sub === sub)?.label;
    const records = graph.hubs.reduce((s, h) => s + h.nodes.filter((n) => !n.anchor).length, 0);
    const media = { anime: "anime", manga: "manga", webtoon: "webtoon", novel: "novel" }[graph.entryType];
    const year = fact("Season")?.match(/\d{4}/)?.[0] ?? fact("Published")?.match(/\d{4}/)?.[0];
    return [
      `> trace "${graph.romaji}"`,
      ["found", media, fact("Format"), year, fact("Episodes") ?? fact("Chapters") ?? fact("Volumes"), `${records} records`].filter(Boolean).join(" · "),
    ];
  }, [graph]);

  /* ---------- the director's timelines ---------- */

  // Glitch bands, on the hologram standing (once it's built) or else the monolith: every one is
  // asked of the photosensitivity guard (at most three a second, one key for all of them), and
  // every one drawn is counted, so the rate is measured, not just enforced
  // (window.__world.metrics.glitch in dev and test builds).
  const runGlitch = useRef<(burst?: boolean) => void>(() => {});
  const glitches = useRef({ meter: new RateMeter(), attempts: 0 });
  useEffect(() => {
    runGlitch.current = () => {
      const g = glitches.current;
      g.attempts++;
      const report = () => metric("glitch", { attempts: g.attempts, drawn: g.meter.total, maxPerSecond: g.meter.max });
      // The guard's limit, and the drawn bands' own count on one clock: the guard and the meter
      // read the time a moment apart, which would let a fourth band in at the second's edge.
      const now = performance.now();
      if (live.current.reduced || g.meter.recent(now) >= 3 || !flash.limit("cx-glitch", 3)) { report(); return; }
      const grant = flash.flash({ area: 0.03, contrast: 0.25 });
      if (!grant.ok) { report(); return; }
      g.meter.note(now);
      report();
      const onHolo = live.current.holo != null && holo.uBuild.value > 0.98;
      const band = onHolo ? holo.uGlitch.value : mono.uGlitch.value;
      band.set(Math.random(), (onHolo ? 0.01 : 0.015) + Math.random() * 0.03, (Math.random() - 0.5) * (onHolo ? 0.12 : 0.25) * Math.min(1, grant.contrast * 4));
      setTimeout(() => band.set(0, 0, 0), 90 + Math.random() * 60);
    };
  }, [flash, mono, holo]);
  // A test hook: ?worldglitch=stress asks for a band twenty times a second, to show the guard
  // holding the drawn rate at three.
  const [stress] = useState(() => testParam("worldglitch") === "stress");
  // And ?worldwow=<seconds> holds the wow moment at that time, for reproducible frames of it.
  const [wowAt] = useState(() => { const v = Number(testParam("worldwow") ?? NaN); return Number.isFinite(v) ? v : null; });
  useEffect(() => {
    if (!stress) return;
    const id = setInterval(() => runGlitch.current(), 50);
    return () => clearInterval(id);
  }, [stress]);

  // The wow moment (matrix.md): a character opened in the Memory Hall. The rain round the
  // pedestal stops mid-fall, the nearest glyphs are pulled sideways into the projector beam, the
  // cone blooms on, and the glyphs burst into points that build the figure bottom to top along
  // the scanlines while rays flicker from the base and it turns slightly toward you. (Its record
  // decodes beside it: ./record.ts.) Under reduced motion it is simply there, still.
  useEffect(() => {
    if (!holoNow || !holoAt) return;
    const l = live.current;
    l.holo = holoAt.id;
    metric("hologram", { id: holoAt.id, points: holoNow.count, tier: holoTier });
    const tl = gsap.timeline();
    if (l.reduced) {
      put(holo.uBuild, 1); put(holo.uCone, 1); put(holo.uRays, 1); put(holo.turn, 0); put(holo.uDepth, 0);
      return () => { tl.kill(); l.holo = null; };
    }
    put(holo.uBuild, 0); put(holo.uCone, 0); put(holo.uRays, 0); put(holo.turn, -0.38); put(holo.uDepth, 0);
    const at = wowAt != null ? 0 : director.isBusy() ? 0.3 : 0.05;
    const BUILD = 1.9;
    // 1. The rain stops round the pedestal...
    tl.call(() => {
      rain.uHalt.value.set(holoAt.center[0], holoAt.center[1], holoAt.center[2], phone ? 2.6 : 3.4);
      put(rain.uHaltFall, rain.uFall.value);
      put(rain.uHaltY, rig.pos.y);
    }, [], at)
      .fromTo(rain.uHaltAmt, { value: 0 }, { value: 1, duration: 0.22, ease: "power2.out" }, at)
      // 2. ...its nearest glyphs are drawn into the beam...
      .fromTo(rain.uPull, { value: 0 }, { value: 1, duration: 0.95, ease: "power2.in" }, at + 0.15);
    // 3. ...the cone blooms on (as bright as the guard allows)...
    const grant = flash.flash({ area: 0.06, contrast: 0.35 });
    tl.to(holo.uCone, { value: grant.ok ? 1 : 0.6, duration: 0.4, ease: "power2.out" }, at + 0.45)
      // 4. ...and the figure builds from the base up, rays flickering, turning toward you.
      .call(() => sound.materialize(BUILD), [], at + 0.6)
      .to(holo.uBuild, { value: 1, duration: BUILD, ease: "power1.inOut" }, at + 0.6)
      .to(holo.uRays, { value: 1, duration: 0.3 }, at + 0.7)
      .to(holo.turn, { value: 0, duration: 1.7, ease: "power2.out" }, at + 0.8)
      // 5. The rain lets go.
      .to(rain.uHaltAmt, { value: 0, duration: 1.4, ease: "power1.inOut" }, at + 0.6 + BUILD + 0.3)
      .set(rain.uPull, { value: 0 });
    if (wowAt != null) tl.pause(wowAt);
    return () => {
      tl.kill();
      put(rain.uHaltAmt, 0); put(rain.uPull, 0);
      l.holo = null;
    };
  }, [holoNow, holoAt, holoTier, holo, rain, rig, flash, sound, director, phone, wowAt]);

  // The swap to real depth: once the figure has finished building (a stored map can arrive
  // before it starts), the points ease from the fake relief to the model's shape over ~600 ms,
  // and the hologram "resolves". Instant under reduced motion (which never loads it anyway).
  useEffect(() => {
    if (!realNow) return;
    const swap = { t: 0 };
    let tween: gsap.core.Tween | null = null;
    const started = performance.now();
    const begin = () => {
      metric("depthSwap", { key: holoKey, waitedMs: Math.round(performance.now() - started) });
      if (live.current.reduced) { put(holo.uDepth, 1); return; }
      tween = gsap.to(swap, { t: 1, duration: DEPTH_EASE, ease: "none", onUpdate: () => put(holo.uDepth, depthMix(swap.t * DEPTH_EASE)) });
    };
    put(holo.uDepth, 0);
    const wait = setInterval(() => { if (holo.uBuild.value >= 0.999) { clearInterval(wait); begin(); } }, 100);
    return () => { clearInterval(wait); tween?.kill(); };
  }, [realNow, holo, holoKey]);

  useEffect(() => {
    const fade = (tl: gsap.core.Timeline, at: number, cut: () => void) => {
      // Reduced motion's cut: a 200 ms green fade, no flight.
      tl.fromTo(fadeRef.current, { opacity: 0 }, { opacity: 1, duration: 0.1, ease: "none" }, at)
        .call(cut, [], at + 0.1)
        .to(fadeRef.current, { opacity: 0, duration: 0.1, ease: "none" }, at + 0.1);
    };
    const irisAt = (tl: gsap.core.Timeline, at: number) => {
      // The white-green iris opening onto the new room; its brightness is the guard's to grant.
      const grant = flash.flash({ area: 0.6, contrast: 0.45 });
      if (!grant.ok || !irisRef.current) return;
      tl.fromTo(irisRef.current, { opacity: grant.contrast, "--r": "0%" }, { opacity: 0, "--r": "140%", duration: 0.45, ease: "power2.out" }, at);
    };
    const rainBurst = (tl: gsap.core.Timeline, at: number, dur: number, up = false) => {
      tl.to(rain.uStreak, { value: 1, duration: dur * 0.35, ease: "power2.in" }, at)
        .to(rain.uTunnel, { value: 1, duration: dur * 0.35, ease: "power2.in" }, at)
        .to(speed, { value: up ? -5 : 5, duration: dur * 0.35, ease: "power2.in" }, at)
        .to(rain.uStreak, { value: 0, duration: dur * 0.4, ease: "power2.out" }, at + dur * 0.6)
        .to(rain.uTunnel, { value: 0, duration: dur * 0.4, ease: "power2.out" }, at + dur * 0.6)
        .to(speed, { value: 1, duration: dur * 0.4, ease: "power2.out" }, at + dur * 0.6);
    };
    const fly = (t: Transition, mark: (m: "reveal" | "land") => void) => {
      const l = live.current;
      const to = placeFor(l.model, t.to, t.to.person != null ? l.chamber : null);
      const dest = stationPose(to.station);
      const tl = gsap.timeline();
      if (t.reduced) {
        rig.setHold(true);
        // The hold ends at the cut, or with the timeline (a skip, a reversal).
        fade(tl, 0, () => { rig.setHold(false); rig.snap(); mark("reveal"); });
        const unhold = () => rig.setHold(false);
        tl.eventCallback("onComplete", unhold).eventCallback("onReverseComplete", unhold);
        return tl;
      }
      const from = t.from ? placeFor(l.model, t.from, l.chamber) : l.place;
      const via: V3[] = [];
      let dur = t.kind === "lateral" ? 0.55 : 0.85;
      let streak = false, iris = false, up = false;
      const doorOf = (hub: string | null) => l.model.atrium.doors.find((d) => d.hub === hub);
      const through = (hub: string | null, outward: boolean) => {
        const d = doorOf(hub);
        if (!d) return [] as V3[];
        const len = Math.hypot(d.pos[0], d.pos[2] - 2) || 1;
        const n: V3 = l.model.phone ? [0, 0, -1] : [d.pos[0] / len, 0, (d.pos[2] - 2) / len];
        const room = l.model.rooms[d.hub]!;
        const pts: V3[] = [
          [d.pos[0] - n[0] * 3, d.pos[1] + 0.2, d.pos[2] - n[2] * 3],
          [d.pos[0] + n[0] * 3, d.pos[1], d.pos[2] + n[2] * 3],
          [(d.pos[0] + room.origin[0]) / 2, room.origin[1] / 2, (d.pos[2] + room.origin[2]) / 2],
          [room.station.rail[0][0], room.station.rail[0][1] + 6, room.station.rail[0][2] + 10],
        ];
        return outward ? pts : pts.reverse();
      };
      if (from.space !== to.space) {
        streak = true;
        if (from.space === "atrium" && to.space !== "person") { via.push(...through(t.to.hub, true)); dur = 1.6; iris = true; }
        else if (to.space === "atrium" && from.space !== "person") { via.push(...through(t.from?.hub ?? null, false)); dur = 1.5; iris = true; up = true; }
        else if (to.space === "person" && l.chamber) { via.push(...l.chamber.via); dur = 1.3; }
        else if (from.space === "person" && l.chamber) { via.push(...[...l.chamber.via].reverse()); dur = 1.1; up = true; }
        else {
          // Room to room (the crumbs, the outline): up out of one, across, and down into the other.
          const a = stationPose(from.station).pos, b = dest.pos;
          via.push([a[0], a[1] + 14, a[2]], [b[0], b[1] + 14, b[2]]);
          dur = 1.4; iris = true;
        }
      }
      const f = flightPath(rig.pos, rig.look, via, dest);
      rig.fly(f);
      l.flying = true;
      tl.to(f, { t: 1, duration: dur, ease: via.length ? "power2.inOut" : "power3.out" }, 0);
      if (streak) { rainBurst(tl, 0, dur, up); tl.call(() => runGlitch.current(true), [], dur * 0.4); }
      if (iris) irisAt(tl, dur * 0.78);
      // Dive: a downward filter sweep and a bass drop as the iris opens; surfacing, the reverse.
      if (streak) sound.sweep(up ? "up" : "down", dur, dur * 0.78);
      tl.call(() => mark("reveal"), [], dur * (via.length ? 0.8 : 0.6));
      // The flight lands on its station's rest pose, and the station takes over (played back
      // to its start, it hands back to the station it left).
      const land = () => { rig.fly(null); live.current.flying = false; };
      tl.eventCallback("onComplete", land).eventCallback("onReverseComplete", land);
      return tl;
    };

    const intro = (t: Transition) => {
      const l = live.current;
      // A deep link into a person web: their chamber may already be there (the works load while
      // the scene does), and its station is the one to land on.
      const ch = t.to.person != null ? l.chamber : null;
      const to = placeFor(l.model, t.to, ch);
      const tl = gsap.timeline();
      const atCore = !t.to.hub || t.to.hub === "details";
      const term = termRef.current;
      rig.setStation(placeKey(t.to) + (ch ? "+c" : ""), to.station);
      const finish = () => {
        put(mono.uAssemble, 1); put(rain.uAlpha, 1); rig.setPull(1); l.doorLit = 1; l.coreLit = 1;
        if (term) term.style.opacity = "0";
      };
      if (t.reduced) {
        // The finished monolith, no assembly; the title static.
        finish();
        rig.snap();
        tl.fromTo(fadeRef.current, { opacity: 1 }, { opacity: 0, duration: 0.2, ease: "none" });
        return tl;
      }
      const full = t.intro === "full";
      const k = full ? 1 : 1 / 3;
      // Arriving from another world (the short intro): the resolve chord.
      if (!full) tl.call(() => sound.resolve(), [], 0.25);
      // Start: black, the camera close in front of the monolith.
      put(mono.uAssemble, 0); put(rain.uAlpha, 0); l.doorLit = 0; l.coreLit = 0; rig.setPull(atCore ? 0 : 1);
      if (!atCore) rig.snap();
      let at = 0;
      if (full && term) {
        // 1. A terminal line types out with a block cursor, using the graph's own facts.
        const lines = term.querySelectorAll<HTMLElement>("p");
        term.style.opacity = "1";
        lines.forEach((p) => { p.textContent = ""; });
        terminal.forEach((text, i) => {
          const c = { n: 0 };
          tl.to(c, {
            n: text.length, duration: i === 0 ? 0.75 : 0.55, ease: "none",
            onUpdate: () => { lines[i].textContent = text.slice(0, Math.round(c.n)) + (c.n < text.length || i === terminal.length - 1 ? "█" : ""); },
          }, at);
          at += i === 0 ? 0.95 : 0.6;
        });
        tl.to(term, { opacity: 0, duration: 0.3 }, at);
      } else if (term) term.style.opacity = "0";
      // 2. The rain begins, in 3D.
      tl.to(rain.uAlpha, { value: 1, duration: full ? 0.8 : 0.3, ease: "power1.in" }, full ? at - 0.4 : 0);
      if (atCore) {
        // 3. Assembly: glyphs peel out of the rain and settle into the cover (3× in the short one).
        tl.to(mono.uAssemble, { value: 1, duration: 2.0 * k, ease: "power1.inOut" }, full ? at : 0.1);
        // 4. The camera pulls back and down, the title resolves, the sectors light up.
        tl.to(rig, { pull: 1, duration: full ? 1.4 : 0.6, ease: "power2.inOut" }, full ? at + 1.5 : 0.55);
        tl.to(l, { coreLit: 1, duration: 0.4 }, full ? at + 1.6 : 0.7);
        tl.call(() => {
          const el = document.querySelector<HTMLElement>(".cx-label-core .cx-label-text");
          if (el) gsap.to(el, { duration: 0.8, scrambleText: { text: graph.romaji, chars: "ｱｲｳｴｵｶｷｸ01<>", speed: 0.5 } });
        }, [], full ? at + 1.6 : 0.7);
        tl.to(l, { doorLit: 1, duration: full ? 0.8 : 0.45, ease: "power1.out" }, full ? at + 2.0 : 0.75);
      } else {
        // A deep link: the rain fills in round the room and the place is simply there.
        tl.set(mono.uAssemble, { value: 1 }, 0).set(l, { doorLit: 1, coreLit: 1 }, 0).set(rig, { pull: 1 }, 0);
        tl.fromTo(fadeRef.current, { opacity: 1 }, { opacity: 0, duration: full ? 0.8 : 0.5 }, full ? at - 0.4 : 0);
      }
      tl.call(finish, [], tl.duration());
      return tl;
    };

    const cross = (t: Transition) => {
      const tl = gsap.timeline();
      if (t.reduced) {
        tl.fromTo(fadeRef.current, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: "none" });
        return tl;
      }
      // The whole room dissolves into falling glyphs; the next world assembles from the same rain.
      du.capture.request();
      sound.whoosh(1.2);
      tl.to(du.uDissolve, { value: 1, duration: 1.15, ease: "power1.in" }, 0.05);
      tl.to(speed, { value: 4, duration: 1, ease: "power2.in" }, 0);
      return tl;
    };

    const offs = [
      director.register(["dive", "surface", "lateral"], fly),
      director.register("intro", (t) => intro(t)),
      director.register("cross-title", (t) => cross(t)),
    ];
    return () => offs.forEach((o) => o());
  }, [director, rig, rain, mono, du, flash, terminal, graph.romaji, speed, sound]);

  /* ---------- the panel, pinned beside the target ---------- */

  const panelEl = useWorldPanel((s) => s.el);
  // The record decodes as it's revealed (./record.ts), to the typing sound, ambience ducked.
  const revealed = useSyncExternalStore(director.subscribe, director.revealed, () => null);
  const onTyping = useCallback((chars: number, duration: number) => sound.typing(chars, duration), [sound]);
  useRecordDecode({ panel: panelEl, revealKey: revealed ? placeKey(revealed) : "", reduced, phone, onTyping });
  const panePlace = useCallback((): PlanePlace | null => {
    const cam = camRef.current;
    const l = live.current;
    if (!cam || !l.location.hub) return null;
    const p = stationPose(l.place.station, rig.dolly);
    const pos = new Vector3(...p.pos), look = new Vector3(...p.look);
    const d = 3.4;
    const m = new Matrix4().lookAt(pos, look, new Vector3(0, 1, 0));
    const q = new Quaternion().setFromRotationMatrix(m);
    const tanV = Math.tan((FOV * Math.PI) / 360), tanH = tanV * cam.aspect;
    // In the station camera's frame: right of centre, just under the HUD, tilted 12° toward it.
    const local = new Vector3(Math.min(0.5, 0.2 + 0.25 * (cam.aspect / 1.6)) * d * tanH, 0.62 * d * tanV, -d);
    const at = pos.clone().add(local.applyQuaternion(q));
    const rot = q.clone().multiply(new Quaternion().setFromEuler(new Euler(0, (-12 * Math.PI) / 180, 0)));
    const el = document.querySelector<HTMLElement>(".cx-canvas");
    const h = el?.clientHeight ?? 800;
    const width = (360 * 2 * d * tanV) / h;
    return { matrix: new Matrix4().compose(at, rot, new Vector3(1, 1, 1)), width, opacity: l.paneLit };
  }, [rig]);

  /* ---------- the scene ---------- */

  const mosaic = MOSAIC[tierName];
  const owners = useMemo(() => model.streams.map((s) => s.from).filter((v, i, a) => a.indexOf(v) === i), [model]);
  const [sampled, setSampled] = useState(false);
  const onSampled = useCallback(() => setSampled(true), []);
  const quality = tier.quality;
  const rainCount = Math.round(RAIN[tierName] * (quality >= 1 ? 0.5 : 1));

  return (
    <div className="cx-stage" ref={wrapRef} tabIndex={-1} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerCancel={() => { down.current = null; }} onPointerLeave={() => { if (useWorldHover.getState().hovered && !down.current) setHovered(null); }}>
      <Canvas className="ow-canvas cx-canvas" dpr={[1, phone ? Math.min(tier.dpr, 1.25) : tier.dpr]} flat
        camera={{ fov: FOV, near: 0.1, far: 400, position: [0, 3, 22] }}
        gl={{ antialias: !low, powerPreference: "high-performance", alpha: false }}
        onCreated={({ gl }) => gl.setClearColor(0x000000, 1)}>
        <color attach="background" args={["#000000"]} />
        <CameraGrab camRef={camRef} />
        <Rain count={rainCount} screen={low} shared={shared} rain={rain} />
        {model.spaces.map((s) => <Floor key={s.key} space={s} shared={shared} />)}
        <Monolith cover={graph.cover} synopsis={graph.synopsis} novel={graph.entryType === "novel"} grid={mosaic} atlas={atlas}
          shared={shared} mono={mono} glyphTint={glyphTint} onSampled={onSampled} />
        <Glow items={model.glows} shared={shared} look={glowLook} time={time} />
        <Images items={model.images} atlas={atlasWorld} shared={shared} look={imageLook} />
        {chamber && <Images items={chamber.images} atlas={atlasChamber} shared={shared} look={imageLook} />}
        {holoNow && holoAt && (
          <Hologram key={holoKey} cloud={holoNow} real={realNow} yaw={holoYaw} place={holoAt.place} shared={shared} holo={holo} still={reduced} fov={FOV} />
        )}
        <Streams streams={model.streams} owners={owners} atlas={atlas} shared={shared} su={su} plain={low} />
        <Dissolve shared={shared} du={du} />
        <Driver liveRef={live} rig={rig} shared={shared} rain={rain} speed={speed} su={su} owners={owners} mono={mono} sound={sound} phone={phone}
          syncRef={labelSync} frameRef={labelFrame} glitchRef={runGlitch} ready={sampled} onReady={onReady} />
        <PlaneSurface el={panelEl} place={panePlace} enabled={!phone && !!location.hub} />
        <Post tier={tierName} quality={quality} fx={motion.fx} reduced={reduced} />
        <Governor paused={clock.frozen != null} />
        <WorldStats />
      </Canvas>
      <Labels specs={specs} marks={labelMarks} syncRef={labelSync} frameRef={labelFrame} />
      <div className="cx-terminal" ref={termRef} aria-hidden="true">{terminal.map((_, i) => <p key={i} />)}</div>
      <div className="cx-fade" ref={fadeRef} aria-hidden="true" />
      <div className="cx-iris" ref={irisRef} aria-hidden="true" />
    </div>
  );
}

// A test hook's URL parameter (dev and test builds only; null otherwise).
function testParam(name: string): string | null {
  if (!TEST_HOOKS || typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(name);
}

function CameraGrab({ camRef }: { camRef: React.RefObject<PerspectiveCamera | null> }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => { camRef.current = camera as PerspectiveCamera; }, [camera, camRef]);
  return null;
}

// Post (matrix.md): bloom (mipmap blur), a touch of chromatic aberration at the screen edges, film
// grain and a vignette, merged by postprocessing into its passes. Mid drops the aberration; low
// draws none. The governor's quality steps: 1 drops aberration and grain, 2 turns post off.
function Post({ tier, quality, fx, reduced }: { tier: "high" | "mid" | "low"; quality: number; fx: boolean; reduced: boolean }) {
  const offset = useMemo(() => new Vector2(0.0012, 0.0008), []);
  if (!fx || tier === "low" || quality >= 2) return null;
  const rich = tier === "high" && quality === 0;
  return (
    <EffectComposer multisampling={0}>
      <Bloom mipmapBlur luminanceThreshold={0.32} luminanceSmoothing={0.2} intensity={1.15} radius={0.72} levels={tier === "high" ? 6 : 4} />
      {rich ? <ChromaticAberration offset={offset} radialModulation modulationOffset={0.35} /> : <></>}
      {quality === 0 && !reduced ? <Noise opacity={0.04} premultiply blendFunction={BlendFunction.ADD} /> : <></>}
      <Vignette eskil={false} offset={0.25} darkness={0.65} />
    </EffectComposer>
  );
}

// The frame loop: the clock, the rain's fall, the camera, fog, the streams' focus, the
// ambient glitch and the labels. Mounted after everything that moves.
function Driver({ liveRef, rig, shared, rain, speed, su, owners, mono, sound, phone, syncRef, frameRef, glitchRef, ready, onReady }: {
  liveRef: React.RefObject<Live>; rig: Rig; shared: Shared; rain: ReturnType<typeof makeRain>; speed: { value: number };
  su: ReturnType<typeof makeStreams>; owners: string[]; mono: ReturnType<typeof makeMonolith>; sound: ConstructSound; phone: boolean;
  syncRef: LabelSync; frameRef: React.RefObject<LabelFrame>; glitchRef: React.RefObject<(burst?: boolean) => void>;
  ready: boolean; onReady: () => void;
}) {
  const frames = useRef(0);
  const started = useRef(0);
  const nextGlitch = useRef(3);
  const close = useMemo(() => ({ pos: new Vector3(0, MONOLITH_CENTER[1], 7.5), look: new Vector3(...MONOLITH_CENTER) }), []);
  useFrame((state, delta) => {
    const l = liveRef.current;
    const dt = Math.min(delta, 0.1);
    const elapsed = state.clock.elapsedTime;
    const frozen = l.frozen;
    // Reduced motion: the rain is a still field that only breathes.
    put(shared.uTime, frozen ?? (l.reduced ? 0 : elapsed));
    put(shared.uBreath, frozen != null ? 0.5 : 0.5 + 0.5 * Math.sin(elapsed * 0.6));
    if (frozen == null && !l.reduced) put(rain.uFall, rain.uFall.value + dt * speed.value);
    else if (frozen != null) put(rain.uFall, frozen);
    const fogGoal = l.place.fog;
    put(shared.uFog, shared.uFog.value + (fogGoal - shared.uFog.value) * Math.min(1, dt * 3));
    const cam = state.camera as PerspectiveCamera;
    l.flying = rig.flight != null;
    rig.update(cam, dt, l.reduced, close);
    // The listener rides the camera; the rain's clicks follow the rain.
    sound.frame(cam, speed.value, frozen == null && !l.reduced && rain.uAlpha.value > 0.5, phone);
    // The monolith dims while a room is open (it's far off anyway), and lights on hover.
    const hot = useWorldHover.getState().hovered;
    put(mono.uHot, mono.uHot.value + ((hot === "core" ? 1 : 0) - mono.uHot.value) * Math.min(1, dt * 8));
    // The streams of the voice actor aimed at or open.
    const va = l.location.hub === "cast" ? (hot?.startsWith("va:") ? hot : l.location.node) : null;
    put(su.uHot, va ? owners.indexOf(va) : -1);
    // The record pane fades in once a move has landed.
    l.paneLit += ((l.flying ? 0 : 1) - l.paneLit) * (l.reduced ? 1 : Math.min(1, dt * 5));
    // Now and then a glitch band, never more than the guard allows.
    if (frozen == null && !l.reduced && elapsed > nextGlitch.current) {
      nextGlitch.current = elapsed + 1.5 + Math.random() * 4;
      glitchRef.current?.();
    }
    const f = frameRef.current;
    if (f) { f.camera = cam; f.hot = hot; f.fog = shared.uFog.value; }
    syncRef.current?.();
    if (!started.current) started.current = performance.now();
    if (frames.current < 3) frames.current++;
    if (frames.current === 3 && (ready || performance.now() - started.current > 3000)) { frames.current = 4; onReady(); }
  });
  return null;
}

