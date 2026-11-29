# Ready-to-paste phase prompts

Each prompt follows the structure in [PLAN.md §6.1](PLAN.md#61-what-every-phase-prompt-contains).
Fill in `<…>` and paste it into a new thread. Phases 1b–6 use the template at the bottom with the
theme's concept file.

---

## Phase 0: World engine (no visual change)

```
Goal: implement the world engine from docs/theme-worlds/PLAN.md §2–§5 (read the whole plan first).
Today's 3D title world must keep looking and behaving exactly the same: it becomes the "web"
experience behind the new registry. This phase is split in two PRs:
  0a: route /[type]/[id]/world (+ permanent redirect from ?world=1 keeping hub/node/person/work),
      engine/location.ts (+ unit tests), use-location, marks.ts, entities.ts with a new
      getEntityAction (character + staff details, cached like getPersonWorks, never with marks),
      EntityCard in the focus panel, WorldOutline + text view (T), experiences/registry.ts with
      experiences/web = today's WorldScene, gl/ extraction (disc-batch, fat-lines, atlas).
  0b: director.ts (web's existing camera flights run through it; interrupt rules unit-tested),
      audio/bus.ts (silent, no cues yet; HUD speaker toggle; ov-world-audio persisted), tier.ts +
      PerformanceMonitor governor, motion.ts (reduced motion, effects-off, photosensitivity guard),
      postprocessing replacing UnrealBloom in web, GSAP added, test-hooks.ts (?worldclock, window.__world),
      scripts/world-shots.mjs.
Branch: feat/world-engine-0a (then 0b) from main; open a draft PR and link it.
Hard rules: <paste PLAN §6.1 item 4 verbatim>.
Read first: node_modules/next/dist/docs/01-app/02-guides/lazy-loading.md and the routing docs for
the new route (Next 16.4, cacheComponents on; see AGENTS.md).
Acceptance: screenshot parity of web vs main for all six themes (overview, each hub, a node, a person
web; desktop + phone; anime + manga); the outline lists every node and works without JS; text view
is styled per theme; the entity card shows descriptions with spoiler reveal; deep links at every
level; Esc/back unchanged; old ?world=1 links redirect; budgets reported.
Verify: npx tsc --noEmit, pnpm lint, pnpm test, node scripts/world-shots.mjs (SwiftShader; see the
local-testing memory), and attach the screenshots.
Out of scope: any theme experience, sound cues, the default-view switch.
```

## Phase 1a: Matrix, The Construct (space, intro, rooms)

```
Goal: build the Matrix experience's world per docs/theme-worlds/themes/matrix.md: construct space,
volumetric glyph rain, the cover-mosaic monolith intro (full/short/skip), the atrium and sector
rooms with every hub's staging (anime and print), person-web side chambers, the camera grammar
(look + rail dolly, reticle targeting), dive, surface, lateral and cross-title transitions through
the director. Holograms render as a simple portrait billboard placeholder; the record pane uses the
engine panel with placement "surface". Holograms, typing, sound and phone polish are Phase 1b.
Branch: feat/world-matrix-1a from main (engine merged); open a draft PR and link it.
Contract: experiences/matrix/ implements ExperienceModule from engine/; it imports only engine/,
gl/ and lib/.
Hard rules: <PLAN §6.1 item 4>.
Acceptance: <matrix.md acceptance + the shared checklist in PLAN §6.1 item 5, minus sound and
holograms>.
Verify: <PLAN §6.1 item 6>, theme=matrix.
Out of scope: other themes, holograms, the audio cues.
```

## Template for later phases

```
Goal: build <Theme>'s experience per docs/theme-worlds/themes/<theme>.md (the concept is the spec;
note any deviations in the PR). <Which parts this PR covers, if the theme is split a/b.>
Branch: feat/world-<theme>[-a|-b] from main; open a draft PR and link it.
Contract: experiences/<theme>/ implements ExperienceModule; imports only engine/, gl/ and lib/.
Shared pieces to reuse: <e.g. the Codex page-curl and pagination for Manga; the panel solver for Comic>.
Hard rules: <PLAN §6.1 item 4>.
Acceptance: the concept file's "Theme-specific acceptance" plus PLAN §6.1 item 5.
Verify: PLAN §6.1 item 6 for theme=<theme>.
Out of scope: other themes; engine changes beyond what this theme needs (separate commit + note).
```
