// Performance tiers for the title world (docs/theme-worlds/PLAN.md §4), pure so they're
// unit-tested: the heuristics that pick a tier once per visit, the budgets each tier is held
// to, and the runtime governor that steps quality down (and back up) as frame rate demands.
// The browser side (reading the GPU, sessionStorage, drei's PerformanceMonitor) is in
// app/_components/world/engine/tier.ts and gl/governor.tsx.

export type Tier = "high" | "mid" | "low" | "none";
export const TIERS: Tier[] = ["none", "low", "mid", "high"]; // ascending

export type DeviceInfo = {
  webgl2: boolean;
  webgl1: boolean;
  renderer: string | null; // the unmasked GPU renderer string, when the browser gives it
  cores: number | null; // navigator.hardwareConcurrency
  memory: number | null; // navigator.deviceMemory (GB, capped at 8 by browsers)
  saveData: boolean;
  phone: boolean; // a coarse primary pointer on a narrow screen, or a mobile UA
  contextLosses: number; // WebGL contexts lost this visit
};

// Software rasterizers, and mobile GPUs from before about 2017.
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i;
const OLD_GPU = /mali-(?:[2-4]\d\d|t\d+)|adreno(?: \(tm\))? [1-5]\d\d|powervr sgx|videocore|tegra [234]/i;

export function detectTier(d: DeviceInfo): Tier {
  if ((!d.webgl2 && !d.webgl1) || d.contextLosses >= 2) return "none";
  const renderer = d.renderer ?? "";
  const cores = d.cores ?? 4;
  if (!d.webgl2 || d.saveData || SOFTWARE.test(renderer) || (d.memory != null && d.memory <= 2) || cores < 4) return "low";
  if (OLD_GPU.test(renderer)) return d.phone ? "low" : "mid";
  // A four-core machine that also says it's short of memory is an old one.
  if (cores === 4 && d.memory != null && d.memory <= 4 && !d.phone) return "low";
  if (d.phone || cores < 8) return "mid";
  return "high";
}

export type Budget = { fps: number; calls: number; triangles: number; textureMB: number; postPasses: number; dpr: number };

export const BUDGETS: Record<Exclude<Tier, "none">, Budget> = {
  high: { fps: 60, calls: 150, triangles: 1_500_000, textureMB: 192, postPasses: 2, dpr: 1.75 },
  mid: { fps: 45, calls: 80, triangles: 400_000, textureMB: 96, postPasses: 1, dpr: 1.5 },
  low: { fps: 30, calls: 40, triangles: 120_000, textureMB: 48, postPasses: 1, dpr: 1 },
};

// The device-pixel-ratio steps the governor walks down for a tier: 1.75 → 1.25 → 1 at most.
export function dprSteps(tier: Tier): number[] {
  if (tier === "none") return [1];
  return [BUDGETS[tier].dpr, 1.25, 1].filter((x, i, a) => x <= BUDGETS[tier].dpr && a.indexOf(x) === i);
}

export type GovernorState = {
  base: Tier; // detected (or pinned) at load
  tier: Tier; // where the governor has it now (never above base, never below low)
  dpr: number; // the current DPR ceiling (the canvas uses min(devicePixelRatio, dpr))
  quality: number; // the experience's own quality step: 0 = full, up to maxQuality
  maxQuality: number;
  ups: number; // consecutive "fast enough" reports since the last step down
  flips: number; // direction changes so far
  last: "down" | "up" | null; // the last step's direction
  settled: boolean; // stopped adjusting after too many flips
};

export const UPS_TO_STEP = 3; // hysteresis: stepping up needs this many good reports in a row
export const MAX_FLIPS = 6;

export function governorInit(base: Tier, maxQuality = 0): GovernorState {
  return { base, tier: base, dpr: dprSteps(base)[0], quality: 0, maxQuality, ups: 0, flips: 0, last: null, settled: false };
}

function next(s: GovernorState, patch: Partial<GovernorState>, dir: "down" | "up"): GovernorState {
  const flips = s.last && s.last !== dir ? s.flips + 1 : s.flips;
  return { ...s, ...patch, last: dir, flips, settled: flips >= MAX_FLIPS };
}

// Frame rate dropped below the tier's floor: DPR first, then the experience's quality knobs,
// then a tier (never below low).
export function governorDecline(s: GovernorState): GovernorState {
  if (s.settled) return s;
  const steps = dprSteps(s.tier);
  const i = steps.indexOf(s.dpr);
  if (i >= 0 && i < steps.length - 1) return next(s, { dpr: steps[i + 1], ups: 0 }, "down");
  if (s.quality < s.maxQuality) return next(s, { quality: s.quality + 1, ups: 0 }, "down");
  const t = TIERS.indexOf(s.tier);
  if (s.tier !== "low" && s.tier !== "none" && t > 1) {
    const tier = TIERS[t - 1];
    return next(s, { tier, dpr: dprSteps(tier).at(-1)!, ups: 0 }, "down");
  }
  return { ...s, ups: 0 };
}

// Frame rate is comfortably above target. Only after UPS_TO_STEP reports in a row does it step
// back up, in the reverse order: the tier, then quality, then DPR.
export function governorIncline(s: GovernorState): GovernorState {
  if (s.settled) return s;
  const ups = s.ups + 1;
  if (ups < UPS_TO_STEP) return { ...s, ups };
  const t = TIERS.indexOf(s.tier);
  if (t < TIERS.indexOf(s.base)) {
    const tier = TIERS[t + 1];
    return next(s, { tier, dpr: dprSteps(tier).at(-1)!, ups: 0 }, "up");
  }
  if (s.quality > 0) return next(s, { quality: s.quality - 1, ups: 0 }, "up");
  const steps = dprSteps(s.tier);
  const i = steps.indexOf(s.dpr);
  if (i > 0) return next(s, { dpr: steps[i - 1], ups: 0 }, "up");
  return { ...s, ups: 0 };
}
