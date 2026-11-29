"use client";

import { useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { locationQuery, type Location } from "@/lib/world-location";

// The world's location, bound to the URL. Native pushState: Next syncs useSearchParams from it
// without a server round trip, and the back button steps out one level at a time.
export function useWorldParams() {
  const params = useSearchParams();
  const go = useCallback((to: Location) => {
    window.history.pushState(null, "", `?${locationQuery(new URLSearchParams(window.location.search), to)}`);
  }, []);
  return { params, go };
}

// A location as a link (the outline's): relative, so it stays on this world's page.
export const locationHref = (to: Location) => `?${locationQuery(new URLSearchParams(), to)}`;
