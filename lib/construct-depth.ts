// Model-estimated depth for the Construct's holograms (docs/theme-worlds/PLAN.md §4.1,
// themes/matrix.md "Holograms"): on a desktop `high` device a Depth Anything V2 Small model,
// run in a worker, gives each portrait a real depth map, and the hologram's points ease from the
// fake bas-relief (lib/construct-hologram.ts) to that shape. Everything here is pure: who gets
// it (the gate), the model's input and output (resize, normalize, encode to an 8-bit map), the
// map's LRU, and the fake→real blend. The worker and the caches are in
// app/_components/world/experiences/matrix/depth*.ts and lib/construct-depth-store.ts.

import type { Tier } from "./world-tier";

/* ---------- the gate ---------- */

export type DepthGateInput = {
  enabled: boolean; // the viewer's "Detailed holograms" setting
  tier: Tier; // the tier as detected (or pinned) for the visit
  coarsePointer: boolean; // the primary pointer is coarse (a phone or a tablet)
  width: number; // the viewport's width, CSS pixels
  phoneWidth: number; // PHONE_WIDTH: at or below it, the world is laid out for a phone
  deviceMemory: number | null; // navigator.deviceMemory, where the browser reports it
  saveData: boolean;
  fx: boolean; // the Settings "effects" switch
  reduced: boolean; // reduced motion (the OS setting, or effects off)
};

export type DepthGateReason = "setting" | "tier" | "phone" | "memory" | "saveData" | "effects" | "reduced";
export type DepthGate = { ok: true } | { ok: false; reason: DepthGateReason };

// Every condition must hold, or the hologram keeps its fake depth and nothing is downloaded.
export function depthGate(i: DepthGateInput): DepthGate {
  if (!i.enabled) return { ok: false, reason: "setting" };
  if (!i.fx) return { ok: false, reason: "effects" };
  if (i.reduced) return { ok: false, reason: "reduced" };
  if (i.saveData) return { ok: false, reason: "saveData" };
  if (i.tier !== "high") return { ok: false, reason: "tier" };
  if (i.coarsePointer || i.width <= i.phoneWidth) return { ok: false, reason: "phone" };
  if (i.deviceMemory != null && i.deviceMemory < 8) return { ok: false, reason: "memory" };
  return { ok: true };
}

/* ---------- the model's input ---------- */

// Depth Anything works on sides that are multiples of its 14-pixel patch. A portrait goes in at
// `tall` pixels high (fewer than the model's 518: about half the tokens, and the map is 128
// across anyway), its width kept to the aspect and rounded to the patch.
export const PATCH = 14;
export function inputSize(aspect: number, tall = 392): [number, number] {
  const h = Math.max(PATCH, Math.round(tall / PATCH) * PATCH);
  const w = Math.max(PATCH, Math.round((h * aspect) / PATCH) * PATCH);
  return [w, h];
}

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

// RGBA pixels (w×h, top row first) as the model's input: 1×3×h×w float32, rescaled to 0..1 and
// normalized with ImageNet's mean and standard deviation (the model's preprocessor_config.json).
export function toInput(px: ArrayLike<number>, w: number, h: number): Float32Array {
  const n = w * h;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) out[c * n + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  }
  return out;
}

/* ---------- the map ---------- */

// The stored map: 128×128, one byte per texel, 255 the nearest. The portrait's 2:3 crop is
// squeezed into the square; it is only ever read back by (u, v).
export const MAP_SIZE = 128;

