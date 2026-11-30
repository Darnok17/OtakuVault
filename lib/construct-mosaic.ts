// The Construct's glyph mosaics (docs/theme-worlds/themes/matrix.md): a cover image becomes a grid
// of glyph cells whose brightness and density come from the image's luminance, and whose colour
// leans 15% toward the image's own hue ("memory colour"). Pure: the experience hands in pixels it
// read from a small canvas, and draws what comes back.

export type Tier = "high" | "mid" | "low";

// Grid sizes per tier, for a 2:3 cover. Low is the concept's 24×36.
export const MOSAIC: Record<Tier, [number, number]> = { high: [48, 72], mid: [40, 60], low: [24, 36] };

export type Mosaic = {
  cols: number;
  rows: number;
  lum: Float32Array; // 0..1 per cell, contrast-stretched, row 0 at the top
  rgb: Float32Array; // the cell's mean colour, 0..1, three per cell
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

// Relative luminance of sRGB bytes (a cheap gamma, good enough for picking glyphs).
export const luma = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// Averages RGBA pixels (w×h, row-major, top row first) into cols×rows cells, then stretches the
// luminance between its 2nd and 98th percentiles and lifts the mids a little: covers are often
// dark and low in contrast, and a glyph mosaic needs the whole range to read at a glance.
export function sampleMosaic(pixels: ArrayLike<number>, w: number, h: number, cols: number, rows: number): Mosaic {
  const n = cols * rows;
  const lum = new Float32Array(n), rgb = new Float32Array(n * 3);
  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor((r * h) / rows), y1 = Math.max(y0 + 1, Math.floor(((r + 1) * h) / rows));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * w) / cols), x1 = Math.max(x0 + 1, Math.floor(((c + 1) * w) / cols));
      let sr = 0, sg = 0, sb = 0, sa = 0, k = 0;
      for (let y = y0; y < y1 && y < h; y++) for (let x = x0; x < x1 && x < w; x++) {
        const i = (y * w + x) * 4;
        const a = pixels[i + 3] / 255;
        sr += pixels[i] * a; sg += pixels[i + 1] * a; sb += pixels[i + 2] * a; sa += a; k++;
      }
      const cell = r * cols + c;
      const d = Math.max(k, 1);
      rgb[cell * 3] = sr / d / 255; rgb[cell * 3 + 1] = sg / d / 255; rgb[cell * 3 + 2] = sb / d / 255;
      lum[cell] = luma(sr / d, sg / d, sb / d) * (sa / d > 0 ? 1 : 0);
    }
  }
  stretch(lum);
  sharpen(lum, cols, rows);
  return { cols, rows, lum, rgb };
}

// Local contrast, in place: each cell pushed away from its neighbourhood's mean (an unsharp mask
// over about three cells), then a gamma that sinks the darks. At a glance a mosaic reads by its
// big shapes and their edges; a pale, busy cover (Frieren's sky, a novel's crowded art) otherwise
// flattens into an even green.
export function sharpen(lum: Float32Array, cols: number, rows: number, amount = 0.9, radius = 3, gamma = 1.25) {
  const mean = new Float32Array(lum.length);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let s = 0, k = 0;
    for (let y = Math.max(0, r - radius); y <= Math.min(rows - 1, r + radius); y++)
      for (let x = Math.max(0, c - radius); x <= Math.min(cols - 1, c + radius); x++) { s += lum[y * cols + x]; k++; }
    mean[r * cols + c] = s / k;
  }
  for (let i = 0; i < lum.length; i++) lum[i] = Math.pow(clamp01(lum[i] + amount * (lum[i] - mean[i])), gamma);
  return lum;
}

// Percentile contrast stretch with a gentle gamma, in place.
export function stretch(lum: Float32Array, lo = 0.02, hi = 0.98, gamma = 0.85) {
  if (!lum.length) return lum;
  const sorted = Float32Array.from(lum).sort();
  const a = sorted[Math.floor(lo * (sorted.length - 1))], b = sorted[Math.ceil(hi * (sorted.length - 1))];
  const span = b - a;
  for (let i = 0; i < lum.length; i++) lum[i] = span > 1e-3 ? Math.pow(clamp01((lum[i] - a) / span), gamma) : clamp01(lum[i]);
  return lum;
}

// A glyph for a luminance from a ramp sorted by ink, lightest first: dark cells get sparse glyphs
// (or none: index -1 below `floor`), bright cells dense ones.
export function rampIndex(l: number, rampLength: number, floor = 0.06): number {
  if (rampLength <= 0 || l < floor) return -1;
  return Math.min(rampLength - 1, Math.floor(((l - floor) / (1 - floor)) * rampLength));
}

// The novel's mosaic: the synopsis's own characters in reading order, one per cell, spaces
// skipped and the text repeated if it runs out ("the cover is written in its own words").
export function synopsisGlyphs(paragraphs: string[], count: number): string[] {
  const chars = [...paragraphs.join(" ")].filter((ch) => !/\s/.test(ch));
  if (!chars.length) return [];
  return Array.from({ length: count }, (_, i) => chars[i % chars.length]);
}

// The distinct characters of a glyph list, in first-seen order and capped, for building an atlas.
// Cells whose character didn't make the cut fall back to the density ramp.
export function distinctGlyphs(glyphs: string[], cap = 192): string[] {
  const seen: string[] = [];
  const set = new Set<string>();
  for (const g of glyphs) {
    if (set.has(g)) continue;
    if (seen.length >= cap) break;
    set.add(g); seen.push(g);
  }
  return seen;
}

/* ---------- glyph sets ---------- */

// The rain's alphabet (half-width katakana, digits, a little Latin), and one stream glyph set per
// cast language in the Relay: katakana for Japanese, Latin for English, Hangul, Cyrillic…
export const GLYPH_SETS = {
  katakana: "ｦｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ",
  digits: "0123456789",
  latin: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  hangul: "가나다라마바사아자차카타파하거너더러머버서어저처고노도로모보소오조초",
  cyrillic: "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЭЮЯ",
  greek: "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ",
  hanzi: "的一是不了人我在有他这中大来上国个到说们为子和你地出道也时年",
  arabic: "ابتثجحخدذرزسشصضطظعغفقكلمنهوي",
  thai: "กขคฆงจฉชซญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ",
} as const;
export type GlyphSet = keyof typeof GLYPH_SETS;

const LANGUAGE_SET: Record<string, GlyphSet> = {
  japanese: "katakana", english: "latin", korean: "hangul", russian: "cyrillic", ukrainian: "cyrillic",
  greek: "greek", chinese: "hanzi", mandarin: "hanzi", cantonese: "hanzi", taiwanese: "hanzi", arabic: "arabic", thai: "thai",
};

// The glyph set a cast language's streams carry. Other Latin-script languages (French, Spanish,
// Portuguese, German, Italian…) get Latin.
export function glyphSetFor(language: string | null | undefined): GlyphSet {
  return LANGUAGE_SET[(language ?? "").trim().toLowerCase()] ?? "latin";
}

// The rain's own alphabet: katakana and digits, with Latin capitals mixed in.
export const RAIN_ALPHABET = GLYPH_SETS.katakana + GLYPH_SETS.digits + "ZXQ:=+*<>";
