"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_THEME, toThemeId, type ThemeId } from "@/lib/themes";
import { FlashGuard, type FlashGrant, type FlashRequest } from "@/lib/world-flash-guard";

// The viewer's motion and theme settings, as the world's engine and every experience read them,
// and the photosensitivity guard they all go through.

const reducedQuery = "(prefers-reduced-motion: reduce)";
function subscribeReduced(onChange: () => void) {
  const mq = window.matchMedia(reducedQuery);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribeReduced, () => window.matchMedia(reducedQuery).matches, () => false);
}

// The active theme, followed live: Settings and the theme picker change data-theme in place.
// Cheap and three.js-free, so the engine can pick an experience without loading any 3D code.
function subscribeTheme(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}

export function useThemeId(): ThemeId | null {
  return useSyncExternalStore(subscribeTheme, () => toThemeId(document.documentElement.getAttribute("data-theme")) ?? DEFAULT_THEME, () => null);
}

// The Settings "effects" switch (data-fx="off" on <html>), followed live. Effects off also means
// reduced motion for the world (docs/theme-worlds/PLAN.md §3.5).
function subscribeFx(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-fx"] });
  return () => obs.disconnect();
}

export function useEffectsOn(): boolean {
  return useSyncExternalStore(subscribeFx, () => document.documentElement.getAttribute("data-fx") !== "off", () => true);
}

// The Settings "Detailed holograms" switch (data-holo="off" on <html>), followed live: whether
// the Matrix world may use model depth on a device that can run it (PLAN §4.1).
function subscribeHolo(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-holo"] });
  return () => obs.disconnect();
}

export function useDetailedHolograms(): boolean {
  return useSyncExternalStore(subscribeHolo, () => document.documentElement.getAttribute("data-holo") !== "off", () => false);
}

// What experiences get as `motion` (PLAN §3.5): reduced is the OS setting or effects off, and
// every experience builds its motion from it; fx is the effects switch alone (decoration like
// bloom and code rain follows it). prefersReduced is the OS setting alone: only the web fallback
// reads it, to keep behaving as it always has (its camera still flies with effects off).
export type Motion = { reduced: boolean; fx: boolean; prefersReduced: boolean };

// The photosensitivity guard (lib/world-flash-guard.ts), one per page and always on. Experiences
// ask it before every flash, flip or glitch instead of rolling their own.
const guard = new FlashGuard();
export type Flash = {
  flash: (req: FlashRequest) => FlashGrant;
  limit: (key: string, perSecond?: number) => boolean;
};
export const flashGuard: Flash = {
  flash: (req) => guard.flash(performance.now(), req),
  limit: (key, perSecond) => guard.limit(key, performance.now(), perSecond),
};
