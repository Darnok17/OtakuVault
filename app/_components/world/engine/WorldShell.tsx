"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { hubSize, personWeb, type TitleGraph } from "@/lib/title-graph";
import { HOME, levelOf, locationQuery, parentOf, resolveLocation, sameLocation, type Location } from "@/lib/world-location";
import { EXPERIENCES, FALLBACK, FALLBACK_META, META } from "../experiences/registry";
import { AudioBus, type AudioSnapshot } from "./audio/bus";
import { Director } from "./director";
import ExperienceBoundary from "./ExperienceBoundary";
import { useWorldPeople } from "./entities";
import Hud, { type Crumb } from "./hud/Hud";
import { useWorldMarks } from "./marks";
import { flashGuard, useEffectsOn, usePrefersReducedMotion, useThemeId, type Motion } from "./motion";
import WorldOutline, { QuickNav } from "./outline/WorldOutline";
import { HubCard, NodeCard, PersonCard } from "./panel/cards";
import FocusPanel from "./panel/FocusPanel";
import { useWorldInsets, useWorldPanel } from "./store";
import { publish, worldClock } from "./test-hooks";
import { baseTier, useWorldTier, type TierView } from "./tier";
import type { Marks, PersonView, WorldClock } from "./types";
import { useWorldParams } from "./use-location";
import WorldLoading from "./WorldLoading";

// The title page as a world: the engine every theme's world runs on. It owns where you are (the
// URL, see lib/world-location.ts), the data, the user's marks, the HUD, the focus panel and the
// DOM outline, the transition director, the sound bus, the performance tier and the motion
// settings, and hands the drawing to the active theme's experience (../experiences), loaded
// lazily so the page carries only that one. See docs/theme-worlds/PLAN.md.

const noSubscribe = () => () => {};
const SILENT: AudioSnapshot = { on: false, volume: 0.8, running: false };
// Another title's world, reached from inside this one (the panel's "Fly to its world", the outline).
const WORLD_PATH = /^\/(anime|manga|webtoons|novels)\/\d+\/world\/?$/;

