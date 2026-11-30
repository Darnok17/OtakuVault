"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, ChromaticAberration, EffectComposer, Noise, Vignette } from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";
import { Euler, Matrix4, PerspectiveCamera, Quaternion, Vector2, Vector3 } from "three";
import { MONOLITH_CENTER, blockAt, neighbor, stationPose, type Dir, type V3 } from "@/lib/construct-layout";
import { MOSAIC } from "@/lib/construct-mosaic";
import { PHONE_WIDTH } from "@/lib/title-graph-layout";
import type { Location } from "@/lib/world-location";
import type { Transition } from "@/lib/world-director";
import { gsap } from "../../engine/gsap-plugins";
import { markFraction, markGlyphs } from "../../engine/list-marks";
import { useWorldHover, useWorldPanel } from "../../engine/store";
import type { ExperienceProps } from "../../engine/types";
import Governor from "../../gl/governor";
import PlaneSurface, { type PlanePlace } from "../../gl/plane-surface";
import type { SceneTheme } from "../../gl/scene-theme";
import WorldStats from "../../gl/stats";
import { Dissolve, Floor, makeDissolve } from "./fx";
import Glow, { type GlowLook } from "./glow";
import type { GlyphAtlas } from "./glyphs";
import Images, { type ImageLook } from "./images";
import Labels, { type LabelFrame, type LabelSync } from "./labels";
import { buildChamber, buildModel, hubOf, personOf, placeFor, readoutTargets, type ChamberModel, type ConstructModel, type GlowItem, type ImageItem, type LabelSpec, type Place } from "./model";
import Monolith, { makeMonolith } from "./monolith";
import Rain, { makeRain } from "./rain";
import { Rig, flightPath } from "./rig";
import { ImageAtlas, makeShared, palette, put, type Shared } from "./shared";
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
};

export default function Construct(props: ExperienceProps & { theme: SceneTheme; atlas: GlyphAtlas }) {
  const { graph, location, person, marks, go, back, director, tier, motion, flash, clock, onReady, theme, atlas } = props;
  const phone = useSyncExternalStore(subscribePhone, isPhoneNow, () => false);
  const model = useMemo(() => buildModel(graph, phone), [graph, phone]);
  const chamber = useMemo(() => (location.hub && location.node && location.person != null && person?.works
    ? buildChamber(model, location.hub, location.node, person.works) : null), [model, location.hub, location.node, location.person, person]);
  const place = useMemo(() => placeFor(model, location, chamber), [model, location, chamber]);
  const reduced = motion.reduced;
  const tierName = tier.tier === "none" ? "low" : tier.tier;
  const low = tierName === "low";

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
  const live = useRef<Live>({ location, place, model, chamber, marks, reduced, frozen: clock.frozen, doorLit: 1, coreLit: 1, paneLit: 0, flying: false });
  useLayoutEffect(() => {
    const l = live.current;
    l.location = location; l.place = place; l.model = model; l.chamber = chamber; l.marks = marks; l.reduced = reduced; l.frozen = clock.frozen;
    rig.setStation(placeKey(location) + (chamber ? "+c" : ""), place.station);
  }, [location, place, model, chamber, marks, reduced, clock.frozen, rig]);

  const setHovered = useWorldHover((s) => s.setHovered);
  const camRef = useRef<PerspectiveCamera | null>(null);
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
      lit = sel ? 1 : isHot ? Math.max(it.lit, 0.6) : it.lit;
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
    return { lit: sel ? Math.max(lit, 1) : someone && !isHot ? lit * 0.6 : lit, hot: isHot ? 1 : 0, fill, wire };
  }, [hubNodeLinks, markOfNode, graph.anilistId]);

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
      return loc.node || loc.work ? (spec.id === loc.node || spec.id === loc.work || spec.id === hot ? 1 : 0.45) : 1;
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

  const down = useRef<{ x: number; y: number; id: number; moved: boolean; touch: boolean; lx: number; ly: number } | null>(null);
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    down.current = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, id: e.pointerId, moved: false, touch: e.pointerType !== "mouse" };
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
        if (rail) rig.move(-(mx * rail.x + my * rail.y) / rail.px * 1.4);
        else rig.turn(-mx * 0.003, -my * 0.003);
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
    if (!d || d.id !== e.pointerId || d.moved) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const id = pick(e.clientX - rect.left, e.clientY - rect.top);
    if (id) activate(id);
    else back(); // clicking empty space surfaces, as everywhere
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

  const runGlitch = useRef<(burst?: boolean) => void>(() => {});
  useEffect(() => {
    runGlitch.current = () => {
      // A glitch band across the monolith: rate-limited through the photosensitivity guard.
      if (live.current.reduced || !flash.limit("cx-glitch", 3)) return;
      const grant = flash.flash({ area: 0.03, contrast: 0.25 });
      if (!grant.ok) return;
      const y = Math.random();
      mono.uGlitch.value.set(y, 0.015 + Math.random() * 0.03, (Math.random() - 0.5) * 0.25 * Math.min(1, grant.contrast * 4));
      setTimeout(() => mono.uGlitch.value.set(0, 0, 0), 90 + Math.random() * 60);
    };
  }, [flash, mono]);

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
        // The hold ends at the cut, or when the director is idle again (a skip, a reversal).
        fade(tl, 0, () => { rig.setHold(false); rig.snap(); mark("reveal"); });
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
      rig.fly(f, true);
      l.flying = true;
      tl.to(f, { t: 1, duration: dur, ease: via.length ? "power2.inOut" : "power3.out" }, 0);
      if (streak) { rainBurst(tl, 0, dur, up); tl.call(() => runGlitch.current(true), [], dur * 0.4); }
      if (iris) irisAt(tl, dur * 0.78);
      tl.call(() => mark("reveal"), [], dur * (via.length ? 0.8 : 0.6));
      // The flight ends on its station's rest pose; the frame loop hands back to the station once
      // the director is idle (the engine owns this timeline's completion callbacks).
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
  }, [director, rig, rain, mono, du, flash, terminal, graph.romaji, speed]);

  /* ---------- the panel, pinned beside the target ---------- */

  const panelEl = useWorldPanel((s) => s.el);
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
      <Canvas className="ow-canvas cx-canvas" dpr={[1, tier.dpr]} flat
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
        <Streams streams={model.streams} owners={owners} atlas={atlas} shared={shared} su={su} plain={low} />
        <Dissolve shared={shared} du={du} />
        <Driver liveRef={live} director={director} rig={rig} shared={shared} rain={rain} speed={speed} su={su} owners={owners} mono={mono}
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
function Driver({ liveRef, director, rig, shared, rain, speed, su, owners, mono, syncRef, frameRef, glitchRef, ready, onReady }: {
  liveRef: React.RefObject<Live>; director: ExperienceProps["director"]; rig: Rig; shared: Shared; rain: ReturnType<typeof makeRain>; speed: { value: number };
  su: ReturnType<typeof makeStreams>; owners: string[]; mono: ReturnType<typeof makeMonolith>;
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
    if (!director.isBusy()) {
      if (rig.directed) rig.fly(null);
      if (rig.hold) rig.setHold(false);
    }
    l.flying = rig.flight != null;
    rig.update(cam, dt, l.reduced, close);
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
