"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useFBO } from "@react-three/drei";
import { AdditiveBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, PlaneGeometry, ShaderMaterial, Vector3 } from "three";
import { GLSL_COMMON, type Shared } from "./shared";
import type { Space } from "./model";

/* ---------- the floor grid ---------- */

// A faint receding grid under each space, fading out with distance and fog.
const floorVertex = /* glsl */ `
${GLSL_COMMON}
varying vec3 vWorld;
varying float vFog;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vec4 mv = viewMatrix * w;
  vFog = fogOf(-mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const floorFragment = /* glsl */ `
${GLSL_COMMON}
uniform vec3 uGlyph;
uniform vec3 uCenter;
uniform float uRadius;
uniform float uLit;
varying vec3 vWorld;
varying float vFog;
float gridLine(vec2 p, float step, float w) {
  vec2 g = abs(fract(p / step - 0.5) - 0.5) * step;
  vec2 fw = fwidth(p) * 1.2;
  vec2 l = 1.0 - smoothstep(vec2(w), vec2(w) + fw, g);
  return max(l.x, l.y);
}
void main() {
  vec2 p = vWorld.xz - uCenter.xz;
  float fade = 1.0 - smoothstep(uRadius * 0.4, uRadius, length(p));
  float a = (gridLine(p, 1.0, 0.012) * 0.22 + gridLine(p, 5.0, 0.02) * 0.35) * fade * vFog * uLit;
  if (a < 0.003) discard;
  gl_FragColor = linearToOutputTexel(vec4(uGlyph, a));
}`;

export function Floor({ space, shared, lit = 1 }: { space: Space; shared: Shared; lit?: number }) {
  const mesh = useMemo(() => {
    const m = new ShaderMaterial({
      vertexShader: floorVertex, fragmentShader: floorFragment, transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { ...shared, uCenter: { value: new Vector3(...space.center) }, uRadius: { value: space.radius }, uLit: { value: lit } },
      extensions: { derivatives: true } as never,
    });
    const g = new PlaneGeometry(space.radius * 2, space.radius * 2);
    g.rotateX(-Math.PI / 2);
    const mesh = new Mesh(g, m);
    mesh.position.set(space.center[0], space.floor, space.center[2]);
    mesh.frustumCulled = false;
    mesh.renderOrder = -0.5;
    return mesh;
  }, [space, shared, lit]);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as ShaderMaterial).dispose(); }, [mesh]);
  return <primitive object={mesh} />;
}

/* ---------- cross-title: the room dissolves into glyphs ---------- */

// "Fly to its world" (matrix.md "Transitions"): the frame is captured once, then redrawn as a
// screen-space grid of glyphs sampled from it, which fall away; a black veil replaces the scene
// behind them. uDissolve runs 0..1; at 0 nothing draws.
class Once {
  private on = false;
  request() { this.on = true; }
  take() { const was = this.on; this.on = false; return was; }
}
export type DissolveUniforms = { uDissolve: { value: number }; capture: Once };
export const makeDissolve = (): DissolveUniforms => ({ uDissolve: { value: 0 }, capture: new Once() });

const dVertex = /* glsl */ `
${GLSL_COMMON}
uniform float uDissolve;
uniform float uCols;
uniform float uRows;
uniform sampler2D uFrame;
attribute vec2 aCell;
varying vec2 vUv;
varying vec3 vColor;
varying float vGlyph;
varying float vA;
void main() {
  vUv = uv;
  vec2 c = (aCell + 0.5) / vec2(uCols, uRows);
  vec3 col = texture2D(uFrame, c).rgb;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vColor = col;
  float delay = hash11(aCell.x * 7.13) * 0.45 + (1.0 - c.y) * 0.1;
  float t = clamp((uDissolve - delay) / 0.55, 0.0, 1.0);
  float fall = t * t * (1.6 + hash11(aCell.x + 3.0) * 1.4);
  vGlyph = rampGlyph(clamp(l * 2.2, 0.0, 1.0));
  vA = step(0.0001, uDissolve) * (1.0 - smoothstep(0.7, 1.0, t)) * clamp(l * 3.0, 0.0, 1.0);
  vec2 ndc = c * 2.0 - 1.0;
  ndc.y -= fall * 2.2;
  vec2 size = vec2(2.0 / uCols, 2.0 / uRows);
  gl_Position = vec4(ndc + position.xy * size * 1.05, 0.0, 1.0);
}`;
const dFragment = /* glsl */ `
${GLSL_COMMON}
uniform vec3 uGlyph;
varying vec2 vUv;
varying vec3 vColor;
varying float vGlyph;
varying float vA;
void main() {
  float a = glyphAt(vGlyph, vUv) * vA;
  if (a < 0.004) discard;
  gl_FragColor = linearToOutputTexel(vec4(mix(uGlyph, vColor, 0.5) * 1.4, a));
}`;
const veilFragment = /* glsl */ `
uniform float uDissolve;
void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, smoothstep(0.0, 0.12, uDissolve)); }`;
const veilVertex = /* glsl */ `void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`;

export function Dissolve({ shared, du }: { shared: Shared; du: DissolveUniforms }) {
  const { size, gl, scene, camera } = useThree();
  const fbo = useFBO(Math.max(1, Math.round(size.width / 4)), Math.max(1, Math.round(size.height / 4)));
  const cols = Math.min(160, Math.round(size.width / 9)), rows = Math.min(120, Math.round(size.height / 12));
  const objects = useMemo(() => {
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute("position", quad.getAttribute("position"));
    g.setAttribute("uv", quad.getAttribute("uv"));
    const cells = new Float32Array(cols * rows * 2);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.set([c, r], (r * cols + c) * 2);
    g.setAttribute("aCell", new InstancedBufferAttribute(cells, 2));
    g.instanceCount = cols * rows;
    const mat = new ShaderMaterial({
      vertexShader: dVertex, fragmentShader: dFragment, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
      uniforms: { ...shared, uDissolve: du.uDissolve, uCols: { value: cols }, uRows: { value: rows }, uFrame: { value: fbo.texture } },
    });
    const glyphs = new Mesh(g, mat);
    glyphs.frustumCulled = false;
    glyphs.renderOrder = 1000;
    const veil = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      vertexShader: veilVertex, fragmentShader: veilFragment, transparent: true, depthTest: false, depthWrite: false, blending: NormalBlending,
      uniforms: { uDissolve: du.uDissolve },
    }));
    veil.frustumCulled = false;
    veil.renderOrder = 999;
    return { glyphs, veil };
  }, [cols, rows, shared, du, fbo]);
  useEffect(() => () => {
    objects.glyphs.geometry.dispose(); (objects.glyphs.material as ShaderMaterial).dispose();
    objects.veil.geometry.dispose(); (objects.veil.material as ShaderMaterial).dispose();
  }, [objects]);

  const veil = useRef<Mesh>(null), glyphs = useRef<Mesh>(null);
  useFrame(() => {
    const a = glyphs.current, b = veil.current;
    if (!a || !b) return;
    if (du.capture.take()) {
      a.visible = b.visible = false;
      gl.setRenderTarget(fbo);
      gl.render(scene, camera);
      gl.setRenderTarget(null);
    }
    a.visible = b.visible = du.uDissolve.value > 0;
  });
  return (
    <>
      <primitive object={objects.veil} ref={veil} />
      <primitive object={objects.glyphs} ref={glyphs} />
    </>
  );
}
