"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { hubSize, personWeb, type TitleGraph } from "@/lib/title-graph";
import { HOME, levelOf, parentOf, resolveLocation, type Location } from "@/lib/world-location";
import { EXPERIENCES } from "../experiences/registry";
import { useWorldPeople } from "./entities";
import Hud, { type Crumb } from "./hud/Hud";
import { useWorldMarks } from "./marks";
import { usePrefersReducedMotion, useThemeId } from "./motion";
import WorldOutline, { QuickNav } from "./outline/WorldOutline";
import { HubCard, NodeCard, PersonCard } from "./panel/cards";
import FocusPanel from "./panel/FocusPanel";
import { useWorldInsets } from "./store";
import type { Marks, PersonView } from "./types";
import { useWorldParams } from "./use-location";
import WorldLoading from "./WorldLoading";

// The title page as a world: the engine every theme's world runs on. It owns where you are (the
// URL, see lib/world-location.ts), the data, the user's marks, the HUD, the focus panel and the
// DOM outline, and hands the drawing to the active theme's experience (../experiences), loaded
// lazily so the page carries only that one. See docs/theme-worlds/PLAN.md.

// Checked once per page load; null on the server, where there is no canvas to ask.
let webglSupport: boolean | null = null;
function hasWebGL() {
  if (webglSupport == null) {
    try {
      const c = document.createElement("canvas");
      webglSupport = !!(c.getContext("webgl2") ?? c.getContext("webgl"));
    } catch {
      webglSupport = false;
    }
  }
  return webglSupport;
}
const noSubscribe = () => () => {};

