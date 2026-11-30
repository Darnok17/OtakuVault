"use client";

import { useEffect, useRef, type CSSProperties, type RefObject } from "react";
import { PerspectiveCamera, Vector3, type Camera } from "three";
import { gsap } from "../../engine/gsap-plugins";
import type { LabelSpec } from "./model";

// The Construct's labels: one DOM layer over the canvas (never GL text, never drei <Html>), every
// label pinned to its 3D anchor each frame, plus the targeting reticle: four corner brackets
// drawn round the aimed target's projected box (matrix.md "Targeting"). The aimed label
// scrambles in (ScrambleText) unless motion is reduced.

export type LabelFrame = {
  camera: Camera | null;
  // How visible a label should be now (0 hides it), and where its anchor is if it moves.
  goal: (spec: LabelSpec) => number;
  posOf: (spec: LabelSpec) => [number, number, number];
  hot: string | null; // the aimed target
  box: (id: string) => { pos: [number, number, number]; half: [number, number] } | null; // its reticle box
  reduced: boolean;
  fog: number;
};

export type LabelSync = RefObject<(() => void) | null>;

const v = new Vector3(), cam = new Vector3();

export default function Labels({ specs, marks, syncRef, frameRef }: {
  specs: LabelSpec[];
  marks: Record<string, string | undefined>; // a title node's "in your list" glyphs, by label id
  syncRef: LabelSync;
  frameRef: RefObject<LabelFrame>;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const reticle = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLDivElement>());

  useEffect(() => {
    const opacity = new Map<string, number>();
    const sizes = new Map<string, [number, number]>();
    const shown = new Set<string>();
    let lastHot: string | null = null;
    let last = performance.now();
    type C = { key: string; el: HTMLDivElement; x: number; y: number; o: number; rank: number };
    const cands: C[] = [];
    const placed: number[][] = [];
    void document.fonts?.ready.then(() => sizes.clear());

    syncRef.current = () => {
      const f = frameRef.current;
      const box = layer.current;
      if (!f?.camera || !box) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const w = box.clientWidth, h = box.clientHeight;
      const c = f.camera;
      c.getWorldPosition(cam);
      cands.length = 0;
      for (const spec of specs) {
        const key = `${spec.space}|${spec.id}`;
        const el = els.current.get(key);
        if (!el) continue;
        let goal = f.goal(spec);
        const p = f.posOf(spec);
        v.set(p[0], p[1], p[2]);
        const dist = v.distanceTo(cam);
        if (spec.near != null && spec.id !== f.hot) goal *= Math.min(1, Math.max(0, (spec.near - dist) / (spec.near * 0.25)));
        // Labels fade into the fog with what they name.
        const fogK = f.fog * dist;
        goal *= Math.exp(-fogK * fogK);
        const was = opacity.get(key) ?? 0;
        const o = f.reduced ? goal : was + (goal - was) * Math.min(1, dt * 8);
        opacity.set(key, o);
        if (o < 0.03) { hide(key, el); continue; }
        v.y -= spec.dy;
        v.project(c);
        if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { hide(key, el); continue; }
        const rank = (spec.id === f.hot ? 100 : 0) + o * 10 + (spec.kind === "core" ? 9 : spec.kind === "door" ? 8 : spec.kind === "caption" ? 6 : 0) + (shown.has(key) ? 0.5 : 0);
        cands.push({ key, el, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, o, rank });
      }
      cands.sort((a, b) => b.rank - a.rank);
      placed.length = 0;
      for (const cd of cands) {
        let s = sizes.get(cd.key);
        if (!s) { s = [cd.el.offsetWidth, cd.el.offsetHeight]; if (s[0]) sizes.set(cd.key, s); }
        const r = [cd.x - s[0] / 2 - 3, cd.y - s[1] / 2 - 1, cd.x + s[0] / 2 + 3, cd.y + s[1] / 2 + 1];
        if (placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) { hide(cd.key, cd.el); continue; }
        placed.push(r);
        shown.add(cd.key);
        cd.el.style.visibility = "";
        cd.el.style.opacity = cd.o.toFixed(2);
        cd.el.style.transform = `translate3d(${cd.x.toFixed(1)}px,${cd.y.toFixed(1)}px,0) translate(-50%,-50%)`;
      }

      // The reticle round the aimed target.
      const ret = reticle.current;
      const b = f.hot ? f.box(f.hot) : null;
      if (ret) {
        if (b && c instanceof PerspectiveCamera) {
          v.set(...b.pos);
          const d = v.clone().applyMatrix4(c.matrixWorldInverse).z;
          v.project(c);
          if (d < -0.1 && v.z < 1) {
            const focal = h / 2 / Math.tan((c.fov * Math.PI) / 360);
            const hw = Math.max(14, (b.half[0] * focal) / -d + 6), hh = Math.max(14, (b.half[1] * focal) / -d + 6);
            const x = ((v.x + 1) / 2) * w, y = ((1 - v.y) / 2) * h;
            ret.style.visibility = "";
            ret.style.transform = `translate3d(${(x - hw).toFixed(1)}px,${(y - hh).toFixed(1)}px,0)`;
            ret.style.width = `${(hw * 2).toFixed(1)}px`;
            ret.style.height = `${(hh * 2).toFixed(1)}px`;
          } else ret.style.visibility = "hidden";
        } else ret.style.visibility = "hidden";
      }

      // A newly aimed label decodes.
      if (f.hot !== lastHot) {
        lastHot = f.hot;
        if (f.hot && !f.reduced) {
          for (const spec of specs) {
            if (spec.id !== f.hot) continue;
            const text = els.current.get(`${spec.space}|${spec.id}`)?.querySelector<HTMLElement>(".cx-label-text");
            if (text) gsap.to(text, { duration: 0.45, scrambleText: { text: spec.text, chars: "ｱｲｳｴｵｶｷｸ01<>", speed: 0.6 }, overwrite: true });
          }
        }
      }
    };
    const hide = (key: string, el: HTMLDivElement) => {
      shown.delete(key);
      if (el.style.visibility !== "hidden") el.style.visibility = "hidden";
    };
    return () => { syncRef.current = null; };
  }, [specs, syncRef, frameRef]);

  return (
    <div className="ow-labels cx-labels" ref={layer} aria-hidden="true">
      {specs.map((l) => {
        const key = `${l.space}|${l.id}`;
        const mark = marks[l.id];
        return (
          <div key={key} ref={(el) => { if (el) els.current.set(key, el); else els.current.delete(key); }}
            className={`cx-label cx-label-${l.kind}`} style={{ visibility: "hidden" } as CSSProperties}>
            <span className="cx-label-text">{l.text}</span>
            {l.sub && (l.kind === "door" || l.kind === "core" || l.kind === "slab" || l.kind === "caption" || l.kind === "fact") && <small className="cx-label-sub">{l.sub}</small>}
            {l.badge && <small className="cx-label-badge">{l.badge}</small>}
            {mark && <small className="cx-label-mark">{mark}</small>}
          </div>
        );
      })}
      <div className="cx-reticle" ref={reticle} style={{ visibility: "hidden" }}><i /><i /><i /><i /></div>
    </div>
  );
}
