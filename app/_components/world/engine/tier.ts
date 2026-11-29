"use client";

import { create } from "zustand";
import { PHONE_WIDTH } from "@/lib/title-graph-layout";
import {
  detectTier, governorDecline, governorIncline, governorInit, type DeviceInfo, type GovernorState, type Tier,
} from "@/lib/world-tier";
import { pinnedTier } from "./test-hooks";

// The world's performance tier (docs/theme-worlds/PLAN.md §4): read from the device once per
// visit (the heuristics are in lib/world-tier.ts), cached in sessionStorage, then adjusted at
// runtime by the governor. drei's PerformanceMonitor drives it from inside the canvas
// (gl/governor.tsx); this file stays free of three.js so the engine can decide on "none" (the
// text view) without loading any 3D code.

const CACHE_KEY = "ov-world-tier";
const LOST_KEY = "ov-world-gl-lost";

function session<T>(key: string, fallback: T): T {
  try {
    const v = sessionStorage.getItem(key);
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
function saveSession(key: string, value: unknown) {
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode, or storage blocked */ }
}

function readDevice(): DeviceInfo {
  let webgl2 = false, webgl1 = false, renderer: string | null = null;
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") as WebGLRenderingContext | null) ?? null;
    webgl2 = !!gl;
    const ctx = gl ?? c.getContext("webgl");
    webgl1 = !!ctx;
    if (ctx) {
      const info = ctx.getExtension("WEBGL_debug_renderer_info");
      renderer = String(ctx.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : ctx.RENDERER) ?? "") || null;
      ctx.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch { /* no WebGL at all */ }
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const phone = /Mobi|Android|iPhone|iPod/i.test(navigator.userAgent) || (coarse && Math.min(window.screen.width, window.screen.height) <= PHONE_WIDTH);
  return {
    webgl2, webgl1, renderer,
    cores: nav.hardwareConcurrency || null,
    memory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    saveData: nav.connection?.saveData === true,
    phone,
    contextLosses: session<number>(LOST_KEY, 0),
  };
}

// The tier decided at load: pinned by the test hook, else cached for this visit, else detected.
// Lost WebGL contexts count against it, so a second loss in a visit means the text view.
let decided: { tier: Tier; renderer: string | null } | null = null;
export function baseTier(): Tier {
  const pin = pinnedTier();
  if (pin) return pin;
  if (!decided) {
    const cached = session<{ tier: Tier; renderer: string | null; lost: number } | null>(CACHE_KEY, null);
    const lost = session<number>(LOST_KEY, 0);
    if (cached && cached.lost === lost) decided = cached;
    else {
      const device = readDevice();
      decided = { tier: detectTier(device), renderer: device.renderer };
      saveSession(CACHE_KEY, { ...decided, lost });
    }
  }
  return decided.tier;
}

// Called by the canvas when the browser takes its WebGL context away.
export function noteContextLost() {
  saveSession(LOST_KEY, session<number>(LOST_KEY, 0) + 1);
  decided = null;
}

// The governed state, shared by the engine (props, test hooks) and the canvas (gl/governor.tsx).
type TierStore = {
  state: GovernorState | null;
  init: (base: Tier, maxQuality: number) => void;
  decline: () => void;
  incline: () => void;
};

export const useWorldTier = create<TierStore>((set, get) => ({
  state: null,
  init: (base, maxQuality) => {
    const s = get().state;
    if (!s || s.base !== base || s.maxQuality !== maxQuality) set({ state: governorInit(base, maxQuality) });
  },
  decline: () => { const s = get().state; if (s) set({ state: governorDecline(s) }); },
  incline: () => { const s = get().state; if (s) set({ state: governorIncline(s) }); },
}));

// What experiences get as `tier`: where the governor has it now.
export type TierView = { tier: Tier; base: Tier; dpr: number; quality: number };
