// The Construct's "memory colour" (docs/theme-worlds/themes/matrix.md, Matrix 1d): covers,
// portraits and holograms keep their real colours under an overall phosphor-green tint, so hair,
// eyes and covers stay apart while it still reads as the machine's memory. The rain, the grid and
// the interface chrome stay plain green; this is only for pictures.
//
// The tint is one linear map, so the same numbers drive every place a picture is drawn: the
// shaders (a mat3 uniform), the cover sampler on the CPU, and the DOM images on the record pane
// (an SVG feColorMatrix). It blends each colour toward green *at its own luminance*:
//
//   out = (1 − s)·c + s·g·lum(c)       with lum(g) = 1
//
// so brightness is kept exactly (lum(out) = lum(c)), black stays black, and hue survives: red
// stays the reddest channel of a red, blue of a blue, only washed toward green by s.

export type RGB = [number, number, number];

// Rec. 709 luminance weights (linear light).
export const LUM: RGB = [0.2126, 0.7152, 0.0722];
export const lum = (c: RGB) => c[0] * LUM[0] + c[1] * LUM[1] + c[2] * LUM[2];

// How far toward green: 0 is the picture as it is, 1 monochrome green. 0.38 keeps a pale-haired
// character, a dark-haired one and a red cover clearly apart while green still dominates the frame.
// Saturated colours keep their hue within a few degrees; pale, unsaturated ones (skin, beige) lean
// warm-olive, which is the tint showing, but stay well clear of the green itself.
export const TINT_STRENGTH = 0.38;

// A 3×3 matrix, row-major: out[i] = Σ m[i*3 + j] · c[j].
export type Mat3 = [number, number, number, number, number, number, number, number, number];

// The green, scaled so its luminance is 1 (a darker or brighter theme green tints the same amount).
export function unitGreen(green: RGB): RGB {
  const l = lum(green);
  if (l <= 1e-6) return [0, 1 / LUM[1], 0];
  return [green[0] / l, green[1] / l, green[2] / l];
}

export function tintMatrix(green: RGB, s = TINT_STRENGTH): Mat3 {
  const g = unitGreen(green);
  const k = Math.min(1, Math.max(0, s));
  const m = [] as number[];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m.push((i === j ? 1 - k : 0) + k * g[i] * LUM[j]);
  return m as Mat3;
}

export function applyMat3(m: Mat3, c: RGB): RGB {
  return [
    m[0] * c[0] + m[1] * c[1] + m[2] * c[2],
    m[3] * c[0] + m[4] * c[1] + m[5] * c[2],
    m[6] * c[0] + m[7] * c[1] + m[8] * c[2],
  ];
}

export const tint = (c: RGB, green: RGB, s = TINT_STRENGTH): RGB => applyMat3(tintMatrix(green, s), c);

// The same map for an SVG <feColorMatrix type="matrix">: four rows of five (no offsets, alpha kept).
export function svgColorMatrix(m: Mat3): string {
  const f = (x: number) => Number(x.toFixed(4)).toString();
  return [
    [m[0], m[1], m[2], 0, 0], [m[3], m[4], m[5], 0, 0], [m[6], m[7], m[8], 0, 0], [0, 0, 0, 1, 0],
  ].map((r) => r.map(f).join(" ")).join("  ");
}

// A colour's hue in degrees (0 red, 120 green, 240 blue), or null for a grey: what the tests hold
// the tint to.
export function hueOf(c: RGB): number | null {
  const max = Math.max(...c), min = Math.min(...c), d = max - min;
  if (d < 1e-6) return null;
  let h: number;
  if (max === c[0]) h = ((c[1] - c[2]) / d) % 6;
  else if (max === c[1]) h = (c[2] - c[0]) / d + 2;
  else h = (c[0] - c[1]) / d + 4;
  return (h * 60 + 360) % 360;
}

// A point's "memory colour" for a hologram or a glyph: the tinted colour, its value lifted toward
// `floor` so a dark-haired character on a dark backdrop still has a colour to show (the hue is
// kept; only its brightness is raised). `floor` 0 leaves it as tinted.
export function memoryColor(c: RGB, m: Mat3, floor = 0): RGB {
  const t = applyMat3(m, c);
  const v = Math.max(t[0], t[1], t[2]);
  if (v <= 1e-6 || v >= floor) return t;
  const k = floor / v;
  return [t[0] * k, t[1] * k, t[2] * k];
}

// GLSL for the shaders: `uTint` is tintMatrix(...) as a three.js Matrix3 (set row-major).
export const TINT_GLSL = /* glsl */ `
uniform mat3 uTint;
vec3 memoryTint(vec3 c) { return uTint * c; }
// The tinted colour with its value lifted to at least f (hue kept): dark hair still shows a colour.
vec3 memoryLift(vec3 c, float f) {
  vec3 t = uTint * c;
  float v = max(max(t.r, t.g), t.b);
  return v > 1e-4 && v < f ? t * (f / v) : t;
}
`;

// Canvas pixels are sRGB; the shaders work in linear light.
export const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

// A cover cell's or a portrait point's colour for a glyph or a point of light: its tinted colour
// at full value (the glyph's alpha carries the brightness), so the hue reads even on a dim cell.
// Very dark cells (value under `dark`) keep a dimmed colour rather than a boosted guess.
export function glyphColor(srgb: RGB, m: Mat3, dark = 0.18): RGB {
  const t = applyMat3(m, [srgbToLinear(srgb[0]), srgbToLinear(srgb[1]), srgbToLinear(srgb[2])]);
  const v = Math.max(t[0], t[1], t[2]);
  const k = 1 / Math.max(v, dark);
  return [t[0] * k, t[1] * k, t[2] * k];
}
