import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_TOTAL, decodePlan } from "./construct-record";

test("lines decode in order, each starting before the last one ends", () => {
  const p = decodePlan([8, 30, 12]);
  assert.equal(p.lines.length, 3);
  assert.equal(p.chars, 50);
  for (let i = 1; i < p.lines.length; i++) {
    assert.ok(p.lines[i].at > p.lines[i - 1].at, "in order");
    assert.ok(p.lines[i].at < p.lines[i - 1].at + p.lines[i - 1].duration, "overlapping");
  }
  assert.ok(Math.abs(p.total - Math.max(...p.lines.map((l) => l.at + l.duration))) < 1e-9);
});

test("a longer line takes longer, within limits", () => {
  const [short, long, huge] = decodePlan([5, 80, 5000]).lines;
  assert.ok(long.duration > short.duration);
  assert.ok(short.duration >= 0.22 - 1e-9);
  assert.ok(huge.duration <= 0.85 + 1e-9);
});

test("a long record is squeezed into the cap", () => {
  const p = decodePlan(Array.from({ length: 40 }, () => 120));
  assert.ok(Math.abs(p.total - MAX_TOTAL) < 1e-9);
  assert.ok(p.lines.every((l) => l.at + l.duration <= MAX_TOTAL + 1e-9));
});

test("nothing to decode", () => {
  assert.deepEqual(decodePlan([]), { lines: [], total: 0, chars: 0 });
});
