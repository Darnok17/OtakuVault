import { test } from "node:test";
import assert from "node:assert/strict";
import { TINT_STRENGTH, applyMat3, glyphColor, hueOf, lum, memoryColor, srgbToLinear, svgColorMatrix, tint, tintMatrix, unitGreen, type RGB } from "./construct-color";

// The theme's phosphor (#00ff41-ish, linear).
const GREEN: RGB = [0, 1, 0.05];
const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;
const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

test("tint keeps brightness exactly and black black", () => {
  for (const c of [[1, 0, 0], [0, 0, 1], [0.8, 0.6, 0.4], [0.05, 0.04, 0.09], [1, 1, 1]] as RGB[]) {
    assert.ok(close(lum(tint(c, GREEN)), lum(c)), `lum of ${c}`);
  }
  assert.deepEqual(tint([0, 0, 0], GREEN), [0, 0, 0]);
  assert.ok(close(lum(unitGreen([0, 0.3, 0.02])), 1));
});

test("tint moves every colour toward green, more with strength", () => {
  const c: RGB = [0.9, 0.2, 0.3];
  const a = tint(c, GREEN, 0.2), b = tint(c, GREEN, 0.6);
  assert.ok(a[1] > c[1] && b[1] > a[1], "green rises");
  assert.ok(a[0] < c[0] && b[0] < a[0], "red falls");
  // At 0 it's the picture as it is; at 1 every colour is green at its own luminance.
  assert.deepEqual(tint(c, GREEN, 0), c);
  const mono = tint(c, GREEN, 1);
  assert.ok(close(hueOf(mono)!, hueOf(GREEN)!, 1e-6));
});

test("true colours survive the default tint: hues stay where they were and apart", () => {
  // A red cover, a blue one, silver-white hair, dark purple hair (Übel), brown hair, skin.
  const swatches: Record<string, RGB> = {
    red: [0.8, 0.05, 0.05], blue: [0.05, 0.1, 0.8], purple: [0.12, 0.05, 0.18], brown: [0.35, 0.18, 0.08], skin: [0.9, 0.65, 0.5],
  };
  const tinted = Object.fromEntries(Object.entries(swatches).map(([k, c]) => [k, tint(c, GREEN)])) as Record<string, RGB>;
  // Each keeps its dominant channel (the colour is still that colour)...
  assert.ok(tinted.red[0] > tinted.red[1] && tinted.red[0] > tinted.red[2]);
  assert.ok(tinted.blue[2] > tinted.blue[0] && tinted.blue[2] > tinted.blue[1]);
  assert.ok(tinted.purple[2] > tinted.purple[1] || tinted.purple[0] > tinted.purple[1], "purple isn't green");
  assert.ok(tinted.skin[0] > tinted.skin[2]);
  // ...a saturated one's hue moves less than 30° (only toward green)...
  for (const k of ["red", "blue", "purple"]) {
    assert.ok(hueGap(hueOf(tinted[k])!, hueOf(swatches[k])!) < 30, `${k} hue moved ${hueGap(hueOf(tinted[k])!, hueOf(swatches[k])!).toFixed(0)}°`);
  }
  // ...and a pale, warm one leans olive but stays warm: more than 25° short of the green.
  for (const k of ["brown", "skin"]) {
    assert.ok(hueOf(tinted[k])! < hueOf(GREEN)! - 25, `${k} at ${hueOf(tinted[k])!.toFixed(0)}°`);
  }
  // ...and every pair stays at least 25° apart: you can tell them apart.
  const keys = Object.keys(tinted);
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    // Both orange, or both blue-violet: those pairs are told apart by brightness (checked below).
    if ((keys[i] === "brown" && keys[j] === "skin") || (keys[i] === "blue" && keys[j] === "purple")) continue;
    const gap = hueGap(hueOf(tinted[keys[i]])!, hueOf(tinted[keys[j]])!);
    assert.ok(gap > 25, `${keys[i]} vs ${keys[j]}: ${gap.toFixed(0)}°`);
  }
  assert.ok(lum(tinted.skin) - lum(tinted.brown) > 0.3);
  assert.ok(lum(tinted.blue) / lum(tinted.purple) > 1.5);
});

test("greys lean green: white hair reads as phosphor, not paper", () => {
  const w = tint([1, 1, 1], GREEN);
  assert.ok(w[1] > w[0] && w[1] > w[2]);
  assert.ok(TINT_STRENGTH > 0.3 && TINT_STRENGTH < 0.6);
});

test("the matrix, the function and the SVG filter agree", () => {
  const m = tintMatrix(GREEN);
  const c: RGB = [0.3, 0.6, 0.9];
  assert.deepEqual(applyMat3(m, c), tint(c, GREEN));
  const rows = svgColorMatrix(m).split(/\s+/).map(Number);
  assert.equal(rows.length, 20);
  assert.ok(close(rows[0], m[0], 1e-4) && close(rows[6], m[4], 1e-4) && close(rows[12], m[8], 1e-4));
  assert.deepEqual(rows.slice(15), [0, 0, 0, 1, 0]);
});

test("memoryColor lifts a dark colour's value but keeps its hue", () => {
  const m = tintMatrix(GREEN);
  const dark: RGB = [0.06, 0.03, 0.1];
  const lifted = memoryColor(dark, m, 0.35);
  assert.ok(close(Math.max(...lifted), 0.35, 1e-9));
  assert.ok(close(hueOf(lifted)!, hueOf(applyMat3(m, dark))!, 1e-6));
  // Bright colours are left as tinted.
  assert.deepEqual(memoryColor([0.9, 0.5, 0.2], m, 0.35), applyMat3(m, [0.9, 0.5, 0.2]));
  assert.deepEqual(memoryColor([0, 0, 0], m, 0.35), [0, 0, 0]);
});

test("glyphColor: the tinted hue at full value; very dark cells stay dim", () => {
  const m = tintMatrix(GREEN);
  const red = glyphColor([0.8, 0.1, 0.1], m);
  assert.ok(close(Math.max(...red), 1, 1e-9) && red[0] > red[1]);
  const dark = glyphColor([0.05, 0.05, 0.08], m);
  assert.ok(Math.max(...dark) < 0.5);
  assert.ok(close(srgbToLinear(1), 1) && close(srgbToLinear(0), 0) && srgbToLinear(0.5) < 0.25);
});
