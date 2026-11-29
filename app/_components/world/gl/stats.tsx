"use client";

import { useEffect, useRef } from "react";
import { useFrame, type RootState } from "@react-three/fiber";
import { TEST_HOOKS, publish } from "../engine/test-hooks";

// Frame statistics for window.__world.stats (engine/test-hooks.ts), from renderer.info: draw
// calls, triangles, textures and geometries per frame, plus frame rate and the DPR in use.
// Mounted inside a canvas; renders nothing, and does nothing outside dev and test builds.
// renderer.info normally resets on every render call, which would leave only the last pass of a
// post-processing chain; here it accumulates over the whole frame and resets at the next one.
export default function WorldStats() {
  const acc = useRef({ frames: 0, since: 0 });
  const renderer = useRef<RootState["gl"] | null>(null);
  useEffect(() => () => { if (renderer.current) renderer.current.info.autoReset = true; }, []);
  useFrame(({ gl }) => {
    if (!TEST_HOOKS) return;
    renderer.current = gl;
    gl.info.autoReset = false;
    const now = performance.now();
    const a = acc.current;
    if (!a.since) a.since = now;
    a.frames++;
    if (now - a.since >= 500) {
      const { render, memory } = gl.info;
      publish({
        stats: {
          fps: Math.round((a.frames * 1000) / (now - a.since)),
          calls: render.calls, triangles: render.triangles, textures: memory.textures, geometries: memory.geometries,
          dpr: gl.getPixelRatio(),
        },
      });
      a.frames = 0;
      a.since = now;
    }
    gl.info.reset();
  });
  return null;
}
