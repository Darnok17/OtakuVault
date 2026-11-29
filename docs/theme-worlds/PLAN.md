# Theme worlds: plan

The title world (`/{anime,manga,webtoons,novels}/[id]?world=1`) turns from one 3D web with six
colour schemes into **six separate experiences**. Each one reinterprets a title through its theme's
own metaphor. One shared engine runs underneath them, so every experience gets the same data,
links, accessibility, sound and performance safety for free. Every experience is its own world,
not a reskin.

| Theme | Experience | Metaphor in one line | Concept |
|---|---|---|---|
| Matrix | **The Construct** | A memory archive inside the machine: holograms built from light, records that decode in the air | [themes/matrix.md](themes/matrix.md) |
| Rustic | **The Codex** | A leather tome on a candle-lit desk: index, page flips, ink that writes itself, ink links between pages | [themes/rustic.md](themes/rustic.md) |
| Retro | **Late-Night Broadcast** | A wall of CRTs, each section a channel, and you push through the glass into the neon world behind it | [themes/retro.md](themes/retro.md) |
| Minimal | **One Red Line** | A typographic poster in deep space, with one unbroken red line that is your path through it | [themes/minimal.md](themes/minimal.md) |
| Comic Strip | **The Pop-Up Issue** | A colour comic whose panels pop up in 3D; characters burst out with speed lines and onomatopoeia | [themes/comic-strip.md](themes/comic-strip.md) |
| Manga Panel | **The Volume** | A black-and-white tankōbon read right to left; you travel through the gutters into ink-drawn panels | [themes/manga.md](themes/manga.md) |

This document covers the shared architecture, the cross-cutting rules and the phasing. The theme
files hold the creative concepts, and each one is complete enough to build from.

---

## 1. Where we are today

What exists, as of commit `c10df2e`:

- **Data.** `lib/title-graph.ts` builds a pure, serializable `TitleGraph` on the server from
  `TitleDetails`. The graph holds seven hubs (details/core, characters, cast, staff, franchise,
  similar, watch/read) of `WebNode`s. It is media-aware: print works have no cast, print staff
  groups are Creators/Assistants/Editing/Translation, Details shows publication facts in place of
  studios, and the watch hub is labelled "Read". Person webs (`personWeb`) are fetched on demand
  through `getPersonWorksAction` and cached in `useWorldPeople`.
- **Layout.** `lib/title-graph-layout.ts` is deterministic math, laying out web shapes per hub,
  plus camera framing against the overlay insets.
- **Shell.** `app/_components/world/TitleWorld.tsx` holds the URL state machine
  (`?hub` → `&node` → `&person` → `&work`, pushed with `history.pushState`, with Esc/back stepping
  out one level), the HUD div with the list actions and crumbs, the DOM focus panel and phone
  bottom sheet, the a11y nav of reachable nodes, the list marks (streamed promise + live
  `ENTRY_SAVED` events), the WebGL check, and the theme read through `useSceneTheme`.
- **Scene.** `WorldScene.tsx` is R3F: the core, hub orbs, instanced disc batches with a portrait
  atlas, fat lines, dust, UnrealBloom on the glowing themes, a camera rig with CameraControls, and
  the DOM `LabelLayer` projected per frame.
- **Theming.** `scene-theme.ts` maps CSS tokens to a `SceneStyle`. That style is the *only* thing
  that differs per theme today.
- **Entry.** `TitleDetail.tsx` renders `TitleWorld` when `?world=1`. The page renders per request,
  and marks are started, not awaited, and never go through a shared cache.

**The gap:** the per-theme surface is a dozen numbers. To reach the brief, each theme must own its
scene, camera, interaction model, transitions, typography and sound. There is also one **data gap**.
Character and staff *descriptions* (and birthdays, ages, native names, occupations) are not fetched,
but several concepts are built around them: the Matrix bio typing out, the Codex's page per
character, the Comic's caption boxes. Phase 0 adds an on-demand entity fetch for them.

---

## 2. Decisions

### 2.1 One location grammar, six renderings

The URL stays the single source of truth for *where you are*, and it is **theme-agnostic**:
`?hub=cast&node=va:95185&person=95185&work=pw:…`. A link shared from the Codex opens at the same
place in the Construct. Each experience maps the location to its own staging: in the Codex the
location `{hub: "characters", node: "char:1"}` is "the page for that character", and in the
Construct it is "that character's hologram, materialized".

