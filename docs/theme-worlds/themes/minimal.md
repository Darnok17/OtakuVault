# Minimal: One Red Line

> Black, white, one red line.

## Metaphor

A Swiss typographic poster you can walk into. The world is a vast white field holding **black
typography as architecture**: giant set words, numerals and rules floating in planes at different
depths. Through all of it runs **one red line**, never broken, never duplicated. **The line is you.**
It is the cursor, the path and the history. Wherever you go, the line draws itself there, from where
you were. Zoom all the way out, and the line is a drawing of your whole visit.

Everything is restraint:

- one typeface (Space Grotesk), two weights, a strict 12-column grid;
- black at 100% and 40% opacity;
- white paper with a barely-there grain;
- red (the theme's single accent) used *only* for the line and for the one thing the line is
  touching right now.

## Built differently: no WebGL

Minimal is **DOM + CSS 3D + SVG**, with no three.js.

- The typographic planes are `div`s in a `preserve-3d` stage, and the camera is a CSS perspective
  transform on the stage, animated with GSAP.
- The red line is one SVG path in a full-viewport overlay, re-projected each frame from the 3D
  positions of the elements it threads (`getBoundingClientRect` of anchor points, batched), and drawn
  with DrawSVG.
- Portraits are `<img>` with an SVG filter (`feColorMatrix` to luminance, then `feComponentTransfer`
  to a threshold or ordered-dither look) for pure 1-bit black and white.

**Why:** the text is the real DOM text everywhere, so the outline and the scene are nearly the
same tree. The bundle is tiny (GSAP plus the experience), it runs on anything, and the type is
perfectly crisp. This is also the reference for how far "lite" can go while still feeling 3D:
deep-perspective parallax through letterforms is genuinely spatial.

## Intro (full ≈ 3 s, short ≈ 0.8 s)

1. Pure white. A **red dot** appears at the left edge, a third of the way down.
2. It **draws a line** across the screen with an easing that feels hand-pulled. As it passes,
   the title rises out of the paper in huge type above it, and the line becomes its underline.
3. The camera eases back. The title recedes into depth, and the section index appears as a column
   of numbered entries (`01 Characters 24`, `02 Cast 31` …) set on the grid at a nearer depth. The
   line drops from the title's underline and **ticks** the first index entry.

## Sections

The index is level 0: numbered entries, big numerals, the counts in 40% black. **The line moves to
whatever you hover**: it re-routes in right-angle segments along the grid, like an architectural
leader line.

Entering a section flies the camera *through* the giant numeral of that section (the "02" grows
past you), into its plane:

| Hub | Plane |
|---|---|
| **Core / Details** | An **information poster**. The score is a giant numeral (`87`) with a thin red bar measuring it. Genres are set in a weighted type scale (bigger = more central). The stats sit in a tight data column (format, source, season, episodes, or the print status, run, chapters and volumes). Tags are a dense paragraph of words separated by slashes. The synopsis is set as a single justified column (the panel, skinned). |
| **Characters** | A **contact sheet** grid of 1-bit portraits. Mains take 2×2 cells. Names are set below in small caps. The line goes around the hovered portrait's frame (a red rectangle traced in one stroke). Selecting one gives it the full width on the left with the description set beside it. |
| **Cast** (anime only) | **Two columns**: characters on the left, voice actors on the right, one language per column pair. Rows are ordered by character. **The line connects the selected pair** in a single horizontal stroke, so the cast hub's "links" become one line at a time. Pick the person web and the line runs off the right edge and draws into a new plane with their roles listed as a typographic filmography (year · title · as character). |
| **Staff** | A **credits block**, typeset like a film poster's billing block, grouped by role group with hairline rules. The selected person is in red. The person web is the same as for Cast. |
| **Franchise** | **The line becomes the time axis.** It runs horizontally across a long plane, with each entry a tick and a year label above it. This title is where the line thickens. Side stories hang below the axis on thin leaders. Entries **in your list** get a solid black tick; the user's progress isn't red (red is reserved for the line itself), so it is **the line's thickness**: thicker where you've completed. |
| **Similar** | **Concentric rings**, hairline circles around this title's name, with recommendations set on them: distance is rank. The line reaches out to the hovered one. |
| **Watch / Read** | A plain **list of sites**. The hovered link is underlined by the line, and selecting one sends the line **off the screen edge** before the new tab opens. |

### Print media

The index has no Cast entry. Details shows the publication run as a **row of ticks along the
line**, one per volume (or per ten chapters), filled black up to your progress. Staff is billed as
Creators, Assistants, Editing and Translation.

## Interaction grammar

- **Scroll moves you along the line.** Each level is a short scrollytelling sequence (index →
  section → entries) with snap points, so scroll alone tours the title.
- Click or Enter jumps straight to a target, and Esc goes back up. The keyboard follows the grid
  in reading order.
- Hover moves the line, which is the whole feedback. There is no glow, no scaling and no colour
  change except the red on the touched element.

## Transitions

- **Dive**: the camera flies through the section's numeral as the line draws ahead into the new
  plane.
- **Back**: the camera retreats, and the line **retraces** (un-draws) the last segment.
- **Cross-title**: the line runs to the screen edge and the page navigates. The new world's intro
  starts with the line entering from the opposite edge, so continuity is preserved across titles.

## The journey poster (signature feature)

The engine records the visit's path as the location history. **Zooming out past the title** (or
`Z`) reveals the whole field with **your path drawn as the one red line** through everything you
visited, a unique composition per visit. A "Save poster" action renders it to a PNG (SVG
serialized into a canvas) at A-series proportions with the title and date, kept per viewer and only
offered locally.

## Sound design

Near silence.

- A single soft **sine tone** follows the line while it draws, its pitch mapped to the line's
  speed. It is subtle, like a theremin trace.
- A dry paper **tick** on arrival, a low soft **pulse** on entering a section, and nothing else.
- No ambience, which is the point.

## Phone

A vertical poster. The line runs down the screen, and scrolling follows it naturally. The two-column
cast becomes stacked pairs joined by a short vertical red stroke. The journey poster works the same.

## Low tier

Minimal *is* the low tier. Under `none` (no WebGL) it still runs in full, so it is the one theme
whose full experience works without a GPU.

## Reduced motion

No camera flights: planes cut with a 200 ms opacity fade. The line appears already drawn at its
new position, with no retracing animation. Scroll snapping stays.

## Wow moment

After wandering through characters, a voice actor's other roles and the franchise timeline, you
press Esc back to the title and keep zooming out. The field opens up, and **your journey is one
continuous red line** sweeping through giant black letterforms, a poster nobody else will ever
have. You can save it.

## Theme-specific acceptance

- There is exactly one red element at any time, apart from the line itself.
- Line routing is a pure, unit-tested module (grid-orthogonal routes, no crossings through text
  where avoidable).
- The 1-bit filter keeps faces legible on five test portraits.
- The poster export is deterministic.
- CSS 3D performance on a mid phone: ≤ 120 composited layers.
