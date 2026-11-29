"use client";

import type { ComponentType } from "react";
import dynamic from "next/dynamic";
import type { ThemeId } from "@/lib/themes";
import type { ExperienceMeta, ExperienceProps } from "../engine/types";
import WorldLoading from "../engine/WorldLoading";
import { meta as matrixMeta } from "./matrix/meta";
import { meta as webMeta } from "./web/meta";

// Which experience draws the world for each theme. Each is its own lazily loaded chunk (client
// only: there's no canvas on the server), so a page carries just the active theme's. Until a
// theme has its own (docs/theme-worlds/PLAN.md §6), it gets "web", the original 3D web.
const web = dynamic(() => import("./web"), { ssr: false, loading: () => <WorldLoading /> });
const matrix = dynamic(() => import("./matrix"), { ssr: false, loading: () => <WorldLoading /> });

export const EXPERIENCES: Record<ThemeId, ComponentType<ExperienceProps>> = {
  matrix,
  rustic: web,
  retro: web,
  minimal: web,
  "comic-strip": web,
  manga: web,
};

// Each experience's meta, readable without loading the experience.
export const META: Record<ThemeId, ExperienceMeta> = {
  matrix: matrixMeta,
  rustic: webMeta,
  retro: webMeta,
  minimal: webMeta,
  "comic-strip": webMeta,
  manga: webMeta,
};

// What draws the world when a theme's experience throws: the original web.
export const FALLBACK: ComponentType<ExperienceProps> = web;
export const FALLBACK_META: ExperienceMeta = webMeta;
