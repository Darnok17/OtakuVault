"use client";

import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";
import { SplitText } from "gsap/SplitText";

// GSAP's plugins for the experiences that use them (docs/theme-worlds/PLAN.md §2.6), all free
// since 2025: SplitText for per-glyph typing on real DOM text, ScrambleText for the Construct's
// decoding text, DrawSVG for ink and the red line, CustomEase for authored curves. Imported only
// by the experiences that need them, so they never load with the engine.
gsap.registerPlugin(CustomEase, DrawSVGPlugin, ScrambleTextPlugin, SplitText);

export { gsap, CustomEase, DrawSVGPlugin, ScrambleTextPlugin, SplitText };
