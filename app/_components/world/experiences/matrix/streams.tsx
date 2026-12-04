"use client";

import { useEffect, useMemo } from "react";
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, DataTexture, FloatType, InstancedBufferAttribute, InstancedBufferGeometry,
  LineSegments, Mesh, NearestFilter, PlaneGeometry, RGBAFormat, ShaderMaterial, TubeGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GlyphSet } from "@/lib/construct-mosaic";
import type { GlyphAtlas } from "./glyphs";
import { GLSL_COMMON, type Shared } from "./shared";

// The Relay's data streams (matrix.md "Data streams"): a curved tube from each voice actor to each
// character they voice, carrying packets of glyphs from that language's own glyph set (katakana
// for Japanese, Latin for English, Hangul, Cyrillic…). The actor in focus brightens their streams
// and their packets run faster, and the others' step back. Low tier: plain lines, no packets.

export type StreamSpec = { from: string; to: string; points: [number, number, number][]; set: GlyphSet };
const SAMPLES = 32;
const PACKETS = 5;

const tubeVertex = /* glsl */ `
${GLSL_COMMON}
attribute float aOwner;
uniform float uHot;
uniform float uLit;
varying float vHot;
varying float vFog;
varying float vU;
void main() {
  vHot = abs(aOwner - uHot) < 0.5 ? 1.0 : 0.0;
  vU = uv.x;
  vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
  // With an actor in focus, everyone else's streams step back.
  vFog = fogOf(-mv.z) * uLit * (vHot < 0.5 ? 0.3 : 1.0);
  gl_Position = projectionMatrix * mv;
}`;

const tubeFragment = /* glsl */ `
${GLSL_COMMON}
uniform vec3 uGlyph;
uniform vec3 uHead;
varying float vHot;
varying float vFog;
varying float vU;
void main() {
  float a = (0.12 + vHot * 0.35) * vFog;
  gl_FragColor = linearToOutputTexel(vec4(mix(uGlyph, uHead, vHot * 0.4), a));
}`;

