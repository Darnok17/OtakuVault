import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEPTH_BASE, MAP_SIZE, PATCH, TURN_FAKE, TURN_REAL, blendDepth, depthGate, depthMix, encodeDepth, hex, inputSize, isManifest,
  lruEvict, realDepth, sampleDepth, toInput, turnLimit, type DepthGateInput,
} from "./construct-depth";

// A desktop that passes every condition; each test turns one off.
const desk: DepthGateInput = {
  enabled: true, tier: "high", coarsePointer: false, width: 1440, phoneWidth: 720, deviceMemory: 8, saveData: false, fx: true, reduced: false,
};

test("the gate passes a high-tier desktop", () => {
  assert.deepEqual(depthGate(desk), { ok: true });
  // deviceMemory isn't reported everywhere (Firefox, Safari): unknown is no reason to refuse.
  assert.deepEqual(depthGate({ ...desk, deviceMemory: null }), { ok: true });
});

test("the gate refuses each condition on its own", () => {
  const cases: [Partial<DepthGateInput>, string][] = [
    [{ enabled: false }, "setting"],
    [{ fx: false }, "effects"],
    [{ reduced: true }, "reduced"],
    [{ saveData: true }, "saveData"],
    [{ tier: "mid" }, "tier"],
    [{ tier: "low" }, "tier"],
    [{ tier: "none" }, "tier"],
    [{ coarsePointer: true }, "phone"], // a tablet, however wide
    [{ width: 720 }, "phone"], // at the phone breakpoint
    [{ width: 390 }, "phone"],
    [{ deviceMemory: 4 }, "memory"],
  ];
  for (const [patch, reason] of cases) assert.deepEqual(depthGate({ ...desk, ...patch }), { ok: false, reason }, JSON.stringify(patch));
});

test("the input keeps the aspect on multiples of the patch", () => {
  const [w, h] = inputSize(2 / 3);
  assert.equal(h, 392);
  assert.equal(w % PATCH, 0);
  assert.equal(h % PATCH, 0);
  assert.ok(Math.abs(w / h - 2 / 3) < 0.03);
  assert.deepEqual(inputSize(1, 518), [518, 518]);
});

test("the input is normalized NCHW", () => {
  // Two pixels: mid grey, and pure red.
  const px = [128, 128, 128, 255, 255, 0, 0, 255];
  const x = toInput(px, 2, 1);
  assert.equal(x.length, 6);
  assert.ok(Math.abs(x[0] - (128 / 255 - 0.485) / 0.229) < 1e-6); // R of pixel 0
  assert.ok(Math.abs(x[1] - (1 - 0.485) / 0.229) < 1e-6); // R of pixel 1
  assert.ok(Math.abs(x[3] - (0 - 0.456) / 0.224) < 1e-6); // G of pixel 1
});

test("encoding stretches the prediction to bytes, nearest brightest", () => {
  // A left-to-right ramp, 20×30: the map's left is far, its right near.
  const w = 20, h = 30;
  const pred = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pred[y * w + x] = 3 + x * 0.5;
  const map = encodeDepth(pred, w, h);
  assert.equal(map.length, MAP_SIZE * MAP_SIZE);
  assert.equal(map.byteLength, 16384); // the ≈16 KB the plan budgets per portrait
  const row = MAP_SIZE * 64;
  assert.ok(map[row] < 10 && map[row + MAP_SIZE - 1] > 245);
  for (let x = 1; x < MAP_SIZE; x++) assert.ok(map[row + x] >= map[row + x - 1], "monotonic");
  assert.ok(sampleDepth(map, 0.9, 0.5) > sampleDepth(map, 0.1, 0.5));
  // A flat prediction has no shape: it encodes to the middle, not to noise.
  assert.ok(encodeDepth(new Float32Array(16).fill(2), 4, 4).every((b) => b === 128));
});

test("a stray spike doesn't flatten the map", () => {
  const w = 32, h = 32;
  const pred = new Float32Array(w * h);
  for (let i = 0; i < pred.length; i++) pred[i] = (i % w) / w;
  pred[5] = 1000;
  const map = encodeDepth(pred, w, h);
  const mid = map[MAP_SIZE * 64 + 64];
  assert.ok(mid > 90 && mid < 170, `mid ${mid}`);
});

