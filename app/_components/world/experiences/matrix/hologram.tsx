"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Group, LineSegments, Mesh, Points, ShaderMaterial, Vector3,
} from "three";
import { blendDepth, turnLimit } from "@/lib/construct-depth";
import { HOLO_GRID, portraitCrop, rayTargets, sampleHologram, type HoloCloud, type HoloTier } from "@/lib/construct-hologram";
import { loadImage } from "../../engine/assets";
import { GLSL_COMMON, put, type Shared } from "./shared";

// A hologram proper (matrix.md "Holograms"): the character's portrait as a point cloud of
// coloured light standing on its pedestal, with a fake bas-relief depth and a rim that outlines
// dark hair on a dark backdrop (lib/construct-hologram.ts). Phosphor green with the portrait's own
// colour bleeding through, banded by scanlines scrolling upward, a per-point shimmer, and now and
// then a glitch band (granted by the photosensitivity guard). Under it, the projector: an
// additive cone with a fresnel edge and a noise-scrolled density, and thin rays from the base to
// points on the figure, re-picked a few times a second.
//
// `holo` (the uniforms below) is driven by the experience's materialize timeline: build runs the
// points up from the base along the scanlines, cone blooms the projector on, rays lights the
// rays, turn is the slight turn toward the viewer.

export type HoloUniforms = {
  uBuild: { value: number }; // 0 nothing .. 1 every point in place
  uCone: { value: number }; // the projector's brightness
  uRays: { value: number };
  uGlitch: { value: Vector3 }; // band centre (0..1 up the figure), half height, x offset
  uFade: { value: number }; // 1 shown .. 0 gone
  turn: { value: number }; // radians added to the facing: the turn toward the viewer eases this to 0
  uDepth: { value: number }; // 0 the fake bas-relief .. 1 the model's real depth
  spin: { value: number }; // radians the viewer has turned it by hand (drag, Q / E): Matrix 1d
};

export const makeHolo = (): HoloUniforms => ({
  uBuild: { value: 0 }, uCone: { value: 0 }, uRays: { value: 0 }, uGlitch: { value: new Vector3() }, uFade: { value: 1 }, turn: { value: 0 }, uDepth: { value: 0 }, spin: { value: 0 },
});

/* ---------- the cloud, from the portrait ---------- */

const clouds = new Map<string, Promise<HoloCloud>>();

// A portrait's point cloud for a tier, sampled once per visit (and prefetched on hover).
export function holoCloud(url: string, tier: HoloTier, budget: number): Promise<HoloCloud> {
  const key = `${tier}|${budget}|${url}`;
  let hit = clouds.get(key);
  if (!hit) {
    hit = loadImage(url).then((img) => {
      const [w, h] = HOLO_GRID[tier];
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d", { willReadFrequently: true })!;
      const [sx, sy, sw, sh] = portraitCrop(img.naturalWidth, img.naturalHeight, w / h);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      return sampleHologram(ctx.getImageData(0, 0, w, h).data, w, h, budget, url.length);
    });
    hit.catch(() => clouds.delete(key));
    clouds.set(key, hit);
    // A visit rarely opens more than a few dozen; keep the cache from growing without end.
    if (clouds.size > 48) clouds.delete(clouds.keys().next().value!);
  }
  return hit;
}

/* ---------- shaders ---------- */

