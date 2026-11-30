"use client";

import { useRef, useState, type ReactNode, type RefObject } from "react";

// Phones get the compact HUD and the bottom sheet; matches PHONE_WIDTH and the CSS breakpoint.
export const isPhone = () => window.matchMedia("(max-width:720px)").matches;

// The focus panel. Desktop: a panel on the right. Phones: a bottom sheet that peeks (tag and
// title) and expands by swipe, tap, or keyboard focus reaching anything below the fold; it goes
// back to peeking whenever the focus moves on (focusKey changes).
// placement "surface": on desktop the experience pins the panel to a plane in its scene
// (gl/plane-surface.tsx); the CSS takes it out of the side position until it's placed.
// diegetic: the experience places the panel in its scene on every viewport (meta.diegetic), so
// there's no sheet on phones either: no handle, no peek, nothing pinned to the screen's edge.
export default function FocusPanel({ focusKey, panelRef, placement = "side", diegetic = false, children }: {
  focusKey: string; panelRef: RefObject<HTMLElement | null>; placement?: "side" | "sheet" | "surface"; diegetic?: boolean; children: ReactNode;
}) {
  const [sheet, setSheet] = useState({ key: focusKey, open: false });
  const sheetOpen = sheet.key === focusKey && sheet.open;
  const setSheetOpen = (open: boolean) => setSheet({ key: focusKey, open });
  const handleRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ y: number; t: number; base: number; max: number; at: number } | null>(null);
  const dragged = useRef(false);
  const onSheetKey = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || !sheetOpen || !isPhone() || e.defaultPrevented) return;
    e.preventDefault(); // collapse first; the next Esc steps out of the web
    setSheetOpen(false);
    handleRef.current?.focus();
  };
  // Dragging the handle moves the sheet with the finger; letting go settles it open or peeking,
  // by where it was dropped and how fast it was flicked.
  const onDragStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = panelRef.current;
    if (!el || !isPhone()) return;
    const peek = parseFloat(getComputedStyle(el).getPropertyValue("--peek")) || 0;
    const max = Math.max(0, el.offsetHeight - peek);
    const base = sheetOpen ? 0 : max;
    drag.current = { y: e.clientY, t: e.timeStamp, base, max, at: base };
    dragged.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onDragMove = (e: React.PointerEvent) => {
    const d = drag.current, el = panelRef.current;
    if (!d || !el) return;
    const dy = e.clientY - d.y;
    if (Math.abs(dy) > 6) dragged.current = true;
    if (!dragged.current) return;
    d.at = Math.min(Math.max(d.base + dy, 0), d.max);
    el.style.transition = "none";
    el.style.transform = `translateY(${d.at}px)`;
  };
  const onDragEnd = (e: React.PointerEvent) => {
    const d = drag.current, el = panelRef.current;
    drag.current = null;
    if (!d || !el || !dragged.current) return;
    const v = (e.clientY - d.y) / Math.max(e.timeStamp - d.t, 1); // px/ms, + is down
    el.style.transition = "";
    el.style.transform = "";
    setSheetOpen(v < -0.4 ? true : v > 0.4 ? false : d.at < d.max / 2);
  };

  if (diegetic) {
    return (
      <aside className="ow-panel" ref={panelRef} data-placement="surface" data-diegetic="" aria-label="Details">
        <div className="ow-sheet-body" id="ow-sheet-body">{children}</div>
      </aside>
    );
  }
  return (
    <aside className="ow-panel" ref={panelRef} data-sheet={sheetOpen ? "open" : "peek"} data-placement={placement} aria-label="Details"
      onKeyDown={onSheetKey} onFocus={(e) => { if (e.target !== handleRef.current && !sheetOpen && isPhone()) setSheetOpen(true); }}>
      <button type="button" className="ow-sheet-handle" ref={handleRef} aria-expanded={sheetOpen} aria-controls="ow-sheet-body"
        aria-label={sheetOpen ? "Collapse details" : "Expand details"}
        onClick={() => { if (dragged.current) dragged.current = false; else setSheetOpen(!sheetOpen); }}
        onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}>
        <span aria-hidden="true" />
      </button>
      <div className="ow-sheet-body" id="ow-sheet-body"
        onClick={(e) => { if (!sheetOpen && isPhone() && !(e.target as HTMLElement).closest("a, button")) setSheetOpen(true); }}>
        {children}
      </div>
    </aside>
  );
}
