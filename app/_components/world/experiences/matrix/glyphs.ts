"use client";

import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter } from "three";
import { GLYPH_SETS, type GlyphSet } from "@/lib/construct-mosaic";

// The Construct's one glyph atlas: every glyph the world draws in GL (the rain, the mosaics, the
// stream packets), white on transparent in a grid, drawn once at load from the theme's own fonts.
// The concept called for a build-time MSDF atlas (scripts/world-msdf.ts); a runtime canvas atlas
// does the same job with no committed asset, and it can also hold a novel's own synopsis glyphs,
// which no prebuilt atlas could. Glyphs are only ever decoration with a DOM equivalent.
//
// Layout: the glyph sets in a fixed order (each a contiguous range, for the Relay's streams), then
// the extra glyphs (a novel's synopsis). `ramp` lists the base glyphs sorted by ink coverage,
// lightest first, for the cover mosaics' density.

export const SET_ORDER: GlyphSet[] = ["katakana", "digits", "latin", "hangul", "cyrillic", "greek", "hanzi", "arabic", "thai"];
const CELL = 48;
export const RAMP_SIZE = 32;

export type GlyphAtlas = {
  texture: CanvasTexture;
  grid: number; // cells per row (and column)
  ranges: Record<GlyphSet, [number, number]>; // [first, count]
  extra: Map<string, number>; // an extra glyph → its cell
  ramp: Float32Array; // RAMP_SIZE cells, lightest ink first
  count: number;
};

function cssVar(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export async function buildGlyphAtlas(extra: string[] = []): Promise<GlyphAtlas> {
  const mono = cssVar("--font-mono", "monospace");
  const jp = cssVar("--font-jp", "sans-serif");
  const font = `${Math.round(CELL * 0.78)}px ${jp}, ${mono}`;
  const latinFont = `${Math.round(CELL * 0.8)}px ${mono}, ${jp}`;
  const glyphs: string[] = [];
  const ranges = {} as Record<GlyphSet, [number, number]>;
  for (const set of SET_ORDER) {
    const chars = [...GLYPH_SETS[set]];
    ranges[set] = [glyphs.length, chars.length];
    glyphs.push(...chars);
  }
  const base = glyphs.length;
  const extraMap = new Map<string, number>();
  for (const ch of extra) if (!extraMap.has(ch) && glyphs.length < 20 * 20) { extraMap.set(ch, glyphs.length); glyphs.push(ch); }

  // Wait for the theme's fonts, but never hang the world on them. Noto Sans JP is served in many
  // unicode-range chunks, so ask for every glyph's chunk, not a sample's.
  try {
    await Promise.race([
      Promise.all([document.fonts.load(font, glyphs.join("")), document.fonts.load(latinFont, "AZ09<>")]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch { /* the fallback faces draw fine */ }

  const grid = Math.ceil(Math.sqrt(glyphs.length));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = grid * CELL;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const ink: number[] = [];
  const draw = (ch: string, i: number) => {
    const c = i % grid, r = Math.floor(i / grid);
    ctx.clearRect(c * CELL, r * CELL, CELL, CELL);
    ctx.font = /[A-Za-z0-9:=+*<>]/.test(ch) ? latinFont : font;
    ctx.fillText(ch, c * CELL + CELL / 2, r * CELL + CELL / 2 + 1, CELL - 4);
    return ctx.getImageData(c * CELL, r * CELL, CELL, CELL).data;
  };
  // What a glyph no face has looks like here (the .notdef box, or nothing): drawn once in the
  // last cell, which is always free or overwritten below.
  const missing = draw("\u{10FFFD}", grid * grid - 1);
  const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { for (let k = 3; k < a.length; k += 4) if (a[k] !== b[k]) return false; return true; };
  let subs = 0;
  glyphs.forEach((ch, i) => {
    let px = draw(ch, i);
    let sum = 0;
    for (let k = 3; k < px.length; k += 4) sum += px[k];
    // A script this device has no face for draws a stand-in (Latin) rather than tofu: the glyphs
    // are decoration, and the language they stand for is in the DOM.
    if (sum === 0 || same(px, missing)) {
      px = draw(GLYPH_SETS.latin[subs++ % GLYPH_SETS.latin.length], i);
      sum = 0;
      for (let k = 3; k < px.length; k += 4) sum += px[k];
    }
    if (i < base) ink[i] = sum;
  });
  if (glyphs.length < grid * grid) ctx.clearRect(((grid * grid - 1) % grid) * CELL, (grid - 1) * CELL, CELL, CELL);

  // The density ramp: the katakana, digits and Latin, lightest ink first, sampled evenly.
  const pool = [...Array(ranges.latin[0] + ranges.latin[1]).keys()].filter((i) => ink[i] > 0).sort((a, b) => ink[a] - ink[b]);
  const ramp = new Float32Array(RAMP_SIZE);
  for (let k = 0; k < RAMP_SIZE; k++) ramp[k] = pool[Math.min(pool.length - 1, Math.floor((k / (RAMP_SIZE - 1)) * (pool.length - 1)))] ?? 0;

  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  return { texture, grid, ranges, extra: extraMap, ramp, count: glyphs.length };
}
