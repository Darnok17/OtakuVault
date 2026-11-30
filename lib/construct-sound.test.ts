import { test } from "node:test";
import assert from "node:assert/strict";
import { RateMeter, TYPING_MAX_RATE, blipFreq, grainPlan, rainDensity, typingClicks } from "./construct-sound";

test("blips: mains (heavier) sound higher, on a pentatonic scale", () => {
  assert.equal(blipFreq(0), 440);
  assert.ok(blipFreq(1) > blipFreq(0.5) && blipFreq(0.5) > blipFreq(0));
  assert.ok(blipFreq(1) < 1760);
  assert.equal(blipFreq(NaN), 440);
  assert.equal(blipFreq(-3), 440);
  // Every pitch is a whole number of semitones above A440.
  for (const w of [0.1, 0.3, 0.6, 0.9]) {
    const semis = 12 * Math.log2(blipFreq(w) / 440);
    assert.ok(Math.abs(semis - Math.round(semis)) < 1e-9);
  }
});

test("typing clicks follow the decode's rate, capped", () => {
  const slow = typingClicks(20, 1);
  assert.equal(slow.length, 20);
  const fast = typingClicks(500, 1);
  assert.equal(fast.length, TYPING_MAX_RATE);
  for (const list of [slow, fast]) {
    for (let i = 1; i < list.length; i++) assert.ok(list[i].t >= list[i - 1].t, "in time order");
    assert.ok(list.every((c) => c.t >= 0 && c.t <= 1 && c.gain > 0 && c.pitch > 0));
  }
  assert.deepEqual(typingClicks(0, 1), []);
  assert.deepEqual(typingClicks(10, 0), []);
});

test("rain grains: about the density asked for, round the listener", () => {
  const g = grainPlan(20, 5, 10, 42);
  assert.ok(g.length > 150 && g.length < 250, `${g.length} grains for 20/s over 10 s`);
  for (const x of g) {
    assert.ok(x.t >= 5 && x.t < 15);
    const d = Math.hypot(x.x, x.y, x.z);
    assert.ok(d >= 1.99 && d <= 10.01, `distance ${d}`);
    assert.ok(x.rate >= 0.6 && x.rate <= 2 && x.gain > 0);
  }
  assert.deepEqual(grainPlan(0, 0, 1, 1), []);
  assert.deepEqual(grainPlan(20, 0, 1, 7), grainPlan(20, 0, 1, 7), "deterministic per seed");
});

test("rain density follows the rain, and stops with it", () => {
  assert.equal(rainDensity(1, false, false), 0);
  assert.ok(rainDensity(5, true, false) > rainDensity(1, true, false));
  assert.ok(rainDensity(1, true, true) < rainDensity(1, true, false));
  assert.ok(rainDensity(100, true, false) <= 40);
});

test("the rate meter reports the most events seen in any one second", () => {
  const m = new RateMeter();
  for (const t of [0, 300, 600, 1400, 1500, 1600, 2500]) m.note(t);
  assert.equal(m.total, 7);
  assert.equal(m.max, 3);
  assert.equal(m.recent(2500), 2); // 1600 and 2500
  assert.equal(m.recent(5000), 0);
  // Four inside one second shows up.
  const n = new RateMeter();
  for (const t of [0, 250, 500, 750]) n.note(t);
  assert.equal(n.max, 4);
});