// A bilinear sample of a w×h float field at (u, v), both 0..1 across and down.
function bilinear(f: ArrayLike<number>, w: number, h: number, u: number, v: number): number {
  const x = Math.min(w - 1, Math.max(0, u * w - 0.5)), y = Math.min(h - 1, Math.max(0, v * h - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const a = f[y0 * w + x0] + (f[y0 * w + x1] - f[y0 * w + x0]) * fx;
  const b = f[y1 * w + x0] + (f[y1 * w + x1] - f[y1 * w + x0]) * fx;
  return a + (b - a) * fy;
}

// The value at percentile p (0..1) of an ascending list.
function percentile(sorted: ArrayLike<number>, p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
}

// The model's output (relative inverse depth, w×h, larger is nearer) as the stored 8-bit map:
// resampled to size×size, and stretched between its 1st and 99th percentiles so a stray
// spike doesn't flatten the rest.
export function encodeDepth(pred: ArrayLike<number>, w: number, h: number, size = MAP_SIZE): Uint8Array {
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) field[y * size + x] = bilinear(pred, w, h, (x + 0.5) / size, (y + 0.5) / size);
  const sorted = Float32Array.from(field).sort();
  const lo = percentile(sorted, 0.01), hi = percentile(sorted, 0.99);
  const span = hi - lo;
  const out = new Uint8Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = span > 1e-6 ? Math.round(Math.min(1, Math.max(0, (field[i] - lo) / span)) * 255) : 128;
  return out;
}

// The stored map at (u, v), 0 (far) .. 1 (near).
export function sampleDepth(map: Uint8Array, u: number, v: number, size = MAP_SIZE): number {
  return bilinear(map, size, size, u, v) / 255;
}

/* ---------- from the map to the hologram ---------- */

// How deep the real shape is, in units of the hologram's height: a head is about a third of
// the figure, and a face from nose to ears about two thirds of that.
export const REAL_RANGE = 0.3;

// Each point's real z, from the map, for a cloud whose points sit at x = (u - 0.5)·aspect,
// y = 1 - v (lib/construct-hologram.ts) with their fake z in `fakeZ`. The map is stretched over
// the points' own range (5th..98th percentile), so the figure (most of the points) gets the
// whole depth, and centred on the fake depth's mean, so the hologram stays on its pedestal and
// the swap reads as the shape resolving, not as the figure jumping.
export function realDepth(pos: Float32Array, count: number, aspect: number, map: Uint8Array, size = MAP_SIZE, range = REAL_RANGE): Float32Array {
  const d = new Float32Array(count);
  let fakeMean = 0;
  for (let j = 0; j < count; j++) {
    const u = pos[j * 3] / aspect + 0.5, v = 1 - pos[j * 3 + 1];
    d[j] = sampleDepth(map, Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v)), size);
    fakeMean += pos[j * 3 + 2];
  }
  if (!count) return d;
  fakeMean /= count;
  const sorted = Float32Array.from(d).sort();
  const lo = percentile(sorted, 0.05), hi = percentile(sorted, 0.98);
  const span = Math.max(hi - lo, 1e-3);
  let mean = 0;
  for (let j = 0; j < count; j++) { d[j] = Math.min(1.1, Math.max(-0.15, (d[j] - lo) / span)); mean += d[j]; }
  mean /= count;
  const z = new Float32Array(count);
  for (let j = 0; j < count; j++) z[j] = fakeMean + (d[j] - mean) * range;
  return z;
}

// The swap's progress after `elapsed` seconds of `duration`: eased in and out, and instant
// under reduced motion (which never loads the model anyway).
export const DEPTH_EASE = 0.6;
export function depthMix(elapsed: number, duration = DEPTH_EASE, reduced = false): number {
  if (reduced || duration <= 0) return 1;
  const t = Math.min(1, Math.max(0, elapsed / duration));
  return t * t * (3 - 2 * t);
}

// Where a point stands mid-swap.
export const blendDepth = (fake: number, real: number, mix: number) => fake + (real - fake) * mix;

// How far a hologram turns to follow the camera: the fake relief holds up to about ±12°, the
// real shape to about ±25° (matrix.md).
export const TURN_FAKE = (12 * Math.PI) / 180;
export const TURN_REAL = (25 * Math.PI) / 180;
export const turnLimit = (mix: number) => TURN_FAKE + (TURN_REAL - TURN_FAKE) * Math.min(1, Math.max(0, mix));

/* ---------- the maps' LRU ---------- */

// The stored maps, newest use last. A map is about 16 KB; the cap keeps a heavy visitor's store
// near a megabyte.
export const MAP_CAP = 64;
export type LruEntry = { key: string; at: number };

// What to evict so at most `cap` entries remain: the least recently used first.
export function lruEvict(entries: LruEntry[], cap = MAP_CAP): string[] {
  if (entries.length <= cap) return [];
  return [...entries].sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1)).slice(0, entries.length - cap).map((e) => e.key);
}

/* ---------- the vendored files ---------- */

// public/worlds/matrix/depth/manifest.json, written by scripts/fetch-depth-model.mjs.
export type DepthManifest = {
  model: { id: string; revision: string; file: string; sha256: string; size: number; parts: string[] };
  ort: { version: string; wasm: { module: string; glue: string; binary: string }; jspi: { module: string; glue: string; binary: string } };
};

export const DEPTH_BASE = "/worlds/matrix/depth/";
export const MANIFEST_URL = `${DEPTH_BASE}manifest.json`;

// A manifest read from the network is checked before any of it is used.
export function isManifest(m: unknown): m is DepthManifest {
  const x = m as DepthManifest | null;
  const ortOk = (b: DepthManifest["ort"]["wasm"] | undefined) => !!b && [b.module, b.glue, b.binary].every((s) => typeof s === "string" && s.startsWith(DEPTH_BASE));
  return !!x && !!x.model && Array.isArray(x.model.parts) && x.model.parts.length > 0
    && x.model.parts.every((p) => typeof p === "string" && p.startsWith(DEPTH_BASE))
    && typeof x.model.sha256 === "string" && /^[0-9a-f]{64}$/.test(x.model.sha256) && typeof x.model.size === "number"
    && !!x.ort && ortOk(x.ort.wasm) && ortOk(x.ort.jspi);
}

// Bytes as lowercase hex (for checking the model's sha256).
export function hex(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0");
  return s;
}
