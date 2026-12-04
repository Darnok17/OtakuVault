"use client";

import { useEffect, useMemo, useState } from "react";
import { AdditiveBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from "three";
import { glyphColor, type Mat3 } from "@/lib/construct-color";
import { MONOLITH } from "@/lib/construct-layout";
import { rampIndex, sampleMosaic, synopsisGlyphs, type Mosaic } from "@/lib/construct-mosaic";
import type { GlyphAtlas } from "./glyphs";
import { GLSL_COMMON, coverPixels, type Shared } from "./shared";

// The memory monolith: the title's cover as a tall glyph mosaic at the atrium's centre
// (matrix.md "Cover-mosaic monolith"). One instanced quad per cell; each cell's glyph density and
// brightness come from the cover's luminance, and its colour is the cover's own under the green
// memory tint (lib/construct-color.ts, Matrix 1d: a red cover reads red, not green); bright cells
// stand forward. On assembly the cells fly from the rain to the grid, each after a
// delay by noise. A novel's mosaic is written in its own synopsis: one character per cell, in
// reading order.

export type MonolithUniforms = {
  uAssemble: { value: number }; // 0 in the rain .. 1 settled
  uGlitch: { value: Vector3 }; // band centre (0..1 up the monolith), half height, x offset
  uHot: { value: number };
  uDim: { value: number }; // 1 full, lower while a room is open
};

export const makeMonolith = (): MonolithUniforms => ({
  uAssemble: { value: 0 }, uGlitch: { value: new Vector3(0, 0, 0) }, uHot: { value: 0 }, uDim: { value: 1 },
});

const vertex = /* glsl */ `
${GLSL_COMMON}
uniform float uAssemble;
uniform vec3 uGlitch;
uniform vec3 uOrigin;
uniform float uCellW;
attribute vec3 aGrid; // the cell's place on the monolith (local), z is its extrusion
attribute vec3 aStart; // where it peels off the rain (world)
attribute vec4 aData; // glyph, luminance, delay, seed
attribute vec3 aColor;
varying vec2 vUv;
varying float vGlyph;
varying float vLum;
varying float vSettled;
varying vec3 vColor;
varying float vFog;
void main() {
  vUv = uv;
  float t = clamp((uAssemble - aData.z * 0.55) / 0.45, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - t, 3.0);
  vec3 grid = aGrid;
  float v = (aGrid.y + ${(MONOLITH.height / 2).toFixed(2)}) / ${MONOLITH.height.toFixed(2)};
  grid.x += uGlitch.z * step(abs(v - uGlitch.x), uGlitch.y);
  vec3 p = mix(aStart, uOrigin + grid, e);
  vSettled = smoothstep(0.85, 1.0, t);
  vGlyph = vSettled > 0.5 ? aData.x : floor(hash11(aData.w * 13.1 + floor(uTime * 9.0)) * 56.0);
  vLum = aData.y;
  vColor = aColor;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += position.xy * uCellW * mix(1.25, 1.0, e);
  vFog = fogOf(-mv.z) * step(0.0001, uAssemble) * mix(0.35, 1.0, e);
  gl_Position = projectionMatrix * mv;
}`;

const fragment = /* glsl */ `
${GLSL_COMMON}
uniform float uHot;
uniform float uDim;
uniform vec3 uHead;
varying vec2 vUv;
varying float vGlyph;
varying float vLum;
varying float vSettled;
varying vec3 vColor;
varying float vFog;
void main() {
  float g = vGlyph < 0.0 ? 0.0 : glyphAt(vGlyph, vUv);
  float shimmer = 0.92 + 0.08 * sin(uTime * 3.0 + vLum * 40.0);
  // A faint backing fill makes the picture read at a glance; the glyphs carry the detail.
  // The tones are steep on purpose (dark stays dark): it's the contrast that makes a cover
  // recognisable from across the atrium.
  float back = pow(vLum, 1.7) * 0.6 * vSettled;
  float a = (back + g * (0.08 + vLum * 1.25)) * shimmer * vFog * uDim;
  if (a < 0.003) discard;
  vec3 col = mix(vColor, uHead, smoothstep(0.9, 1.0, vLum) * 0.3) * (1.0 + uHot * 0.5);
  gl_FragColor = linearToOutputTexel(vec4(col, a));
}`;

// The cover, sampled: the mosaic and its per-cell glyphs. Novels take their glyphs from the
// synopsis; everything else from the density ramp.
async function sample(cover: string | null, cols: number, rows: number): Promise<Mosaic | null> {
  if (!cover) return null;
  try {
    const px = await coverPixels(cover, cols * 4, rows * 4);
    return sampleMosaic(px, cols * 4, rows * 4, cols, rows);
  } catch { return null; }
}

export default function Monolith({ cover, synopsis, novel, grid, atlas, shared, mono, glyphTint, tint, onSampled }: {
  cover: string | null; synopsis: string[]; novel: boolean; grid: [number, number]; atlas: GlyphAtlas; shared: Shared; mono: MonolithUniforms;
  glyphTint: Vector3; tint: Mat3; onSampled?: () => void;
}) {
  const [cols, rows] = grid;
  const [mosaic, setMosaic] = useState<{ key: string; m: Mosaic | null } | null>(null);
  const key = `${cover}|${cols}x${rows}`;
  useEffect(() => {
    let live = true;
    sample(cover, cols, rows).then((m) => { if (live) setMosaic({ key, m }); });
    return () => { live = false; };
  }, [cover, cols, rows, key]);
  const ready = mosaic?.key === key;
  useEffect(() => { if (ready) onSampled?.(); }, [ready, onSampled]);

  const mesh = useMemo(() => {
    const n = cols * rows;
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute("position", quad.getAttribute("position"));
    g.setAttribute("uv", quad.getAttribute("uv"));
    const gridA = new Float32Array(n * 3), start = new Float32Array(n * 3), data = new Float32Array(n * 4), color = new Float32Array(n * 3);
    const cw = MONOLITH.width / cols, chh = MONOLITH.height / rows;
    const m = ready ? mosaic!.m : null;
    const text = novel ? synopsisGlyphs(synopsis, n) : [];
    let s = 98765;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      // Without a cover: a quiet field of random glyphs, so the monolith still stands.
      const l = m ? m.lum[i] : 0.15 + rnd() * 0.25;
      gridA.set([(c + 0.5) * cw - MONOLITH.width / 2, MONOLITH.height / 2 - (r + 0.5) * chh, l * 0.18], i * 3);
      const a = rnd() * Math.PI * 2, rad = 1.2 + rnd() * 5;
      start.set([Math.cos(a) * rad, 7 + rnd() * 14, Math.sin(a) * rad], i * 3);
      let glyph = rampIndex(l, atlas.ramp.length);
      glyph = glyph < 0 ? -1 : atlas.ramp[glyph];
      if (novel && text.length) {
        const cell = atlas.extra.get(text[i]);
        // The synopsis glyph wherever there's enough light to see it; dark cells stay dark.
        if (cell != null && l > 0.05) glyph = cell;
      }
      // Noise delay: low frequency, so the cover settles in drifts rather than static.
      const delay = 0.5 + 0.5 * Math.sin(c * 0.37 + r * 0.21 + Math.sin(r * 0.13) * 3) * Math.cos(c * 0.11 - r * 0.29);
      data.set([glyph, l, Math.min(1, Math.max(0, delay * 0.7 + rnd() * 0.3)), rnd()], i * 4);
      // The cover's own colour under the memory tint, at full value (the glyph's light is its
      // luminance); no cover yet: phosphor.
      color.set(m ? glyphColor([m.rgb[i * 3], m.rgb[i * 3 + 1], m.rgb[i * 3 + 2]], tint) : [glyphTint.x, glyphTint.y, glyphTint.z], i * 3);
    }
    g.setAttribute("aGrid", new InstancedBufferAttribute(gridA, 3));
    g.setAttribute("aStart", new InstancedBufferAttribute(start, 3));
    g.setAttribute("aData", new InstancedBufferAttribute(data, 4));
    g.setAttribute("aColor", new InstancedBufferAttribute(color, 3));
    g.instanceCount = n;
    const mat = new ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { ...shared, ...mono, uOrigin: { value: new Vector3(0, MONOLITH.base + MONOLITH.height / 2, 0) }, uCellW: { value: cw } },
    });
    const mesh = new Mesh(g, mat);
    mesh.frustumCulled = false;
    return mesh;
  }, [cols, rows, ready, mosaic, novel, synopsis, atlas, shared, mono, glyphTint, tint]);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as ShaderMaterial).dispose(); }, [mesh]);
  return <primitive object={mesh} />;
}
