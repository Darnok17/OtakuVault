"use client";

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, type Vector3 } from "three";
import type { ImageItem } from "./model";
import { GLSL_COMMON, type ImageAtlas, type Shared } from "./shared";

// Every image thing in the Construct, one instanced draw: dormant holograms (a faint low-res
// glyph silhouette on the pedestal; once opened, the point hologram (hologram.tsx) takes over and
// this fades out under it; on the low tier this lights into the scanline-shaded portrait
// billboard that stands in for the points), the Relay's dithered portrait panels, and the
// cover-mosaic monoliths (franchise, similar, staff works) whose glyph grid is computed in the
// fragment shader from the cover in the shared image atlas.
//
// Matrix 1d: every picture shows its real colours under the green memory tint (uTint, see
// lib/construct-color.ts), so hair, eyes and covers can be told apart; and each thing can lift,
// turn toward you (hover, keyboard aim) and be turned by hand (iTurn: yaw, lift, nearness).

const MODE = { holo: 0, panel: 1, mosaic: 2 } as const;

const vertex = /* glsl */ `
${GLSL_COMMON}
attribute vec3 iPos;
attribute vec2 iSize;
attribute vec4 iRect;
attribute vec4 iState; // lit, hot, fill, wire (a hologram: how far its points have replaced it)
attribute vec2 iMode; // mode, facing (0 camera, 1 front)
attribute vec3 iTurn; // yaw (radians round y), lift (world units), nearness 0..1
varying vec2 vUv;
varying vec4 vRect;
varying vec4 vState;
varying float vMode;
varying float vFog;
varying vec2 vSize;
void main() {
  vUv = uv;
  vRect = iRect;
  vState = iState;
  vMode = iMode.x;
  vSize = iSize;
  vec3 toCam = cameraPosition - iPos;
  vec3 face = iMode.y > 0.5 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-5, 0.0, 0.0));
  float c = cos(iTurn.x), s = sin(iTurn.x);
  vec3 right = vec3(face.x * c + face.z * s, 0.0, -face.x * s + face.z * c);
  float pop = 1.0 + iState.y * 0.06 + iTurn.z * 0.03;
  vec3 p = iPos + vec3(0.0, iTurn.y, 0.0) + right * (uv.x - 0.5) * iSize.x * pop + vec3(0.0, 1.0, 0.0) * (uv.y - 0.5) * iSize.y * pop;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vFog = fogOf(-mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const fragment = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D uImages;
uniform vec3 uGlyph;
uniform vec3 uHead;
varying vec2 vUv;
varying vec4 vRect;
varying vec4 vState;
varying float vMode;
varying float vFog;
varying vec2 vSize;

vec3 img(vec2 uv) { return texture2D(uImages, vRect.xy + uv * vRect.zw).rgb; }
// A picture's colour under the memory tint, at full value: the hue, whatever the brightness.
vec3 mc(vec3 c) { vec3 t = memoryTint(c); float v = max(max(t.r, t.g), t.b); return t / max(v, 0.18); }
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float bayer4(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  float i = q.x + q.y * 4.0;
  // 4×4 ordered dither thresholds, row-major.
  float t[16];
  t[0]=0.0;t[1]=8.0;t[2]=2.0;t[3]=10.0;t[4]=12.0;t[5]=4.0;t[6]=14.0;t[7]=6.0;
  t[8]=3.0;t[9]=11.0;t[10]=1.0;t[11]=9.0;t[12]=15.0;t[13]=7.0;t[14]=13.0;t[15]=5.0;
  for (int k = 0; k < 16; k++) if (float(k) == i) return (t[k] + 0.5) / 16.0;
  return 0.5;
}
// A soft human silhouette, for a portrait still loading (or missing).
float silhouette(vec2 uv) {
  float head = 1.0 - smoothstep(0.17, 0.2, length((uv - vec2(0.5, 0.72)) * vec2(1.0, 0.8)));
  float body = 1.0 - smoothstep(0.3, 0.34, length((uv - vec2(0.5, 0.12)) * vec2(0.8, 1.2)));
  return max(head, body * step(uv.y, 0.42));
}

void main() {
  float lit = vState.x, hot = vState.y, fill = vState.z, wire = vState.w;
  bool has = vRect.z > 0.0;
  vec3 col = vec3(0.0);
  float a = 0.0;
  if (vMode < 0.5) {
    // Hologram placeholder. Dormant: a low-res glyph figure in the portrait's own (tinted) colours;
    // lit (the low tier's billboard): the portrait under the tint, banded by scanlines scrolling up.
    vec2 grid = vec2(18.0, 27.0);
    vec2 cell = floor(vUv * grid);
    vec2 cuv = fract(vUv * grid);
    vec3 cc = has ? img((cell + 0.5) / grid) : vec3(silhouette((cell + 0.5) / grid) * 0.6);
    float cl = lum(cc);
    float g = glyphAt(rampGlyph(cl), cuv) * step(0.12, cl);
    vec3 p = has ? img(vUv) : vec3(silhouette(vUv) * 0.5);
    float pl = lum(p);
    float scan = 0.65 + 0.35 * sin((vUv.y * vSize.y * 46.0) - uTime * 3.0);
    vec3 holo = (memoryTint(p) * 1.3 + uGlyph * 0.06) * scan;
    float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x) * smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.95, vUv.y);
    // The glyphs alone vanish at a distance (they're a few pixels each), so a fill of the figure
    // keeps a dormant hologram legible as someone standing there, in their own colours.
    float fillD = cl * 0.36;
    vec3 dormant = mix(uGlyph, has ? mc(cc) : uGlyph, 0.8) * (g * (0.5 + cl) + fillD);
    float m = smoothstep(0.3, 0.9, lit);
    col = mix(dormant * (0.6 + 0.4 * lit), holo, m) * (1.0 + hot * 0.6);
    a = edge * mix(max(g * 0.9, fillD), 0.35 + pl * 0.75, m) * (1.0 - wire);
  } else if (vMode < 1.5) {
    // A dithered bitmap panel: the portrait at a coarse pixel grid, on/off in phosphor. What
    // lights a pixel is how far it stands from the photo's backdrop (sampled at the top corners),
    // not raw brightness: voice actors' studio portraits are often on white, which would dither
    // to a solid slab of light; this way the face and hair carry the picture on any backdrop.
    vec2 px = vUv * vec2(40.0, 60.0);
    vec3 p = has ? img((floor(px) + 0.5) / vec2(40.0, 60.0)) : vec3(0.15);
    float bg = has ? (lum(img(vec2(0.06, 0.95))) + lum(img(vec2(0.94, 0.95))) + lum(img(vec2(0.5, 0.98)))) / 3.0 : 0.0;
    float l = lum(p);
    float v = mix(l, abs(l - bg) * 1.6, smoothstep(0.35, 0.75, bg));
    float on = step(bayer4(px), v * 1.05);
    float border = 1.0 - step(0.03, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)) * 1.0);
    // Kept below the bloom threshold even aimed and in focus: seen close up, a panel above it
    // blooms into a slab of light and its neighbours crowd in.
    col = mix(uGlyph, has ? mc(p) : uGlyph, 0.8) * on * (0.16 + 0.2 * lit) + uGlyph * border * (0.35 + 0.2 * lit) + uHead * hot * border * 0.35;
    a = max(on * 0.6, border * 0.8);
  } else {
    // A cover-mosaic monolith: glyphs by luminance on a grid, in the cover's own colours under the tint.
    float cols = max(8.0, floor(vSize.x * 14.0));
    vec2 grid = vec2(cols, floor(cols * 1.5));
    vec2 cell = floor(vUv * grid);
    vec2 cuv = fract(vUv * grid);
    vec3 cc = has ? img((cell + 0.5) / grid) : vec3(hash21(cell) * 0.35);
    // Local contrast (as the main monolith's sampler does): each cell against its neighbourhood,
    // so a small mosaic still reads by its big shapes.
    float around = has ? (lum(img((cell + vec2(3.5, 0.5)) / grid)) + lum(img((cell + vec2(-2.5, 0.5)) / grid))
      + lum(img((cell + vec2(0.5, 3.5)) / grid)) + lum(img((cell + vec2(0.5, -2.5)) / grid))) * 0.25 : lum(cc);
    float cl = clamp((lum(cc) - 0.05) * 1.25, 0.0, 1.0);
    cl = pow(clamp(cl + 0.8 * (lum(cc) - around), 0.0, 1.0), 1.2);
    float idx = has ? rampGlyph(cl) : floor(hash21(cell + floor(uTime * 2.0)) * 46.0);
    float g = glyphAt(idx, cuv);
    vec3 tint = has ? mix(uGlyph, mc(cc), 0.85) : uGlyph;
    float filled = step(cell.y + 0.5, fill * grid.y);
    float border = 1.0 - step(0.025, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
    float bright = lit * (0.55 + 0.6 * filled * step(0.001, fill));
    if (wire > 0.5) {
      col = uGlyph * (border * 0.8 + g * cl * 0.25);
      a = max(border * 0.8, g * cl * 0.25);
    } else {
      col = tint * (cl * 0.22 + g * (0.25 + cl * 1.1)) * bright + uGlyph * border * 0.5;
      a = max(cl * 0.22 + g * (0.3 + cl), border * 0.5) * (0.5 + 0.5 * lit);
    }
    col += uHead * hot * border * 1.2;
    col *= 1.0 + hot * 0.35;
  }
  a *= vFog;
  gl_FragColor = vec4(col * vFog, a);
  gl_FragColor = linearToOutputTexel(gl_FragColor);
}`;

