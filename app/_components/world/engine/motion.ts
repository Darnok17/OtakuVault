"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_THEME, toThemeId, type ThemeId } from "@/lib/themes";

// The viewer's motion and theme settings, as the world's engine and every experience read them.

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
