// The photosensitivity guard every world experience goes through before it flashes anything
// (WCAG 2.3.1, docs/theme-worlds/PLAN.md §3.5). It's always on, for everyone, whatever the motion
// settings: experiences ask it instead of rolling their own.
//
// A flash is one pair of opposing luminance changes (bright then dark, or the reverse): a CRT
// power-on, a manga impact frame, a static burst, a glitch band. The experience says how big it
// would be, as `area` (the fraction of the viewport it covers, 0..1) and `contrast` (the change in
// relative luminance, 0..1), and gets back what it may draw:
//   - small or faint flashes (under SMALL_AREA, or under FAINT contrast) are always allowed and
//     don't count;
//   - anything bigger counts, and at most MAX_PER_SECOND go through in any one-second window;
//     the rest are refused (draw nothing, or a sub-threshold version);
//   - big ones are capped: over a quarter of the screen, the contrast is held to LARGE_CONTRAST,
//     and over HALF_AREA to FULL_CONTRAST; a flip never covers more than MAX_AREA, so part of the
//     screen always stays steady.
// Separately, `limit(key, perSecond)` rate-limits any repeated effect (a glitch band) by key.

export const MAX_PER_SECOND = 3;
export const SMALL_AREA = 0.025; // about WCAG's "small safe area" (a 341×256 patch on 1024×768)
export const FAINT = 0.1; // WCAG counts changes of 10% relative luminance or more
export const LARGE_CONTRAST = 0.5;
export const HALF_AREA = 0.5;
export const FULL_CONTRAST = 0.2;
export const MAX_AREA = 0.8;
const WINDOW = 1000; // ms

export type FlashRequest = { area: number; contrast: number };
export type FlashGrant = { ok: boolean; area: number; contrast: number };

const clamp01 = (x: number) => Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0));

// How much contrast a flash of this size may have, at most.
export function contrastCap(area: number): number {
  const a = clamp01(area);
  return a > HALF_AREA ? FULL_CONTRAST : a > 0.25 ? LARGE_CONTRAST : 1;
}

export class FlashGuard {
  private flashes: number[] = [];
  private limits = new Map<string, number[]>();

  // now: milliseconds (performance.now(), or a test clock).
  flash(now: number, req: FlashRequest): FlashGrant {
    const area = clamp01(req.area), contrast = clamp01(req.contrast);
    if (area < SMALL_AREA || contrast < FAINT) return { ok: true, area, contrast };
    prune(this.flashes, now);
    if (this.flashes.length >= MAX_PER_SECOND) return { ok: false, area: 0, contrast: 0 };
    this.flashes.push(now);
    const capped = Math.min(area, MAX_AREA);
    return { ok: true, area: capped, contrast: Math.min(contrast, contrastCap(area)) };
  }

  // Whether a repeated effect may fire again now: at most `perSecond` per key in any second.
  // perSecond is clamped to MAX_PER_SECOND: a limited effect is assumed to flash.
  limit(key: string, now: number, perSecond = MAX_PER_SECOND): boolean {
    const times = this.limits.get(key) ?? [];
    prune(times, now);
    const ok = times.length < Math.min(perSecond, MAX_PER_SECOND);
    if (ok) times.push(now);
    this.limits.set(key, times);
    return ok;
  }

  // How many counted flashes the last second holds.
  recent(now: number): number {
    prune(this.flashes, now);
    return this.flashes.length;
  }
}

function prune(times: number[], now: number) {
  while (times.length && now - times[0] >= WINDOW) times.shift();
}
