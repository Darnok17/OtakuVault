// The Construct's sound design (docs/theme-worlds/themes/matrix.md "Sound design"), the pure
// parts: which notes, when the clicks fall and where the rain's grains sit round the listener.
// The experience turns these into WebAudio nodes on the engine's bus
// (app/_components/world/experiences/matrix/sound.ts); nothing here touches audio.

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function rng(seed: number) {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// The hover and target blip: a short sine pitched by the node's weight (0..1), mains higher. Two
// octaves of A minor pentatonic, so a run of hovers sounds like something rather than noise.
const PENTA = [0, 3, 5, 7, 10];
export function blipFreq(weight: number): number {
  const w = clamp(Number.isFinite(weight) ? weight : 0, 0, 1);
  const step = Math.round(w * (PENTA.length * 2 - 1));
  const semis = PENTA[step % PENTA.length] + 12 * Math.floor(step / PENTA.length);
  return 440 * Math.pow(2, semis / 12);
}

// The ambience's pad: two detuned sines a fifth apart, very low; and the server-room hum.
export const HUM = 55;
export const PAD: [number, number] = [110, 165];

// The resolve chord on arriving at another title's world: a minor add9 over A, spread wide.
export const RESOLVE = [110, 164.81, 220, 261.63, 329.63, 493.88];

export type Click = { t: number; pitch: number; gain: number };

// Record typing: soft key clicks matched to the decode's rate. `chars` resolve over `duration`
// seconds; clicks come at that rate, capped (a long paragraph is a flurry, not a buzz), with a
// little human jitter, and quieter toward the end as the last lines settle.
export const TYPING_MAX_RATE = 26;
export function typingClicks(chars: number, duration: number, seed = 1): Click[] {
  if (!(chars > 0) || !(duration > 0)) return [];
  const rate = Math.min(TYPING_MAX_RATE, chars / duration);
  const n = Math.max(1, Math.round(rate * duration));
  const step = duration / n;
  const rnd = rng(seed);
  const out: Click[] = [];
  for (let i = 0; i < n; i++) {
    const t = clamp(i * step + (rnd() - 0.5) * step * 0.6, 0, duration);
    out.push({ t, pitch: 0.85 + rnd() * 0.4, gain: 0.55 + rnd() * 0.45 - 0.25 * (i / n) });
  }
  return out.sort((a, b) => a.t - b.t);
}

export type Grain = { t: number; rate: number; x: number; y: number; z: number; gain: number };

// The rain: a granular field of tiny clicks round the listener. `density` is grains per second
// (it follows the rain: faster in a dive, none when the rain is stopped or frozen); each grain is
// placed at a random point on a shell 2–10 m out, mostly level with the ears and above, with a
// random pitch. Times are relative to `from` (seconds), over `window` seconds.
export function grainPlan(density: number, from: number, window: number, seed: number): Grain[] {
  if (!(density > 0) || !(window > 0)) return [];
  const rnd = rng(seed);
  // Poisson arrivals: exponential gaps at the given rate.
  const out: Grain[] = [];
  let t = -Math.log(1 - rnd() * 0.999) / density;
  while (t < window && out.length < 200) {
    const az = rnd() * Math.PI * 2;
    const el = -0.15 + rnd() * 0.9; // radians: a little below the ears to well above
    const dist = 2 + rnd() * 8;
    out.push({
      t: from + t, rate: 0.6 + rnd() * 1.4,
      x: Math.cos(el) * Math.sin(az) * dist, y: Math.sin(el) * dist, z: -Math.cos(el) * Math.cos(az) * dist,
      gain: (0.35 + rnd() * 0.65) / (1 + dist * 0.15),
    });
    t += -Math.log(1 - rnd() * 0.999) / density;
  }
  return out;
}

// The rain's grain density for how fast the rain falls (1 is its normal speed; the dive runs it
// at 5) and whether it falls at all: phones get fewer.
export function rainDensity(speed: number, falling: boolean, phone: boolean): number {
  if (!falling) return 0;
  const base = phone ? 7 : 14;
  return clamp(base * (0.6 + 0.4 * Math.abs(speed)), 0, phone ? 20 : 40);
}

/* ---------- measuring a rate ---------- */

// How often something happened: every event's time (ms), and the most seen in any `window` ms.
// The Construct counts its glitch bands with one, so the "≤ 3 a second" rule is measured, not
// just enforced (window.__world.metrics in test builds).
export class RateMeter {
  private times: number[] = [];
  total = 0;
  max = 0;
  constructor(public readonly window = 1000) {}

  note(now: number) {
    this.total++;
    this.times.push(now);
    while (this.times.length && now - this.times[0] >= this.window) this.times.shift();
    this.max = Math.max(this.max, this.times.length);
  }

  // Events in the window ending now.
  recent(now: number): number {
    while (this.times.length && now - this.times[0] >= this.window) this.times.shift();
    return this.times.length;
  }
}
