# Manga Panel: The Volume

> Ink, halftone and gutters. Read it like a page.

## Metaphor

The title is a **tankōbon**, a black-and-white manga volume. You read it **right to left**. The
pages are made of panels, and the white **gutters** between panels are the corridors you travel
through. The camera glides down the gutters, and every panel is a **window into an ink-drawn 3D
space**: the section behind it, rendered in screentone and brush.

The drama is emotional, not loud. It uses:

- **focus lines** (集中線) converging on what matters;
- **sparkle tones** and flash backgrounds for reveals;
- **kana sound effects** brushed huge across the page (ドン, ゴゴゴ, シーン);
- tategaki (vertical) Japanese text as decoration. Readable info stays horizontal in English.

Visual language: pure black ink on off-white manga paper. Screentone dots and line-tones give the
greys. Panel borders are brush strokes, and the typography is Bangers and Comic Neue from the
theme, with Noto Sans JP for the kana and kanji. The only colour is a rare **colour insert page**,
the reserved treat described below.

This is *not* the Comic Strip theme: see that file's contrast note.

## Intro (full ≈ 5 s, short ≈ 1.2 s)

1. **A blank page.** Brush strokes **paint the panel borders** one at a time, right to left and top
   to bottom. Each stroke is a dry-brush SDF with bristle streaks, and each one swishes.
2. The cover art is **inked into the largest panel**: converted to screentone, it appears as if
   toned in. Line-tones lay in first, then the dot tones, then the solid blacks.
3. The **native title** is brushed vertically down the right edge in big calligraphic strokes,
   with the romaji in a small horizontal caption. A chapter title card appears: `第1話`, then the
   English title.
4. A soft **"シーン…"** (the "silence" SFX) fades in the corner. The page is level 0.

The short intro starts with the page already drawn; only the title brush stroke animates.

## Structure

Level 0 is a **spread** (two pages, right page first) laid out by the shared panel solver,
*mirrored* to right-to-left with manga-style diagonals and a few borderless bleed panels. Each
section is a panel with its preview in ink, plus a narration box holding the name and count. The
**reading order is shown subtly** by the panel numbering (small numbers in the gutters, a nod to
storyboard thumbnails).

**Diving into a panel**: the camera slides along the gutters (a white corridor between brushed
walls) to the panel, then **through it** into its 3D ink space.

| Hub | Inside the panel |
|---|---|
| **Core / Details** | The **data page** (like a volume's trivia or profile page). A ruled profile box holds format, season, episodes, studios (or the publication run, status, chapters and volumes, with a "連載" stamp). Genres are brushed hanko-style stamps. The score is a hand-drawn star meter. Tags are tiny side notes in the margin. The synopsis is set as **narration boxes** in the panel. |
| **Characters** | **登場人物紹介, the character introduction page** found at the front of many volumes. Mains get large toned portraits with name boxes (the vertical kana or kanji name decorative, the romaji readable), supporting characters a grid of small ones. Selecting one gives a **full-bleed dramatic panel**: focus lines converge on them, the background screentone ripples outward, a **sparkle tone** blooms, and their name is brushed across the panel. Their description arrives in **narration boxes**, spoilers as a **black-taped** box (click to peel). Role, age and birthday sit in a small profile box. |
| **Cast** (anime only) | **声の出演, the voices.** The character on one side, the voice actor on the other, linked by a **"telepathic" balloon tail**: a wavy, electric tail from the actor's balloon to the character, the manga convention for a voice from elsewhere. Each language is a page tier. The person web is the actor's **"other roles"**: a new spread, one small panel per role. |
| **Staff** | **あとがき, the afterword page**: the loose, sketchy page at the back of a volume, in a mangaka's hand. Staff are drawn as **ink-sketch** versions of their photos (a pencil-line shader) with handwritten-style role labels, grouped by Direction, Writing, Music & sound and Animation & art (or Creators, Assistants, Editing and Translation for print). Key creators are drawn bigger, at the top. |
| **Franchise** | **The shelf of volumes**: a row of tankōbon **spines** (numbered, with the title brushed vertically) in story order, with side stories as thinner spines in a second row. Entries **in your list** have a ribbon bookmark sticking out, its height showing progress, and completed ones carry a 読了 ("finished") hanko stamp. Unstarted spines are drawn in light pencil line. Pulling one out is the cross-title flight. |
| **Similar** | **The back-of-volume ad pages** ("If you liked this…"), with small cover panels in screentone ordered by rank. |
| **Watch / Read** | **奥付, the colophon page**: the small printed block at the end of a book, with each external link as a line of the colophon. It is quiet and precise. |

### Print media (this theme's natural habitat)

- **Manga**: the core reads exactly as described, with no Cast panel.
- **Webtoon**: the world becomes a **vertical long strip**. Panels stack top to bottom with wide
  white gaps, the camera scrolls *down* (no page flips), and this is the one medium where the
  **colour insert** is the default: webtoons are in colour, so screentone gives way to flat
  digital colour plus tone.
- **Novel**: the world is a **light novel**: the same volume, but most panels are **text pages**
  (vertical-set decorative Japanese body with English horizontal readable text), with
  illustrations as occasional full-page inset plates.
- **Anime**: a **film comic** (anime comic): panels feel like frames from the show, with the cover
  and character art toned in.

## The colour insert

Opening a **main character** for the first time in a visit turns that page into a **colour
insert**. For the length of the reveal, screentone floods into the character's own palette (from
their portrait) before settling back to ink. It is the reserved treat, used once per character.

