// The Construct's holograms (docs/theme-worlds/themes/matrix.md "Holograms"): a character's
// portrait becomes a point cloud of coloured light with a fake bas-relief depth. Pure: the
// experience reads the portrait's pixels from a small canvas and draws what comes back.
//
// Depth without ML: luminance, plus a radial "face bulge" on the top third's centre (where AniList
// portraits put faces), plus a blurred-luminance base, plus a torso curve. That alone fails on a
// dark-haired character on a dark background: luminance says "nothing there". So there is also a
// foreground estimate (the portrait's alpha if it has one, else how far each pixel's colour is
// from the border's) and a rim term (the edges of that mask and of the picture itself), and both
// feed which pixels become points and how bright they are. The rim is what outlines dark hair.

export type HoloTier = "high" | "mid";

// Point budgets (matrix.md: ≈ 20k on high, 6k on mid and every phone) and the pixel grid each is
// picked from (2:3, like the portraits).
export const HOLO_POINTS: Record<HoloTier, number> = { high: 20000, mid: 6000 };
export const HOLO_GRID: Record<HoloTier, [number, number]> = { high: [150, 225], mid: [96, 144] };

export type HoloCloud = {
  count: number;
  // x, y, z per point, in units of the hologram's height: x across (centred, about ±1/3 for a
  // 2:3 portrait), y up from the base (0..1), z toward the viewer.
  pos: Float32Array;
  color: Float32Array; // the portrait's own colour, 0..1, three per point
  // build (0 at the base .. 1 at the top, the order it materializes in), rim (0..1),
  // luminance (contrast-stretched, 0..1), seed (0..1).
  attr: Float32Array;
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// A deterministic generator, so a portrait gives the same cloud every visit (and screenshot).
function rng(seed: number) {
  let s = (Math.floor(seed) % 2147483646) + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// Separable box blur, run twice (close to a gaussian), on a w×h field.
export function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return Float32Array.from(src);
  const a = Float32Array.from(src);
  const b = new Float32Array(src.length);
  const pass = (from: Float32Array, to: Float32Array, horizontal: boolean) => {
    const n = horizontal ? w : h, m = horizontal ? h : w;
    for (let j = 0; j < m; j++) {
      let sum = 0, k = 0;
      const at = (i: number) => (horizontal ? j * w + i : i * w + j);
      for (let i = -r; i <= r; i++) if (i >= 0 && i < n) { sum += from[at(i)]; k++; }
      for (let i = 0; i < n; i++) {
        to[at(i)] = sum / k;
        const out = i - r, inn = i + r + 1;
        if (out >= 0) { sum -= from[at(out)]; k--; }
        if (inn < n) { sum += from[at(inn)]; k++; }
      }
    }
  };
  for (let it = 0; it < 2; it++) { pass(a, b, true); pass(b, a, false); }
  return a;
}

// Sobel gradient magnitude, roughly 0..1 for a hard 0→1 step.
export function sobel(f: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(f.length);
  const at = (x: number, y: number) => f[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
    const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
    out[y * w + x] = Math.min(1, Math.hypot(gx, gy) / 4);
  }
  return out;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

// How much each pixel belongs to the figure, 0..1: the alpha channel when the portrait has a
// real one; otherwise the colour distance from the border's median colour (portraits are framed
// on a backdrop, and the border is mostly backdrop).
export function foreground(px: ArrayLike<number>, w: number, h: number): Float32Array {
  return figure(px, w, h).fg;
}

// The foreground, and `keep`: the bust silhouette's weight per pixel (1 everywhere on a plain
// backdrop), which also gates the picture's own edges on a busy one. `busy` is 0..1.
export function figure(px: ArrayLike<number>, w: number, h: number): { fg: Float32Array; keep: Float32Array; busy: number } {
  const n = w * h;
  const fg = new Float32Array(n);
  const keep = new Float32Array(n).fill(1);
  let clear = 0;
  for (let i = 0; i < n; i++) if (px[i * 4 + 3] < 250) clear++;
  if (clear > n * 0.02) {
    for (let i = 0; i < n; i++) fg[i] = px[i * 4 + 3] / 255;
    return { fg, keep, busy: 0 };
  }
  const band = Math.max(1, Math.round(Math.min(w, h) * 0.04));
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // The top and the sides: the bottom edge is usually the figure's shoulders, not backdrop.
    if (y >= band && x >= band && x < w - band) continue;
    if (y >= h * 0.75) continue;
    const i = (y * w + x) * 4;
    rs.push(px[i]); gs.push(px[i + 1]); bs.push(px[i + 2]);
  }
  // Compared in a square-root space, which spreads the dark tones the way eyes do: near-black
  // hair on a near-black backdrop is a small difference in bytes but a plain one to see.
  const g = (x: number) => Math.sqrt(x / 255);
  const br = g(median(rs)), bg = g(median(gs)), bb = g(median(bs));
  const dist = (i: number) => Math.hypot(g(px[i * 4]) - br, g(px[i * 4 + 1]) - bg, g(px[i * 4 + 2]) - bb) / Math.SQRT2 / 1.2247;
  for (let i = 0; i < n; i++) fg[i] = smooth(0.035, 0.11, dist(i));
  // A busy backdrop (a manga panel's hatching, a crowd, scenery) has no one colour, and the mask
  // can't tell it from the figure. It shows as dense edges along the border, where a plain
  // backdrop, or hair reaching the frame, is mostly smooth: then a soft bust silhouette takes
  // over in proportion. A plain backdrop's mask is left alone, hair to the frame's edges and all.
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
  const edge = sobel(lum, w, h);
  const wide = Math.max(1, Math.round(w * 0.12));
  let es = 0, ec = 0;
  for (let y = 1; y < h * 0.75; y++) for (let x = 1; x < w - 1; x++) {
    if (y >= wide && x >= wide && x < w - wide) continue;
    es += edge[y * w + x]; ec++;
  }
  const busy = smooth(0.12, 0.17, ec ? es / ec : 0);
  if (busy > 0) {
    const aspect = w / h;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      keep[i] = 1 - busy + busy * bust((x + 0.5) / w, (y + 0.5) / h, aspect);
      fg[i] *= keep[i];
    }
  }
  return { fg: blur(fg, w, h, 1), keep, busy };
}

