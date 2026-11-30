"use client";

import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { AdditiveBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import { GLSL_COMMON, type Shared } from "./shared";

// The volumetric glyph rain (matrix.md "Motion and shader techniques"): columns of glyphs in
// world space all around the camera, falling past and around it, not a backdrop. One instanced
// quad per glyph; each column has a bright head and a decaying trail, and its glyphs swap over
// time by a per-instance hash. The field wraps round the camera, so it never runs out.
// `rain` (the uniforms below) is driven by the experience: fall (integrated speed), streak and
// tunnel (the dive), alpha (the intro's fade-in).
//
// The low tier draws it as screen-space planes instead (about 3k glyphs), with no volume.

export type RainUniforms = {
  uFall: { value: number }; // integrated fall, seconds × speed
  uStreak: { value: number }; // 0..1 the dive's motion-blur streaks
  uTunnel: { value: number }; // 0..1 columns pulled into a tunnel round the camera
  uAlpha: { value: number };
};

export const makeRain = (): RainUniforms => ({ uFall: { value: 0 }, uStreak: { value: 0 }, uTunnel: { value: 0 }, uAlpha: { value: 1 } });

const PER_COLUMN = 40;
const BOX = 70; // the field's side, centred on the camera
const SPAN = 26; // how far a column falls before it wraps

const volumeVertex = /* glsl */ `
${GLSL_COMMON}
uniform float uFall;
uniform float uStreak;
uniform float uTunnel;
attribute vec4 aCol; // x, z in the box, seed, speed
attribute float aK; // place in the column: 0 is the head
varying vec2 vUv;
varying float vGlyph;
varying float vBright;
varying float vFog;
void main() {
  vUv = uv;
  vec3 cam = cameraPosition;
  vec2 xz = cam.xz + mod(aCol.xy - cam.xz + ${BOX / 2}.0, ${BOX}.0) - ${BOX / 2}.0;
  vec2 off = xz - cam.xz;
  float dist = max(length(off), 0.001);
  // The dive: columns close in round the camera, a tunnel of rain.
  float r = mix(dist, 2.2 + dist * 0.12, uTunnel);
  xz = cam.xz + off / dist * r;
  float cell = 0.3 * (1.0 + uStreak * 3.5);
  float head = cam.y + ${SPAN / 2}.0 - fract(uFall * aCol.w / ${SPAN}.0 + aCol.z) * ${SPAN}.0;
  float y = head + aK * cell;
  float k = aK / ${PER_COLUMN}.0;
  vBright = (aK < 0.5 ? 1.5 : pow(1.0 - k, 1.8)) * (0.75 + 0.25 * uBreath);
  float rate = 2.0 + aCol.w * 3.0;
  vGlyph = floor(hash11(aCol.z * 91.7 + aK * 7.31 + floor(uTime * rate * hash11(aCol.z + aK)) * 1.37) * 56.0);
  vec4 mv = viewMatrix * vec4(xz.x, y, xz.y, 1.0);
  mv.xy += (position.xy) * vec2(0.24, 0.3 * (1.0 + uStreak * 5.0));
  // Glyphs right at the lens would be big smears: they thin out over the first few units
  // (less so in the dive's tunnel, which wants them close).
  vFog = fogOf(-mv.z) * smoothstep(mix(2.5, 0.8, uTunnel), mix(7.0, 2.6, uTunnel), length(vec3(xz.x, y, xz.y) - cam));
  gl_Position = projectionMatrix * mv;
}`;

const screenVertex = /* glsl */ `
${GLSL_COMMON}
uniform float uFall;
uniform float uStreak;
uniform float uAspect;
attribute vec4 aCol; // column x (0..1), unused, seed, speed
attribute float aK;
varying vec2 vUv;
varying float vGlyph;
varying float vBright;
varying float vFog;
void main() {
  vUv = uv;
  float rows = ${PER_COLUMN}.0;
  float cell = 2.0 / rows * 1.15;
  float head = 1.2 - fract(uFall * aCol.w / 9.0 + aCol.z) * 2.6;
  float y = head + aK * cell * (1.0 + uStreak * 3.0);
  float k = aK / rows;
  vBright = (aK < 0.5 ? 1.4 : pow(1.0 - k, 2.2)) * (0.75 + 0.25 * uBreath) * 0.6;
  vGlyph = floor(hash11(aCol.z * 91.7 + aK * 7.31 + floor(uTime * 3.0 * hash11(aCol.z + aK)) * 1.37) * 56.0);
  vFog = 1.0;
  vec2 size = vec2(cell / uAspect * 0.8, cell * (1.0 + uStreak * 4.0));
  gl_Position = vec4(aCol.x * 2.0 - 1.0 + position.x * size.x, y + position.y * size.y, 0.999, 1.0);
}`;

const fragment = /* glsl */ `
${GLSL_COMMON}
uniform vec3 uGlyph;
uniform vec3 uHead;
uniform float uAlpha;
varying vec2 vUv;
varying float vGlyph;
varying float vBright;
varying float vFog;
void main() {
  float g = glyphAt(vGlyph, vUv);
  float a = g * vBright * vFog * uAlpha;
  if (a < 0.004) discard;
  vec3 col = mix(uGlyph, uHead, clamp(vBright - 1.0, 0.0, 1.0) * 2.0);
  gl_FragColor = linearToOutputTexel(vec4(col, a * 0.8));
}`;

export default function Rain({ count, screen, shared, rain }: {
  count: number; screen: boolean; shared: Shared; rain: RainUniforms;
}) {
  // The screen-space rain (low tier) sizes its glyphs to the viewport's shape.
  const aspect = useThree((st) => (screen ? Math.round((st.size.width / Math.max(1, st.size.height)) * 100) / 100 : 1));
  const mesh = useMemo(() => {
    const cols = Math.max(1, Math.round(count / PER_COLUMN));
    const n = cols * PER_COLUMN;
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute("position", quad.getAttribute("position"));
    g.setAttribute("uv", quad.getAttribute("uv"));
    const col = new Float32Array(n * 4), k = new Float32Array(n);
    // A fixed seed: the same rain every visit, and in every screenshot.
    let s = 1234567;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let c = 0; c < cols; c++) {
      const x = screen ? (c + 0.5) / cols : (rnd() - 0.5) * BOX, z = screen ? 0 : (rnd() - 0.5) * BOX;
      const seed = rnd(), speed = 0.6 + rnd() * 1.1;
      for (let j = 0; j < PER_COLUMN; j++) {
        const i = c * PER_COLUMN + j;
        col.set([x, z, seed, speed * (screen ? 1 : 6)], i * 4);
        k[i] = j;
      }
    }
    g.setAttribute("aCol", new InstancedBufferAttribute(col, 4));
    g.setAttribute("aK", new InstancedBufferAttribute(k, 1));
    g.instanceCount = n;
    const m = new ShaderMaterial({
      vertexShader: screen ? screenVertex : volumeVertex, fragmentShader: fragment,
      transparent: true, depthWrite: false, depthTest: !screen, blending: AdditiveBlending,
      uniforms: { ...shared, ...rain, uAspect: { value: aspect } },
    });
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = screen ? -1 : 0;
    return mesh;
  }, [count, screen, shared, rain, aspect]);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as ShaderMaterial).dispose(); }, [mesh]);
  return <primitive object={mesh} />;
}
