import { test } from "node:test";
import assert from "node:assert/strict";
import { DirectorCore, REDUCED_MAX, kindOf, type Builder, type Playable, type Transition } from "./world-director";
import { HOME, type Location } from "./world-location";

const at = (l: Partial<Location>): Location => ({ ...HOME, ...l });
const CAST = at({ hub: "cast" });
const NODE = at({ hub: "cast", node: "va:7" });
const OTHER = at({ hub: "cast", node: "va:8" });
const WEB = at({ hub: "cast", node: "va:7", person: 7 });

// A timeline that only moves when told: tick() plays it to its end (or start, reversed).
class FakeTimeline implements Playable {
  dir: "fwd" | "rev" | null = null;
  scale = 1;
  killed = false;
  finished = 0;
  at = 0.5; // where the playhead is: tests start them mid-flight
  done: ((end: "end" | "start") => void) | null = null;
  constructor(public secs = 1) {}
  duration() { return this.secs; }
  progress() { return this.at; }
  timeScale(s: number) { this.scale = s; }
  play() { this.dir = "fwd"; }
  reverse() { this.dir = "rev"; }
  finish() { this.finished++; this.done?.(this.dir === "rev" ? "start" : "end"); }
  kill() { this.killed = true; }
  onDone(cb: (end: "end" | "start") => void) { this.done = cb; }
  tick() { this.done?.(this.dir === "rev" ? "start" : "end"); }
}

function setup(secs = 1) {
  const d = new DirectorCore();
  const log: string[] = [];
  const timelines: FakeTimeline[] = [];
  const name = (t: Transition) => `${t.kind}>${t.to.node ?? t.to.hub ?? "home"}${t.to.person ? "@web" : ""}`;
  d.on("reveal", (t) => log.push(`reveal ${name(t)}`));
  d.on("land", (t) => log.push(`land ${name(t)}`));
  const build: Builder = () => { const tl = new FakeTimeline(secs); timelines.push(tl); return tl; };
  d.register("*", build);
  return { d, log, timelines };
}

test("kinds follow depth", () => {
  assert.equal(kindOf(null, HOME), "intro");
  assert.equal(kindOf(HOME, CAST), "dive");
  assert.equal(kindOf(NODE, CAST), "surface");
  assert.equal(kindOf(NODE, OTHER), "lateral");
  assert.equal(kindOf(at({ hub: "staff", node: "staff:1" }), NODE), "lateral");
});

test("a transition reveals, then lands when its timeline ends", () => {
  const { d, log, timelines } = setup();
  d.go(HOME); timelines[0].tick();
  log.length = 0;
  d.go(CAST);
  assert.equal(d.busy, true);
  assert.deepEqual(log, []);
  timelines[1].tick();
  assert.deepEqual(log, ["reveal dive>cast", "land dive>cast"]);
  assert.equal(d.busy, false);
  assert.deepEqual(d.revealed, CAST);
});

test("a timeline can reveal early; land still waits for its end, and nothing fires twice", () => {
  const d = new DirectorCore();
  const log: string[] = [];
  d.on("reveal", (t) => log.push(`reveal ${t.kind}`));
  d.on("land", (t) => log.push(`land ${t.kind}`));
  let tl: FakeTimeline | null = null;
  d.register("dive", (_t, mark) => { tl = new FakeTimeline(); mark("reveal"); return tl; });
  d.go(HOME);
  d.go(CAST);
  assert.deepEqual(log, ["reveal intro", "land intro", "reveal dive"]);
  tl!.tick();
  tl!.tick();
  assert.deepEqual(log, ["reveal intro", "land intro", "reveal dive", "land dive"]);
});

test("without a timeline, both marks fire at once", () => {
  const d = new DirectorCore();
  const log: string[] = [];
  d.on("reveal", (t) => log.push(`reveal ${t.kind}`));
  d.on("land", (t) => log.push(`land ${t.kind}`));
  d.go(HOME);
  d.go(CAST);
  assert.deepEqual(log, ["reveal intro", "land intro", "reveal dive", "land dive"]);
  assert.equal(d.busy, false);
});

test("a new place mid-flight jumps the running timeline to its end, then starts the next", () => {
  const { d, log, timelines } = setup();
  d.go(HOME); timelines[0].tick();
  d.go(CAST);
  log.length = 0;
  d.go(NODE); // while flying to the cast hub
  assert.equal(timelines[1].finished, 1);
  assert.equal(timelines[1].killed, true);
  assert.deepEqual(log, ["reveal dive>cast", "land dive>cast"]);
  assert.equal(d.current?.kind, "dive");
  assert.deepEqual(d.current?.from, CAST); // from where the old one was going
  d.go(OTHER); // and again: never more than one running
  assert.equal(timelines[2].finished, 1);
  assert.deepEqual(log, ["reveal dive>cast", "land dive>cast", "reveal dive>va:7", "land dive>va:7"]);
  timelines[3].tick();
  assert.deepEqual(log.slice(-2), ["reveal lateral>va:8", "land lateral>va:8"]);
  assert.equal(d.busy, false);
});

