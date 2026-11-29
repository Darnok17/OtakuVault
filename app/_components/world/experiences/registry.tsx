"use client";

import type { ComponentType } from "react";
import dynamic from "next/dynamic";
import type { ThemeId } from "@/lib/themes";
import type { ExperienceProps } from "../engine/types";
import WorldLoading from "../engine/WorldLoading";

// Which experience draws the world for each theme. Each is its own lazily loaded chunk (client
// only: there's no canvas on the server), so a page carries just the active theme's. Until a
// theme has its own (docs/theme-worlds/PLAN.md §6), it gets "web", the original 3D web.
const web = dynamic(() => import("./web"), { ssr: false, loading: () => <WorldLoading /> });

export const EXPERIENCES: Record<ThemeId, ComponentType<ExperienceProps>> = {
  matrix: web,
  rustic: web,
  retro: web,
  minimal: web,
  "comic-strip": web,
  manga: web,
};
