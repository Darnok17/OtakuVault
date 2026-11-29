"use client";

import type { HubId } from "@/lib/title-graph";
import type { ExperienceProps } from "../../engine/types";
import WorldLoading from "../../engine/WorldLoading";
import { useSceneTheme } from "../../gl/scene-theme";
import WorldScene from "./WorldScene";

// The original title world: one 3D web of hubs and nodes, restyled per theme by its CSS tokens.
// Every theme's fallback until it has an experience of its own.
export { meta } from "./meta";

export default function WebExperience({ graph, location, person, marks, motion, go, back, director, tier, clock, onReady }: ExperienceProps) {
  const theme = useSceneTheme();
  if (!theme) return <WorldLoading />;
  // The web keeps its original motion rule: only the OS setting stops its camera and clusters.
  return (
    <WorldScene graph={graph} theme={theme} focus={location} person={person} marks={marks} reducedMotion={motion.prefersReduced} onBack={back}
      onFocus={(hub: HubId | null, node = null, p = null, work = null) => go({ hub, node, person: p, work })}
      director={director} frozen={clock.frozen} dpr={tier.dpr} quality={tier.quality} onReady={onReady} />
  );
}
