"use client";

import { CanvasTexture, Color, LinearMipmapLinearFilter, Matrix3, SRGBColorSpace } from "three";
import { TINT_GLSL, tintMatrix, type Mat3 } from "@/lib/construct-color";
import { loadImage } from "../../engine/assets";
import type { SceneTheme } from "../../gl/scene-theme";

// Bits every part of the Construct shares: its palette, the uniforms all its shaders read (time,
// fog, glyph atlas), GLSL helpers, and the image atlas for covers and portraits.

export type Palette = {
  bg: Color; // the void
  glyph: Color; // phosphor green, the rain's body
  head: Color; // a falling column's bright head, near white
  dim: Color;
  frame: Color; // wireframes and doorways
  hot: Color; // targeted
  accent: Color; // the interface green (acc-3)
};

export function palette(theme: SceneTheme): Palette {
  return {
    bg: new Color(0x000000),
    glyph: theme.tones["acc-1"].clone(),
    head: theme.fg.clone().lerp(new Color(1, 1, 1), 0.5),
    dim: theme.faint.clone(),
    frame: theme.tones["acc-3"].clone(),
    hot: theme.fg.clone(),
    accent: theme.tones["acc-3"].clone(),
  };
}

// The uniforms every Construct shader shares, by reference: one write per frame reaches them all.
export type Shared = {
  uTime: { value: number }; // seconds; holds still under a frozen clock
  uBreath: { value: number }; // 0..1 slow opacity breathing (reduced motion's only ambient motion)
  uFog: { value: number }; // exponential fog density
  uGlyphs: { value: CanvasTexture | null };
  uGrid: { value: number };
  uRamp: { value: Float32Array };
  uGlyph: { value: Color };
  uHead: { value: Color };
  // The memory-colour tint (lib/construct-color.ts): pictures keep their real colours under the
  // phosphor green. The rain, the grid and the chrome don't use it.
  uTint: { value: Matrix3 };
};

// The tint as a row-major 3×3 (for the CPU and the DOM filter) and as a shader uniform.
export const tintOf = (p: Palette): Mat3 => tintMatrix([p.glyph.r, p.glyph.g, p.glyph.b]);
const toMatrix3 = (m: Mat3) => new Matrix3().set(...m);

export function makeShared(p: Palette): Shared {
  return {
    uTime: { value: 0 }, uBreath: { value: 0 }, uFog: { value: 0.045 },
    uGlyphs: { value: null }, uGrid: { value: 1 }, uRamp: { value: new Float32Array(32) },
    uGlyph: { value: p.glyph }, uHead: { value: p.head }, uTint: { value: toMatrix3(tintOf(p)) },
  };
}

// GLSL: fog, hashing and glyph lookup. Colours are linear and go through linearToOutputTexel at
// the end, so they match whether or not the post-processing composer is in between.
// Writes a uniform (or any {value} box) from a frame loop, an effect or a timeline. These are GPU
// state made once and mutated on purpose; React never renders from them.
export function put<T>(u: { value: T }, v: T) { u.value = v; }

export const GLSL_COMMON = /* glsl */ `
uniform float uTime;
uniform float uBreath;
uniform float uFog;
uniform sampler2D uGlyphs;
uniform float uGrid;
uniform float uRamp[32];
float hash11(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float hash21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float fogOf(float depth) { float f = uFog * depth; return exp(-f * f); }
// A glyph cell's alpha at uv (0..1, v up) in the atlas grid.
float glyphAt(float idx, vec2 uv) {
  float c = mod(idx, uGrid);
  float r = floor(idx / uGrid);
  vec2 cell = vec2((c + uv.x) / uGrid, 1.0 - (r + 1.0 - uv.y) / uGrid);
  return texture2D(uGlyphs, cell).a;
}
float rampGlyph(float l) { int k = int(clamp(l, 0.0, 0.999) * 32.0); return uRamp[k]; }
${TINT_GLSL}
`;

/* ---------- covers and portraits: one atlas ---------- */

