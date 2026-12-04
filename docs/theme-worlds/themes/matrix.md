# Matrix: The Construct

> Phosphor on black, with the code falling behind it.

## Metaphor

You have jacked into the machine's memory of this title. The world is a **construct**: a
boundless black volume with a faint receding floor grid. Data falls *through* it in volumetric
columns of glyphs that you move among, not a flat backdrop. Everything the machine knows about the
title is stored here as **memory**:

- **people are holograms**: point clouds of coloured light projected from pedestals;
- **records are text** that decodes in the air;
- **relationships are data streams** carrying packets between things.

It is a place that *remembers*, not a web of orbs.

Visual language:

- Phosphor greens (the theme tokens). Each person's own portrait colours bleed through faintly as
  "memory colour" inside the green, and that colour is the only thing that isn't green.
- Thin vector wireframes and additive light, with exponential depth fog to black.
- Bloom, a touch of chromatic aberration, and film grain.

## Intro (full ≈ 5 s, short ≈ 1.2 s, skippable)

1. **Black.** A DOM terminal line types with a block cursor:
   `> trace "Sousou no Frieren"`, then `found · anime · TV · 2023 · 28 episodes · 11 records`,
   using real data from the graph.
2. **Rain begins**, not on a backdrop but in 3D, columns falling past and around the camera.
3. **Assembly**. Glyphs peel out of the rain and fall into a grid of cells in mid-air. Each cell's
   glyph and brightness is sampled from the cover image, so the glyphs *settle into the cover* as a
   tall **memory monolith**: a glyph mosaic, slightly volumetric, with brighter glyphs extruded
   forward.
4. The camera pulls back and down. The title's romaji resolves under the monolith through
   ScrambleText (the DOM title in the HUD), and the **sectors** light up around it.

The short intro on repeat visits and cross-title arrivals skips step 1 and runs the assembly at 3×
speed. Under reduced motion the monolith simply appears and the title is static.

## Spatial structure

The monolith is the core and stands at the origin. The six sectors (characters, cast, staff,
franchise, similar, watch/read) are **rooms off a circular atrium**, one doorway each. Each doorway
is a frame of light with the sector's name in DOM labels (English + kanji) and a count. Details
isn't a room: it is the monolith's own readout, a set of rings and HUD gauges that wrap around it
when you focus the core.

Diving into a sector is a **descent**. The camera flies through the doorway and the rain
thickens into a tunnel, then opens into that sector's room. Each room has its own architecture,
described below.

## Sections

| Hub | Staging in the Construct |
|---|---|
| **Core / Details** | Focusing the monolith wraps it in **readout rings**. Genres are glowing bands circling it at different heights. The stats (format, source, season, episodes, score) are vertical gauges with ticking numerals. Studios (anime) or publication run/status/chapters/volumes (print) are labelled data blocks orbiting slowly. Tags drift as faint glyph strings farther out, labelled only up close. The synopsis decodes in the record pane (focus panel, `surface` placement beside the monolith). |
| **Characters** | **The Memory Hall.** Mains stand on raised pedestals in a semicircle facing you; supporting characters stand in receding rows of smaller pedestals. Each pedestal is dormant: a ring of light on the floor and a faint glyph silhouette (a low-res point preview). **Selecting one materializes the hologram** (the wow moment below). The record pane types out the name, native name, role, voice actors (anime only) and the entity description, with spoilers as `[REDACTED ▒▒▒]` blocks you click to decrypt. |
| **Cast** (anime only) | **The Relay.** Voice actors are broadcast nodes: small rotating transmitters with their portrait as a dithered bitmap on a floating panel, arranged in a ring per language. Each ring is a different glyph set in its streams: katakana for Japanese, Latin for English, Hangul, Cyrillic and so on for others. **Data streams** (curved tubes of travelling packets) run from each actor to the dormant holograms of the characters they voice, which sit in the room's centre. Selecting an actor brightens their streams and pulses packets to their characters. The person web is "trace signal": the camera rides the actor's outgoing stream out through the wall into a **side chamber** of their other roles, as small holograms on a ring, most popular nearest. |
| **Staff** | **The Source.** People who wrote the show's code. Each staff group is a **process column**: a vertical stack of floating text slabs (name, role, a dithered portrait chip) that scrolls slowly like a live log. Direction, Writing, Music & sound, and Animation & art are separate columns, and print works get Creators, Assistants, Editing and Translation. Key creators sit at eye level and are brighter. Their person web is the same side-chamber pattern, with works as small monoliths, each a mini cover-mosaic. |
| **Franchise** | **The Timeline Rail.** A long horizontal data rail recedes left and right through the rain, with every entry as a small monolith (its own cover-mosaic) standing on the rail in story order. This show is lit full height. Entries **in your list** are solid, with a status glyph and a progress fill rising up the monolith. Unstarted entries are wireframe. Side stories branch off on thinner rails above and below at their place in time, and media badges sit as small tags under each one. Moving along the rail is a dolly, not an orbit. |
| **Similar** | **Adjacent Constructs.** Through a wide window, other constructs stand on the horizon as distant monoliths. Distance is the rank, and the top recommendations are close enough to read. Hovering one shoots a thin beam from your position to it. "Fly to its world" runs the cross-title transition. |
| **Watch / Read** | **Exit Nodes.** A row of luminous ports in a wall, each labelled with its site (Trailer first). Selecting one opens it in a new tab after a short "connection established" decode in the pane. The trailer port previews a looping, low-res, green-tinted YouTube thumbnail, shown as an image and never autoplayed. |
| **Person webs** | Side chambers, as described above: one per person, reached along a stream and stepped out of with Esc. A work inside one is a small monolith or hologram with the same card. |

