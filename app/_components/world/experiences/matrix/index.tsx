"use client";

import { useEffect, useState } from "react";
import { distinctGlyphs, synopsisGlyphs } from "@/lib/construct-mosaic";
import type { ExperienceProps } from "../../engine/types";
import WorldLoading from "../../engine/WorldLoading";
import { useSceneTheme } from "../../gl/scene-theme";
import Construct from "./Construct";
import { buildGlyphAtlas, type GlyphAtlas } from "./glyphs";
import "./matrix.css";

// Matrix: The Construct (docs/theme-worlds/themes/matrix.md). Waits for the theme's tokens and
// its glyph atlas (drawn from the theme's own fonts; a novel's also holds its synopsis glyphs),
// then hands over to the scene.
export { meta } from "./meta";

export default function MatrixExperience(props: ExperienceProps) {
  const theme = useSceneTheme();
  const { graph } = props;
  const [atlas, setAtlas] = useState<{ key: number; atlas: GlyphAtlas } | null>(null);
  useEffect(() => {
    let live = true;
    const extra = graph.entryType === "novel" ? distinctGlyphs(synopsisGlyphs(graph.synopsis, 4000), 130) : [];
    buildGlyphAtlas(extra).then((a) => { if (live) setAtlas({ key: graph.anilistId, atlas: a }); else a.texture.dispose(); });
    return () => { live = false; };
  }, [graph]);
  useEffect(() => () => atlas?.atlas.texture.dispose(), [atlas]);
  if (!theme || !atlas || atlas.key !== graph.anilistId) return <WorldLoading />;
  return <Construct {...props} theme={theme} atlas={atlas.atlas} />;
}
