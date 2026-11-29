# Rustic: The Codex

> Ink on parchment, bound like a tavern codex.

## Metaphor

The title is a **book**, a leather-bound codex lying on an oak desk lit by one candle. Every
section is a chapter, and every character, voice, maker and related tale gets its own page. Links
between them are **ink**: words underlined in red iron-gall ink that you follow, and the book
flips to where they lead.

Other titles are **other books**: the franchise and the recommendations sit on a shelf behind the
desk, and flying to another world means taking that book down.

The binding follows the medium, which makes print media feel genuinely different:

| Medium | Binding | Reading |
|---|---|---|
| Anime | Western codex, leather, gold tooling | Left to right |
| Manga | Japanese stab-bound book (yotsume-toji), indigo cloth cover, silk thread stitching, washi pages | **Right to left**: the pages flip the other way |
| Webtoon | A **hanging scroll (kakejiku)** that unrolls *downward*, read top to bottom | Vertical |
| Novel | A quarter-bound octavo with marbled boards and a ribbon bookmark | Left to right |

All four share one page engine. The binding changes the geometry, materials, flip direction and
the frontispiece style.

## Intro (full ≈ 6 s, short ≈ 1.5 s, skippable)

1. **Darkness.** A match strikes (sound first), and the **candle lights**. Its flame flickers, the
   point light breathes, and the desk resolves out of black: wood grain, an inkwell, a quill, wax
   drips.
2. The camera rises over the closed book. On its cover the **title sigil** burns in: gold leaf
   pressed into leather, gleaming as the flame moves.
   - The sigil is generated from the title. A **monogram** of the title's initial sits in an
     ornamental cartouche, surrounded by **heraldic charges** chosen from the top genres, for
     example a sword for Action, a rose for Romance, a star for Fantasy, a mask for Drama and a
     skull for Horror. That is about 18 authored SVG charges, combined by a pure layout function.
   - The title is set in Cormorant small caps along the cartouche's lower arc.
3. **The cover opens** on its hinge (or, for a manga, from the other side), and the pages settle.
4. **Frontispiece**: the cover art as an **engraving** (the image rendered as line hatching in
   sepia ink) on the left. The title is on the right, written in ink stroke by stroke: native title
   above, romaji below, and a printer's line ("Animated by Studio X · MMXXIII", using real data in
   roman numerals).
5. A page turns to **the Index**.

The short intro opens the book directly at the Index. Under reduced motion it starts on the Index,
open, with the candle lit and steady.

## The Index (level 0)

A table of contents, illuminated:

```
                        ❦  Contents  ❦
   I.    Particulars ........................... iii
   II.   Dramatis Personae ..................... v
   III.  The Players ........................... xvii      (anime only)
   IV.   The Makers ............................ xxiii
   V.    The Chronicle ......................... xxxi
   VI.   Kindred Tales ......................... xxxv
   VII.  Where It May Be Found ................. xxxix     ("Where It May Be Read" for print)
```

- The page numbers are real. They come from the pure pagination module, so jumping is
  meaningful.
- **Hover** a line: a flourish of red ink underlines it (DrawSVG), the dotted leader darkens, and
  the quill's shadow passes over it.
- **Select**: the pages **riffle** quickly to the chapter (several fast flips, slowing as it
  arrives), and the chapter page settles.
- A **silk ribbon bookmark** hangs from the top of the book at every level. Clicking it returns to
  the Index (`&view=index`). The index is also level 0 in the location, so `?hub` absent = the
  Index.

## Chapters and pages

Each hub is a **chapter**. Its opening spread has an illuminated drop cap and the chapter title in
ink, plus a **chapter map** drawn as an ink diagram that summarizes the section. Each entry in it is
a link. Each node is its own **page** (sometimes a spread). Continuation pages are added when a
section has more entries than fit (pagination is deterministic).