// A head-and-shoulders silhouette, 0..1, for a portrait u,v (v from the top) of aspect w/h: an
// oval head on the upper centre and shoulders widening to the bottom edge.
export function bust(u: number, v: number, aspect: number): number {
  const hx = ((u - 0.5) * aspect) / 0.27, hy = (v - 0.36) / 0.3;
  const head = 1 - smooth(0.8, 1.15, Math.hypot(hx, hy));
  const half = 0.18 + 0.34 * smooth(0.5, 0.85, v); // the shoulders' half-width, in u
  const body = smooth(0.48, 0.62, v) * (1 - smooth(half - 0.06, half + 0.04, Math.abs(u - 0.5)));
  return Math.max(head, body);
}

// Percentile contrast stretch (2nd–98th), in place: dark portraits use the whole range.
function stretchInPlace(l: Float32Array) {
  const s = Float32Array.from(l).sort();
  const a = s[Math.floor(0.02 * (s.length - 1))], b = s[Math.ceil(0.98 * (s.length - 1))];
  const span = b - a;
  for (let i = 0; i < l.length; i++) l[i] = span > 1e-3 ? clamp01((l[i] - a) / span) : clamp01(l[i]);
}

export type HoloFields = { lum: Float32Array; fg: Float32Array; rim: Float32Array; depth: Float32Array };

// The per-pixel fields: luminance (stretched), foreground, rim and depth (in units of the height).
export function holoFields(px: ArrayLike<number>, w: number, h: number): HoloFields {
  const n = w * h;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
  stretchInPlace(lum);
  const { fg, keep } = figure(px, w, h);
  // The rim: the figure's outline (the mask's edge) and the picture's own edges, which a
  // contrast stretch makes visible even in dark regions (dark hair against a dark backdrop).
  const edgeFg = sobel(fg, w, h), edgeL = sobel(lum, w, h);
  const rim = new Float32Array(n);
  for (let i = 0; i < n; i++) rim[i] = clamp01(Math.max(edgeFg[i] * 1.6, smooth(0.04, 0.3, edgeL[i]) * 0.8) * keep[i]);
  const base = blur(lum, w, h, Math.max(2, Math.round(w / 10)));
  const fgSoft = blur(fg, w, h, Math.max(2, Math.round(w / 16)));
  const depth = new Float32Array(n);
  const aspect = w / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const u = (x + 0.5) / w, v = (y + 0.5) / h; // v from the top
    // The face bulge: a soft dome on the top third's centre.
    const fx = (u - 0.5) * aspect, fy = v - 0.32;
    const bulge = Math.exp(-(fx * fx) / (2 * 0.16 * 0.16) - (fy * fy) / (2 * 0.17 * 0.17));
    // The torso: a cylinder across the lower half.
    const body = Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)) * smooth(0.35, 0.7, v);
    let z = 0.07 * lum[i] + 0.06 * base[i] + 0.12 * bulge + 0.05 * body + 0.06 * fgSoft[i];
    z -= 0.035 * rim[i] * (1 - bulge); // edges curve away (not the face's own lines)
    z -= (1 - fgSoft[i]) * 0.09; // the backdrop falls back behind the figure
    depth[i] = z;
  }
  return { lum, fg, rim, depth };
}