// A cloud of n×n points over a 2:3 portrait, with a constant fake depth.
function grid(n: number, fake: number) {
  const aspect = 2 / 3, count = n * n;
  const pos = new Float32Array(count * 3);
  for (let j = 0; j < count; j++) {
    const u = ((j % n) + 0.5) / n, v = (Math.floor(j / n) + 0.5) / n;
    pos.set([(u - 0.5) * aspect, 1 - v, fake], j * 3);
  }
  return { pos, count, aspect };
}

test("real depth follows the map and stays centred on the fake depth", () => {
  // A dome: near in the middle, far at the edges.
  const map = new Uint8Array(MAP_SIZE * MAP_SIZE);
  for (let y = 0; y < MAP_SIZE; y++) for (let x = 0; x < MAP_SIZE; x++) {
    const r = Math.hypot((x + 0.5) / MAP_SIZE - 0.5, (y + 0.5) / MAP_SIZE - 0.5);
    map[y * MAP_SIZE + x] = Math.round(Math.max(0, 1 - r * 2) * 255);
  }
  const { pos, count, aspect } = grid(30, 0.1);
  const z = realDepth(pos, count, aspect, map);
  const mean = z.reduce((s, x) => s + x, 0) / count;
  assert.ok(Math.abs(mean - 0.1) < 1e-4, `mean ${mean}`);
  const centre = z[15 * 30 + 15], corner = z[0];
  assert.ok(centre > corner + 0.2, `centre ${centre} corner ${corner}`);
  assert.ok(Math.max(...z) - Math.min(...z) < 0.45, "bounded");
});

test("a flat map leaves the hologram where it was", () => {
  const { pos, count, aspect } = grid(10, 0.07);
  const z = realDepth(pos, count, aspect, new Uint8Array(MAP_SIZE * MAP_SIZE).fill(90));
  assert.ok(z.every((x) => Math.abs(x - 0.07) < 1e-6));
});

test("the swap eases over 600 ms, and is instant under reduced motion", () => {
  assert.equal(depthMix(0), 0);
  assert.equal(depthMix(0.6), 1);
  assert.equal(depthMix(5), 1);
  assert.ok(Math.abs(depthMix(0.3) - 0.5) < 1e-9);
  assert.ok(depthMix(0.1) < 0.1, "eases in");
  assert.equal(depthMix(0, 0.6, true), 1);
  assert.equal(blendDepth(0.1, 0.3, 0), 0.1);
  assert.ok(Math.abs(blendDepth(0.1, 0.3, 0.5) - 0.2) < 1e-12);
  assert.equal(blendDepth(0.1, 0.3, 1), 0.3);
});

test("the turn widens from ±12° to ±25° with real depth", () => {
  assert.equal(turnLimit(0), TURN_FAKE);
  assert.equal(turnLimit(1), TURN_REAL);
  assert.equal(turnLimit(7), TURN_REAL);
  assert.ok(Math.abs(TURN_REAL * 180 / Math.PI - 25) < 1e-9);
});

test("the LRU evicts the least recently used past the cap", () => {
  const entries = [{ key: "a", at: 5 }, { key: "b", at: 1 }, { key: "c", at: 9 }, { key: "d", at: 3 }];
  assert.deepEqual(lruEvict(entries, 4), []);
  assert.deepEqual(lruEvict(entries, 2), ["b", "d"]);
  assert.deepEqual(lruEvict(entries, 0), ["b", "d", "a", "c"]);
  assert.deepEqual(entries.map((e) => e.key), ["a", "b", "c", "d"], "input untouched");
});

test("a manifest is checked before use: our origin only", () => {
  const ort = { module: `${DEPTH_BASE}ort/ort.wasm.min.mjs`, glue: `${DEPTH_BASE}ort/glue.mjs`, binary: `${DEPTH_BASE}ort/a.wasm` };
  const good = {
    model: { id: "m", revision: "r", file: "f", sha256: "a".repeat(64), size: 3, parts: [`${DEPTH_BASE}model/part0.bin`] },
    ort: { version: "1", wasm: ort, jspi: ort },
  };
  assert.ok(isManifest(good));
  assert.ok(!isManifest(null));
  assert.ok(!isManifest({ ...good, model: { ...good.model, parts: ["https://huggingface.co/x"] } }), "no remote model");
  assert.ok(!isManifest({ ...good, ort: { ...good.ort, wasm: { ...ort, binary: "https://cdn.jsdelivr.net/x.wasm" } } }), "no CDN runtime");
  assert.ok(!isManifest({ ...good, model: { ...good.model, sha256: "nope" } }));
});

test("hex", () => {
  assert.equal(hex(new Uint8Array([0, 15, 255])), "000fff");
});
