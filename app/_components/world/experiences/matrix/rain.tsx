"use client";

import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { AdditiveBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, Vector4 } from "three";
import { GLSL_COMMON, type Shared } from "./shared";

// The volumetric glyph rain (matrix.md "Motion and shader techniques"): columns of glyphs in
// world space all around the camera, falling past and around it, not a backdrop. One instanced
// quad per glyph; each column has a bright head and a decaying trail, and its glyphs swap over
// time by a per-instance hash. The field wraps round the camera, so it never runs out.
// `rain` (the uniforms below) is driven by the experience: fall (integrated speed), streak and
// tunnel (the dive), alpha (the intro's fade-in), and the wow moment's halt: round a pedestal the
// rain stops mid-fall (haltAmt), then its glyphs are pulled sideways into the projector beam (pull).
//
// The low tier draws it as screen-space planes instead (about 3k glyphs), with no volume.

export type RainUniforms = {
  uFall: { value: number }; // integrated fall, seconds × speed
  uStreak: { value: number }; // 0..1 the dive's motion-blur streaks
  uTunnel: { value: number }; // 0..1 columns pulled into a tunnel round the camera
  uAlpha: { value: number };
  uHalt: { value: Vector4 }; // the halted zone: centre x, y, z and radius
  uHaltAmt: { value: number }; // 0 falling .. 1 stopped
  uHaltFall: { value: number }; // the fall when it stopped
  uHaltY: { value: number }; // the camera's height when it stopped (a column's head is relative to it)
  uPull: { value: number }; // 0 .. 1 the stopped glyphs drawn into the beam
};

export const makeRain = (): RainUniforms => ({
  uFall: { value: 0 }, uStreak: { value: 0 }, uTunnel: { value: 0 }, uAlpha: { value: 1 },
  uHalt: { value: new Vector4(0, 0, 0, 1) }, uHaltAmt: { value: 0 }, uHaltFall: { value: 0 }, uHaltY: { value: 0 }, uPull: { value: 0 },
});

const PER_COLUMN = 40;
const BOX = 70; // the field's side, centred on the camera
const SPAN = 26; // how far a column falls before it wraps

const volumeVertex = /* glsl */ `
${GLSL_COMMON}
uniform float uFall;
uniform float uStreak;
uniform float uTunnel;
uniform vec4 uHalt;
uniform float uHaltAmt;
uniform float uHaltFall;
uniform float uHaltY;
uniform float uPull;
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
  // The halt: columns near the pedestal stop where they are.
  float hd = length(xz - uHalt.xz);
  float hw = uHaltAmt * (1.0 - smoothstep(uHalt.w * 0.55, uHalt.w, hd));
  vec2 off = xz - cam.xz;
  float dist = max(length(off), 0.001);
  // The dive: columns close in round the camera, a tunnel of rain.
  float r = mix(dist, 2.2 + dist * 0.12, uTunnel);
  xz = cam.xz + off / dist * r;
  float cell = 0.3 * (1.0 + uStreak * 3.5);
  float fall = mix(uFall, uHaltFall, hw);
  float head = mix(cam.y, uHaltY, hw) + ${SPAN / 2}.0 - fract(fall * aCol.w / ${SPAN}.0 + aCol.z) * ${SPAN}.0;
  float y = head + aK * cell;
  // The pull: each stopped glyph, in its own turn, drawn sideways into the beam and into the
  // figure's height, fading as it arrives.
  float turn = clamp(uPull * 1.6 - hash11(aCol.z * 7.7 + aK * 0.37) * 0.6, 0.0, 1.0) * hw;
  float te = turn * turn * (3.0 - 2.0 * turn);
  vec2 axis = uHalt.xz + (xz - uHalt.xz) / max(hd, 0.001) * 0.12;
  xz = mix(xz, axis, te);
  y = mix(y, clamp(y, uHalt.y - 0.9, uHalt.y + 0.9), te);
  float k = aK / ${PER_COLUMN}.0;
  vBright = (aK < 0.5 ? 1.5 : pow(1.0 - k, 1.8)) * (0.75 + 0.25 * uBreath);
  float rate = 2.0 + aCol.w * 3.0;
  vGlyph = floor(hash11(aCol.z * 91.7 + aK * 7.31 + floor(uTime * rate * hash11(aCol.z + aK)) * 1.37) * 56.0);
  vec4 mv = viewMatrix * vec4(xz.x, y, xz.y, 1.0);
  mv.xy += (position.xy) * vec2(0.24, 0.3 * (1.0 + uStreak * 5.0));
  // Glyphs right at the lens would be big smears: they thin out over the first few units
  // (less so in the dive's tunnel, which wants them close).
  vFog = fogOf(-mv.z) * smoothstep(mix(2.5, 0.8, uTunnel), mix(7.0, 2.6, uTunnel), length(vec3(xz.x, y, xz.y) - cam));
  // A stopped glyph brightens a touch (it's been caught), and is spent once it reaches the beam.
  vBright *= 1.0 + hw * 0.35 * (1.0 - te);
  vFog *= 1.0 - smoothstep(0.55, 1.0, turn);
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
