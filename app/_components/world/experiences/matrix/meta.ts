import { CONTROLS } from "@/lib/construct-interact";
import type { ExperienceMeta } from "../../engine/types";

// Kept apart from the experience so the registry reads it without loading any 3D code. The
// record pane is the engine's focus panel standing in the world beside the target ("surface"),
// on phones too (diegetic: Matrix 1d, no sheet over the scene); its controls are listed in the
// outline (keys) and the HUD hint. Quality steps for the governor: 1 halves the rain and drops aberration and grain, 2
// turns post-processing off.
export const meta: ExperienceMeta = {
  id: "matrix", panel: "surface", diegetic: true, keys: CONTROLS, usesWebGL: true, tiers: ["high", "mid", "low"], intro: { full: 5, short: 1.2 }, quality: 2,
  hint: {
    overview: "Aim at a doorway and click or press Enter to jack in · drag to look · scroll or +/− to move",
    inside: "Enter to jack in · arrows to move · drag or Q/E to turn · scroll, pinch or +/− to move closer · Esc to surface",
  },
};
