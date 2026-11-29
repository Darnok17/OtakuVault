# Retro: Late-Night Broadcast

> VHS chrome, hot pink and a CRT hum.

## Metaphor

It is 2 a.m. and the title is **on the air**. The world is a dark room with a **wall of CRT
televisions** stacked in a loose grid, glowing in the dark. Each set is tuned to one section's
channel and plays that section as a looping "programme". You hold the remote.

**Pushing into a TV takes you through the glass** into the world behind the broadcast: an endless
neon synthwave plane under a striped sun, where the section's contents stand in chrome and
holographic foil.

Other titles are **other channels** you flip to.

## Intro (full ≈ 4.5 s, short ≈ 1 s, skippable)

1. Black, then the **power-on**: a thin horizontal white line expands to a full raster with a
   degauss wobble (luminance-capped by the guard). Static hisses.
2. An OSD in VT323 green reads `CH 03`, then `▶ PLAY`, and **tracking lines** roll through.
3. The **chrome title** sweeps in, extruded chrome letters (Chakra Petch) reflecting a synthwave
   sunset environment map, with a lens-flare glint travelling across them. The native title sits
   below in hot-pink neon, and a perspective grid scrolls toward the horizon behind it.
4. The camera **pulls back out of the screen**. That TV becomes the centre of the **CRT wall**,
   and the other sets flicker on one by one with their channels.

The short intro is the power-on plus the pull-back. Under reduced motion the wall is already on,
with no roll or wobble.

## Structure

The **CRT wall** is level 0. The centre TV shows the title's own channel: the core/details, which
plays the cover with a slow Ken Burns and an info crawl. Around it sit the section TVs, each
labelled with a channel number and name on a strip of masking tape under the set (a DOM label).
Each set shows a live, low-res, VHS-processed **preview** of its section: a render target updated
round-robin, one set per frame.

**Entering a channel**: the camera dollies into the set, the barrel distortion grows as the glass
fills the view, and you **pass through the scanlines** into the neon world. Each section has its
own **inner world** on the grid:

| Hub | Inner world |
|---|---|
| **Core / Details** | The **TV Guide**: a **teletext** page with blocky mosaic graphics, a page number `P100`, and coloured header bars. Genres, format, season, episodes and score (or the print status, run, chapters and volumes) are listings, and the studios are "brought to you by". Tags run in a bottom ticker. The synopsis is the programme description on `P101` (the panel). |
| **Characters** | **Opening credits.** Characters stand on the grid as **holographic foil cards** (trading-card proportions, thin-film iridescent shader, portrait inside a chrome frame, the name in a hot-pink neon underline). Mains are in the front row on rotating plinths, supporting characters behind. **← →** fast-forward and rewind through them with VHS scrub artifacts (horizontal tear lines, pitch-shifted audio). Selecting a card **freeze-frames** it, with a `‖ PAUSE` OSD and a slight jitter. The card flips to its back for the stats (the entity details), shown in the panel skinned as a VCR OSD menu. |
| **Cast** (anime only) | **Audio tracks.** A stylized **SAP / audio select** OSD: `AUDIO 1: 日本語 · AUDIO 2: ENGLISH · …`. Each language is a track lane on the grid, with the voice actors as cards on their lane and **patch cables** (glowing cables with travelling sparks) running to their characters' cards. Switching the track (the `AUDIO` button on the remote) brings that lane forward. The person web is **"Filmography"**: a VHS tape slides into a VCR on the grid, and the actor's other roles play as a channel listing of foil cards. |
| **Staff** | **Closing credits.** A classic **vertical credit roll** of names and roles in white Chakra Petch on black, displayed on a giant floating screen above the grid. Scroll controls the speed and can reverse it. Clicking or Entering a name **pauses** the roll and pulls that person forward as a card. Print works roll Creators, Assistants, Editing and Translation. The person web is the same Filmography tape. |
| **Franchise** | **The tape shelf.** A shelf of **VHS cassettes** in story order. Spines carry the title, year and format, with handwritten-style label stickers. Each cassette has a window showing **how much tape is on the take-up reel**, which is your progress: full is completed, partial is watching or reading, empty is unstarted. A "REWIND" sticker marks completed entries. Selecting a tape ejects it toward you, and "Insert" is the cross-title flight. |
| **Similar** | **Channel surfing.** A grid of small TVs on the plane, each tuned to a recommended title (its cover through the CRT pass). Rank orders them nearest first. Flipping between them is a static burst plus the channel number OSD. |
| **Watch / Read** | **The remote.** A giant floating remote control, with each external link as a labelled button. Pressing one gives a satisfying button travel and an IR "beam" flash toward the camera, then opens the link. |

### Print media

Manga, webtoons and novels are **late-night reruns from the paperback rack**:

- The tape shelf becomes a **spinner rack** of manga volumes and paperbacks, and progress shows as a
  bookmark ribbon's position.
- There are no audio tracks.
- The opening and closing credits remain (they suit any medium).
- The teletext guide lists the publication facts.

## Interaction grammar: the remote

