"use client";

import { useEffect, useRef } from "react";
import { decodePlan } from "@/lib/construct-record";
import { gsap } from "../../engine/gsap-plugins";

// The record pane decoding in the air (matrix.md "Record pane"): when the engine's focus panel
// shows a new record, its text decodes line by line with ScrambleText, to soft typing.
//
// The panel's content stays the engine's, and its text never changes: each line's real text
// stays in the DOM, transparent, while an aria-hidden overlay inside the line scrambles to the
// same text, and goes once it resolves. Screen readers, selection, copy and translation always
// get the final text; the outline has it too. Lines that arrive later (the character's details,
// fetched on focus) decode when they appear. On phones the record is the bottom sheet: the
// peek's name decodes at once, the rest when the sheet is swiped up. Under reduced motion it
// all simply appears.

const CHARS = "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄ0123456789<>/[]=*";
// A line: a block that holds its own text. Rows decode per cell; anything interactive (buttons,
// the spoiler reveal, images) is left alone, and appears with its line.
const UNITS = [
  ".bp-tag", ".ow-card-title", ".ow-card-sub", ".bp-text", ".ow-card-mark", ".ow-card-scroll p", ".ow-entity-desc p",
  ".ow-facts dt", ".ow-facts dd", ".ow-card-row > span", ".ow-card-row > a",
].join(",");
const PEEK = ".bp-tag, .ow-card-title";

// A line's own text, without the overlay typing over it.
function own(el: Element | null): string {
  if (!el) return "";
  let t = "";
  el.childNodes.forEach((n) => { if (!(n instanceof HTMLElement && n.classList.contains("cx-dec"))) t += n.textContent ?? ""; });
  return t;
}

function linesOf(card: Element, done: WeakSet<Element>, shown: Set<string>, peekOnly: boolean): HTMLElement[] {
  return [...card.querySelectorAll<HTMLElement>(UNITS)].filter((el) =>
    !done.has(el)
    && !shown.has(own(el))
    && !el.closest(".ow-card-actions, .ow-progress")
    && !el.querySelector("button, img, input, select, .ow-spoiler")
    && (el.textContent ?? "").trim().length > 0
    && (!peekOnly || el.matches(PEEK)));
}

export function useRecordDecode({ panel, revealKey, reduced, phone, onTyping }: {
  panel: HTMLElement | null;
  revealKey: string; // the revealed location: a new one is a new record
  reduced: boolean;
  phone: boolean;
  onTyping: (chars: number, duration: number) => () => void; // the typing sound (and the duck)
}) {
  const typing = useRef(onTyping);
  useEffect(() => { typing.current = onTyping; }, [onTyping]);
  // What the record on show has already decoded, by text: a re-render that replaces the card's
  // nodes, or the effect re-running for the same record, doesn't decode it all again.
  const history = useRef({ key: "", shown: new Set<string>() });

  useEffect(() => {
    if (!panel || reduced) return;
    let done = new WeakSet<Element>();
    const running = new Set<{ tl: gsap.core.Timeline; lines: HTMLElement[]; stopSound: () => void }>();
    let raf = 0;

    const clear = (lines: HTMLElement[]) => {
      for (const el of lines) {
        el.removeAttribute("data-cx-dec");
        el.querySelectorAll(":scope > .cx-dec").forEach((o) => o.remove());
      }
    };
    const finishAll = () => {
      for (const r of running) { r.tl.kill(); r.stopSound(); clear(r.lines); }
      running.clear();
    };

    const decode = () => {
      raf = 0;
      const card = panel.querySelector(".ow-card");
      if (!card) return;
      const peek = phone && panel.getAttribute("data-sheet") !== "open";
      // The record is known by its tag and title: the reveal can settle (the flight landing)
      // after the card is already up, and that is still the same record.
      const id = `${own(card.querySelector(".bp-tag"))}|${own(card.querySelector(".ow-card-title"))}`;
      if (history.current.key !== id) history.current = { key: id, shown: new Set() };
      const shown = history.current.shown;
      const lines = linesOf(card, done, shown, peek);
      if (!lines.length) return;
      for (const el of lines) done.add(el);
      for (const el of lines) shown.add(own(el));
      const plan = decodePlan(lines.map((el) => (el.textContent ?? "").length));
      const tl = gsap.timeline();
      const run = { tl, lines, stopSound: () => {} };
      lines.forEach((el, i) => {
        const text = el.textContent ?? "";
        // Hidden until its turn: the real text goes transparent, the overlay types over it.
        const color = getComputedStyle(el).color;
        el.setAttribute("data-cx-dec", "");
        const ov = document.createElement("span");
        ov.className = "cx-dec";
        ov.setAttribute("aria-hidden", "true");
        ov.style.color = color;
        el.appendChild(ov);
        const { at, duration } = plan.lines[i];
        tl.to(ov, {
          duration, ease: "none",
          scrambleText: { text, chars: CHARS, speed: 0.9, revealDelay: duration * 0.35, tweenLength: true },
          onComplete: () => { el.removeAttribute("data-cx-dec"); ov.remove(); },
        }, at);
      });
      tl.eventCallback("onComplete", () => { running.delete(run); });
      run.stopSound = typing.current(plan.chars, plan.total);
      running.add(run);
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(decode); };

    // New lines (late details, the sheet opening): decode what's new. The overlays' own comings
    // and goings don't count.
    const mine = (n: Node) => n instanceof HTMLElement && n.classList.contains("cx-dec");
    const obs = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "attributes") { if (r.attributeName === "data-sheet") schedule(); continue; }
        if (r.type === "childList" && [...r.addedNodes, ...r.removedNodes].every(mine)) continue;
        schedule();
        return;
      }
    });
    obs.observe(panel, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-sheet"] });
    schedule();
    return () => {
      obs.disconnect();
      cancelAnimationFrame(raf);
      finishAll();
      done = new WeakSet();
    };
  }, [panel, revealKey, reduced, phone]);
}
