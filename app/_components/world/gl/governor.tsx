"use client";

import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import { BUDGETS, MAX_FLIPS } from "@/lib/world-tier";
import { noteContextLost, useWorldTier } from "../engine/tier";

// The runtime governor (docs/theme-worlds/PLAN.md §4), mounted inside an experience's canvas:
// drei's PerformanceMonitor watches the frame rate against the tier's floor and steps the shared
// tier state (engine/tier.ts) down — DPR first, then the experience's quality knobs, then the
// tier — and back up with hysteresis. The experience reads the result from `tier` in its props.
// Paused (frozen clock in screenshots) it holds still. It also counts lost WebGL contexts: a
// second loss in a visit drops the world to the text view.
export default function Governor({ paused = false }: { paused?: boolean }) {
  const gl = useThree((s) => s.gl);
  const tier = useWorldTier((s) => s.state?.tier ?? "high");
  const decline = useWorldTier((s) => s.decline);
  const incline = useWorldTier((s) => s.incline);

  useEffect(() => {
    const el = gl.domElement;
    const lost = () => noteContextLost();
    el.addEventListener("webglcontextlost", lost);
    return () => el.removeEventListener("webglcontextlost", lost);
  }, [gl]);

  if (paused || tier === "none") return null;
  const floor = BUDGETS[tier].fps;
  return (
    <PerformanceMonitor
      // Below the tier's floor: a step down. Comfortably near the refresh rate: a vote to step up.
      bounds={(refresh) => [floor - 2, Math.min(refresh, 60) - 4]}
      flipflops={MAX_FLIPS * 2}
      onDecline={decline}
      onIncline={incline}
    />
  );
}
