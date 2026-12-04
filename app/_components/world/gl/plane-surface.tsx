"use client";

import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Matrix4, Vector4, type Camera } from "three";

// A DOM element pinned onto a plane in the scene (docs/theme-worlds/PLAN.md §2.3, "PlaneSurface"):
// each frame its CSS transform becomes the plane's projection, like three's CSS3DRenderer but in
// one matrix3d on the element itself, so it needs no wrapper and the element stays wherever the
// engine renders it (the focus panel). The text stays real DOM text: selectable, translatable and
// read by screen readers.
//
// `place` returns the plane each frame: its world matrix, with the origin at the element's top
// centre, +x to the element's right and +y up, and its width in world units; or null to hide it.
// The element is absolutely positioned at the canvas's top left with transform-origin 0 0 (the
// focus panel's [data-placement=surface] CSS does that). Mount it after the camera's own frame
// callback, so it projects the camera of this frame.

export type PlanePlace = { matrix: Matrix4; width: number; opacity?: number };

const project = (m: Matrix4, x: number, y: number, out: Vector4) => out.set(x, y, 0, 1).applyMatrix4(m);

export function planeTransform(place: PlanePlace, camera: Camera, w: number, h: number, pxWidth: number, out: Matrix4) {
  const k = place.width / pxWidth;
  // Element pixels → the plane's own units: x centred, y down the element.
  const local = new Matrix4().set(k, 0, 0, (-pxWidth / 2) * k, 0, -k, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  // Clip space → canvas pixels (the w column carries the perspective divide). Depth is kept, tiny,
  // only so the matrix stays invertible: a flat element ignores it.
  const screen = new Matrix4().set(w / 2, 0, 0, w / 2, 0, -h / 2, 0, h / 2, 0, 0, 1e-4, 0, 0, 0, 0, 1);
  return out.copy(screen).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(place.matrix).multiply(local);
}

export default function PlaneSurface({ el, place, pxWidth = 360, enabled = true }: {
  el: HTMLElement | null; place: () => PlanePlace | null; pxWidth?: number; enabled?: boolean;
}) {
  const camera = useThree((s) => s.camera);
  const scratch = useMemo(() => ({ m: new Matrix4(), v: new Vector4() }), []);

  // The element is laid out at the plane's pixel width (so the projection maps it exactly), and
  // handed back as it was when this stops placing it.
  useEffect(() => {
    if (!el || !enabled) return;
    el.style.setProperty("width", `${pxWidth}px`);
    return () => {
      el.style.removeProperty("width");
      el.style.removeProperty("transform");
      el.style.removeProperty("opacity");
      el.style.removeProperty("pointer-events");
      el.removeAttribute("data-placed");
    };
  }, [el, enabled, pxWidth]);

  useFrame(({ size }) => {
    if (!el || !enabled) return;
    const p = place();
    if (!p) { el.removeAttribute("data-placed"); return; }
    const m = planeTransform(p, camera, size.width, size.height, pxWidth, scratch.m);
    // Behind the camera (any corner): hide rather than draw it inside out.
    const hgt = el.offsetHeight || 400;
    for (const [x, y] of [[0, 0], [pxWidth, 0], [0, hgt], [pxWidth, hgt]]) {
      if (project(m, x, y, scratch.v).w <= 0.01) { el.removeAttribute("data-placed"); return; }
    }
    const st = el.style;
    st.setProperty("transform", `matrix3d(${m.elements.map((x) => (Math.abs(x) < 1e-9 ? 0 : x).toPrecision(8)).join(",")})`);
    st.setProperty("opacity", p.opacity == null ? "" : p.opacity.toFixed(3));
    st.setProperty("pointer-events", p.opacity != null && p.opacity < 0.5 ? "none" : "");
    if (!el.hasAttribute("data-placed")) el.setAttribute("data-placed", "");
  });
  return null;
}