test("going back to where the flight came from reverses it; the abandoned one never lands", () => {
  const { d, log, timelines } = setup();
  d.go(HOME); timelines[0].tick();
  d.go(CAST); timelines[1].tick();
  log.length = 0;
  d.go(NODE);
  const tl = timelines[2];
  d.go(CAST); // back, mid-flight
  assert.equal(timelines.length, 3, "no new timeline: the same one plays backwards");
  assert.equal(tl.dir, "rev");
  assert.deepEqual(log, ["reveal surface>cast"]);
  assert.equal(d.current?.reversed, true);
  tl.tick();
  assert.deepEqual(log, ["reveal surface>cast", "land surface>cast"]);
  assert.equal(d.busy, false);
  assert.deepEqual(d.location, CAST);
});

test("going back before the timeline has moved lands at once", () => {
  const { d, log, timelines } = setup();
  d.go(HOME); timelines[0].tick();
  d.go(CAST);
  timelines[1].at = 0;
  log.length = 0;
  d.go(HOME);
  assert.deepEqual(log, ["reveal surface>home", "land surface>home"]);
  assert.equal(d.busy, false);
  assert.equal(timelines[1].killed, true);
});

test("a reversed flight interrupted again jumps (backwards) and moves on", () => {
  const { d, log, timelines } = setup();
  d.go(HOME); timelines[0].tick();
  d.go(CAST); timelines[1].tick();
  d.go(NODE);
  d.go(CAST);
  log.length = 0;
  d.go(WEB);
  assert.equal(timelines[2].finished, 1);
  assert.deepEqual(log, ["land surface>cast"]);
  assert.equal(d.current?.kind, "dive");
  assert.deepEqual(d.current?.from, CAST);
});

test("repeating the place in flight, or the place you're at, does nothing", () => {
  const { d, timelines } = setup();
  d.go(HOME); timelines[0].tick();
  assert.equal(d.go(HOME), null);
  d.go(CAST);
  assert.equal(d.go(CAST), null);
  assert.equal(timelines.length, 2);
  assert.equal(timelines[1].finished, 0);
});

test("reduced motion caps every timeline at the short length", () => {
  const { d, timelines } = setup(1.2);
  d.reduced = true;
  d.go(HOME);
  assert.equal(d.current?.reduced, true);
  assert.ok(Math.abs(timelines[0].duration() / timelines[0].scale - REDUCED_MAX) < 1e-9);
  const short = setup(0.2);
  short.d.reduced = true;
  short.d.go(HOME);
  assert.equal(short.timelines[0].scale, 1, "already short enough");
});

test("the intro carries its variant, and a skip jumps it to the end", () => {
  const { d, log, timelines } = setup(5);
  const t = d.go(HOME, { kind: "intro", intro: "short" });
  assert.equal(t?.kind, "intro");
  assert.equal(t?.intro, "short");
  d.jump();
  assert.equal(timelines[0].finished, 1);
  assert.deepEqual(log, ["reveal intro>home", "land intro>home"]);
  assert.equal(d.busy, false);
});

test("cross-title is never reversed: back during it jumps it", () => {
  const { d, log, timelines } = setup();
  d.go(HOME); timelines[0].tick();
  d.go(CAST); timelines[1].tick();
  const t = d.go(HOME, { kind: "cross-title", href: "/anime/2/world" });
  assert.equal(t?.href, "/anime/2/world");
  log.length = 0;
  d.go(CAST);
  assert.equal(timelines[2].finished, 1);
  assert.deepEqual(log.slice(0, 2), ["reveal cross-title>home", "land cross-title>home"]);
});

test("a builder that throws, or returns nothing, still lands", () => {
  const d = new DirectorCore();
  const lands: string[] = [];
  d.on("land", (t) => lands.push(t.kind));
  d.register("dive", () => { throw new Error("bad timeline"); });
  d.register("surface", () => null);
  d.go(HOME);
  d.go(CAST);
  d.go(HOME);
  assert.deepEqual(lands, ["intro", "dive", "surface"]);
  assert.equal(d.busy, false);
});

test("unregistering only removes that builder", () => {
  const d = new DirectorCore();
  const a: Builder = () => new FakeTimeline();
  const off = d.register(["dive", "surface"], a);
  const b: Builder = () => new FakeTimeline();
  d.register("surface", b);
  off();
  d.go(HOME);
  d.go(CAST);
  assert.equal(d.busy, false, "dive has no builder left");
  d.go(HOME);
  assert.equal(d.busy, true, "surface kept the newer builder");
});
