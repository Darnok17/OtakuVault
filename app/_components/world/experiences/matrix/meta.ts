import type { ExperienceMeta } from "../../engine/types";

// Kept apart from the experience so the registry reads it without loading any 3D code. The
// record pane is the engine's focus panel pinned beside the target ("surface"; phones keep the
// sheet). Quality steps for the governor: 1 halves the rain and drops aberration and grain, 2
// turns post-processing off.
export const meta: ExperienceMeta = {
  id: "matrix", panel: "surface", usesWebGL: true, tiers: ["high", "mid", "low"], intro: { full: 5, short: 1.2 }, quality: 2,
  hint: {
    overview: "Aim at a doorway and click or press Enter to jack in · drag to look · scroll to move",
    inside: "Click or Enter to jack in · arrows to move between targets · drag to look · scroll to move · Esc to surface",
  },
};
