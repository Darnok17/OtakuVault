"use client";

import type { Tier } from "@/lib/world-tier";

// Hooks for scripts/world-shots.mjs and other automated checks (docs/theme-worlds/PLAN.md §5).
// They run in dev builds, and in a production build only when it's made with
// NEXT_PUBLIC_WORLD_TEST_HOOKS=1; otherwise every function here is a no-op and the URL params
// are ignored.
//   ?worldclock=<seconds>  freezes the world's clock for reproducible frames: ambient motion
//                          stops at that time, transitions still land, the governor holds still;
//   ?worldtier=<tier>      pins the performance tier (high, mid, low, none);
//   window.__world         { ready, busy, experience, location, tier, stats: { fps, calls,
//                          triangles, textures, geometries, dpr } } from renderer.info,
//                          metrics: { … } whatever an experience measures (metric()).

export const TEST_HOOKS = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_WORLD_TEST_HOOKS === "1";

export type WorldStats = { fps: number; calls: number; triangles: number; textures: number; geometries: number; dpr: number };

export type WorldProbe = {
  ready: boolean; // the experience has drawn its first frame
  busy: boolean; // a transition is in flight
  experience: string | null;
  location: unknown;
  tier: Tier | null; // where the governor has it now
  baseTier: Tier | null; // as detected (or pinned) at load
  governor: { dpr: number; quality: number } | null; // the governor's DPR ceiling and quality step
  stats: WorldStats | null;
  // What an experience measures about itself for automated checks (the Construct: its glitch
  // band rate, hologram point counts), by name.
  metrics: Record<string, unknown>;
};

declare global {
  interface Window { __world?: WorldProbe }
}

function param(name: string): string | null {
  if (!TEST_HOOKS || typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(name);
}

// The frozen time in seconds, or null when the clock runs.
export function worldClock(): number | null {
  const v = param("worldclock");
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function pinnedTier(): Tier | null {
  const v = param("worldtier");
  return v === "high" || v === "mid" || v === "low" || v === "none" ? v : null;
}

const EMPTY: WorldProbe = { ready: false, busy: false, experience: null, location: null, tier: null, baseTier: null, governor: null, stats: null, metrics: {} };

export function publish(patch: Partial<WorldProbe>) {
  if (!TEST_HOOKS || typeof window === "undefined") return;
  window.__world = { ...(window.__world ?? EMPTY), ...patch };
}

// One named measurement under window.__world.metrics (dev and test builds only).
export function metric(name: string, value: unknown) {
  if (!TEST_HOOKS || typeof window === "undefined") return;
  const w = window.__world ?? EMPTY;
  window.__world = { ...w, metrics: { ...w.metrics, [name]: value } };
}
