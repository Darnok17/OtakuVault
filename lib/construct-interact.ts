// Handling things in the Construct (Matrix 1d): what a hovered or keyboard-aimed thing does
// (it lifts and turns toward you), how far a hologram or a cover can be turned by hand, how
// things wake as you come near, and which keys rotate and zoom. Pure numbers: the experience
// (app/_components/world/experiences/matrix) applies them per frame.

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

// A hovered thing rises by LIFT (world units, about 14 cm) and turns up to TURN radians toward
// the camera; a thing you come near rises a little too.
export const HOVER = { lift: 0.14, turn: 0.55, near: 0.05 } as const;

// How far toward its goal a smoothed value moves in dt seconds (exponential, frame-rate
// independent): about 95% in 3/rate seconds.
export const approach = (value: number, goal: number, dt: number, rate = 10) => value + (goal - value) * (1 - Math.exp(-dt * rate));

// The angle (radians, −π..π) from a thing's facing yaw to the camera, round the vertical.
export function yawTo(from: [number, number, number], to: [number, number, number], facing = 0): number {
  const a = Math.atan2(to[0] - from[0], to[2] - from[2]) - facing;
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// A hovered (or aimed) thing's pose: `hot` is its smoothed hover 0..1, `toCam` the angle to the
// camera, `near` its approach factor 0..1. Under reduced motion nothing lifts or turns by itself.
export function hoverPose(hot: number, toCam: number, near: number, reduced: boolean): { lift: number; yaw: number } {
  if (reduced) return { lift: 0, yaw: 0 };
  return { lift: hot * HOVER.lift + near * HOVER.near, yaw: hot * clamp(toCam, -HOVER.turn, HOVER.turn) };
}

// Things wake as you approach: 0 beyond `far`, 1 within `near`, smooth between.
export function approachFactor(dist: number, near = 2.6, far = 6.5): number {
  const t = clamp((far - dist) / (far - near), 0, 1);
  return t * t * (3 - 2 * t);
}

// Turning by hand (drag, or the rotate keys): a hologram can be turned until its relief starts to
// look flat (the fake depth holds less than the model's), a cover-mosaic monolith further. A
// drag's pixels become radians at DRAG_RAD per pixel; a key press turns KEY_STEP.
export const SPIN = { holo: 0.6, holoReal: 0.95, cover: 1.15 } as const;
export const DRAG_RAD = 0.0085;
export const KEY_STEP = 0.2;
export function spinBy(spin: number, delta: number, limit: number): number {
  return clamp(spin + delta, -limit, limit);
}

// The zoom keys and pinches move "closer" by these steps (a fraction of the zoom range or rail).
export const ZOOM_STEP = 0.18;
export const WHEEL_ZOOM = 0.0012; // per wheel delta unit (pixels)
// Two fingers spreading from `from` to `to` pixels apart: + is closer.
export function pinchDelta(from: number, to: number): number {
  if (from <= 0) return 0;
  return clamp((to - from) / from, -0.5, 0.5) * 1.1;
}

// The keyboard's rotate and zoom: Q and E (or [ and ]) turn the aimed or open thing, + and −
// move closer and back. They never collide with the shared grammar (T, M, S, arrows, Enter, Esc).
export type KeyAction = { rotate: -1 | 1 } | { zoom: -1 | 1 } | null;
export function keyAction(key: string): KeyAction {
  switch (key) {
    case "q": case "Q": case "[": return { rotate: -1 };
    case "e": case "E": case "]": return { rotate: 1 };
    case "+": case "=": case "Add": return { zoom: 1 };
    case "-": case "_": case "Subtract": return { zoom: -1 };
    default: return null;
  }
}

// The controls this adds, as the HUD hint and the outline list them.
export const CONTROLS: { keys: string; does: string }[] = [
  { keys: "Arrow keys", does: "Move between things in a section; the camera glides to the one you aim at" },
  { keys: "Enter or click", does: "Open the aimed thing (jack in); again on an open person: their other roles or works" },
  { keys: "Q / E (or drag it)", does: "Turn the aimed or open hologram or cover" },
  { keys: "+ / − (or scroll, pinch)", does: "Move closer to inspect, and back" },
  { keys: "Shift + arrows (or drag the space)", does: "Look around" },
  { keys: "Esc, or click empty space", does: "Step back out one level" },
];
