import { test } from "node:test";
import assert from "node:assert/strict";
import { HOLO_POINTS, blur, bust, foreground, holoFields, importance, portraitCrop, rayTargets, sampleHologram, sobel } from "./construct-hologram";

// A w×h RGBA image from a function of (u, v) (v from the top) to [r, g, b, a].
function image(w: number, h: number, f: (u: number, v: number) => [number, number, number, number?]) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b, a = 255] = f((x + 0.5) / w, (y + 0.5) / h);
    px.set([r, g, b, a], (y * w + x) * 4);
  }
  return px;
}

// The hard case (matrix.md acceptance): a dark-haired figure on a dark backdrop. The "hair" is
// almost as dark as the backdrop, but a different colour; the face is lighter.
const W = 60, H = 90;
const inHead = (u: number, v: number) => Math.hypot((u - 0.5) * 1.4, v - 0.38) < 0.3;
const inFace = (u: number, v: number) => Math.hypot((u - 0.5) * 1.6, v - 0.42) < 0.13;
const dark = image(W, H, (u, v) => (inFace(u, v) ? [200, 170, 150] : inHead(u, v) ? [34, 26, 46] : [14, 16, 20]));

test("blur keeps a flat field flat and spreads a spike", () => {
  const flat = new Float32Array(100).fill(0.5);
  assert.ok(blur(flat, 10, 10, 2).every((x) => Math.abs(x - 0.5) < 1e-6));
  const spike = new Float32Array(100); spike[55] = 1;
  const b = blur(spike, 10, 10, 1);
  assert.ok(b[55] < 1 && b[55] > 0 && b[54] > 0 && b[45] > 0);
  assert.ok(Math.abs(b.reduce((s, x) => s + x, 0) - 1) < 0.2, "mass roughly kept");
});

test("sobel finds a step and nothing on a flat field", () => {
  const f = new Float32Array(100);
  for (let y = 0; y < 10; y++) for (let x = 5; x < 10; x++) f[y * 10 + x] = 1;
  const e = sobel(f, 10, 10);
  assert.ok(e[5 * 10 + 5] > 0.5 && e[5 * 10 + 4] > 0.5);
  assert.equal(e[5 * 10 + 1], 0);
  assert.equal(e[5 * 10 + 8], 0);
});

test("the foreground is the alpha channel when there is one", () => {
  const px = image(20, 30, (u) => [200, 200, 200, u < 0.5 ? 0 : 255]);
  const fg = foreground(px, 20, 30);
  assert.equal(fg[15 * 20 + 2], 0);
  assert.equal(fg[15 * 20 + 17], 1);
});

test("without alpha, the foreground is what differs from the border's colour", () => {
  const fg = foreground(dark, W, H);
  const at = (u: number, v: number) => fg[Math.floor(v * H) * W + Math.floor(u * W)];
  assert.ok(at(0.05, 0.05) < 0.1, "backdrop");
  assert.ok(at(0.5, 0.2) > 0.6, "dark hair still counts as the figure");
  assert.ok(at(0.5, 0.42) > 0.9, "face");
});

test("the rim outlines dark hair on a dark backdrop", () => {
  const { rim } = holoFields(dark, W, H);
  // Walk out from the head's centre to the left until the head ends: the rim peaks there.
  const y = Math.floor(0.3 * H);
  let edge = -1;
  for (let x = Math.floor(W / 2); x > 0; x--) if (!inHead((x + 0.5) / W, (y + 0.5) / H)) { edge = x; break; }
  const near = Math.max(rim[y * W + edge], rim[y * W + edge + 1], rim[y * W + edge - 1]);
  assert.ok(near > 0.5, `rim at the hairline: ${near}`);
  assert.ok(rim[y * W + 2] < 0.1, "none out in the backdrop");
});

test("depth: the face stands forward, the backdrop falls back", () => {
  const { depth } = holoFields(dark, W, H);
  const at = (u: number, v: number) => depth[Math.floor(v * H) * W + Math.floor(u * W)];
  assert.ok(at(0.5, 0.42) > at(0.5, 0.2), "face before hair");
  assert.ok(at(0.5, 0.2) > at(0.05, 0.1), "hair before backdrop");
  for (const z of depth) assert.ok(Number.isFinite(z) && Math.abs(z) < 0.5);
});

test("importance: a dark figure outranks a dark backdrop, and an edge outranks both", () => {
  assert.ok(importance(0.05, 1, 0) > importance(0.05, 0, 0) * 3);
  assert.ok(importance(0.05, 1, 1) > importance(0.05, 1, 0));
  assert.ok(importance(0.9, 1, 0) > importance(0.1, 1, 0));
});