### Print media

- Manga, webtoons and novels have **no Relay** (the cast hub is absent).
- Characters are **silent memories**: their record shows no voice line. AniList's anime VAs on
  manga characters are already filtered out.
- The Source's columns become Creators, Assistants, Editing and Translation.
- The monolith's readout shows a **volume stack**: a column of glowing slabs, one per volume (or
  chapters in tens), filled up to the user's progress if it is in their list.
- For **novels**, the cover-mosaic uses *text glyphs from the title's own synopsis* in reading
  order, so the cover is literally written in its own words. That is a small, lovely
  differentiation.

## Interaction grammar

- **Look and move, not orbit.** Drag (or the arrow keys when nothing is focused) turns the head
  within a clamped cone, and scroll or pinch dollies along the room's authored rail. There is no
  free orbit: each room is staged for its camera.
- **Targeting.** Hovering, or arrow-key focus, snaps a **reticle**: four corner brackets drawn by the
  label layer around the target's projected rect. The target's label scrambles in, and a soft
  click plays.
- **Click or Enter** "jacks in" to the target, which means dive. **Esc** surfaces, and so does
  clicking empty space (as today).
- In the Memory Hall, ← and → walk from pedestal to pedestal and the hologram follows.

## Transitions

- **Dive**: the target's doorway or object fills the view, the surrounding rain accelerates into
  streaks (motion-blurred glyph columns), and a short white-green iris opens onto the new room.
  The surface-back path is the same in reverse, with the rain decelerating upward.
- **Lateral** (sibling to sibling in a room): a camera glide along the rail, ≤ 600 ms.
- **Cross-title** ("Fly to its world"): the whole room **dissolves into glyphs**. Every
  surface's pixels convert to falling glyph particles (a dissolve shader that samples the frame
  into instanced glyphs). The new page loads behind the fall, and its monolith assembles from the
  same falling glyphs.

## Motion and shader techniques

- **Volumetric glyph rain**: an instanced quad per glyph (≈ 40 k on high, 12 k mid, 3 k low) with an
  MSDF glyph atlas (half-width katakana, digits, Latin) built by `scripts/world-msdf.ts`. Columns
  live in world space in a cylinder around the camera. Each instance has a head brightness and a
  decay trail in the vertex shader, and the glyphs swap over time through a per-instance hash. Depth
  fog and size attenuation keep it volumetric.
- **Cover-mosaic monolith**: the cover is downsampled in a worker to a grid (for example 48×72). Each
  cell's luminance picks the glyph density and brightness, and its hue gives a 15% "memory colour"
  mix. Instances are extruded on z by luminance. On assembly the cells tween from rain positions to
  grid positions, with per-cell delay by noise.
- **Holograms**: the portrait is sampled in a worker into points (≈ 20 k on high, 6 k mid). Depth
  comes from a **fake bas-relief**: luminance, plus a radial "face bulge" centred on the top-third
  centre (where AniList portraits put faces), plus a blurred-luminance base. That gives a convincing
  relief without ML, and it is the depth on every phone and every non-`high` device. **On desktop
  `high` tier**, a Depth Anything V2 Small model (PLAN §2.6, §4.1) estimates real depth in a worker
  after the first hologram is opened. When the map arrives, the points ease from the fake relief
  to the real shape over about 600 ms, so the hologram visibly "resolves" (hair gains volume, the
  face turns properly 3D). Depth maps are cached per portrait, so the next visit is instant. The
  real depth also allows a gentle parallax turn of about ±25° as the camera moves, where the fake
  relief only holds up at about ±12° before it looks flat. The points are coloured from the portrait, mixed toward phosphor. The shader
  adds horizontal scanline banding scrolling upward, a per-point shimmer, and an occasional
  rate-limited glitch band that offsets a slice (through the photosensitivity guard).
  - The **projector**: a volumetric cone from the pedestal (an additive cone mesh with a fresnel and
    a noise-scrolled density shader), plus **rays**: thin additive lines from the pedestal to
    random points on the hologram, re-picked a few times per second.
- **Data streams**: TubeGeometry along CatmullRom curves, with a dashed-packet shader driven by time
  and the glyph set per language.
- **Post** (postprocessing): Bloom (mipmap blur), subtle ChromaticAberration at the screen edges,
  Noise (film grain, 0.04), and a Vignette. On mid the CA is dropped, and on low there is only bloom
  at quarter resolution, or none.
- **Record pane**: real DOM through `PlaneSurface`, tilted about 12° toward the camera beside the
  target, skinned as a thin green frame with a scanline overlay. Text enters with GSAP ScrambleText
  per line, synced to a typing sound. Selection and copy work.

