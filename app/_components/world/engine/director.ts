"use client";

import { gsap } from "gsap";
import { DirectorCore, type Builder, type Mark, type MarkListener, type Playable, type Transition, type TransitionKind } from "@/lib/world-director";
import { HOME, type Location } from "@/lib/world-location";

// The transition director (docs/theme-worlds/PLAN.md §2.4): the rules live in
// lib/world-director.ts (unit-tested); this adds GSAP, the session flags for the intro and
// cross-title arrivals, and the router hand-off. One per world page, made by WorldShell and
// handed to the experience as `director`.
//
// An experience registers a builder per transition kind that returns a GSAP timeline:
//
//   useEffect(() => director.register(["dive", "surface"], (t, mark) => {
//     const tl = gsap.timeline();
//     tl.to(camera, { ... }).call(() => mark("reveal"), [], 0.4);
//     return tl;
//   }), [director]);
//
// Marks: `reveal` (the panel swaps, the live region announces) and `land` (it's over). A timeline
// that doesn't fire reveal itself gets it at its end, with land.

// GSAP core only: the engine needs nothing more. Experiences that use the plugins import them
// from ./gsap-plugins, so they load only in those experiences' chunks.
export { gsap };

export type Timeline = gsap.core.Timeline;
export type WorldBuilder = (t: Transition, mark: (m: Mark) => void) => Timeline | Playable | null;

const INTRO_SEEN = "ov-world-intro-seen";
const ARRIVED = "ov-world-arrived";

function flag(key: string, set?: boolean): boolean {
  try {
    if (set === true) sessionStorage.setItem(key, "1");
    else if (set === false) sessionStorage.removeItem(key);
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

type EndEvent = "onComplete" | "onReverseComplete";

// Adds `then` after whatever callback the timeline already has for an end event (with its params
// and scope), rather than replacing it: GSAP keeps one callback per event, and the experience's
// own (ending a flight, tidying up) must still run when the director listens too.
function chainEnd(tl: Timeline, event: EndEvent, then: () => void) {
  const own = tl.eventCallback(event) as ((...args: unknown[]) => void) | undefined;
  const params = (tl.vars as Record<string, unknown>)[`${event}Params`] as unknown[] | undefined;
  tl.eventCallback(event, function (this: unknown, ...args: unknown[]) {
    try { own?.apply(this, args); } finally { then(); }
  }, params);
}

// A GSAP timeline as the director's Playable. finish() jumps to whichever end it's heading for.
// The timeline's own onComplete / onReverseComplete (set by the experience when it built it)
// still run, before the director hears of it.
export function playable(tl: Timeline): Playable {
  let done: ((end: "end" | "start") => void) | null = null;
  chainEnd(tl, "onComplete", () => done?.("end"));
  chainEnd(tl, "onReverseComplete", () => done?.("start"));
  tl.pause();
  return {
    duration: () => tl.duration(),
    progress: () => tl.progress(),
    timeScale: (s) => { tl.timeScale(s); },
    play: () => { tl.play(); },
    reverse: () => { tl.reverse(); },
    finish: () => { tl.progress(tl.reversed() ? 0 : 1); },
    kill: () => { tl.kill(); },
    onDone: (cb) => { done = cb; },
  };
}

const isTimeline = (x: unknown): x is Timeline => x instanceof gsap.core.Timeline;

export class Director {
  readonly core = new DirectorCore();
  private navigate: ((href: string) => void) | null = null;

  // An experience's timelines for some kinds ("*" for every kind it has no specific one for).
  register(kinds: TransitionKind | "*" | (TransitionKind | "*")[], build: WorldBuilder): () => void {
    const wrapped: Builder = (t, mark) => {
      const out = build(t, mark);
      return out == null ? null : isTimeline(out) ? playable(out) : out;
    };
    return this.core.register(kinds, wrapped);
  }

  on(mark: Mark, cb: MarkListener) { return this.core.on(mark, cb); }
  get current(): Transition | null { return this.core.current; }
  get busy() { return this.core.busy; }
  get reduced() { return this.core.reduced; }

  subscribe = (cb: () => void) => this.core.subscribe(cb);
  revealed = () => this.core.revealed;
  isBusy = () => this.core.busy;
  isIntro = () => this.core.current?.kind === "intro";

  // Engine-side wiring (WorldShell), not for experiences.
  setReduced(reduced: boolean) { this.core.reduced = reduced; }
  setNavigate(nav: (href: string) => void) { this.navigate = nav; }

  // The world's first transition: the full intro on the first world of the session, the short
  // one after that and on arrivals from another world (cross-title).
  intro(to: Location) {
    const arrived = flag(ARRIVED);
    if (arrived) flag(ARRIVED, false);
    const variant = arrived || flag(INTRO_SEEN) ? "short" : "full";
    flag(INTRO_SEEN, true);
    return this.core.go(to, { kind: "intro", intro: variant });
  }

  go(to: Location) {
    if (this.core.location == null) return this.intro(to);
    return this.core.go(to);
  }

  // "Fly to its world": the exit timeline runs, then the router moves on, and the next world
  // plays its short intro.
  crossTitle(href: string) {
    const off = this.core.on("land", (t) => {
      if (t.kind !== "cross-title" || t.href !== href) return;
      off();
      flag(ARRIVED, true);
      this.navigate?.(href);
    });
    const t = this.core.go(this.core.location ?? HOME, { kind: "cross-title", href });
    if (!t) off();
  }

  // Skip whatever is playing (the intro's skip button, any key).
  skip() { this.core.jump(); }

  dispose() { this.core.dispose(); }
}