A DOM **remote control** docks at the bottom right (on phones it collapses into a bottom bar). It
is the same model that keyboard and mouse drive:

| Remote | Key | Action |
|---|---|---|
| CH ▲ / CH ▼ | ↑ / ↓ (on the wall) | Previous or next channel (section) |
| ◀◀ / ▶▶ | ← / → | Previous or next item within a section |
| ▶ PLAY | Enter | Enter / select |
| ■ STOP | Esc | Back out one level (out through the glass) |
| AUDIO | `A` | Cycle the cast language track |
| MUTE | `M` | Mute |
| POWER | `Shift+Esc` | Leave the world to the classic page, with the power-down animation |

Mouse users click sets and cards directly. Dragging on the grid scrubs (with VHS artifacts) and
never orbits freely.

## Transitions

- **Enter channel**: a dolly into the glass, then barrel distortion, then a scanline burst, then
  the inner world.
- **Back** is the reverse. You exit backwards through the glass and see the wall again.
- **Channel change** (lateral between sections): a 250 ms static burst with a vertical roll, and
  the new channel number in the OSD.
- **Leaving the world** (POWER): the classic CRT **power-down**. The picture collapses to a
  horizontal line, then to a dot that fades. This is luminance-capped.
- **Cross-title**: eject the tape, cut to black with the OSD `CH --`, then the new world's
  power-on (short intro).

## Motion and shader techniques

- **The CRT pass** (a custom postprocessing `Effect`):
  - barrel distortion and an aperture-grille or shadow mask;
  - scanlines with brightness-dependent thickness;
  - phosphor persistence: a feedback buffer blended at 0.82;
  - vignette and bloom;
  - all applied **only inside the TV screens** on the wall (each set's render target is processed
    in its own material), and full-screen while you are "inside the broadcast" at low strength.
- **The VHS pass**:
  - chroma bleed (separate YIQ channels with horizontal blur on I/Q);
  - head-switching noise in the bottom 6% of the frame;
  - tracking lines on a noise schedule;
  - tape wobble (time-varying horizontal offset);
  - scrub tears that only appear while scrubbing.
- **Chrome**: a matcap or environment map from a procedurally rendered synthwave sky (cube
  render target, rendered once).
- **Foil cards**: a thin-film interference shader (view-angle hue shift) over the portrait, with a
  sparkle noise mask.
- **Synthwave plane**: an infinite grid shader with fog, a striped sun disc (a gradient with
  horizontal cut bands that scroll), and distant wireframe mountains.
- **Teletext**: the DOM page in a teletext font face (an authored or OFL bitmap-style font, or VT323
  as a fallback) inside the panel skin, with GL mosaic graphics for the header art.
- **Patch cables**: catenary curves as tubes, with spark sprites travelling along them.

## Sound design

- **The CRT hum**: mains hum (60 Hz plus harmonics) and a very soft, high-passed **flyback
  whine** near 15.7 kHz. It is quiet and on a separate "hum" control: some people can't stand it,
  and some can't hear it.
- **Static**: shaped white noise bursts for channel changes. **Degauss**: a low "thoom" with a wobble.
- **VCR mechanics**: tape insert, the motor whirr, the play clunk, eject. These are authored
  samples, CC0 or recorded by us.
- **Scrubbing**: pitch-shifted, garbled playback of a short synth phrase, rate-linked to the scrub
  speed.
- **Music bus** (off by default): a **synthwave pad and arpeggio** generated in WebAudio (detuned
  saws through a low-pass with slow LFO, an 8th-note arp from the title's colour hue mapped to a
  key), so every title has its own little theme.
- **UI**: OSD beeps on remote presses.

## Phone

- **One TV fills the screen.** Vertical swipe is CH ▲▼ (section), horizontal swipe is ◀◀ ▶▶
  (item), and tapping enters the set.
- Inside, the card carousel is a single-column swipe, the remote is the bottom bar, and the panel
  is the sheet, skinned as an OSD.
- The wall previews are static thumbnails, with no round-robin render targets.

## Low tier

There is no wall of live render targets: each set shows a static snapshot taken once. The CRT
pass is scanlines plus vignette only, and the VHS pass is off apart from cuts. Foil is replaced by a
flat gradient sheen.

## Reduced motion

- No roll, wobble, jitter, scrub tears or static bursts. Channel changes are a 150 ms cut, and the
  power-on and power-down become fades.
- The scanlines stay static, since they are texture, not motion.
- Persistence is off.

## Wow moment

You're facing the glowing wall in the dark, with the hum and the soft static. You press PLAY on
*Characters*. The camera pushes into that set, the glass **bulges**, and the scanlines rush past
like blinds. You burst out **inside the broadcast**: a neon grid to the horizon under a striped
sun, with the cast lined up as shimmering foil cards, while the synth arpeggio rises in.

## Theme-specific acceptance

- The flyback whine is on its own control and is never on unless sound is on.
- The round-robin render targets stay within the draw-call budget (≤ 1 set re-rendered per frame
  on mid).
- The remote is fully operable by keyboard and screen reader (real buttons with labels).
- Tape-reel progress matches the list marks.