## Sound design

- **Ambience**: a server-room bed (filtered brown noise plus a 55 Hz hum with a slow LFO) and a
  very low, slow pad (two detuned sines a fifth apart).
- **The rain**: a granular field of tiny clicks, randomized in pitch, spatialized around the
  listener by `PannerNode`, with density following the rain.
- **Hover and target**: a short sine blip, pitched by the node's weight (mains higher).
- **Dive**: a downward filter sweep with a bass drop as the iris opens. **Surface** is the
  reverse.
- **Hologram materialize**: a rising digital sweep, a bit-crushed shimmer tail, and a soft
  "lock" thump.
- **Record typing**: soft key clicks matched to ScrambleText's resolve rate, under which the
  ambience ducks.
- **Cross-title**: the falling-glyph whoosh sweeps out, then a resolve chord on arrival.
- Assets are mostly synthesized in WebAudio, plus about 3 short recorded clicks and thumps (CC0 or
  our own).

## Phone

- **An elevator, not an atrium**: the sectors are floors of a vertical shaft. Swiping vertically
  moves between floors, and tapping enters one.
- Inside a room, the hologram or object takes the upper ~55% of the screen and the record pane
  stands in the world just under it (Matrix 1d: no bottom sheet; see "Matrix 1d" below).
- The Memory Hall becomes a horizontal carousel of pedestals.
- Mid tier: 12 k rain, 6 k hologram points, DPR 1.25, no CA.

## Low tier

The rain is drawn as 3 k glyphs on screen-space planes. Holograms become a scanline-shaded
portrait billboard in place of points, the monolith is a 24×36 mosaic, and the streams are plain
lines.

## Reduced motion

- The rain is frozen as a static glyph field with slow opacity breathing.
- There are no flights. Rooms cut, with a 200 ms green fade.
- Holograms appear fully formed and still, with no glitch bands, and the record text appears whole.
- The assembly intro is replaced by the finished monolith.

## Wow moment

You click a character in the Memory Hall. The rain around the pedestal **stops mid-fall**. The
nearest glyphs are pulled sideways into the projector beam, and the cone blooms on. The glyphs
burst into thousands of coloured points that **build the character's hologram in 3D**, bottom to top
along the scanlines. Rays flicker from the base, and the figure turns slightly toward you. Beside
it, their record **decodes in the air**, line by line, while the ambience ducks under the soft
typing.

## Theme-specific acceptance (on top of the shared checklist)

- The cover-mosaic is recognizable at a glance on five test covers.
- A hologram reads as *that character* on five portraits, including a dark-haired one on a dark
  background (the luminance-depth edge case: add a rim term from the portrait's alpha or edge
  detection).
- No more than 3 glitch bands per second, through the guard.
- ML depth (desktop `high` only):
  - It never loads on phones, lower tiers, `saveData`, effects off or reduced motion.
  - The fake depth shows first and the real depth eases in.
  - There are no requests outside our own origin.
  - The second visit uses the cached model and depth maps.
  - The "Detailed holograms" setting turns it off and clears the cache.
- The novel synopsis-glyph mosaic works.
- The Relay's glyph set changes per language.

## Matrix 1d: clarity and handling

- **Memory colour.** Covers, portraits, holograms (points and the low tier's billboard) and the
  record's own images keep their real colours under one green tint (`lib/construct-color.ts`:
  `out = (1 − s)·c + s·g·lum(c)`, s = 0.38, brightness kept exactly). The rain, the grid and the
  chrome stay plain green. The same matrix drives the shaders, the cover sampling and an SVG
  `feColorMatrix` on the record pane.
- **One layout per section** (`lib/construct-layout.ts`): Details is rows (gauges left, data
  blocks above them, genre chips along the base, no rings or orbits); Characters puts the mains
  in a raised arc and the supporting cast on stepped tiers; Cast is a grid (characters in front,
  one row per language behind, each voice behind their character, streams calm until aimed);
  Staff is one block per role; Franchise has one side-story lane; Similar ranks in tiers of
  1, 2, 3…; Watch groups ports by kind (trailer, streaming, official, catalogues).
- **Handling** (`lib/construct-interact.ts`): a hovered or keyboard-aimed thing lifts and turns
  toward you; drag or Q / E (or [ / ]) turns the open hologram or a cover, within what its
  relief bears; scroll, pinch or + / − move closer (dolly along an inward rail, zoom elsewhere);
  things wake as you approach; keyboard aim along a sideways row glides the camera; moves between
  things glide back through the room. Reduced motion: nothing moves by itself (cuts), turning and
  zoom still work, at once.
- **The record stands in the world, on every viewport.** For the Matrix only, the hard rule
  "detailed cards only in the DOM focus panel" is met by the focus panel placed diegetically
  through `PlaneSurface` beside (desktop) or under (phones) its target, with no panel or sheet
  covering the scene (`meta.diegetic`). It stays real DOM text (selectable, translatable, read by
  screen readers, the live region still announces it), every fact stays in the outline and the
  text view (T), and the controls are listed in the HUD hint and the outline (`meta.keys`).

