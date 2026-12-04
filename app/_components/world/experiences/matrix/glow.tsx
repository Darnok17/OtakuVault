"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, DoubleSide, Euler, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, ShaderMaterial, Vector3 } from "three";
import type { GlowItem } from "./model";
import { GLSL_COMMON, type Shared } from "./shared";

// The Construct's thin vector light, one instanced draw: doorway frames, readout bands and
// gauges, pedestal rings, text slabs, rails, ports and transmitters. Each is a flat quad whose
// fragment shader draws its shape with additive glow.

const SHAPE = { frame: 0, ring: 1, gauge: 2, bar: 3, port: 4 } as const;

const vertex = /* glsl */ `
${GLSL_COMMON}
attribute vec2 iSize;
attribute vec4 iLook; // shape, value, intensity, hot
varying vec2 vUv;
varying vec2 vSize;
varying vec4 vLook;
varying float vFog;
void main() {
  vUv = uv;
  vSize = iSize;
  vLook = iLook;
  vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  vFog = fogOf(-mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const fragment = /* glsl */ `
${GLSL_COMMON}
uniform vec3 uGlyph;
uniform vec3 uHead;
varying vec2 vUv;
varying vec2 vSize;
varying vec4 vLook;
varying float vFog;
float line(float d, float w) { return 1.0 - smoothstep(w * 0.5, w * 1.5, d); }
void main() {
  float shape = vLook.x, value = vLook.y, k = vLook.z, hot = vLook.w;
  vec2 p = vUv * vSize;
  float d = min(min(p.x, vSize.x - p.x), min(p.y, vSize.y - p.y));
  float a = 0.0;
  vec3 col = uGlyph;
  if (shape < 0.5) {
    // A frame of light: the edge, brighter corner brackets, and a faint fill that thickens downward.
    float w = 0.035 + hot * 0.02;
    float cs = min(0.3, min(vSize.x, vSize.y) * 0.22); // brackets scale down on thin frames (slabs)
    float corner = step(min(p.x, vSize.x - p.x), cs) * step(min(p.y, vSize.y - p.y), cs);
    a = line(d, w) * (0.6 + corner * 0.6) + (1.0 - vUv.y) * 0.05 + 0.025;
    col = mix(uGlyph, uHead, corner * 0.5 + hot * 0.4);
  } else if (shape < 1.5) {
    float r = length(vUv - 0.5) * 2.0;
    float t = max(value, 0.004);
    a = smoothstep(1.0 - t * 2.0, 1.0 - t, r) * (1.0 - smoothstep(1.0 - t * 0.2, 1.0, r));
    a += (1.0 - smoothstep(0.0, 1.0, r)) * 0.06 * step(0.2, value);
    col = mix(uGlyph, uHead, hot * 0.5);
  } else if (shape < 2.5) {
    // A gauge: a tall frame filled from the bottom, with ticks.
    float fillTo = value;
    float inside = step(vUv.y, fillTo) * step(0.06, p.x) * step(p.x, vSize.x - 0.06);
    float tick = line(abs(fract(vUv.y * 10.0) - 0.5) * vSize.y / 10.0, 0.02) * step(vSize.x * 0.7, p.x);
    a = line(d, 0.03) * 0.7 + inside * (0.45 + 0.4 * vUv.y) + tick * 0.4;
    col = mix(uGlyph, uHead, inside * vUv.y * 0.6 + hot * 0.4);
  } else if (shape < 3.5) {
    // A bar: a solid slab (rails, floors), or a volume slab lit when value is 1.
    a = 0.55 + 0.45 * value + line(d, 0.02) * 0.4;
    col = mix(uGlyph, uHead, value * 0.4 + hot * 0.3);
  } else {
    // An exit port: a luminous ring of a rounded square, its core breathing.
    vec2 q = abs(vUv - 0.5) * 2.0;
    float sq = pow(pow(q.x, 4.0) + pow(q.y, 4.0), 0.25);
    a = smoothstep(0.78, 0.9, sq) * (1.0 - smoothstep(0.95, 1.0, sq)) * 1.2 + (1.0 - sq) * (0.25 + 0.1 * sin(uTime * 2.0)) ;
    col = mix(uGlyph, uHead, (1.0 - sq) * 0.5 + hot * 0.4);
  }
  a *= k * (1.0 + hot * 0.45) * vFog;
  gl_FragColor = vec4(col, a);
  gl_FragColor = linearToOutputTexel(gl_FragColor);
}`;

// pos, yaw: where it stands now and its turn round the vertical (a hovered thing lifts and turns).
export type GlowLook = { intensity: number; hot: number; value?: number; pos?: [number, number, number]; yaw?: number };

export default function Glow({ items, shared, look, time }: {
  items: GlowItem[]; shared: Shared; look: (item: GlowItem, dt: number, camera: Vector3) => GlowLook; time: () => number;
}) {
  const mesh = useMemo(() => {
    const n = Math.max(items.length, 1);
    const geo = new PlaneGeometry(1, 1);
    geo.setAttribute("iSize", new InstancedBufferAttribute(new Float32Array(n * 2), 2));
    geo.setAttribute("iLook", new InstancedBufferAttribute(new Float32Array(n * 4), 4));
    const mat = new ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { ...shared },
    });
    const m = new InstancedMesh(geo, mat, n);
    m.count = items.length;
    m.frustumCulled = false;
    return m;
  }, [items, shared]);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as ShaderMaterial).dispose(); }, [mesh]);
  const scratch = useMemo(() => ({ m: new Matrix4(), q: new Quaternion(), e: new Euler(), s: new Vector3(), p: new Vector3(), spin: new Quaternion(), up: new Vector3(0, 1, 0) }), []);

  const ref = useRef<InstancedMesh>(null);
  useFrame((frame, delta) => {
    const mesh = ref.current;
    if (!mesh) return;
    const t = time();
    const size = mesh.geometry.getAttribute("iSize") as InstancedBufferAttribute;
    const lk = mesh.geometry.getAttribute("iLook") as InstancedBufferAttribute;
    items.forEach((it, i) => {
      const l = look(it, Math.min(delta, 0.1), frame.camera.position);
      scratch.q.setFromEuler(scratch.e.set(...it.rot));
      if (it.spin) scratch.q.premultiply(scratch.spin.setFromAxisAngle(scratch.up, t * it.spin));
      if (l.yaw) scratch.q.premultiply(scratch.spin.setFromAxisAngle(scratch.up, l.yaw));
      scratch.p.set(...(l.pos ?? it.pos));
      mesh.setMatrixAt(i, scratch.m.compose(scratch.p, scratch.q, scratch.s.set(it.size[0], it.size[1], 1)));
      size.setXY(i, it.size[0], it.size[1]);
      lk.setXYZW(i, SHAPE[it.shape], l.value ?? it.value ?? 0, l.intensity, l.hot);
    });
    mesh.instanceMatrix.needsUpdate = true;
    size.needsUpdate = lk.needsUpdate = true;
  });

  return <primitive object={mesh} ref={ref} />;
}
