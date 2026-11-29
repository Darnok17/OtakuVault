import { levelOf, sameLocation, type Location } from "@/lib/world-location";

// The rules of the world's transition director (docs/theme-worlds/PLAN.md §2.4), with no timing
// library and no DOM, so they're unit-tested. The engine wraps it with GSAP
// (app/_components/world/engine/director.ts); experiences register the timelines.
//
// Every location change is a transition { from, to, kind }. The active experience may build a
// timeline for it; the director runs it and fires two named marks on the way:
//   reveal  the focus panel swaps content and the live region announces;
//   land    the move is over: sound settles and input unlocks.
// Each transition fires reveal, then land, each at most once. A transition with no timeline
// fires both at once.
//
// Interrupts, so fast clicking never queues animations:
//   - a new location while one is in flight jumps the running timeline to its end (its marks
//     fire, in order) and then starts the new one from where the old one was going;
//   - going back to where the running transition came from reverses it instead: a new
//     transition takes over the same timeline, playing backwards, and the old one is dropped
//     without landing (it never arrived);
//   - going to where the running transition is already going does nothing.
// Under reduced motion every timeline is capped at REDUCED_MAX seconds (builders are told to
// make their short variant: a cut or a crossfade, never a camera flight).

export type TransitionKind = "dive" | "surface" | "lateral" | "cross-title" | "intro";
export type Mark = "reveal" | "land";

export type Transition = {
  id: number;
  kind: TransitionKind;
  from: Location | null; // null for the intro
  to: Location;
  reduced: boolean; // build the short variant
  intro: "full" | "short" | null; // which intro, for kind "intro"
  reversed: boolean; // playing a previous transition's timeline backwards
  href: string | null; // cross-title: the world it leaves for
};

// The part of a timeline the director needs: GSAP timelines fit it through engine/director.ts.
export interface Playable {
  duration(): number; // seconds at timeScale 1
  progress(): number; // 0..1, where the playhead is
  timeScale(scale: number): void;
  play(): void;
  reverse(): void;
  finish(): void; // jump to the end of the direction it's playing in
  kill(): void;
  // Called when it reaches either end by playing; a later call replaces the callback.
  onDone(cb: (end: "end" | "start") => void): void;
}

// Builds a transition's timeline. `mark` lets the timeline fire reveal earlier than its end (for
// example once the camera is through a doorway); unfired marks fire when it ends.
export type Builder = (t: Transition, mark: (m: Mark) => void) => Playable | null;

export type MarkListener = (t: Transition) => void;

export const REDUCED_MAX = 0.25;

export type GoOptions = { kind?: TransitionKind; href?: string; intro?: "full" | "short" };

// The kind of a move between two places, by depth: deeper dives, shallower surfaces, and the
// same depth (a sibling, or another hub's node) is lateral.
export function kindOf(from: Location | null, to: Location): TransitionKind {
  if (!from) return "intro";
  const a = levelOf(from), b = levelOf(to);
  return b > a ? "dive" : b < a ? "surface" : "lateral";
}

const inverse = (k: TransitionKind): TransitionKind => (k === "dive" ? "surface" : k === "surface" ? "dive" : k);

type Running = { t: Transition; playable: Playable | null; fired: Set<Mark>; dead: boolean };

export class DirectorCore {
  private builders = new Map<TransitionKind | "*", Builder>();
  private listeners = new Map<Mark, Set<MarkListener>>([["reveal", new Set()], ["land", new Set()]]);
  private running: Running | null = null;
  private nextId = 1;
  private changed = new Set<() => void>();
  reduced = false;
  // Where the world is (or is going): the last transition's target.
  location: Location | null = null;
  // The last place that was revealed, and the last that landed.
  revealed: Location | null = null;

  get busy() { return this.running != null; }
  get current(): Transition | null { return this.running?.t ?? null; }

  // A builder for some kinds ("*" for any kind without its own). Returns the unregister.
  register(kinds: TransitionKind | "*" | (TransitionKind | "*")[], build: Builder): () => void {
    const list = Array.isArray(kinds) ? kinds : [kinds];
    for (const k of list) this.builders.set(k, build);
    return () => {
      for (const k of list) if (this.builders.get(k) === build) this.builders.delete(k);
    };
  }