test("a cloud stays within its budget, mostly on the figure", () => {
  const c = sampleHologram(dark, W, H, 2000, 3);
  assert.ok(c.count <= 2000 && c.count > 1700, `count ${c.count}`);
  let onFigure = 0, rimmed = 0;
  for (let j = 0; j < c.count; j++) {
    const u = c.pos[j * 3] / (W / H) + 0.5, v = 1 - c.pos[j * 3 + 1];
    if (inHead(u, v) || inFace(u, v)) onFigure++;
    if (c.attr[j * 4 + 1] > 0.5) rimmed++;
  }
  // The head covers about a fifth of the frame but should hold most of the points.
  assert.ok(onFigure / c.count > 0.5, `on the figure: ${onFigure / c.count}`);
  assert.ok(rimmed > 50, `rim points: ${rimmed}`);
});

test("points span the frame: x centred, y from the base up, and build bottom to top", () => {
  const c = sampleHologram(dark, W, H, 3000, 1);
  for (let j = 0; j < c.count; j++) {
    const x = c.pos[j * 3], y = c.pos[j * 3 + 1], build = c.attr[j * 4];
    assert.ok(Math.abs(x) <= (W / H) / 2 + 1e-6);
    assert.ok(y >= 0 && y <= 1);
    assert.ok(Math.abs(build - y) < 0.03, "builds in height order");
  }
});

test("the same portrait gives the same cloud", () => {
  const a = sampleHologram(dark, W, H, 1500, 5), b = sampleHologram(dark, W, H, 1500, 5);
  assert.equal(a.count, b.count);
  assert.deepEqual(a.pos, b.pos);
});

test("a grid smaller than the budget gives every pixel at most once", () => {
  const c = sampleHologram(image(10, 15, () => [255, 255, 255]), 10, 15, HOLO_POINTS.mid);
  assert.ok(c.count <= 150 && c.count > 100);
});

test("rays land on the cloud and change with the tick", () => {
  const c = sampleHologram(dark, W, H, 800, 2);
  const a = rayTargets(c, 12, 1), b = rayTargets(c, 12, 2);
  assert.equal(a.length, 12);
  assert.ok(a.every((j) => j >= 0 && j < c.count));
  assert.notDeepEqual(a, b);
});

test("a busy backdrop falls back to a bust silhouette; a plain one keeps its mask", () => {
  const w = 60, h = 90;
  // Stripes everywhere (a manga panel's hatching), with a figure of the same stripes.
  const busy = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, v = (x + y) % 6 < 3 ? 30 : 230;
    busy[i] = busy[i + 1] = busy[i + 2] = v; busy[i + 3] = 255;
  }
  const fg = foreground(busy, w, h);
  const at = (x: number, y: number) => fg[y * w + x];
  assert.ok(at(30, 30) > at(3, 10) + 0.3, `head ${at(30, 30)} over corner ${at(3, 10)}`);
  assert.ok(at(30, 85) > at(2, 50) + 0.3, "shoulders over the side");
  // The silhouette itself: head and shoulders in, top corners out.
  assert.ok(bust(0.5, 0.35, 2 / 3) > 0.9 && bust(0.5, 0.95, 2 / 3) > 0.9);
  assert.ok(bust(0.05, 0.05, 2 / 3) < 0.05 && bust(0.95, 0.1, 2 / 3) < 0.05);
  // A plain backdrop with a small figure off to the side: the mask is not reshaped.
  const plain = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { plain[i * 4] = plain[i * 4 + 1] = plain[i * 4 + 2] = 20; plain[i * 4 + 3] = 255; }
  for (let y = 20; y < 40; y++) for (let x = 6; x < 16; x++) { const i = (y * w + x) * 4; plain[i] = 220; plain[i + 1] = 180; plain[i + 2] = 150; }
  assert.ok(foreground(plain, w, h)[30 * w + 10] > 0.9, "a figure outside the bust still counts");
});

test("the portrait crop is 2:3, centred across and top-aligned", () => {
  assert.deepEqual(portraitCrop(230, 345), [0, 0, 230, 345]); // already 2:3
  const [sx, sy, sw, sh] = portraitCrop(400, 300); // too wide: centred
  assert.equal(sy, 0); assert.equal(sh, 300); assert.equal(sw, 200); assert.equal(sx, 100);
  const tall = portraitCrop(200, 600); // too tall: the top kept
  assert.deepEqual(tall, [0, 0, 200, 300]);
});
