import type { ThemeId } from "@/lib/themes";
import type { TitleGraph, WebNode } from "@/lib/title-graph";
import type { ListMark } from "@/lib/types";
import type { Tier } from "@/lib/world-tier";
import type { Location } from "@/lib/world-location";
import type { AudioBus } from "./audio/bus";
import type { Director } from "./director";
import type { Flash, Motion } from "./motion";
import type { TierView } from "./tier";

// The contract between the world's engine (this folder) and the experiences that draw it, one per
// theme (../experiences). The engine owns where you are, the data, the user's marks, the HUD, the
// focus panel and the DOM outline; an experience owns its scene, camera, input and transitions.
// See docs/theme-worlds/PLAN.md §2.3.

export type Marks = Record<number, ListMark> | null; // the signed-in user's list by AniList id; null signed out

// The open person web; works is null while it loads.
export type PersonView = { id: number; works: WebNode[] | null };

export type ExperienceProps = {
  graph: TitleGraph;
  location: Location;
  person: PersonView | null;
  marks: Marks;
  go: (to: Location) => void; // push a new location (experiences never touch history themselves)
  back: () => void; // one level up
  // Register a timeline per transition kind (dive, surface, lateral, cross-title, intro); the
  // director runs them, interrupts them, and fires `reveal` and `land` (engine/director.ts).
  director: Director;
  audio: AudioBus; // cues go on its buses; silent while sound is off (engine/audio/bus.ts)
  tier: TierView; // where the governor has the tier now: DPR ceiling and the quality step to honour
  motion: Motion; // { reduced, fx, prefersReduced } (engine/motion.ts)
  flash: Flash; // the photosensitivity guard: ask before every flash, flip or glitch
  clock: WorldClock; // frozen in screenshot runs (engine/test-hooks.ts)
  onReady: () => void; // call once the first frame is drawn
};

// frozen: the time (seconds) the world's ambient motion should show, or null when it runs.
// Transitions still finish under a frozen clock; only ambient motion stops.
export type WorldClock = { frozen: number | null };

export type ExperienceMeta = {
  id: ThemeId | "web";
  panel: "side" | "sheet" | "surface"; // where the focus panel goes on desktop (phones always get the sheet)
  usesWebGL: boolean;
  tiers: Tier[]; // the tiers it supports; below them, the world falls back (PLAN §2.3)
  intro: { full: number; short: number }; // seconds, for the director and the skip button
  quality: number; // how many quality steps the governor may take it down before dropping a tier
  // The hint line at the foot of the screen, at the overview and inside a hub; the web's own
  // ("Drag to orbit…") when left out.
  hint?: { overview: string; inside: string };
  // The experience places the focus panel in its scene itself on every viewport, phones
  // included (gl/plane-surface.tsx): no side panel and no bottom sheet covering the scene. The
  // panel's DOM, content and order stay the engine's, and everything on it is in the outline too.
  diegetic?: boolean;
  // Controls the experience adds beyond the shared keyboard grammar (PLAN §3.1), listed in the
  // outline under "Controls" so they're documented where keyboard and screen-reader users look.
  keys?: { keys: string; does: string }[];
};
