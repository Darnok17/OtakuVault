import type { ExperienceMeta } from "../../engine/types";

// Kept apart from the experience itself so the registry can read it without loading any 3D code.
// No intro of its own (the director lands the intro at once); its one quality knob is the bloom,
// at a cheaper setting first and then off.
export const meta: ExperienceMeta = {
  id: "web", panel: "side", usesWebGL: true, tiers: ["high", "mid", "low"], intro: { full: 0, short: 0 }, quality: 2,
};