export default function WorldShell({ graph, marks: marksPromise, actions, listHref }: {
  graph: TitleGraph; marks: Promise<Marks>; actions: ReactNode; listHref: string;
}) {
  const { params, go } = useWorldParams();
  const themeId = useThemeId();
  const reducedMotion = usePrefersReducedMotion();
  const webgl = useSyncExternalStore(noSubscribe, hasWebGL, () => null);

  // Where you are; unknown hubs, nodes or works (stale links) fall back a level.
  const base = resolveLocation(graph, params);
  const { hub, node, personId } = base;
  const personOpen = base.location.person != null;
  const loadPerson = useWorldPeople((s) => s.load);
  const personState = useWorldPeople((s) => (personOpen && personId != null ? s.people[personId] : undefined));
  useEffect(() => { if (personOpen && personId != null) loadPerson(personId); }, [personOpen, personId, loadPerson]);
  const works = useMemo(() => (hub && personState?.status === "ready" && personState.person
    ? personWeb(personState.person, hub.id, graph.anilistId, graph.entryType) : null), [hub, personState, graph.anilistId, graph.entryType]);
  const { work, location: loc } = resolveLocation(graph, params, works);

  // Stable while the location stays the same, so the scene doesn't re-render on unrelated updates.
  const { hub: lHub, node: lNode, person: lPerson, work: lWork } = loc;
  const location = useMemo<Location>(() => ({ hub: lHub, node: lNode, person: lPerson, work: lWork }), [lHub, lNode, lPerson, lWork]);
  const person = useMemo<PersonView | null>(() => (location.person != null ? { id: location.person, works } : null), [location.person, works]);
  const marks = useWorldMarks(marksPromise, personState?.status === "ready" ? personState.marks : null);

  const back = useCallback(() => go(parentOf(location)), [go, location]);

  // The text view: the outline instead of the scene. Without WebGL it's all there is.
  const [textChoice, setTextView] = useState(false);
  const textView = webgl === false || textChoice;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // Leave keys to open menus (the status dropdown) and form fields.
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [role=menu]")) return;
      if (e.key === "Escape") back();
      else if ((e.key === "t" || e.key === "T") && !e.metaKey && !e.ctrlKey && !e.altKey && webgl) setTextView((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back, webgl]);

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
      const el = world.querySelector<HTMLElement>(".ow-panel");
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

  // The nodes a keyboard or screen-reader user can reach from the current level.
  const at = (l: Partial<Location>): Location => ({ ...HOME, ...l });
  const reachable = hub && node && location.person != null
    ? (works ?? []).map((w) => ({ id: w.id, label: `${w.label}${w.sub ? `, ${w.sub}` : ""}`, go: () => go({ ...location, work: w.id }) }))
    : hub
      ? hub.nodes.filter((n) => !n.anchor).map((n) => ({ id: n.id, label: `${n.label}${n.sub ? `, ${n.sub}` : ""}`, go: () => go(at({ hub: hub.id, node: n.id })) }))
      : graph.hubs.map((h) => ({ id: h.id === "details" ? "core" : `hub:${h.id}`, label: `${h.id === "details" ? graph.title : h.label}, ${hubSize(h)} nodes`, go: () => go(at({ hub: h.id })) }));

  // Breadcrumbs, one per level; the current one isn't a link.
  const crumbs: Crumb[] = [
    { key: "title", label: graph.title, go: () => go(HOME) },
    ...(hub ? [{ key: "hub", label: hub.label, go: () => go(at({ hub: hub.id })) }] : []),
    ...(hub && node ? [{ key: "node", label: node.label, go: () => go(at({ hub: hub.id, node: node.id })) }] : []),
    ...(hub && node && location.person != null ? [{ key: "web", label: hub.id === "cast" ? "Roles" : "Works", go: () => go({ ...location, work: null }) }] : []),
    ...(work ? [{ key: "work", label: work.label, go: () => {} }] : []),
  ];

  const Experience = themeId ? EXPERIENCES[themeId] : null;
  const focusKey = `${location.hub}|${location.node}|${location.person}|${location.work}`;

  return (
    <div className="ow-world" ref={worldRef} data-level={levelOf(location)} data-text={textView || undefined}>
      {webgl && Experience && !textView ? (
        <Experience graph={graph} location={location} person={person} marks={marks} motion={{ reduced: reducedMotion }} go={go} back={back} />
      ) : !textView ? (
        <WorldLoading />
      ) : null}

      <Hud graph={graph} crumbs={crumbs} actions={actions} listHref={listHref} hereMark={marks?.[graph.anilistId]}
        textView={webgl === false ? null : textView} onTextView={() => setTextView(!textView)} />

      {hub && (
        <FocusPanel focusKey={focusKey} panelRef={panelRef}>
          {work ? <NodeCard node={work} hub={hub} marks={marks} showId={graph.anilistId} onOpenPerson={null} />
            : node && location.person != null ? (
              <PersonCard node={node} hub={hub} state={personState} works={works} marks={marks} onBack={back} onRetry={() => loadPerson(location.person!)} />
            ) : node ? (
              <NodeCard node={node} hub={hub} marks={marks} showId={graph.anilistId}
                onOpenPerson={personId != null ? () => go({ ...location, person: personId }) : null} />
            ) : <HubCard hub={hub} graph={graph} marks={marks} />}
        </FocusPanel>
      )}

      {!textView && (
        <p className="ow-hint" aria-hidden="true">
          {hub ? "Drag to orbit · scroll to zoom · Esc or empty space to go back" : "Click the show or a branch to dive in · drag to orbit"}
        </p>
      )}

      {!textView && (
        <QuickNav label={location.person != null ? `${node?.label} web` : hub ? `${hub.label} web` : "Branches"}
          reachable={reachable} canBack={!!location.hub} back={back} />
      )}

      <WorldOutline graph={graph} marks={marks} works={works} here={location} go={go} open={textView}
        note={webgl === false && (
          <div className="ow-outline-note">
            <p>Your browser can&apos;t draw the 3D web (WebGL is off or unsupported), so here it is as text.</p>
            <Link className="btn btn-primary" href={listHref}>Open the list view</Link>
          </div>
        )} />
    </div>
  );
}