export default function WorldShell({ graph, marks: marksPromise, actions, listHref }: {
  graph: TitleGraph; marks: Promise<Marks>; actions: ReactNode; listHref: string;
}) {
  const { params, go } = useWorldParams();
  const router = useRouter();
  const themeId = useThemeId();
  const prefersReduced = usePrefersReducedMotion();
  const fx = useEffectsOn();
  // The performance tier, decided once per visit (null on the server). "none" means no WebGL:
  // the outline is the world then.
  const tierBase = useSyncExternalStore(noSubscribe, baseTier, () => null);
  const webgl = tierBase == null ? null : tierBase !== "none";
  const frozen = useSyncExternalStore(noSubscribe, worldClock, () => null);

  // Where you are; unknown hubs, nodes or works (stale links) fall back a level.
  const base = resolveLocation(graph, params);
  const { hub: urlHub, personId: urlPersonId } = base;
  const personOpen = base.location.person != null;
  const loadPerson = useWorldPeople((s) => s.load);
  const people = useWorldPeople((s) => s.people);
  const personState = personOpen && urlPersonId != null ? people[urlPersonId] : undefined;
  useEffect(() => { if (personOpen && urlPersonId != null) loadPerson(urlPersonId); }, [personOpen, urlPersonId, loadPerson]);
  const works = useMemo(() => (urlHub && personState?.status === "ready" && personState.person
    ? personWeb(personState.person, urlHub.id, graph.anilistId, graph.entryType) : null), [urlHub, personState, graph.anilistId, graph.entryType]);
  const { location: loc } = resolveLocation(graph, params, works);

  // Stable while the location stays the same, so the scene doesn't re-render on unrelated updates.
  const { hub: lHub, node: lNode, person: lPerson, work: lWork } = loc;
  const location = useMemo<Location>(() => ({ hub: lHub, node: lNode, person: lPerson, work: lWork }), [lHub, lNode, lPerson, lWork]);
  const person = useMemo<PersonView | null>(() => (location.person != null ? { id: location.person, works } : null), [location.person, works]);
  const marks = useWorldMarks(marksPromise, personState?.status === "ready" ? personState.marks : null);

  const back = useCallback(() => go(parentOf(location)), [go, location]);

  // The text view: the outline instead of the scene. Without WebGL it's all there is.
  const [textChoice, setTextView] = useState(false);
  const textView = webgl === false || textChoice;
  // A theme's experience that throws falls back to the web, for the rest of the visit.
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const fellBack = themeId != null && failedFor === themeId;
  const Experience = themeId ? (fellBack ? FALLBACK : EXPERIENCES[themeId]) : null;
  const meta = themeId ? (fellBack ? FALLBACK_META : META[themeId]) : null;
  const drawing = !!(webgl && Experience && !textView);

  /* ---------- the director, the sound bus, the tier ---------- */

  const [director] = useState(() => new Director());
  const [audio] = useState(() => new AudioBus());
  useEffect(() => audio.attach(), [audio]);
  useEffect(() => () => director.dispose(), [director]);
  useEffect(() => { director.setNavigate((href) => router.push(href)); }, [director, router]);
  const sound = useSyncExternalStore(audio.subscribe, audio.snapshot, () => SILENT);

  // Effects off counts as reduced motion for the world (PLAN §3.5).
  const reduced = prefersReduced || !fx;
  const motion = useMemo<Motion>(() => ({ reduced, fx, prefersReduced }), [reduced, fx, prefersReduced]);
  useLayoutEffect(() => { director.setReduced(reduced); }, [director, reduced]);

  // The experience calls onReady after its first frame; until then the intro waits.
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const experienceKey = drawing ? `${themeId}${fellBack ? ":web" : ""}` : null;
  const ready = experienceKey != null && readyFor === experienceKey;
  const onReady = useCallback(() => setReadyFor(experienceKey), [experienceKey]);

  // Every location change is a transition. Layout effect: an experience without a timeline
  // reveals at once, so the panel swaps in this same paint.
  useLayoutEffect(() => {
    if (webgl == null || (drawing && !ready)) return; // not known yet (hydrating), or the scene isn't up
    director.go(location);
  }, [director, location, webgl, drawing, ready]);
  // The panel and the live region follow the director's `reveal`, not the URL.
  const revealed = useSyncExternalStore(director.subscribe, director.revealed, () => null);
  const introPlaying = useSyncExternalStore(director.subscribe, director.isIntro, () => false);
  const busy = useSyncExternalStore(director.subscribe, director.isBusy, () => false);

  const initTier = useWorldTier((s) => s.init);
  const tierState = useWorldTier((s) => s.state);
  useEffect(() => { if (tierBase) initTier(tierBase, meta?.quality ?? 0); }, [tierBase, meta, initTier]);
  const tier = useMemo<TierView>(() => (tierState
    ? { tier: tierState.tier, base: tierState.base, dpr: tierState.dpr, quality: tierState.quality }
    : { tier: tierBase ?? "high", base: tierBase ?? "high", dpr: 1.75, quality: 0 }), [tierState, tierBase]);
  const clock = useMemo<WorldClock>(() => ({ frozen }), [frozen]);

  // Test hooks (dev and test builds only): what scripts/world-shots.mjs waits on and logs.
  useEffect(() => {
    publish({ ready: drawing ? ready : webgl != null, busy, experience: drawing ? meta?.id ?? null : textView ? "text" : null, location, tier: tier.tier, baseTier: tier.base, governor: { dpr: tier.dpr, quality: tier.quality } });
  }, [drawing, ready, busy, meta, textView, webgl, location, tier]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // Leave keys to open menus (the status dropdown) and form fields.
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [role=menu]")) return;
      // Any key skips the intro (S is the documented one); it does nothing else then.
      if (director.isIntro()) { director.skip(); if (e.key === "s" || e.key === "S") e.preventDefault(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) { if (e.key === "Escape") back(); return; }
      if (e.key === "Escape") back();
      else if ((e.key === "t" || e.key === "T") && webgl) setTextView((v) => !v);
      else if (e.key === "m" || e.key === "M") audio.toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back, webgl, director, audio]);
  // A click anywhere skips the intro too.
  useEffect(() => {
    if (!introPlaying) return;
    const skip = () => director.skip();
    window.addEventListener("pointerdown", skip, true);
    return () => window.removeEventListener("pointerdown", skip, true);
  }, [introPlaying, director]);

  // "Fly to its world": links to another title's world leave through the director (its exit
  // timeline, then the router), so the next world knows it was reached from inside one.
  const onClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || (a.target && a.target !== "_self")) return;
    const url = new URL(a.href, window.location.href);
    if (url.origin !== window.location.origin || !WORLD_PATH.test(url.pathname) || url.pathname === window.location.pathname) return;
    e.preventDefault();
    director.crossTitle(url.pathname + url.search);
  };

  // Measure how far the HUD and the focus panel reach over the canvas; the camera frames around them.
  const worldRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const setInsets = useWorldInsets((s) => s.setInsets);
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    const measure = () => {
      const box = world.getBoundingClientRect();
      let top = 0, right = 0, bottom = 0;
      // The phone HUD's opened action menu floats over the web (position:absolute), so it isn't
      // part of these boxes and doesn't push the camera around while it's open.
      world.querySelectorAll(".ow-hud-main, .ow-hud-side").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.height) top = Math.max(top, r.bottom - box.top);
      });
      // A panel pinned into the scene (placement "surface") floats with it: it isn't an overlay.
      // So is one the experience places on every viewport (meta.diegetic): phones get no sheet then.
      const el = world.querySelector<HTMLElement>(".ow-panel:not([data-placement=surface])")
        ?? (window.matchMedia("(max-width:720px)").matches ? world.querySelector<HTMLElement>(".ow-panel:not([data-diegetic])") : null);
      const panel = el?.getBoundingClientRect();
      // A panel spanning most of the width (the phone sheet) sits at the bottom; frame against its
      // peek height, not its expanded one or wherever a drag left it, so the web stays put.
      if (el && panel && panel.width > box.width * 0.6) {
        const peek = parseFloat(getComputedStyle(el).getPropertyValue("--peek")) || el.offsetHeight;
        bottom = Math.min(el.offsetHeight, peek);
      } else if (panel) right = box.right - panel.left;
      setInsets({ top: top + 12, right: right + 16, bottom: Math.max(bottom + 12, 36), left: 16 });
      // The text view scrolls below the HUD, not under it.
      world.style.setProperty("--ow-top", `${Math.round(top)}px`);
    };
    // Fires once on observe, then whenever the HUD, the panel or the page resizes.
    const ro = new ResizeObserver(measure);
    ro.observe(world);
    world.querySelectorAll(".ow-hud-main, .ow-hud-side, .ow-panel").forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [location, setInsets]);

  // What the panel shows: the revealed place (the same as the URL's, except while an
  // experience's timeline hasn't reached its reveal yet).
  const shownLoc = revealed && !sameLocation(revealed, location) ? revealed : location;
  const shownIsUrl = shownLoc === location;
  const shown = shownIsUrl ? resolveLocation(graph, params, works)
    : resolveLocation(graph, new URLSearchParams(locationQuery(new URLSearchParams(), shownLoc)),
      shownLoc.person === location.person ? works : null);
  const { hub, node, personId, work } = shown;
  const shownPersonState = personId != null && shownLoc.person != null ? people[personId] : undefined;
  const shownWorks = shownLoc.person === location.person ? works : null;

  // The nodes a keyboard or screen-reader user can reach from the current level.
  const at = (l: Partial<Location>): Location => ({ ...HOME, ...l });
  const reachable = hub && node && shownLoc.person != null
    ? (shownWorks ?? []).map((w) => ({ id: w.id, label: `${w.label}${w.sub ? `, ${w.sub}` : ""}`, go: () => go({ ...shownLoc, work: w.id }) }))
    : hub
      ? hub.nodes.filter((n) => !n.anchor).map((n) => ({ id: n.id, label: `${n.label}${n.sub ? `, ${n.sub}` : ""}`, go: () => go(at({ hub: hub.id, node: n.id })) }))
      : graph.hubs.map((h) => ({ id: h.id === "details" ? "core" : `hub:${h.id}`, label: `${h.id === "details" ? graph.title : h.label}, ${hubSize(h)} nodes`, go: () => go(at({ hub: h.id })) }));

  // Breadcrumbs, one per level; the current one isn't a link.
  const crumbs: Crumb[] = [
    { key: "title", label: graph.title, go: () => go(HOME) },
    ...(hub ? [{ key: "hub", label: hub.label, go: () => go(at({ hub: hub.id })) }] : []),
    ...(hub && node ? [{ key: "node", label: node.label, go: () => go(at({ hub: hub.id, node: node.id })) }] : []),
    ...(hub && node && shownLoc.person != null ? [{ key: "web", label: hub.id === "cast" ? "Roles" : "Works", go: () => go({ ...shownLoc, work: null }) }] : []),
    ...(work ? [{ key: "work", label: work.label, go: () => {} }] : []),
  ];

  // What the live region says once a move reveals: where you are now.
  const announcement = work ? `${work.label}${work.sub ? `, ${work.sub}` : ""}`
    : node && shownLoc.person != null ? `${node.label}, ${hub?.id === "cast" ? "roles" : "works"}${shownWorks ? `, ${shownWorks.length} entries` : ""}`
      : node ? `${node.label}${node.sub ? `, ${node.sub}` : ""}`
        : hub ? `${hub.id === "details" ? graph.title : hub.label}, ${hubSize(hub)} entries`
          : `${graph.title}, overview`;

  const focusKey = `${shownLoc.hub}|${shownLoc.node}|${shownLoc.person}|${shownLoc.work}`;

  // The panel's element, for an experience that pins it into its scene.
  const setPanelEl = useWorldPanel((s) => s.setEl);
  const hasPanel = !!hub;
  useLayoutEffect(() => { setPanelEl(hasPanel ? panelRef.current : null); }, [hasPanel, setPanelEl]);
  useEffect(() => () => setPanelEl(null), [setPanelEl]);

  return (
    <div className="ow-world" ref={worldRef} data-level={levelOf(shownLoc)} data-text={textView || undefined} onClickCapture={onClickCapture}>
      {drawing && Experience ? (
        <ExperienceBoundary key={experienceKey} onError={() => setFailedFor(themeId)}>
          <Experience graph={graph} location={location} person={person} marks={marks} go={go} back={back}
            director={director} audio={audio} tier={tier} motion={motion} flash={flashGuard} clock={clock} onReady={onReady} />
        </ExperienceBoundary>
      ) : !textView ? (
        <WorldLoading />
      ) : null}

      <Hud graph={graph} crumbs={crumbs} actions={actions} listHref={listHref} hereMark={marks?.[graph.anilistId]}
        textView={webgl === false ? null : textView} onTextView={() => setTextView(!textView)}
        sound={sound.on} onSound={() => audio.toggle()} volume={sound.volume} onVolume={(v) => audio.setVolume(v)} onSkip={introPlaying ? () => director.skip() : null} />

      {hub && (
        <FocusPanel focusKey={focusKey} panelRef={panelRef} placement={drawing ? meta?.panel : "side"} diegetic={drawing && !!meta?.diegetic}>
          {work ? <NodeCard node={work} hub={hub} marks={marks} showId={graph.anilistId} onOpenPerson={null} />
            : node && shownLoc.person != null ? (
              <PersonCard node={node} hub={hub} state={shownPersonState} works={shownWorks} marks={marks} onBack={back} onRetry={() => loadPerson(shownLoc.person!)} />
            ) : node ? (
              <NodeCard node={node} hub={hub} marks={marks} showId={graph.anilistId}
                onOpenPerson={personId != null ? () => go({ ...shownLoc, person: personId }) : null} />
            ) : <HubCard hub={hub} graph={graph} marks={marks} />}
        </FocusPanel>
      )}

      <p className="ow-live" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>

      {!textView && (
        <p className="ow-hint" aria-hidden="true">
          {meta?.hint ? (hub ? meta.hint.inside : meta.hint.overview)
            : hub ? "Drag to orbit · scroll to zoom · Esc or empty space to go back" : "Click the show or a branch to dive in · drag to orbit"}
        </p>
      )}

      {!textView && (
        <QuickNav label={shownLoc.person != null ? `${node?.label} web` : hub ? `${hub.label} web` : "Branches"}
          reachable={reachable} canBack={!!shownLoc.hub} back={back} />
      )}

      <WorldOutline graph={graph} marks={marks} works={works} here={location} go={go} open={textView} keys={meta?.keys}
        note={webgl === false && (
          <div className="ow-outline-note">
            <p>Your browser can&apos;t draw the 3D web (WebGL is off or unsupported), so here it is as text.</p>
            <Link className="btn btn-primary" href={listHref}>Open the list view</Link>
          </div>
        )} />
    </div>
  );
}
