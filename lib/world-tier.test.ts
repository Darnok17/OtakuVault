import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_FLIPS, UPS_TO_STEP, detectTier, dprSteps, governorDecline, governorIncline, governorInit, type DeviceInfo, type GovernorState,
} from "./world-tier";

const desktop: DeviceInfo = {
  webgl2: true, webgl1: true, renderer: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)", cores: 12, memory: 8,
  saveData: false, phone: false, contextLosses: 0,
};
const phone: DeviceInfo = { ...desktop, renderer: "Adreno (TM) 740", cores: 8, memory: 8, phone: true };

test("tiers from the device", () => {
  assert.equal(detectTier(desktop), "high");
  assert.equal(detectTier({ ...desktop, cores: 6 }), "mid");
  assert.equal(detectTier(phone), "mid", "phones get mid, however strong");
  assert.equal(detectTier({ ...phone, renderer: "Apple GPU" }), "mid");
  assert.equal(detectTier({ ...desktop, renderer: "Google SwiftShader" }), "low");
  assert.equal(detectTier({ ...desktop, renderer: "llvmpipe (LLVM 15.0.7, 256 bits)" }), "low");
  assert.equal(detectTier({ ...desktop, webgl2: false }), "low");
  assert.equal(detectTier({ ...desktop, saveData: true }), "low");
  assert.equal(detectTier({ ...desktop, memory: 2 }), "low");
  assert.equal(detectTier({ ...desktop, cores: 2 }), "low");
  assert.equal(detectTier({ ...desktop, cores: 4, memory: 4 }), "low");
  assert.equal(detectTier({ ...desktop, cores: 4, memory: null }), "mid");
  assert.equal(detectTier({ ...phone, renderer: "Mali-T880" }), "low");
  assert.equal(detectTier({ ...phone, renderer: "Adreno (TM) 506" }), "low");
  assert.equal(detectTier({ ...desktop, webgl2: false, webgl1: false }), "none");
  assert.equal(detectTier({ ...desktop, contextLosses: 2 }), "none");
  assert.equal(detectTier({ ...desktop, renderer: null, cores: null, memory: null }), "mid");
});

test("DPR steps per tier", () => {
  assert.deepEqual(dprSteps("high"), [1.75, 1.25, 1]);
  assert.deepEqual(dprSteps("mid"), [1.5, 1.25, 1]);
  assert.deepEqual(dprSteps("low"), [1]);
});

const walk = (s: GovernorState, steps: ("d" | "u")[]) => steps.reduce((g, x) => (x === "d" ? governorDecline(g) : governorIncline(g)), s);

test("the governor drops DPR first, then quality, then the tier, and stops at low", () => {
  let g = governorInit("high", 2);
  const seen: string[] = [];
  for (let i = 0; i < 9; i++) { g = governorDecline(g); seen.push(`${g.tier}/${g.dpr}/${g.quality}`); }
  assert.deepEqual(seen, [
    "high/1.25/0", "high/1/0", "high/1/1", "high/1/2", "mid/1/2", "low/1/2", "low/1/2", "low/1/2", "low/1/2",
  ]);
});

test("stepping back up needs several good reports in a row, and goes in reverse", () => {
  let g = walk(governorInit("high", 1), ["d", "d", "d", "d"]); // → mid/1/1
  assert.equal(g.tier, "mid");
  for (let i = 1; i < UPS_TO_STEP; i++) g = governorIncline(g);
  assert.equal(g.tier, "mid", "not yet");
  g = governorIncline(g);
  assert.equal(g.tier, "high");
  assert.equal(g.dpr, 1);
  g = walk(g, Array(UPS_TO_STEP).fill("u"));
  assert.equal(g.quality, 0);
  g = walk(g, Array(UPS_TO_STEP).fill("u"));
  assert.equal(g.dpr, 1.25);
  g = walk(g, Array(UPS_TO_STEP).fill("u"));
  assert.equal(g.dpr, 1.75);
  const top = walk(g, Array(UPS_TO_STEP * 2).fill("u"));
  assert.deepEqual({ ...top, ups: 0 }, { ...g, ups: 0 }, "never above where it started");
});

test("a decline resets the run of good reports", () => {
  let g = governorDecline(governorInit("high"));
  g = walk(g, ["u", "u"]);
  g = governorDecline(g);
  g = walk(g, ["u", "u"]);
  assert.equal(g.dpr, 1, "two ups after the decline aren't enough");
});

test("it settles after flip-flopping, and then holds", () => {
  let g = governorInit("high");
  const cycle: ("d" | "u")[] = ["d", ...Array(UPS_TO_STEP).fill("u")];
  for (let i = 0; i < MAX_FLIPS; i++) g = walk(g, cycle);
  assert.equal(g.settled, true);
  const held = walk(g, ["d", "d", "d"]);
  assert.deepEqual(held, g);
});
