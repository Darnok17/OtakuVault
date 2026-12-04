import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTROLS, HOVER, SPIN, approach, approachFactor, hoverPose, keyAction, pinchDelta, spinBy, yawTo } from "./construct-interact";

test("hovered things lift and turn toward you, within limits; reduced motion holds them still", () => {
  const p = hoverPose(1, 0.3, 0, false);
  assert.equal(p.lift, HOVER.lift);
  assert.equal(p.yaw, 0.3);
  assert.equal(hoverPose(1, 2, 0, false).yaw, HOVER.turn, "the turn is clamped");
  assert.equal(hoverPose(1, -2, 0, false).yaw, -HOVER.turn);
  assert.deepEqual(hoverPose(0, 1, 0, false), { lift: 0, yaw: 0 });
  assert.ok(hoverPose(0, 0, 1, false).lift > 0, "coming near lifts a little too");
  assert.deepEqual(hoverPose(1, 0.4, 1, true), { lift: 0, yaw: 0 });
});

test("yawTo: the angle round the vertical to the camera, wrapped", () => {
  assert.ok(Math.abs(yawTo([0, 0, 0], [0, 0, 5])) < 1e-9);
  assert.ok(Math.abs(yawTo([0, 0, 0], [5, 0, 0]) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(yawTo([0, 0, 0], [0, 0, -5], Math.PI)) < 1e-9);
  assert.ok(yawTo([0, 0, 0], [-1, 0, -1], 0.1) > -Math.PI && yawTo([0, 0, 0], [-1, 0, -1], 0.1) < Math.PI);
});

test("approach: exponential, frame-rate independent, converges", () => {
  const one = approach(0, 1, 0.1);
  const two = approach(approach(0, 1, 0.05), 1, 0.05);
  assert.ok(Math.abs(one - two) < 1e-9);
  assert.ok(approach(0, 1, 3) > 0.99);
});

test("things wake as you approach", () => {
  assert.equal(approachFactor(10), 0);
  assert.equal(approachFactor(1), 1);
  const mid = approachFactor(4.5);
  assert.ok(mid > 0 && mid < 1);
  assert.ok(approachFactor(3) > approachFactor(5));
});

test("turning by hand stops at the limit; the model's depth bears more than the fake", () => {
  assert.equal(spinBy(0, 5, SPIN.holo), SPIN.holo);
  assert.equal(spinBy(0, -5, SPIN.cover), -SPIN.cover);
  assert.equal(spinBy(0.2, 0.1, SPIN.holo), 0.30000000000000004);
  assert.ok(SPIN.holoReal > SPIN.holo && SPIN.cover > SPIN.holo);
});

test("pinch: spreading is closer, pinching is back, bounded", () => {
  assert.ok(pinchDelta(100, 150) > 0);
  assert.ok(pinchDelta(150, 100) < 0);
  assert.ok(pinchDelta(10, 1000) <= 0.55);
  assert.equal(pinchDelta(0, 100), 0);
});

test("keys: Q/E and [/] rotate, +/− zoom, nothing else (T, M, S, arrows stay the engine's)", () => {
  assert.deepEqual(keyAction("q"), { rotate: -1 });
  assert.deepEqual(keyAction("E"), { rotate: 1 });
  assert.deepEqual(keyAction("]"), { rotate: 1 });
  assert.deepEqual(keyAction("+"), { zoom: 1 });
  assert.deepEqual(keyAction("="), { zoom: 1 });
  assert.deepEqual(keyAction("-"), { zoom: -1 });
  for (const k of ["t", "m", "s", "S", "ArrowLeft", "Enter", "Escape", " "]) assert.equal(keyAction(k), null, k);
  assert.ok(CONTROLS.some((c) => /Q \/ E/.test(c.keys)) && CONTROLS.some((c) => /\+ \/ −/.test(c.keys)));
});