// hide: a hologram's placeholder fading out under its points (0 shown .. 1 gone). yaw, lift,
// near: its turn (radians), lift (world units) and nearness to the camera (0..1).
export type ImageLook = { lit: number; hot: number; fill: number; wire: boolean; hide?: number; yaw?: number; lift?: number; near?: number };

export default function Images({ items, atlas, shared, look }: {
  items: ImageItem[]; atlas: ImageAtlas; shared: Shared;
  look: (item: ImageItem, dt: number, camera: Vector3) => ImageLook;
}) {
  const mesh = useMemo(() => {
    const n = Math.max(items.length, 1);
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute("position", quad.getAttribute("position"));
    g.setAttribute("uv", quad.getAttribute("uv"));
    g.setAttribute("iPos", new InstancedBufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("iSize", new InstancedBufferAttribute(new Float32Array(n * 2), 2));
    g.setAttribute("iRect", new InstancedBufferAttribute(new Float32Array(n * 4), 4));
    g.setAttribute("iState", new InstancedBufferAttribute(new Float32Array(n * 4), 4));
    g.setAttribute("iMode", new InstancedBufferAttribute(new Float32Array(n * 2), 2));
    g.setAttribute("iTurn", new InstancedBufferAttribute(new Float32Array(n * 3), 3));
    g.instanceCount = items.length;
    const m = new ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { ...shared, uImages: { value: atlas.texture } },
    });
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    return mesh;
  }, [items, atlas, shared]);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as ShaderMaterial).dispose(); }, [mesh]);

  // Static per item: where, how big, which image, which mode.
  useEffect(() => {
    const g = mesh.geometry;
    const pos = g.getAttribute("iPos") as InstancedBufferAttribute, size = g.getAttribute("iSize") as InstancedBufferAttribute;
    const mode = g.getAttribute("iMode") as InstancedBufferAttribute;
    items.forEach((it, i) => {
      pos.setXYZ(i, ...it.pos);
      size.setXY(i, ...it.size);
      mode.setXY(i, MODE[it.mode], it.facing === "front" ? 1 : 0);
    });
    pos.needsUpdate = size.needsUpdate = mode.needsUpdate = true;
  }, [mesh, items]);

  // Per frame: the looks (hover, selection, marks) and which images have arrived.
  useFrame((frame, delta) => {
    const g = mesh.geometry;
    const rect = g.getAttribute("iRect") as InstancedBufferAttribute, state = g.getAttribute("iState") as InstancedBufferAttribute;
    const turn = g.getAttribute("iTurn") as InstancedBufferAttribute;
    const dt = Math.min(delta, 0.1);
    items.forEach((it, i) => {
      const r = atlas.ready(it.url) ? atlas.rect(atlas.slot(it.url)) : [0, 0, -1, -1];
      rect.setXYZW(i, r[0], r[1], r[2], r[3]);
      const l = look(it, dt, frame.camera.position);
      state.setXYZW(i, l.lit, l.hot, l.fill, it.mode === "holo" ? l.hide ?? 0 : l.wire ? 1 : 0);
      turn.setXYZ(i, l.yaw ?? 0, l.lift ?? 0, l.near ?? 0);
    });
    rect.needsUpdate = state.needsUpdate = turn.needsUpdate = true;
    atlas.flush(performance.now());
  });

  return <primitive object={mesh} />;
}