| Hub | Chapter staging |
|---|---|
| **Particulars** (details/core) | A **ledger spread**. Genres appear as ribbons pressed under wax seals, and the stats as a ruled table in a clerk's hand (format, source, season, episodes, or for print the status, published run, chapters and volumes). Studios appear as "the workshop of …". The score is drawn as a hand-inked seven-pointed gauge. Tags are **marginalia**, small italic notes in the outer margin. The synopsis is set as the chapter's prose with a drop cap, and ink-writes on first open. |
| **Dramatis Personae** (characters) | The chapter map is a **family-tree style roll**: mains in large oval roundels across the top, supporting characters in smaller roundels on branches. Each roundel holds an engraved portrait. A character's **own page**: on the left, a full-height engraved portrait in an oval frame, the name in calligraphy, and the native name; on the right, their role, the description (entity fetch) with a drop cap, spoiler segments as **wax-sealed folds** (click to break the seal), and the facts (age, birthday, blood type) as a small table. The margin's "Voiced by" lists the actor's name in red ink, which is an **ink link** to their page in *The Players*. |
| **The Players** (cast, anime only) | A **playbill** per language ("As performed in the Japanese tongue"), with each actor paired to their characters by ink braces. An actor's page shows their portrait, name, native name, occupations, years active and description, plus their roles in this tale as ink links back to *Dramatis Personae*. **"Their other roles"** opens a fold-out **appendix leaf** (person web): a page that unfolds out of the book's edge in 3D, listing roles as a ledger with small roundels. |
| **The Makers** (staff) | A **guild register**. One section per craft, each with a woodcut craft mark: an eye for Direction, a quill for Writing, a lute for Music & sound, a brush for Animation & art. Print works use a quill for Creators, a brush for Assistants, spectacles for Editing and a globe for Translation. A maker's page mirrors a player's, and "Their other works" opens the appendix leaf. |
| **The Chronicle** (franchise) | A **gatefold**: the spread unfolds outward in 3D into a wide hand-drawn **map**. A road runs through towns, one per entry in story order, with side stories as paths off the road. This title is the town marked "Ye are here". Entries **in your list** carry a red wax seal stamped with the status glyph, and progress shows as how far along the road the ink is filled. Unstarted entries are drawn in faint pencil. Each town's name is an ink link to its page (format, year, relation, your status). The page's "Take down this book" control is the cross-title flight. |
| **Kindred Tales** (similar) | The **shelf** behind the desk comes into focus. Recommendations are book spines (titles on the spine, in their own colour from AniList), ordered by rank from left to right. Hovering a spine tips it forward, and selecting it pulls it out and opens it to its own index (cross-title). In the book itself, the chapter page lists them as a reading list with ink links, which keeps the path accessible. |
| **Where It May Be Found** (watch/read) | An **almanac page** of establishments: each external link is an entry with a small stamp-like device. Following one breaks a wax seal and opens the link in a new tab. |

### Ink links (navigation grammar)

- Any entity name on any page can be an **ink link** to that entity's page. Characters, actors,
  staff and titles appear on each other's pages, so the book becomes a hypertext.
- Following a link: the red ink line under the word **flows** toward the page edge (DrawSVG plus a
  wet-ink shader), the pages flip to the target (a riffle if it is far), and the target page's
  heading **writes itself**.
- The location changes accordingly, so back works and Esc returns along the path you came.
- Following an ink link is a lateral move in the location grammar (a sibling node in another hub).
  The director plays it as a flip.

## Interaction

- **Click** the right-hand page edge or corner to go forward, or the left one to go back (mirrored
  for manga). **Drag** a corner to curl the page by hand, letting go past the midpoint to complete
  the flip, so it feels physical.
- **← / →** flip pages within the chapter (mirrored for manga), **Enter** follows the focused ink
  link, and **Esc** goes up a level (page → chapter → index).
- **Scroll** gently tilts the book and moves the camera closer (≤ 15%) for reading. There is no
  free orbit. The book is the whole world, and the camera is a reader leaning in.
- **Hover**: ink links darken and bleed slightly, and the cursor becomes a small quill.

## Rendering approach (the key engineering idea)

**Rest in DOM, move in GL.**

- **At rest**, a page is real DOM: the focus panel content in the Codex skin, set in Alegreya and
  Cormorant, positioned exactly onto the page mesh with `PlaneSurface` (`matrix3d`). The text is
  crisp at any zoom, selectable and readable by screen readers. The page mesh underneath supplies
  only paper, illumination and shadow.
- **During a flip**, the leaving page and the arriving page are rasterized into canvas textures.
  A page compositor draws the same content with canvas 2D, using the loaded fonts (`document.fonts`)
  and a layout from the shared pagination module, so it matches the DOM. The pages flip as curled
  meshes, and on landing the DOM fades back in over 1–2 frames.
