import type { ThemeId } from "@/lib/themes";
import type { TitleGraph, WebNode } from "@/lib/title-graph";
import type { ListMark } from "@/lib/types";
import type { Location } from "@/lib/world-location";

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
  motion: { reduced: boolean };
  go: (to: Location) => void; // push a new location (experiences never touch history themselves)
  back: () => void; // one level up
};

export type ExperienceMeta = {
  id: ThemeId | "web";
  panel: "side" | "sheet" | "surface"; // where the focus panel goes on desktop (phones always get the sheet)
  usesWebGL: boolean;
};
