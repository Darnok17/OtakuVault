"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { TitleGraph } from "@/lib/title-graph";
import type { ListMark } from "@/lib/types";
import { STATUS_TONE, statusGlyph, statusText } from "../list-marks";
import { isPhone } from "../panel/FocusPanel";
import { tone } from "../panel/cards";

export type Crumb = { key: string; label: string; go: () => void };

// One line, always. On phones the middle levels fold into "…" (a step up to the last hidden one),
// leaving the show and the two deepest levels; every label truncates rather than wraps.
function Crumbs({ crumbs }: { crumbs: Crumb[] }) {
  const hidden = crumbs.slice(1, -2);
  return (
    <nav className="ov-crumbs ow-crumbs" aria-label="Web position">
      {crumbs.map((c, i) => {
        const last = i === crumbs.length - 1;
        const mid = i > 0 && i < crumbs.length - 2;
        return (
          <Fragment key={c.key}>
            {i === 1 && hidden.length > 0 && (
              <span className="ow-crumb ow-crumb-more">
                <span className="ow-crumb-sep" aria-hidden="true">/</span>
                <button type="button" className="ow-crumb-label" onClick={hidden[hidden.length - 1].go}
                  aria-label={`Up to ${hidden[hidden.length - 1].label}`}>…</button>
              </span>
            )}
            <span className={`ow-crumb${mid ? " is-mid" : ""}${i === 0 ? " is-root" : ""}`}>
              {i > 0 && <span className="ow-crumb-sep" aria-hidden="true">/</span>}
              {last ? <span className="ow-crumb-label" aria-current="location">{c.label}</span>
                : <button type="button" className="ow-crumb-label" onClick={c.go}>{c.label}</button>}
            </span>
          </Fragment>
        );
      })}
    </nav>
  );
}

// The HUD: where you are, the title, and the user's list actions. A div, not a <header>: the page
// already has the site's.
export default function Hud({ graph, crumbs, actions, listHref, hereMark, textView, onTextView, sound, onSound, volume, onVolume, onSkip }: {
  graph: TitleGraph; crumbs: Crumb[]; actions: ReactNode; listHref: string; hereMark: ListMark | undefined;
  textView: boolean | null; // null: no toggle (the text view is all there is, without WebGL)
  onTextView: () => void;
  sound: boolean; // the world's sound is on (engine/audio/bus.ts)
  onSound: () => void;
  volume: number; // 0..1, remembered with the on/off setting
  onVolume: (v: number) => void;
  onSkip: (() => void) | null; // while an intro plays
}) {
  // The phone HUD's action menu. Closes on a click outside it or Esc (an open status dropdown
  // inside it gets Esc first).
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!actionsOpen) return;
    const close = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!actionsRef.current?.contains(t) && !t.closest?.(".ow-hud-toggle")) setActionsOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [actionsOpen]);
  const onActionsKey = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || !actionsOpen || !isPhone()) return;
    e.preventDefault(); // not a step back out of the web
    if (actionsRef.current?.querySelector("[aria-expanded=true]")) return;
    setActionsOpen(false);
    document.querySelector<HTMLElement>(".ow-hud-toggle")?.focus();
  };
  const textToggle = textView != null && (
    <button type="button" className="btn btn-ghost ow-text-toggle" aria-pressed={textView} onClick={onTextView} title="Text view (T)">
      {textView ? "3D view" : "Text view"}
    </button>
  );
  // Sound: off until the viewer turns it on, then remembered for them. A real button with its
  // state in words, not just an icon.
  // Its volume, a plain range input, only while it's on.
  const soundToggle = (
    <span className="ow-sound">
      <button type="button" className="btn btn-ghost ow-sound-toggle" aria-pressed={sound} onClick={onSound} title="Sound (M)">
        {sound ? "Sound on" : "Sound off"}
      </button>
      {sound && (
        <input type="range" className="ow-volume" min={0} max={1} step={0.05} value={volume} aria-label="Volume"
          onChange={(e) => onVolume(Number(e.target.value))} />
      )}
    </span>
  );

  return (
    <div className="ow-hud" data-actions={actionsOpen || undefined}>
      <div className="ow-hud-main">
        <Crumbs crumbs={crumbs} />
        <div className="ow-hud-titlebar">
          <h1 className="ow-title">{graph.romaji}</h1>
          {/* Phones: the list actions fold away behind this one button, which shows the status. */}
          <button type="button" className="btn btn-ghost ow-hud-toggle" aria-expanded={actionsOpen} aria-controls="ow-hud-actions"
            onClick={() => setActionsOpen(!actionsOpen)}>
            {hereMark ? <span style={tone(STATUS_TONE[hereMark.status])}>{statusGlyph(hereMark.status)} {statusText(hereMark.status, graph.entryType)}</span> : "Your list"}
            <span aria-hidden="true"> ▾</span>
          </button>
        </div>
        {(graph.english && graph.english !== graph.romaji) && <div className="ow-title-sub">{graph.english}</div>}
        <div className="ow-hud-actions" id="ow-hud-actions" ref={actionsRef} onKeyDown={onActionsKey}>
          {actions}
          <div className="ow-hud-more">
            {graph.score != null && <span className="td-chip">★ {graph.score}%</span>}
            {textToggle}
            {soundToggle}
            <Link className="btn btn-ghost" href={listHref}>List view</Link>
          </div>
        </div>
      </div>
      <div className="ow-hud-side">
        {onSkip && <button type="button" className="btn btn-ghost ow-skip" onClick={onSkip} title="Skip (S)">Skip</button>}
        {graph.score != null && <span className="td-chip">★ {graph.score}%</span>}
        {textToggle}
        {soundToggle}
        <Link className="btn btn-ghost" href={listHref}>List view</Link>
      </div>
    </div>
  );
}
