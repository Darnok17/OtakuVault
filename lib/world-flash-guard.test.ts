import { test } from "node:test";
import assert from "node:assert/strict";
import { FULL_CONTRAST, FlashGuard, LARGE_CONTRAST, MAX_AREA, MAX_PER_SECOND, contrastCap } from "./world-flash-guard";

const big = { area: 0.1, contrast: 0.8 };

test("no more than three counted flashes in any one second", () => {
  const g = new FlashGuard();
  const ok = [0, 100, 200, 300, 400].map((t) => g.flash(t, big).ok);
  assert.deepEqual(ok, [true, true, true, false, false]);
  assert.equal(g.recent(400), MAX_PER_SECOND);
});

test("the window slides: a flash is allowed again once the oldest is a second old", () => {
  const g = new FlashGuard();
  for (const t of [0, 300, 600]) assert.equal(g.flash(t, big).ok, true);
  assert.equal(g.flash(999, big).ok, false);
  assert.equal(g.flash(1000, big).ok, true);
  assert.equal(g.flash(1100, big).ok, false);
  assert.equal(g.flash(1300, big).ok, true);
});

test("a refused flash doesn't use up the budget", () => {
  const g = new FlashGuard();
  for (const t of [0, 10, 20]) g.flash(t, big);
  for (let t = 30; t < 1000; t += 10) assert.equal(g.flash(t, big).ok, false);
  assert.equal(g.flash(1000, big).ok, true);
});

test("evenly at 4 Hz, only 3 of every 4 go through", () => {
  const g = new FlashGuard();
  let allowed = 0;
  for (let t = 0; t < 10_000; t += 250) if (g.flash(t, big).ok) allowed++;
  // Every one-second window must hold at most three.
  assert.ok(allowed <= 30, `allowed ${allowed}`);
  const g2 = new FlashGuard();
  const times: number[] = [];
  for (let t = 0; t < 10_000; t += 50) if (g2.flash(t, big).ok) times.push(t);
  for (let i = 3; i < times.length; i++) assert.ok(times[i] - times[i - 3] >= 1000, `window at ${times[i]}`);
});

test("small or faint flashes always pass and don't count", () => {
  const g = new FlashGuard();
  for (let t = 0; t < 1000; t += 20) {
    assert.equal(g.flash(t, { area: 0.01, contrast: 1 }).ok, true);
    assert.equal(g.flash(t, { area: 1, contrast: 0.05 }).ok, true);
  }
  assert.equal(g.recent(999), 0);
  assert.equal(g.flash(999, big).ok, true);
});

test("full-screen flips are capped in contrast and area", () => {
  const g = new FlashGuard();
  const full = g.flash(0, { area: 1, contrast: 1 });
  assert.equal(full.ok, true);
  assert.equal(full.contrast, FULL_CONTRAST);
  assert.equal(full.area, MAX_AREA);
  assert.equal(g.flash(10, { area: 0.4, contrast: 1 }).contrast, LARGE_CONTRAST);
  assert.equal(g.flash(20, { area: 0.2, contrast: 0.9 }).contrast, 0.9);
  assert.equal(contrastCap(0.6), FULL_CONTRAST);
  assert.equal(contrastCap(0.3), LARGE_CONTRAST);
  assert.equal(contrastCap(0.1), 1);
});

test("bad input is clamped, not trusted", () => {
  const g = new FlashGuard();
  const r = g.flash(0, { area: Number.NaN, contrast: 5 });
  assert.equal(r.ok, true);
  assert.equal(r.area, 0);
  assert.equal(g.flash(0, { area: 3, contrast: 3 }).contrast, FULL_CONTRAST);
});

test("rate limits per key, never above three a second", () => {
  const g = new FlashGuard();
  const glitches = [0, 50, 100, 150].map((t) => g.limit("glitch", t, 10));
  assert.deepEqual(glitches, [true, true, true, false]);
  assert.equal(g.limit("other", 150, 1), true);
  assert.equal(g.limit("other", 500, 1), false);
  assert.equal(g.limit("other", 1150, 1), true);
  assert.equal(g.limit("glitch", 1000, 10), true);
});