const packetVertex = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D uCurves;
uniform float uRows;
uniform float uHot;
uniform float uLit;
attribute vec4 aPacket; // stream row, phase, glyph range start, range length
attribute float aOwner;
varying vec2 vUv;
varying float vGlyph;
varying float vA;
vec3 curveAt(float row, float t) {
  float x = t * ${SAMPLES - 1}.0;
  float i = floor(x);
  float v = (row + 0.5) / uRows;
  vec3 a = texture2D(uCurves, vec2((i + 0.5) / ${SAMPLES}.0, v)).xyz;
  vec3 b = texture2D(uCurves, vec2((min(i + 1.0, ${SAMPLES - 1}.0) + 0.5) / ${SAMPLES}.0, v)).xyz;
  return mix(a, b, x - i);
}
void main() {
  vUv = uv;
  float hot = abs(aOwner - uHot) < 0.5 ? 1.0 : 0.0;
  float t = fract(aPacket.y + uTime * (0.12 + hot * 0.25));
  vec3 p = curveAt(aPacket.x, t);
  vGlyph = aPacket.z + floor(hash11(aPacket.y * 31.0 + floor(uTime * 4.0 + aPacket.y * 9.0)) * aPacket.w);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += position.xy * (0.17 + hot * 0.06);
  // Matrix 1d: calm until their voice actor is aimed at or open (the grid already shows who voices whom).
  float calm = hot < 0.5 ? 0.25 : 1.0;
  vA = fogOf(-mv.z) * (0.45 + hot * 0.7) * smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.9, t) * uLit * calm;
  gl_Position = projectionMatrix * mv;
}`;

const packetFragment = /* glsl */ `
${GLSL_COMMON}
uniform vec3 uGlyph;
uniform vec3 uHead;
varying vec2 vUv;
varying float vGlyph;
varying float vA;
void main() {
  float a = glyphAt(vGlyph, vUv) * vA;
  if (a < 0.004) discard;
  gl_FragColor = linearToOutputTexel(vec4(mix(uGlyph, uHead, 0.35), a));
}`;

export type StreamUniforms = { uHot: { value: number }; uLit: { value: number } };
export const makeStreams = (): StreamUniforms => ({ uHot: { value: -1 }, uLit: { value: 1 } });

export default function Streams({ streams, owners, atlas, shared, su, plain }: {
  streams: StreamSpec[]; owners: string[]; atlas: GlyphAtlas; shared: Shared; su: StreamUniforms; plain: boolean;
}) {
  const objects = useMemo(() => {
    if (!streams.length) return null;
    const owner = (id: string) => owners.indexOf(id);
    const curves = streams.map((s) => new CatmullRomCurve3(s.points.map((p) => new Vector3(...p))));
    let tube: Mesh | LineSegments;
    const tubeMat = new ShaderMaterial({
      vertexShader: tubeVertex, fragmentShader: tubeFragment, transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { ...shared, ...su },
    });
    if (plain) {
      const pos: number[] = [], own: number[] = [], uv: number[] = [];
      curves.forEach((c, i) => {
        const pts = c.getPoints(16);
        for (let k = 0; k < pts.length - 1; k++) {
          pos.push(...pts[k].toArray(), ...pts[k + 1].toArray());
          own.push(owner(streams[i].from), owner(streams[i].from));
          uv.push(k / 16, 0, (k + 1) / 16, 0);
        }
      });
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute("aOwner", new BufferAttribute(new Float32Array(own), 1));
      g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
      tube = new LineSegments(g, tubeMat);
    } else {
      const parts = curves.map((c, i) => {
        const t = new TubeGeometry(c, 24, 0.022, 4, false);
        const n = t.getAttribute("position").count;
        t.setAttribute("aOwner", new BufferAttribute(new Float32Array(n).fill(owner(streams[i].from)), 1));
        t.deleteAttribute("normal");
        return t;
      });
      const g = mergeGeometries(parts)!;
      parts.forEach((p) => p.dispose());
      tube = new Mesh(g, tubeMat);
    }
    tube.frustumCulled = false;

    let packets: Mesh | null = null;
    if (!plain) {
      const data = new Float32Array(SAMPLES * streams.length * 4);
      curves.forEach((c, row) => {
        for (let k = 0; k < SAMPLES; k++) {
          const p = c.getPointAt(k / (SAMPLES - 1));
          data.set([p.x, p.y, p.z, 1], (row * SAMPLES + k) * 4);
        }
      });
      const tex = new DataTexture(data, SAMPLES, streams.length, RGBAFormat, FloatType);
      tex.minFilter = tex.magFilter = NearestFilter;
      tex.needsUpdate = true;
      const n = streams.length * PACKETS;
      const g = new InstancedBufferGeometry();
      const quad = new PlaneGeometry(1, 1);
      g.index = quad.index;
      g.setAttribute("position", quad.getAttribute("position"));
      g.setAttribute("uv", quad.getAttribute("uv"));
      const pk = new Float32Array(n * 4), own = new Float32Array(n);
      streams.forEach((s, row) => {
        const [start, len] = atlas.ranges[s.set];
        for (let k = 0; k < PACKETS; k++) {
          pk.set([row, (k + row * 0.37) / PACKETS % 1, start, len], (row * PACKETS + k) * 4);
          own[row * PACKETS + k] = owner(s.from);
        }
      });
      g.setAttribute("aPacket", new InstancedBufferAttribute(pk, 4));
      g.setAttribute("aOwner", new InstancedBufferAttribute(own, 1));
      g.instanceCount = n;
      const mat = new ShaderMaterial({
        vertexShader: packetVertex, fragmentShader: packetFragment, transparent: true, depthWrite: false, blending: AdditiveBlending,
        uniforms: { ...shared, ...su, uCurves: { value: tex }, uRows: { value: streams.length } },
      });
      packets = new Mesh(g, mat);
      packets.frustumCulled = false;
    }
    return { tube, packets };
  }, [streams, owners, atlas, shared, su, plain]);

  useEffect(() => () => {
    if (!objects) return;
    objects.tube.geometry.dispose();
    (objects.tube.material as ShaderMaterial).dispose();
    if (objects.packets) {
      objects.packets.geometry.dispose();
      const m = objects.packets.material as ShaderMaterial;
      (m.uniforms.uCurves.value as DataTexture).dispose();
      m.dispose();
    }
  }, [objects]);

  if (!objects) return null;
  return (
    <>
      <primitive object={objects.tube} />
      {objects.packets && <primitive object={objects.packets} />}
    </>
  );
}
