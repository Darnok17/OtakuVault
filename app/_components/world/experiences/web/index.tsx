"use client";

import type { HubId } from "@/lib/title-graph";
import type { ExperienceMeta, ExperienceProps } from "../../engine/types";
import WorldLoading from "../../engine/WorldLoading";
import { useSceneTheme } from "../../gl/scene-theme";
import WorldScene from "./WorldScene";

// The original title world: one 3D web of hubs and nodes, restyled per theme by its CSS tokens.
// Every theme's fallback until it has an experience of its own.
export const meta: ExperienceMeta = { id: "web", panel: "side", usesWebGL: true };

export default function WebExperience({ graph, location, person, marks, motion, go, back }: ExperienceProps) {
  const theme = useSceneTheme();
  if (!theme) return <WorldLoading />;
  return (
    <WorldScene graph={graph} theme={theme} focus={location} person={person} marks={marks} reducedMotion={motion.reduced} onBack={back}
      onFocus={(hub: HubId | null, node = null, p = null, work = null) => go({ hub, node, person: p, work })} />
  );
}