- The page-curl is a **cylinder-wrap vertex deformation**: a page grid of 48×32 segments. The
  curl axis moves across the page, and the radius shrinks with progress. Stiffness bends more at
  the corner when dragged, the back face shows the next page's texture, and a soft shadow is cast
  onto the page below, faked with a gradient on the underlying page.

## Motion and shader techniques

- **Paper shader**:
  - fibre noise (fbm) and foxing spots;
  - edge darkening and a deckle edge on washi;
  - normal perturbation from the noise for grazing candlelight;
  - and, for the manga binding, slight translucency (backlit fibres when a page is mid-flip).
- **Ink writing**:
  - Headings are converted to glyph outlines with **opentype.js**. Each glyph's contour is stroked
    with DrawSVG in reading order, and then the fill floods in with a wet edge.
  - Body text reveals per line through a mask that sweeps along the baseline at a
    handwriting-like pace, with a noisy wet edge, briefly darker while "wet" and drying lighter
    over 1.5 s.
  - The text is still DOM throughout: the mask is a CSS `mask-image` gradient driven by GSAP.
- **Engraving filter** for portraits and covers: in a worker, luminance drives line hatching
  (sinusoidal line field rotated per tone band). It is drawn sepia on transparent, then multiplied
  onto the paper.
- **Candle**: a flame billboard with a noise-scrolled shader, a flickering point light (two noise
  octaves, nothing strobe-like), and warm god-rays only on high. Dust motes drift in the light cone.
- **Leather and gold**: a leather normal map (authored, ≤ 512 KB) and the gold-leaf sigil as an
  emissive-free metallic material reflecting a tiny candle environment map.
- **Gatefold and appendix leaf**: hinged page meshes that unfold with springy GSAP eases.
- **Webtoon scroll**: a roller cylinder that unrolls the paper downward, with the scroll's lower
  rod as a weighted object. Scroll input unrolls further.

## Sound design

- **Ambience**: a soft fire and candle crackle, a quiet room tone, and an occasional distant
  wind.
- **Page flip**: 4–6 authored samples, randomized in pitch and gain, scaled with flip speed. The
  **riffle** is a separate sample, and the washi pages (manga) have a lighter, crisper set.
- **Quill**: a granular scratch loop whose rate and gain follow the ink-writing speed, with dips at
  word gaps.
- **Book open and close**: a leather creak and a thump. The **wax seal break** is a crack plus a
  crumble.
- **Scroll unroll** (webtoon): a paper slide with the rod's wooden knock.
- Optional and off by default: a solo lute or harp drone at very low volume, as the music bus.

## Phone

- **One page at a time**, held portrait: the book is seen from above with the spine at the left
  (right for manga), and the camera locked.
- Swipe to flip (with drag-to-curl), tap a link to follow it, and use the ribbon at the top for the
  Index.
- Diegetic placement is turned off: the page *is* the screen, a DOM page with GL only for the
  flips and the paper.
- The candle becomes a warm vignette, and its flicker becomes a slow 0.2 Hz breathing (or nothing
  under reduced motion).

## Low tier

The book is a flat spread: no curl mesh, with flips as a 2D CSS 3D `rotateY` of the DOM page, which
is cheap and still a flip. Shaders are replaced by a static paper texture, and engravings are
pre-rendered once in the worker.

## Reduced motion

- Flips become **crossfades** with a 120 ms paper-sound cue, and riffles become one crossfade.
- Ink is already written, and the candle is steady.
- The gatefold appears unfolded, and the scroll is already unrolled to the current section.

## Wow moment

The candle catches and the sigil burns gold into the leather. The book swings open. You hover
*Dramatis Personae* and the ink flourish swirls under it. You click, and the pages **riffle** with a
satisfying rush and land on the family tree. You choose the heroine: the page turns, her engraved
portrait sits in its oval, and her story **writes itself** in ink beside it as the quill
scratches. A red-ink "voiced by" in the margin leads, with one more flip, to the actor.

## Theme-specific acceptance

- Pagination is deterministic and unit-tested: page numbers in the Index match the real pages,
  and long sections continue onto extra pages.
- The DOM page and the GL page texture line up to within 1 px at rest, so the swap isn't visible.
- The manga binding flips right to left, and its ← / → are mirrored (configurable).
- The webtoon scroll works on phones.
- Every ink link has a matching outline link.
- Spoiler seals are keyboard-operable.