const pointsVertex = /* glsl */ `
${GLSL_COMMON}
uniform float uBuild;
uniform float uFade;
uniform float uSize; // pixels for a point one unit away
uniform vec3 uGlitch;
uniform vec3 uGlyph;
uniform vec3 uHead;
uniform float uDepth;
attribute vec3 aColor;
attribute vec4 aAttr; // build, rim, lum, seed
attribute float aReal; // the model's depth for this point (its fake depth until there is one)
varying vec3 vColor;
varying float vAlpha;
void main() {
  float build = aAttr.x, rim = aAttr.y, lum = aAttr.z, seed = aAttr.w;
  // The build front climbs the figure; a point arrives when it passes, bursting out of the beam.
  float front = uBuild * 1.12 - 0.06;
  float t = clamp((front - build) / 0.06 + 1.0, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - t, 3.0);
  vec3 p = vec3(position.xy, mix(position.z, aReal, uDepth));
  vec3 beam = vec3((seed - 0.5) * 0.08, build * 0.97, (hash11(seed * 51.3) - 0.5) * 0.08);
  p = mix(beam, p, e);
  // A glitch band shoves a slice sideways.
  p.x += uGlitch.z * step(abs(p.y - uGlitch.x), uGlitch.y);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = max(-mv.z, 0.05);
  gl_PointSize = uSize * (0.75 + 0.5 * hash11(seed * 17.1)) * (1.0 + (1.0 - e) * 1.2) / d;
  // Scanlines scrolling upward, and a per-point shimmer.
  float scan = 0.55 + 0.45 * smoothstep(-0.3, 0.9, sin(position.y * 150.0 - uTime * 4.0));
  float shimmer = 0.82 + 0.18 * sin(uTime * (6.0 + seed * 7.0) + seed * 60.0);
  // Phosphor with the portrait's own colour bleeding through; light from luminance, and the rim
  // and a floor of light keep dark hair visible.
  // Matrix 1d: the memory colour is the portrait's own under the shared green tint (uTint, the
  // same map as every picture in the Construct), its value lifted so dark hair still shows its
  // hue; a pale portrait leans phosphor rather than white, as the tint does to every grey.
  float ml = max(max(aColor.r, aColor.g), max(aColor.b, 0.001));
  vec3 tinted = memoryLift(aColor, 0.35);
  vec3 hue = tinted / max(max(max(tinted.r, tinted.g), tinted.b), 0.001); // its hue at full value
  vec3 memory = hue * (0.35 + 0.65 * ml);
  vec3 base = mix(uGlyph * (0.45 + 0.6 * lum), memory, 0.74);
  float light = 0.32 + 0.55 * lum + 0.75 * rim;
  // The build front burns hot as it passes.
  float hot = (1.0 - smoothstep(0.0, 0.05, abs(front - build))) * step(uBuild, 0.999);
  vColor = (base * light + uHead * (rim * 0.18 + hot * 0.9)) * scan * shimmer * 0.85;
  vAlpha = t * uFade * (0.55 + 0.45 * lum + 0.3 * rim) * fogOf(d);
  gl_Position = projectionMatrix * mv;
}`;