// Every image the Construct shows (covers on the monoliths, portraits on the holograms and
// transmitters) in one canvas texture, so they all draw in one instanced call. Cells are 2:3,
// filled like object-fit: cover and top-aligned (faces and titles stay in). Images load only when
// asked (a room the viewer goes to), and the texture uploads at most every 200 ms while they stream.
export class ImageAtlas {
  readonly texture: CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  readonly cols: number;
  readonly cw: number;
  readonly ch: number;
  private readonly slots = new Map<string, number>();
  private readonly state = new Map<string, "loading" | "ready" | "error">();
  private dirtyAt = -1;
  private readonly listeners = new Set<() => void>();

  constructor(urls: string[], phone: boolean) {
    const unique = [...new Set(urls)];
    unique.forEach((u, i) => this.slots.set(u, i));
    const n = Math.max(unique.length, 1);
    this.cols = Math.ceil(Math.sqrt(n * 1.5));
    const rows = Math.ceil(n / this.cols);
    const max = phone ? 2048 : 4096;
    this.cw = Math.max(32, Math.min(phone ? 64 : 96, Math.floor(max / this.cols)));
    this.ch = Math.round(this.cw * 1.5);
    const canvas = document.createElement("canvas");
    canvas.width = this.cols * this.cw;
    canvas.height = Math.max(1, rows) * this.ch;
    this.ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
  }

  slot(url: string | null): number { return url == null ? -1 : this.slots.get(url) ?? -1; }
  ready(url: string | null) { return url != null && this.state.get(url) === "ready"; }
  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }

  // [u0, v0, du, dv] of a slot in UV space.
  rect(slot: number): [number, number, number, number] {
    const { width: W, height: H } = this.ctx.canvas;
    const c = slot % this.cols, r = Math.floor(slot / this.cols);
    const pad = 1;
    return [(c * this.cw + pad) / W, 1 - ((r + 1) * this.ch - pad) / H, (this.cw - 2 * pad) / W, (this.ch - 2 * pad) / H];
  }

  load(urls: (string | null)[]) {
    for (const url of urls) {
      if (!url || this.state.has(url) || !this.slots.has(url)) continue;
      this.state.set(url, "loading");
      loadImage(url).then((img) => {
        const slot = this.slots.get(url)!;
        const c = slot % this.cols, r = Math.floor(slot / this.cols);
        const w = img.naturalWidth, h = img.naturalHeight;
        if (!w || !h) throw new Error("empty");
        // Cover-fit into 2:3, top-aligned.
        const want = 2 / 3;
        let sw = w, sh = h, sx = 0;
        if (w / h > want) { sw = h * want; sx = (w - sw) / 2; } else sh = w / want;
        this.ctx.drawImage(img, sx, 0, sw, sh, c * this.cw, r * this.ch, this.cw, this.ch);
        this.state.set(url, "ready");
        if (this.dirtyAt < 0) this.dirtyAt = performance.now();
        for (const cb of this.listeners) cb();
      }).catch(() => this.state.set(url, "error"));
    }
  }

  flush(now: number) {
    if (this.dirtyAt < 0 || now - this.dirtyAt < 200) return;
    this.dirtyAt = -1;
    this.texture.needsUpdate = true;
  }

  dispose() { this.texture.dispose(); this.listeners.clear(); }
}

// The main monolith reads its cover at full resolution, not from the atlas cell.
export async function coverPixels(url: string, w: number, h: number): Promise<Uint8ClampedArray> {
  const img = await loadImage(url);
  const tmp = document.createElement("canvas");
  tmp.width = w; tmp.height = h;
  const t = tmp.getContext("2d", { willReadFrequently: true })!;
  const want = w / h;
  const iw = img.naturalWidth, ih = img.naturalHeight;
  let sw = iw, sh = ih, sx = 0;
  if (iw / ih > want) { sw = ih * want; sx = (iw - sw) / 2; } else sh = iw / want;
  t.drawImage(img, sx, 0, sw, sh, 0, 0, w, h);
  return t.getImageData(0, 0, w, h).data;
}