  on(mark: Mark, cb: MarkListener): () => void {
    this.listeners.get(mark)!.add(cb);
    return () => { this.listeners.get(mark)!.delete(cb); };
  }

  // Busy/revealed changes, for useSyncExternalStore.
  subscribe = (cb: () => void) => {
    this.changed.add(cb);
    return () => { this.changed.delete(cb); };
  };

  // Moves to a location. The first call (no location yet) is the intro.
  go(to: Location, opts: GoOptions = {}): Transition | null {
    const run = this.running;
    if (run && sameLocation(run.t.to, to) && !opts.kind) return null;
    if (!run && this.location && sameLocation(this.location, to) && !opts.kind) return null;

    // Back to where the flight came from: play it backwards.
    if (run && run.t.from && !opts.kind && run.t.kind !== "cross-title" && run.t.kind !== "intro" && sameLocation(run.t.from, to)) {
      run.dead = true;
      const t = this.make(inverse(run.t.kind), run.t.to, to, { reversed: true });
      const next: Running = { t, playable: run.playable, fired: new Set(), dead: false };
      this.running = next;
      this.location = to;
      this.fire(next, "reveal");
      // Nothing to play back if it hadn't moved yet (and a timeline reversed at its start never
      // reports getting there).
      if (next.playable && next.playable.progress() > 0) {
        next.playable.onDone(() => this.end(next));
        next.playable.reverse();
      } else this.end(next);
      this.emit();
      return t;
    }

    if (run) this.finishRunning();
    const from = this.location;
    const kind = opts.kind ?? kindOf(from, to);
    const t = this.make(kind, from, to, { intro: kind === "intro" ? opts.intro ?? "full" : null, href: opts.href ?? null });
    this.location = to;
    this.start(t);
    return t;
  }

  // Ends whatever is running now (a skip, an unmount): its timeline jumps to the end.
  jump() {
    if (this.running) this.finishRunning();
  }

  dispose() {
    const run = this.running;
    if (run) { this.finishRunning(); }
    this.builders.clear();
    for (const s of this.listeners.values()) s.clear();
  }

  private make(kind: TransitionKind, from: Location | null, to: Location, extra: Partial<Transition> = {}): Transition {
    return { id: this.nextId++, kind, from, to, reduced: this.reduced, intro: null, reversed: false, href: null, ...extra };
  }

  private start(t: Transition) {
    const run: Running = { t, playable: null, fired: new Set(), dead: false };
    this.running = run;
    const build = this.builders.get(t.kind) ?? this.builders.get("*");
    let playable: Playable | null = null;
    try {
      playable = build ? build(t, (m) => this.fire(run, m)) : null;
    } catch {
      playable = null; // a broken timeline must not strand the world mid-move
    }
    if (run.dead) return; // the builder itself navigated away
    if (!playable || playable.duration() <= 0) {
      playable?.kill();
      this.end(run);
      return;
    }
    run.playable = playable;
    if (t.reduced && playable.duration() > REDUCED_MAX) playable.timeScale(playable.duration() / REDUCED_MAX);
    playable.onDone(() => this.end(run));
    this.emit();
    playable.play();
  }

  private finishRunning() {
    const run = this.running!;
    // finish() may call onDone synchronously (GSAP fires onComplete on a jump): end() is idempotent.
    run.playable?.finish();
    this.end(run);
  }

  private end(run: Running) {
    if (run.dead) return;
    run.dead = true;
    this.fire(run, "reveal");
    this.fire(run, "land");
    run.playable?.kill();
    if (this.running === run) this.running = null;
    this.emit();
  }

  private fire(run: Running, m: Mark) {
    if (run.fired.has(m)) return;
    if (m === "land" && !run.fired.has("reveal")) this.fire(run, "reveal");
    run.fired.add(m);
    if (m === "reveal") this.revealed = run.t.to;
    for (const cb of [...this.listeners.get(m)!]) {
      try { cb(run.t); } catch { /* a listener's error is its own */ }
    }
    if (m === "reveal") this.emit();
  }

  private emit() {
    for (const cb of [...this.changed]) cb();
  }
}