const pointsFragment = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = dot(c, c) * 4.0;
  float a = (1.0 - smoothstep(0.35, 1.0, r)) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = linearToOutputTexel(vec4(vColor * a, a));
}`;

const coneVertex = /* glsl */ `
${GLSL_COMMON}
varying vec2 vUv;
varying float vRim;
varying float vFog;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vec3 v = normalize(-mv.xyz);
  // Fresnel: the cone's edges, seen side on, are where the light gathers.
  vRim = pow(1.0 - abs(dot(n, v)), 2.0);
  vFog = fogOf(-mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const coneFragment = /* glsl */ `
${GLSL_COMMON}
uniform float uCone;
uniform vec3 uGlyph;
uniform vec3 uHead;
varying vec2 vUv;
varying float vRim;
varying float vFog;
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  // Density streaks scrolling up the beam, brightest at the base and fading to the top.
  float n = noise(vec2(vUv.x * 18.0, vUv.y * 3.0 - uTime * 0.9)) * 0.6 + noise(vec2(vUv.x * 41.0, vUv.y * 7.0 - uTime * 1.7)) * 0.4;
  float up = pow(1.0 - vUv.y, 1.6);
  float a = (0.09 + vRim * 0.9) * (0.45 + 0.75 * n) * up * uCone * vFog;
  vec3 col = mix(uGlyph, uHead, 0.3 * up) * 1.2;
  gl_FragColor = linearToOutputTexel(vec4(col * a, a));
}`;

const rayVertex = /* glsl */ `
${GLSL_COMMON}
attribute float aEnd; // 0 at the base, 1 on the figure
varying float vEnd;
varying float vFog;
void main() {
  vEnd = aEnd;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vFog = fogOf(-mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const rayFragment = /* glsl */ `
uniform float uRays;
uniform vec3 uHead;
uniform vec3 uGlyph;
varying float vEnd;
varying float vFog;
void main() {
  float a = uRays * (0.95 - 0.7 * vEnd) * vFog;
  gl_FragColor = linearToOutputTexel(vec4(mix(uHead, uGlyph, vEnd) * a * 1.6, a));
}`;

/* ---------- the hologram ---------- */

const RAYS = 22;

export type HoloPlace = { base: [number, number, number]; height: number; rest: number }; // rest: the yaw it faces at rest

export default function Hologram({ cloud, real, yaw = 0, place, shared, holo, still, fov }: {
  cloud: HoloCloud; place: HoloPlace; shared: Shared; holo: HoloUniforms;
  real: Float32Array | null; // each point's real z (lib/construct-depth.ts realDepth), once the model has given it
  yaw?: number; // a test hook's extra turn, radians (?worldholoyaw)
  still: boolean; // reduced motion: no rays re-picking, no turn
  fov: number; // the camera's vertical field of view, degrees
}) {
  const { group, points, cone, rays, size } = useMemo(() => {
    const size = { value: 1 };
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(cloud.pos, 3));
    g.setAttribute("aColor", new BufferAttribute(cloud.color, 3));
    g.setAttribute("aAttr", new BufferAttribute(cloud.attr, 4));
    const fake = new Float32Array(cloud.count);
    for (let j = 0; j < cloud.count; j++) fake[j] = cloud.pos[j * 3 + 2];
    g.setAttribute("aReal", new BufferAttribute(fake, 1));
    const pm = new ShaderMaterial({
      vertexShader: pointsVertex, fragmentShader: pointsFragment, transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { ...shared, uBuild: holo.uBuild, uFade: holo.uFade, uGlitch: holo.uGlitch, uSize: size, uDepth: holo.uDepth },
    });
    const points = new Points(g, pm);
    points.frustumCulled = false;

    // The cone, in the hologram's own units (its height is 1): narrow at the base, as wide as the
    // figure at the top.
    const cg = new CylinderGeometry(0.5, 0.06, 1.08, 40, 1, true);
    cg.translate(0, 0.54, 0);
    const cm = new ShaderMaterial({
      vertexShader: coneVertex, fragmentShader: coneFragment, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
      uniforms: { ...shared, uCone: holo.uCone },
    });
    const cone = new Mesh(cg, cm);
    cone.frustumCulled = false;

    const rg = new BufferGeometry();
    rg.setAttribute("position", new BufferAttribute(new Float32Array(RAYS * 6), 3));
    const end = new Float32Array(RAYS * 2);
    for (let i = 0; i < RAYS; i++) end[i * 2 + 1] = 1;
    rg.setAttribute("aEnd", new BufferAttribute(end, 1));
    const rm = new ShaderMaterial({
      vertexShader: rayVertex, fragmentShader: rayFragment, transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { ...shared, uRays: holo.uRays },
    });
    const rays = new LineSegments(rg, rm);
    rays.frustumCulled = false;

    const group = new Group();
    group.add(cone, rays, points);
    return { group, points, cone, rays, size };
  }, [cloud, shared, holo]);

  // The real depth, once it's here: the points ease to it as uDepth rises.
  useEffect(() => {
    if (!real || real.length !== cloud.count) return;
    const attr = points.geometry.getAttribute("aReal") as BufferAttribute;
    (attr.array as Float32Array).set(real);
    attr.needsUpdate = true;
  }, [real, cloud, points]);

  useEffect(() => () => {
    for (const o of [points, cone, rays]) { o.geometry.dispose(); (o.material as ShaderMaterial).dispose(); }
  }, [points, cone, rays]);

  // Re-pick the rays' ends a few times a second, among the points already built.
  const pick = useRef(-1);
  useFrame((state) => {
    // A point's size: about the spacing of the points on the figure, a little over so the light
    // fills in (more points, smaller each), in world units, times the projection scale (the
    // shader divides by depth), in framebuffer pixels.
    const world = 1.7 * Math.sqrt(0.3 / Math.max(cloud.count, 1));
    put(size, world * place.height * ((state.size.height * state.gl.getPixelRatio()) / 2 / Math.tan((fov * Math.PI) / 360)));
    group.position.set(...place.base);
    group.scale.setScalar(place.height);
    // Face the viewer, within what the depth can bear (the fake relief about ±12°, the real
    // shape about ±25°), plus the materialize turn, plus the viewer's own turn by hand (which
    // the experience keeps within what the relief bears, lib/construct-interact.ts SPIN).
    const limit = turnLimit(real ? holo.uDepth.value : 0);
    const cam = state.camera.position;
    const toCam = Math.atan2(cam.x - place.base[0], cam.z - place.base[2]);
    let off = toCam - place.rest;
    off = Math.atan2(Math.sin(off), Math.cos(off));
    group.rotation.set(0, place.rest + Math.max(-limit, Math.min(limit, off)) + (still ? 0 : holo.turn.value) + holo.spin.value + yaw, 0);

    const tick = still ? 0 : Math.floor(shared.uTime.value * 5);
    const mix = real ? holo.uDepth.value : 0;
    if (tick === pick.current && holo.uBuild.value >= 1 && (mix === 0 || mix === 1)) return;
    pick.current = tick;
    const attr = rays.geometry.getAttribute("position") as BufferAttribute;
    const built = holo.uBuild.value * 1.12 - 0.06;
    const ends = rayTargets(cloud, RAYS * 3, tick + 1).filter((j) => cloud.attr[j * 4] <= built).slice(0, RAYS);
    for (let i = 0; i < RAYS; i++) {
      const j = ends[i];
      attr.setXYZ(i * 2, 0, 0.01, 0);
      if (j == null) attr.setXYZ(i * 2 + 1, 0, 0.01, 0);
      else attr.setXYZ(i * 2 + 1, cloud.pos[j * 3], cloud.pos[j * 3 + 1], blendDepth(cloud.pos[j * 3 + 2], real?.[j] ?? cloud.pos[j * 3 + 2], mix));
    }
    attr.needsUpdate = true;
  });

  return <primitive object={group} />;
}