## Interaction grammar

- The reading order is **right to left**: ← goes to the *next* panel and → to the previous one.
  The HUD hint says "Reading right to left · swap", with a toggle that mirrors the arrows for people
  who prefer them the other way. The preference is stored per viewer.
- **Scroll** gives a guided view panel by panel, along the gutters. Click jumps to a panel.
- **Page turn**: Page Down, a click on the page's left edge (the next page), or drag. It uses the
  shared page-curl from the Codex, flipping right to left, with a thinner and slightly translucent
  paper.
- Esc pulls back out of a panel into the gutter, then out to the spread.

## Transitions

- **Dive**: a gutter glide, then a push through the panel border, then focus lines converge as
  the inner space resolves.
- **Back**: the camera pulls back through the border, and the panel's ink **dries** (desaturates
  to line) as it recedes.
- **Lateral**: an **ink wipe**, a brush stroke sweeping across that reveals the next panel behind
  it.
- **Cross-title**: the volume closes and the next volume's cover is brushed in.
- **Impact frame**: used *once per dive* at most, as a flash-white frame with the subject in black
  silhouette, held 2 frames and capped in luminance change by the photosensitivity guard. It is
  never repeated, and it is off under reduced motion.

## Motion and shader techniques

- **Screentone pass** (a custom postprocessing `Effect`, the manga counterpart to Comic's Ben-Day):
  - map luminance to one of several **tone types**: a fine dot screen at 45°, a line-tone, a
    gradient tone, or solid black;
  - the dot size follows luminance;
  - patterns are in **screen space** (like real tone sheets) but anchored per object to prevent
    swimming when the camera moves (object-space UVs per mesh).
- **Ink outlines**: Sobel on depth and normals plus noise for a brush jitter, and line weight
  scaled by depth (nearer is heavier).
- **Brush SDF strokes** for the panel borders, the kana SFX and the title. Strokes are authored as
  centre-line splines with pressure, rendered as SDF ribbons, and the dry-brush texture comes from
  noise along the stroke. They animate by a reveal parameter along the spline.
- **Focus and speed lines**: procedural polar shaders. Focus lines converge on the target's
  projected position.
- **Ink-sketch** filter for the staff (the afterword): edge detection plus hatching at low density.
- **Gutter camera**: a spline path through the gutter network computed by the panel solver, so
  the camera moves like a reader's eye.

## Sound design

- **Ambience**: a quiet room, the distant city at night, and soft rain on a window (optional, low).
- **Brush**: swishes on stroke reveals, randomized, with the speed matching the stroke.
- **Page turn**: light paper (different from the Codex's thick vellum).
- **Kana SFX stingers**: each SFX has a matching, stylized sonic stinger. ドン is a deep taiko-like
  hit, ゴゴゴ a low rumble swelling, and シーン an airy tone that is almost silence.
- **Reveal**: the sparkle tone gets a soft glassy shimmer, and the colour insert a gentle swell.
- Restraint is the rule: the sound is like the margins of a page, not a soundtrack.

## Phone

**One page at a time**, guided panel to panel by swipe in reading order (right to left: swiping
right advances, mirrored on toggle). The webtoon long strip is native to phones, with vertical
scroll. The panel is the sheet, skinned as a narration box.

## Low tier

The screentone pass runs at half resolution with a single dot type. Brush strokes are pre-rendered
SVG with DrawSVG in place of SDF ribbons. There is no 3D inside panels; they show flat toned
illustrations (portraits toned in a worker).

## Reduced motion

No focus-line animation (static lines), no impact frames, and no gutter glides (panels crossfade
in place). Ink is already dry, brush strokes are already painted, and the colour insert is a static
colour version of the panel.

## Wow moment

You choose the protagonist on the character page. The camera slides along the white gutter, then
**pushes through the panel border**. Focus lines rush inward, the background tone ripples like
water, and with a deep **ドン!** the page floods into colour for the length of a breath. Her name is
brushed across the panel in one stroke, and the ink settles back to black and white as her story
fills the narration boxes.

## Theme-specific acceptance

- The reading direction is right to left by default, with the mirror toggle persisted per viewer.
- Screentone does not swim during camera moves.
- The impact frame passes the guard.
- The novel and webtoon modes are distinct.
- Decorative vertical text is `aria-hidden`, with a readable English equivalent in the panel and
  the outline.