// How much a pixel deserves a point: the figure over the backdrop, light over dark, and every
// edge. A dark figure still gets points (its foreground weight and its rim).
export function importance(lum: number, fg: number, rim: number): number {
  return (0.08 + 0.92 * fg) * (0.3 + 0.7 * lum) + 0.85 * rim * (0.3 + 0.7 * fg) + 0.1 * fg;
}

// The portrait (RGBA, w×h, top row first) as a point cloud of at most `budget` points.
export function sampleHologram(px: ArrayLike<number>, w: number, h: number, budget: number, seed = 1): HoloCloud {
  const n = w * h;
  const { lum, fg, rim, depth } = holoFields(px, w, h);
  const imp = new Float32Array(n);
  for (let i = 0; i < n; i++) imp[i] = importance(lum[i], fg[i], rim[i]);
  // Pick each pixel with probability min(1, k·importance), k found so the expected count is the
  // budget (or every pixel, if the grid is smaller than it).
  const expected = (k: number) => { let s = 0; for (let i = 0; i < n; i++) s += Math.min(1, k * imp[i]); return s; };
  let lo = 0, hi = 1;
  while (expected(hi) < Math.min(budget, n) * 0.999 && hi < 1e6) hi *= 2;
  for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; if (expected(mid) < budget) lo = mid; else hi = mid; }
  const k = lo;
  const rnd = rng(seed * 7919 + w * 31 + h);
  const chosen: number[] = [];
  for (let i = 0; i < n && chosen.length < budget; i++) if (rnd() < Math.min(1, k * imp[i])) chosen.push(i);
  const count = chosen.length;
  const pos = new Float32Array(count * 3), color = new Float32Array(count * 3), attr = new Float32Array(count * 4);
  const aspect = w / h;
  chosen.forEach((i, j) => {
    const x = i % w, y = Math.floor(i / w);
    const u = (x + rnd()) / w, v = (y + rnd()) / h;
    pos[j * 3] = (u - 0.5) * aspect;
    pos[j * 3 + 1] = 1 - v;
    pos[j * 3 + 2] = depth[i] + (rnd() - 0.5) * 0.006;
    color[j * 3] = px[i * 4] / 255; color[j * 3 + 1] = px[i * 4 + 1] / 255; color[j * 3 + 2] = px[i * 4 + 2] / 255;
    attr[j * 4] = clamp01(1 - v + (rnd() - 0.5) * 0.03);
    attr[j * 4 + 1] = rim[i];
    attr[j * 4 + 2] = lum[i];
    attr[j * 4 + 3] = rnd();
  });
  return { count, pos, color, attr };
}

// The part of a portrait (iw×ih) a hologram samples: cover-fit into `aspect` (2:3), top-aligned,
// as the portrait atlas does, so faces stay in. [sx, sy, sw, sh] in the image's pixels.
export function portraitCrop(iw: number, ih: number, aspect = 2 / 3): [number, number, number, number] {
  let sw = iw, sh = ih, sx = 0;
  if (iw / ih > aspect) { sw = ih * aspect; sx = (iw - sw) / 2; } else sh = iw / aspect;
  return [sx, 0, sw, sh];
}

/* ---------- the projector's rays ---------- */

// Which points the base's rays reach this time: `n` indices into the cloud, re-picked a few times
// a second (by `tick`), favouring the figure's outline and bright points so they land on it.
export function rayTargets(cloud: HoloCloud, n: number, tick: number): number[] {
  if (!cloud.count) return [];
  const rnd = rng(tick * 131 + cloud.count);
  const out: number[] = [];
  for (let tries = 0; out.length < n && tries < n * 20; tries++) {
    const j = Math.floor(rnd() * cloud.count);
    const rim = cloud.attr[j * 4 + 1], lum = cloud.attr[j * 4 + 2];
    if (rnd() < 0.25 + rim * 0.5 + lum * 0.25) out.push(j);
  }
  return out;
}