Experience-local presentation state never goes in the shared params. That covers which spread
of a multi-page section is showing, camera free-look, and whether the index is open. It lives in
the experience, is reset on navigation, and goes into one optional `&view=` param only where a
deep link genuinely needs it (for example the Codex's index page).

### 2.2 Move the world to its own route

Recommendation: the world gets **`/[type]/[id]/world`**: `app/anime/[id]/world/page.tsx`, and the
same for manga/webtoons/novels.

- It gets its own layout, which drops the site chrome and goes full-bleed and immersive. It also
  gets its own `loading.tsx` that shows the experience's *pre-intro* shell instantly, and its own
  metadata/OG.
- The classic page stays lean, with no world code on its route.
- `?world=1` permanently redirects to `/world` (keeping `hub/node/person/work`), so old links keep
  working.
- Whether the world becomes the **default** view is a product decision, so it is one of the
  questions for the user (§9). The recommended path: the classic page stays canonical for crawlers
  and no-JS. Once the first two flagships ship, a per-viewer preference "Open titles as: World ·
  Page" is added, stored like the theme (cookie + localStorage + account column), and it defaults to
  *World* on devices that reach the `mid` tier.

### 2.3 Engine plus pluggable experiences

```
app/_components/world/
  engine/                         theme-agnostic, always loaded with the world route
    WorldShell.tsx                the root: providers, URL state, experience loader, overlays
    (lib/world-location.ts)       pure: resolve/serialize the location, step back (unit-tested; in lib/ so `pnpm test` runs it)
    use-location.ts               pushState/popstate binding (from TitleWorld today)
    entities.ts                   on-demand entity details (characters, staff) + person webs (from world-store)
    marks.ts                      page marks + live ENTRY_SAVED marks merge (from TitleWorld)
    outline/WorldOutline.tsx      the complete DOM equivalent of the world (a11y + no-WebGL + "text view")
    panel/FocusPanel.tsx          the DOM focus panel: content cards + placement/skin slots
    panel/cards/*.tsx             NodeCard, HubCard, PersonCard, EntityCard (from TitleWorld)
    hud/Hud.tsx                   the HUD div: crumbs, title, list actions, sound toggle, text-view toggle
    surfaces/                     DOM surfaces pinned to 3D: LabelLayer (from WorldScene) + PlaneSurface (matrix3d)
    director.ts                   transition director: from→to, interruptible timelines, panel/audio cues
    audio/bus.ts                  WebAudio bus: master, music/ambience/sfx/ui buses, unlock, mute persistence
    tier.ts                       performance tier + runtime governor
    motion.ts                     reduced-motion + "effects off" + photosensitivity guard
    assets.ts                     texture cache (CORS + cache-bust trick from WorldScene), image→pixels in a worker
    test-hooks.ts                 deterministic clock + window.__world stats (dev/test builds only)
  experiences/
    registry.ts                   ThemeId → () => import("./<theme>") (code-split per theme)
    web/                          today's WorldScene, moved as-is: the fallback experience
    matrix/  rustic/  retro/  minimal/  comic-strip/  manga/
```

**The experience contract** (sketch, finalized in Phase 0):

```ts
export type ExperienceModule = {
  default: React.ComponentType<ExperienceProps>;
  meta: {
    id: ThemeId | "web";
    panel: "side" | "sheet" | "surface";   // the panel's placement: engine side panel, phone sheet, or pinned to a 3D surface
    usesWebGL: boolean;                     // Minimal does not
    tiers: Tier[];                          // the tiers it supports; anything lower falls back (§4)
    intro: { full: number; short: number }; // seconds, for the director and the skip button
  };
};

export type ExperienceProps = {
  graph: TitleGraph;
  location: Location;                 // parsed from the URL
  go: (to: Location) => void;         // push a new location (the experience never touches history)
  back: () => void;
  marks: Marks;                       // per-user, null when signed out
  entities: EntityStore;              // .get(kind, id) → loading/ready/error; .person(id) → works
  director: Director;                 // register enter/exit/intro timelines; read the transition in progress
  audio: AudioBus;                    // cues and spatial sources; silent when muted
  tier: Tier;                         // "high" | "mid" | "low"
  motion: Motion;                     // { reduced, fx, flashSafe: true }
  surfaces: Surfaces;                 // register DOM labels and pinned DOM planes
  insets: Insets;                     // how far the overlays reach in, for framing
  onReady: () => void;                // first frame drawn; the engine drops the loading shell
};
```

Rules of the contract:

- **Experiences own** their scene (R3F canvas, or none), camera grammar, input handling, layout of
  the graph, transitions (as timelines handed to the director), sound design (as cues on the bus),
  diegetic decoration, and an optional skin for the focus panel.
- **The engine owns** the location, data loading, marks, the HUD, the focus panel's DOM and content,
  the outline, the keyboard grammar that every theme shares, audio policy, tier detection, reduced
  motion, error boundaries and the fallback chain.
- **Hard rules carried over:** readable labels go through the engine's DOM `LabelLayer` (never drei
  `<Html>`). The HUD is a `div`, not a `<header>`. Detailed cards live only in the DOM focus panel.
  Diegetic panels (the Codex page, the Construct's floating record) *are* that panel, positioned
  onto a 3D plane by `PlaneSurface` (a CSS `matrix3d` copy of the plane's transform, like
  CSS3DRenderer). The text stays real DOM text: selectable, translatable, readable by screen
  readers, in the theme's real fonts.
- **GL text** (MSDF/troika) is allowed only for decoration that has a DOM equivalent: code-rain
  glyphs, onomatopoeia, the title emblem, kana SFX. It is never the only place a fact lives.
- An experience may import from `engine/` and `lib/`, never from another experience. Shared GL
  helpers (the disc batch, fat lines, portrait atlas, post-processing presets) move to
  `app/_components/world/gl/`.

**Lazy loading.** The world route imports only the engine. `registry.ts` maps the active theme to
`next/dynamic(() => import("../experiences/<id>"), { ssr: false })`, a Client Component inside the
Client shell, which is the place the Next 16 lazy-loading guide says `ssr:false` must live. The
experiences share a vendor chunk of three/R3F. When the theme changes live, the engine loads the
new experience and keeps the old one rendering until the new one calls `onReady`, then crossfades.

**The fallback chain**, per load:

1. The theme's experience at the detected tier.
2. If it throws or fails to init (error boundary or WebGL context loss without restore), fall back
   to the `web` experience (today's world).
3. If WebGL is missing or the tier is `none`, show the outline as a styled **text view** with
   the theme's CSS. The exception is an experience with `usesWebGL: false` (Minimal), which still
   runs in full.

The `web` experience also serves any theme whose experience hasn't shipped yet, so every phase
ships on its own.

### 2.4 The transition director

Every location change is a **transition** `{ from, to, kind: "dive" | "surface" | "lateral" |
"cross-title" | "intro" }`. The director:

- asks the active experience for a timeline (built with GSAP, see §3) and runs it;
- fires named marks the engine listens to. `reveal` is when the focus panel swaps content and the
  live region announces. `land` is when the sound settles and the input unlocks;
- is **interruptible**: a new navigation mid-flight jumps the running timeline to its end (or
  reverses it on `back`), so fast clicking never queues animations;
- picks a **short** variant on reduced motion: a 150–250 ms crossfade or cut, never a camera flight;
- handles **cross-title** ("Fly to its world"): the outgoing exit timeline runs, then
  `router.push`, then the incoming world plays its *short* intro. A `sessionStorage` flag
  `ov-world-arrived` tells the new page it was reached from inside a world;
- handles the **intro**: the full version plays on the first world visit per session, the short one
  after that, and skip is always available (any key, click, or the HUD "Skip").

### 2.5 Entity details (data)

There is a new server action, `getEntityAction(kind: "character" | "staff", id)`, backed by
`lib/catalog/live.ts` with the same `cached()` and TTL as `getPersonWorks`. It returns:

- **character:** description (as paragraphs, spoilers kept as marked segments), native and
  alternative names, gender, age, date of birth, blood type, favourites, and the character's
  media roles beyond this title (for "also appears in").
- **staff:** description, native name, primary occupations, years active, home town, date of
  birth/death, language.

This is public catalogue data and safe to cache. It **never** includes list marks. Spoilers are
hidden behind a per-segment reveal in every experience. The Codex and the Construct fetch on focus,
and the engine prefetches on hover after 250 ms of dwell.

### 2.6 Libraries

Each one has to earn its place. "Experience" means the library loads only in the chunks that use it.

| Library | Where | Why it earns it |
|---|---|---|
| **three 0.187 / R3F 9 / drei 10** (have) | gl/, most experiences | Already in. Drei's `PerformanceMonitor`, `CameraControls`, `useFBO`, `MeshTransmissionMaterial` (Construct glass) and troika `Text` cover a lot. |
| **postprocessing + @react-three/postprocessing** | gl/post (shared by Matrix, Retro, Comic, Manga) | Replaces the hand-rolled UnrealBloom chain. It merges every effect into one fullscreen pass (cheaper on phones), and it ships Bloom, ChromaticAberration, Noise, Scanline, Vignette, Glitch, DepthOfField and an `Effect` base class for our own CRT, halftone, screentone and ink-outline passes. Pin versions compatible with R3F 9 and three 0.187 when adding. |
| **GSAP 3** (core + SplitText, ScrambleText, DrawSVG, CustomEase; all plugins are free since 2025) | engine/director, all experiences | Timeline authoring with labels, nesting, reverse and progress-seek, which is exactly what the director's interruptible enter/exit timelines need. It tweens GL uniforms and DOM in the same timeline. ScrambleText covers the Construct's decoding text, DrawSVG the Codex's ink and Minimal's red line, and SplitText per-glyph typing on real DOM text. framer-motion stays for ordinary React UI and isn't a fit for scene choreography. |
| **opentype.js** | rustic, manga (headings only) | Turns a heading into glyph outline paths, so ink can *write* it stroke by stroke (DrawSVG along the outline, then a wet fill). Loaded with the experience; fonts come from the existing next/font files (OFL). |
| **WebAudio, no library** | engine/audio | The bus needs a real graph: filters for the Construct's dive sweeps, `PannerNode` for spatial clicks, granular quill scratch, CRT hum synthesis. Howler would sit on top of WebAudio and hide it, and Tone.js (~90 KB gz) is only worth it for sequenced generative music, which no concept needs. The thin bus is about 300 lines: decoding, a voice pool, ducking and the unlock-on-gesture. |
| **Custom shaders, no library** | each experience | Page curl, glyph rain, hologram point clouds, screentone, Ben-Day/CMYK, CRT/VHS, ink wash and brush SDF are all small focused GLSL. A library adds nothing here. |
| **@huggingface/transformers + Depth Anything V2 Small** (desktop only) | matrix (holograms), loaded on demand | Real per-pixel depth from a portrait, so a hologram has true shape (nose, hair volume, shoulders) in place of the fake bas-relief. Runs in a worker on WebGPU, falling back to WASM. Only the **Small** model is allowed: it is Apache-2.0, while Base and Large are non-commercial. The model is self-hosted with remote model fetching turned off. Gated to desktop `high` tier only (§4.1); phones and every other tier keep the fake depth. |
| *Considered, not adopted* | | **Theatre.js**: an editor-studio workflow and a heavy runtime; GSAP timelines in code are reviewable in PRs. **detect-gpu**: fetches benchmark data from a CDN at runtime (an external request on every visit); our own heuristics plus a runtime governor are enough (§4). **KTX2/Basis**: only if GPU texture memory shows up as a problem; authored textures are few and small. |

---

## 3. Shared engine features

### 3.1 Keyboard grammar (every theme)

| Key | Meaning |
|---|---|
| Tab / Shift-Tab | Moves through the HUD, the visible targets (roving focus via the outline) and the panel |
| ← → ↑ ↓ | Move between sibling targets in the experience's own spatial order (the Codex: previous/next page; Manga: right-to-left, configurable) |
| Enter / Space | Dive into the focused target |
| Esc / Backspace | Step out one level (sheets and menus get Esc first, as today) |
| `T` | Toggles the text view (the outline as the main view) |
| `M` | Mute or unmute |
| `S` (during the intro) | Skip |

The experience supplies the spatial order of its targets (`targets(): {id, rect?}[]`). The engine
owns the focus ring, which is always a DOM ring drawn by the label layer over the target's
projected rect, plus the live-region announcements ("Characters, 24 entries", "Frieren, main
character").

### 3.2 The outline: a DOM equivalent for everything

`WorldOutline` renders the **whole** graph as nested landmarks and lists: title → sections →
entries → entity details → person webs. It uses real links (`<a href>` with the location query), so
it is crawlable, works without JS, and is navigable by screen readers in browse mode. Three uses:

1. It is always in the DOM and visually hidden until focused. Today's `.ow-a11y` grows into it.
2. **Text view** (`T`, or a HUD toggle) shows it as a fully styled page in the active theme's CSS.
3. It is the **no-WebGL / `none` tier** view.

Everything an experience shows that carries information must exist in the outline or the panel.
Each theme's PR checks this.

### 3.3 Focus panel

The engine keeps today's cards (NodeCard, HubCard, PersonCard, FranchiseProgress) and adds
`EntityCard` (description, facts, spoiler reveal, "also appears in"). Experiences can:

- pick a placement: `side` (today's desktop panel), `sheet` (the phone, always available), or
  `surface` (pinned to a 3D plane via `PlaneSurface`: the Codex's right-hand page, the Construct's
  floating record pane);
- supply a skin: a className and CSS file plus optional decorative slots (an illuminated drop cap,
  a scramble-in animation). The **content and order stay the engine's**. On phones every
  placement can fall back to the sheet.

### 3.4 Audio

- **Off until asked.** Nothing plays until the viewer turns sound on: browser autoplay policy needs a
  gesture anyway, and surprise audio is hostile. The HUD has a speaker toggle that pulses once
  during the intro ("sound available"). Whether sound defaults to on after the first opt-in is
  in §9.
- **Persisted per viewer**: `ov-world-audio = { on, volume }` in localStorage (wrapped in
  try/catch), and later an optional account column. It is never in a cookie the server reads, so it
  never affects caching.
- **Buses:** master → { ambience, music, sfx, ui }. Every SFX cue goes through a voice limiter
  (max N simultaneous) and a gentle master compressor/limiter, so "maximum volume" themes can't clip.
  The bus ducks ambience under the typing and writing loops.
- Asset budget: ≤ 1.5 MB per theme, Opus in WebM with an AAC fallback, loaded only after audio is
  turned on, and ambience streamed rather than decoded whole.
- **Non-essential by design:** nothing is communicated only by sound.
- Muting is instant, and the `visibilitychange` event suspends the context.

### 3.5 Motion and photosensitivity

- `prefers-reduced-motion` or the Settings "effects off" switch gives `motion.reduced`. Each
  concept defines its reduced version, and the shared rules are: no camera flights (cuts or
  ≤ 250 ms crossfades), no continuous ambient motion beyond slow opacity breathing, text appears
  whole, and intros collapse to a 1 s title card.
- **Always on, for everyone:** a photosensitivity guard (WCAG 2.3.1). No more than three flashes in
  any second; full-screen luminance flips (CRT power-on, the manga impact frame, static bursts) are
  capped in contrast and area. Glitch effects are rate-limited in `motion.ts`, and every experience
  calls the guard instead of rolling its own.

### 3.6 Assets

- **Portraits and covers** come from AniList's CDN, as today, through the existing CORS-plus-cache-bust
  loader, moved to `engine/assets.ts`. Image → pixel work (hologram point clouds, engraving
  pre-pass, dither) runs in a **worker** via OffscreenCanvas, so the main thread never stalls on
  `getImageData`. The images are the rights-holders'. The site already displays them; the worlds
  transform them only for display and never store derived copies.
- **Procedural first.** Paper fibre, parchment foxing, screentone, Ben-Day dots, CRT masks, glyph
  rain, candle flame, synthwave grid and ink bleed are all shaders, with no files.
- **Authored where it beats procedural:** a leather cover normal map, a few page-flip and VHS-mechanism
  sound samples, an SFX typeface for extruded onomatopoeia, and a handful of heraldic charge SVGs.
  - They live in `public/worlds/<theme>/…` with a `CREDITS.md` per theme that records the source,
    author and licence (CC0, OFL or our own only, nothing with attribution chains we can't honour).
  - `public/_headers` gets an immutable cache rule for `/worlds/*`, and the files are fingerprinted
    by name (`flip-a.3f2c.webm`). Workers static assets allow 25 MiB per file, far above anything
    planned.
- **Fonts**: the existing next/font families (all OFL). MSDF atlases for GL glyphs are generated
  at build time by a script (`scripts/world-msdf.ts`) and committed. Whether authored assets are
  OK at all is in §9.

### 3.7 Data, privacy, caching

- List marks stay **per-user and out of shared caches**, exactly as `worldMarks` does now: started
  per request, streamed as a promise, never inside `use cache`, never in the graph. The
  experiences receive marks only through `ExperienceProps.marks`. Person-web marks and entity
  details come from separate actions: entity details are cacheable, marks are not.
- The world route renders per request like the title page, since `lookup()` already awaits
  `connection()`. If the static shell is optimized later, the graph can be cached and marks keep
  streaming outside it.
- No analytics or external requests from the experiences: no CDN-fetched benchmarks, fonts,
  sounds or models. The depth model is served from our own origin, and the transformers.js
  settings forbid fetching from the Hugging Face hub. Portraits never leave the browser:
  depth runs locally.

---

## 4. Performance tiers and budgets

**Tier detection** (`engine/tier.ts`), decided once per visit and cached in sessionStorage:

| Tier | Typical device | How it's detected |
|---|---|---|
| `high` | Desktop or laptop with a discrete or recent integrated GPU | WebGL2, `hardwareConcurrency ≥ 8`, renderer string not on the low list (SwiftShader/llvmpipe/old Mali/Adreno ≤ 5xx), not a phone |
| `mid` | Recent phones, older laptops | WebGL2, and either a phone or 4–7 cores |
| `low` | Old phones, software GL, `saveData` | WebGL1 only, ≤ 4 cores, `deviceMemory ≤ 2`, `navigator.connection.saveData`, software renderer |
| `none` | No WebGL | No context, or the context was lost twice |

**Runtime governor:** drei `PerformanceMonitor` drops DPR first (1.75 → 1.25 → 1), then the
experience's own quality knobs (glyph count, post passes, shadow, RT resolution), and only then
the tier, with hysteresis. The viewer can pin a tier in Settings later.

**Budgets** (each theme PR reports them; `test-hooks.ts` exposes `renderer.info`):

| | high | mid | low |
|---|---|---|---|
| Target frame rate | 60 | 60 (≥ 45 floor) | 30 |
| Draw calls per frame | ≤ 150 | ≤ 80 | ≤ 40 |
| Triangles | ≤ 1.5 M | ≤ 400 k | ≤ 120 k |
| GPU texture memory | ≤ 192 MB | ≤ 96 MB | ≤ 48 MB |
| Post passes (merged) | ≤ 2 | 1 | 0–1 |
| DPR cap | 1.75 | 1.5 | 1 |

**Load budgets:**

- Engine JS on the world route ≤ 60 KB gz over today's shell.
- Shared three/R3F/drei/postprocessing vendor chunk ≤ 220 KB gz.
- Each experience chunk ≤ 120 KB gz, plus authored assets ≤ 2 MB fetched after first paint.
- First meaningful frame (the pre-intro shell) is instant from `loading.tsx`; the experience is
  interactive in ≤ 2.5 s on a mid phone over 4G.
- The intro never blocks input, and the HUD and outline work before the scene is ready.

---

### 4.1 Desktop-only ML depth

Matrix holograms get model-estimated depth (§2.6) only when **all** of these hold:

- the tier is `high`, and it isn't a phone or tablet (no coarse pointer as the primary input, and
  the viewport is wider than `PHONE_WIDTH`);
- `deviceMemory ≥ 8` where the browser reports it;
- `saveData` is off.

It also stays off when effects are off or reduced motion is on. It's an enhancement, so those
modes keep the cheaper path.

How it loads and runs:

- **Progressive.** The fake bas-relief draws first, every time. The model starts downloading
  only after the viewer opens their *first* hologram in a visit, never during the intro.
- **Swap.** When the depth map is ready (well under a second per portrait on a WebGPU desktop),
  the points ease from the fake depth to the real one over about 600 ms. It reads as the
  hologram "resolving", and it is instant under reduced motion.
- **Worker.** Inference runs in a dedicated worker. WebGPU is used when available, otherwise WASM
  with threads; if neither works, the fake depth stays.
- **Caching.**
  - The model files go in the Cache API after the first download, so later visits cost nothing.
  - The depth map for each portrait goes in IndexedDB (a 128×128 8-bit map is about 16 KB),
    keyed by portrait URL, and is capped by LRU.
  - Hover prefetch can compute the next pedestal's depth while the viewer is reading.
- **Budget.** The model is up to about 27 MB, a one-off and desktop only, and it doesn't count
  against §4's per-theme asset budget. Its worker and runtime JS sit in their own chunk
  (≈ 250 KB gz plus the WASM file), never in the Matrix chunk itself. The quantized Small model
  is the target. If one file exceeds the Workers static-asset limit of 25 MiB per file, either
  serve it from our R2 bucket on the same origin or pick the next-smaller quantization. Check this
  when it's added.
- **Settings.** There's a viewer setting, "Detailed holograms (downloads ~27 MB once)", next to
  the effects switch. It defaults to on wherever the gate passes, and turning it off clears the
  cached model.

## 5. Testing and verification

- **Unit tests** (`node --test`, as today): `location.ts` (parse/serialize/back/crumbs), the tier
  heuristics, every experience's *pure* layout module (Codex pagination and page numbering, comic
  and manga panel solvers, Minimal grid and line routing, Construct sector placement), the director's
  interrupt rules, the audio voice limiter.
- **Static checks**: `npx tsc --noEmit`, `pnpm lint` (React Compiler rules, so no mutation
  of props or state in render, and refs only outside render), and `pnpm test`.
- **Visual pass** (`scripts/world-shots.mjs`, committed in Phase 0): Playwright with headless Chromium
  and SwiftShader (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`, set up as in
  the local-testing notes). For each theme × {anime, manga} × {desktop 1440×900, phone 390×844} ×
  {overview, each hub, a node, a person web, reduced motion}, it:
  - sets the `ov_theme` cookie;
  - waits for `window.__world.ready`;
  - freezes the deterministic clock (`?worldclock=<seconds>`, honoured only in dev and test builds)
    so the frames are reproducible;
  - saves PNGs for human review and asserts that the canvas isn't blank (pixel variance).

  No pixel-diff gating, since GL output varies across drivers.
- **Behaviour e2e**: the keyboard path (Tab → arrow → Enter → Esc round-trips through every level),
  deep links (each level opens directly), back/forward, theme switch mid-visit, cross-title
  flight, and a throw inside the experience falling back to `web`.
- **Accessibility**: axe-core on the outline and the panel, the live-region announcements, the focus
  ring visible on every target, and the reduced-motion run with no camera movement (the camera
  matrices stay the same across frames during transitions).
- **Performance**: `window.__world.stats` (fps, draw calls, triangles, textures) logged per
  screenshot state, checked against the budget for the run's tier. SwiftShader fps is meaningless,
  so draw-call, triangle and memory counts are the gates. Real-device fps is checked by hand on one
  phone per flagship PR.
- **Ops**: only one `next dev`, on port 3003. If Docker is down, PGlite with pg_trgm stands in for
  Postgres. Schema changes (preferences) use `db:push`.

---

## 6. Phasing

Effort sizes are agent-thread units: **S** ≈ one focused thread, **M** ≈ 1–2, **L** ≈ 2–3,
**XL** ≈ 3–5, where a theme splits into a/b PRs. Each PR is mergeable on its own, and the `web`
experience covers anything not built yet.

| Phase | Scope | Size |
|---|---|---|
| **0. Engine** | The refactor of §2–3 with **no visual change**. Today's world becomes the `web` experience behind the registry. Includes the route move and redirect, `location.ts`, the director (web uses it for its existing flights), the outline + text view, the audio bus (silent: no cues yet), tiers/governor, motion guard, `getEntityAction` + `EntityCard` in the panel (visible in `web` too, a real win on its own), `gl/` extraction, `postprocessing` replacing UnrealBloom in `web`, GSAP added, test hooks + `world-shots.mjs`. | **L** (0a: route, location, outline, entities; 0b: director, audio bus, tiers, post, test rig) |
| **1. Matrix: The Construct** | The flagship. Matrix is the **default theme**, so most visitors see it first, and its technology (instanced GL, bloom, points) builds on what exists. 1a: the construct space, glyph rain volume, the cover-mosaic monolith intro, sectors, camera grammar, every hub's staging, transitions. 1b: holograms, the decoding record panel, sound design, phone and low-tier versions. 1c: desktop-only ML depth for holograms (§4.1). | **XL** (+ **S** for 1c) |
| **2. Rustic: The Codex** | The second flagship, chosen because it is the *least* like a web. It proves the engine generalizes: a DOM-surface hybrid, pagination, page-curl, ink. 2a: book, desk, candle, cover sigil, index, page flip and riffle, section and entity pages, ink links. 2b: ink-writing (opentype + reveal shader), the manga binding (right-to-left), the webtoon scroll, sound, phone single-page. | **XL** |
| **3. Manga Panel: The Volume** | Reuses the Codex's pagination and flip (right-to-left) and the post pipeline (screentone). Panel solver, gutter-flight camera, focus lines, brush SDF, kana SFX. | **L** |
| **4. Retro: Late-Night Broadcast** | The CRT wall with round-robin render targets, the push-through-the-glass transition, the synthwave inner world, foil cards, the CRT/VHS post pass, the remote-control grammar, synthesized hum and pads. | **L** |
| **5. Comic Strip: The Pop-Up Issue** | Reuses the Manga panel solver (left-to-right, colour) and the post pipeline (Ben-Day/CMYK). Pop-up parallax standees, extruded onomatopoeia, the guided-view camera. | **L** |
| **6. Minimal: One Red Line** | DOM + CSS 3D + SVG, no WebGL. The red-line router, typographic grid, 1-bit SVG-filter portraits, the journey poster. Cheapest, so it can go earlier if a quick win is wanted. | **M** |
| **7. Default view and polish** | The "Open titles as" preference and its default, the cross-theme cross-title flights, the final audio mix pass, the real-device performance pass, and removing or keeping `web` as the error fallback. | **M** |

Order rationale: Matrix comes first for reach. Rustic comes second because it stresses the engine
hardest, so any contract mistakes show up early, while only two experiences depend on it. Manga
follows Rustic and Comic follows Manga, because each reuses the one before. Retro is independent.
Minimal is cheap, so it can float.

### 6.1 What every phase prompt contains

Each future thread gets a prompt with these parts, in this order:

1. **Goal**: one paragraph, plus a link to this plan and the theme's concept file (or §2–3 for
   Phase 0). The concept file is the spec. Deviations are allowed when they're better, but they
   must be noted in the PR.
2. **Branch/base**: from `main` after the previous phase merged (`feat/world-<theme>`), as a
   draft PR, and linked.
3. **Engine contract**: where `ExperienceProps` lives, and what the experience may and may not
   import.
4. **Hard rules** (copy them verbatim):
   - DOM LabelLayer only, never drei `<Html>`.
   - The HUD is a div.
   - Detailed cards only in the DOM focus panel (diegetic placement through `PlaneSurface`).
   - React Compiler lint rules.
   - Marks per-user and out of shared caches.
   - Ranking, collection and browse pages are out of scope.
   - AniList has no magazine field, and manga characters carry the anime's VAs (filter by type).
   - The photosensitivity guard is mandatory.
   - Every fact must also be in the outline.
   - One `next dev`, on 3003.
   - `db:push`, not `db:migrate`.
   - PGlite if Docker is down.
   - Never put the user's details in external requests.
5. **Acceptance checklist**, taken from the concept file:
   - the intro (full/short/skip);
   - every hub's staging, for anime **and** print;
   - person webs;
   - cross-title;
   - the keyboard path;
   - the outline parity;
   - reduced motion;
   - phone;
   - low tier;
   - sound (on, off, muted persisted);
   - the budgets (§4) reported in the PR;
   - the "wow moment" working.
6. **Verification**: `npx tsc --noEmit`, `pnpm lint`, `pnpm test`, and `scripts/world-shots.mjs` for
   that theme, with the screenshots attached to the PR, including phone and reduced motion. Use
   test titles of both media: an anime with a large cast and a long franchise (for example Frieren
   or Gintama), a manga, a webtoon and a novel.
7. **Out of scope**: the other themes, engine changes beyond what the theme needs (any needed
   change goes in its own commit with a note), and the default-view switch.

Phase 0's prompt also lists "no visual change". Its acceptance is screenshot parity of `web`
against current `main` for all six themes, plus the new outline, text view and entity card.

---

## 7. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Six bespoke worlds become six maintenance burdens | Strict engine contract. Data, a11y, panel, marks and audio policy live once. Experiences are presentation only. The `web` fallback means a broken experience degrades rather than blocks. |
| A data or graph change ripples into six layouts | Experiences consume `TitleGraph` plus the entity store only. Layout modules are pure and unit-tested per experience. New graph fields are optional. |
| Phones melt | Tiers plus the governor, per-experience `low` versions specified in each concept, and real-device checks on the flagships. |
| Spectacle hurts usability (slow intros, hidden info) | Skippable intros, a short intro on repeat visits, the outline/text view, the director interrupting on input, and info parity checked per PR. |
| Copyright or trademark lookalikes (the Matrix film, specific comics) | Each concept avoids recreating identifiable film or comic imagery (no green-rain-on-monitors replicas, no phone-booth exits, no character mascots). Themes evoke genres, not properties. |
| Live theme switching mid-transition | The engine keeps the old experience until the new one is ready, the director cancels running timelines on unmount, and the location carries over. |

---

## 8. Glossary

- **Experience**: one theme's complete world implementation, loaded lazily.
- **Location**: `{hub, node, person, work}` from the URL. The same in every theme.
- **Surface**: a DOM element positioned to match a 3D plane (labels, diegetic panels).
- **Director**: the engine service that runs, interrupts and sequences transitions.
- **Tier**: `high` / `mid` / `low` / `none`, decided at load and adjusted by the governor.
- **Outline**: the complete DOM equivalent of the world.

---

## 9. Decisions from the user (2026-11-28)

1. **Default view:** once Matrix and Rustic ship (Phase 7), the world becomes the default on
   devices that reach the `mid` tier or higher. There is a per-viewer "Open titles as: World ·
   Page" preference, and the classic page stays canonical for crawlers, no-JS and low-end devices.
2. **Phone budget:** the budgets in §4 stand. Phones get the `mid` tier of the full concepts.
3. **Sound:** off for first-time viewers. Once a viewer turns it on, it stays on for them
   (`ov-world-audio`, per viewer).
4. **Order and assets:** Matrix goes first, then Rustic, as in §6. Small authored assets (CC0 or
   self-made audio, textures, OFL fonts, SVG charges) are allowed, with every source recorded in
   `public/worlds/<theme>/CREDITS.md`.
