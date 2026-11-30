import { test } from "node:test";
import assert from "node:assert/strict";
import { GLYPH_SETS, MOSAIC, distinctGlyphs, glyphSetFor, rampIndex, sampleMosaic, sharpen, stretch, synopsisGlyphs } from "./construct-mosaic";

// A w×h RGBA image from a function of (x, y) → [r, g, b].
function image(w: number, h: number, f: (x: number, y: number) => [number, number, number]) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = f(x, y);
    px.set([r, g, b, 255], (y * w + x) * 4);
  }
  return px;
}

test("sampleMosaic averages cells, top row first, and keeps their colour", () => {
  // Top half white, bottom half pure red.
  const px = image(20, 30, (_, y) => (y < 15 ? [255, 255, 255] : [255, 0, 0]));
  const m = sampleMosaic(px, 20, 30, 2, 2);
  assert.equal(m.lum.length, 4);
  assert.ok(m.lum[0] > m.lum[2], "the white top is brighter than the red bottom");
  assert.ok(Math.abs(m.rgb[2 * 3] - 1) < 1e-6 && m.rgb[2 * 3 + 1] < 1e-6, "the bottom cells keep their red");
});

test("sampleMosaic stretches a low-contrast cover to the full range", () => {
  // A dim gradient from 60 to 100: after stretching it spans 0..1.
  const px = image(48, 72, (x) => { const v = 60 + Math.round((x / 47) * 40); return [v, v, v]; });
  const m = sampleMosaic(px, 48, 72, ...MOSAIC.high);
  const lo = Math.min(...m.lum), hi = Math.max(...m.lum);
  assert.ok(lo < 0.05 && hi > 0.95, `range ${lo}..${hi}`);
  // And it still rises left to right (sharpening may ripple at the byte steps, not reverse it).
  const third = (a: number) => m.lum.slice(a, a + 16).reduce((s, x) => s + x, 0) / 16;
  assert.ok(third(0) < third(16) && third(16) < third(32));
  // The stretch alone is monotonic.
  const row = stretch(Float32Array.from({ length: 48 }, (_, c) => (60 + Math.round((c / 47) * 40)) / 255));
  for (let c = 1; c < 48; c++) assert.ok(row[c] >= row[c - 1] - 1e-6);
});

test("sharpen deepens an edge and leaves a flat field alone", () => {
  const cols = 12, rows = 4;
  const l = Float32Array.from({ length: cols * rows }, (_, i) => (i % cols < 6 ? 0.3 : 0.7));
  const before = [l[5], l[6]];
  sharpen(l, cols, rows, 0.9, 3, 1);
  assert.ok(l[5] < before[0] && l[6] > before[1], "both sides of the edge move apart");
  assert.ok(Math.abs(l[0] - 0.3) < 0.05, "far from the edge, little changes");
  const flat = new Float32Array(16).fill(0.5);
  sharpen(flat, 4, 4, 0.9, 3, 1);
  assert.ok(flat.every((x) => Math.abs(x - 0.5) < 1e-6));
});

test("a recognisable shape survives the mosaic: a bright disc on dark reads as one", () => {
  const px = image(96, 144, (x, y) => (Math.hypot(x - 48, y - 72) < 30 ? [230, 200, 180] : [20, 25, 30]));
  const [cols, rows] = MOSAIC.low;
  const m = sampleMosaic(px, 96, 144, cols, rows);
  const at = (c: number, r: number) => m.lum[r * cols + c];
  assert.ok(at(cols / 2, rows / 2) > 0.9, "centre is bright");
  assert.ok(at(0, 0) < 0.1 && at(cols - 1, rows - 1) < 0.1, "corners are dark");
});

test("stretch leaves a flat image alone", () => {
  const l = stretch(new Float32Array([0.4, 0.4, 0.4]));
  assert.deepEqual([...l].map((x) => Number(x.toFixed(3))), [0.4, 0.4, 0.4]);
});

test("rampIndex: dark cells get no glyph, bright ones the densest", () => {
  assert.equal(rampIndex(0.01, 10), -1);
  assert.equal(rampIndex(1, 10), 9);
  assert.equal(rampIndex(0.5, 10) < rampIndex(0.9, 10), true);
  assert.equal(rampIndex(0.5, 0), -1);
});

test("synopsisGlyphs: the synopsis in reading order, spaces skipped, repeated to fill", () => {
  assert.deepEqual(synopsisGlyphs(["Ab c", "d"], 6), ["A", "b", "c", "d", "A", "b"]);
  assert.deepEqual(synopsisGlyphs([], 4), []);
  assert.deepEqual(synopsisGlyphs(["魔法 使い"], 3), ["魔", "法", "使"]);
});

test("distinctGlyphs keeps first-seen order and the cap", () => {
  assert.deepEqual(distinctGlyphs(["a", "b", "a", "c", "b"]), ["a", "b", "c"]);
  assert.equal(distinctGlyphs([..."abcdefghij"], 4).join(""), "abcd");
});

test("glyphSetFor: each cast language gets its own script", () => {
  assert.equal(glyphSetFor("Japanese"), "katakana");
  assert.equal(glyphSetFor("English"), "latin");
  assert.equal(glyphSetFor("Korean"), "hangul");
  assert.equal(glyphSetFor("Russian"), "cyrillic");
  assert.equal(glyphSetFor("Portuguese"), "latin");
  assert.equal(glyphSetFor(null), "latin");
  // The sets really differ.
  assert.notEqual(GLYPH_SETS.katakana[0], GLYPH_SETS.hangul[0]);
});
