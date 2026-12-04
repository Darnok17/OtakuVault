#!/usr/bin/env node
// Handling things in the Matrix world (Matrix 1d), against a `next dev` on :3003: the 3D
// interactions a frame can't show, scripted with mouse, keyboard and touch, read back from the
// experience's test probe (window.__world.metrics.handle):
//
//   hover      a hovered cover lifts toward you (and its label with it);
//   drag       dragging a cover turns it, and doesn't open it;
//   wheel      scrolling moves closer (dolly along an inward rail, zoom elsewhere);
//   keys       + / − move closer and back, Q / E turn the aimed cover and the open hologram;
//   hologram   dragging the open hologram turns it, within its limit;
//   reduced    under reduced motion nothing lifts by itself; turning and zoom still work, at once;
//   touch      a phone: a one-finger drag on a cover turns it, a pinch moves closer;
//   pane       the record stands in the world (no sheet over the scene) on desktop and a phone,
//              and the controls are in the HUD hint and the outline.
//
//   node scripts/world-matrix-interact.mjs [sections…]     # WORLD_BASE, CHROMIUM as world-shots.mjs

import { homedir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.WORLD_BASE ?? "http://localhost:3003";
const CHROMIUM = process.env.CHROMIUM ?? path.join(homedir(), ".cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell");
const ANIME = "/anime/154587/world";
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const ALL = ["hover", "drag", "wheel", "keys", "hologram", "reduced", "touch", "pane"];
const SECTIONS = process.argv.slice(2).length ? process.argv.slice(2) : ALL;

let failures = 0;
const check = (ok, what, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`); if (!ok) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(browser, query, { size = DESKTOP, reduced = false } = {}) {
  const ctx = await browser.newContext({ ...size, baseURL: BASE });
  await ctx.addCookies([{ name: "ov_theme", value: "matrix", domain: new URL(BASE).hostname, path: "/" }]);
  const page = await ctx.newPage();
  await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  await page.goto(`${ANIME}?${query}&worldclock=12`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__world?.ready === true, null, { timeout: 90_000 });
  await page.waitForFunction(() => window.__world && !window.__world.busy, null, { timeout: 30_000 }).catch(() => {});
  await page.waitForFunction(() => window.__world?.metrics?.handle, null, { timeout: 10_000 });
  await sleep(2500);
  return { ctx, page };
}
const handle = (page) => page.evaluate(() => window.__world.metrics.handle);
const canvasBox = (page) => page.$eval(".cx-canvas", (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
// The target nearest the middle of the canvas (optionally one whose id matches), in page pixels.
async function middle(page, match = /./) {
  const box = await canvasBox(page);
  const h = await handle(page);
  // Only where a pointer reaches the canvas (not the record standing in front of it).
  const hits = await page.evaluate(([bx, by, pts]) => pts.map((p) => document.elementFromPoint(bx + p.x, by + p.y)?.classList.contains("cx-canvas") || document.elementFromPoint(bx + p.x, by + p.y)?.tagName === "CANVAS"), [box.x, box.y, h.targets]);
  const ts = h.targets.filter((t, i) => hits[i] && match.test(t.id) && t.x > 24 && t.x < box.w - 24 && t.y > 60 && t.y < box.h - 60);
  ts.sort((a, b) => Math.hypot(a.x - box.w / 2, a.y - box.h / 2) - Math.hypot(b.x - box.w / 2, b.y - box.h / 2));
  return ts[0] ? { id: ts[0].id, x: box.x + ts[0].x, y: box.y + ts[0].y } : null;
}
const closeness = (h) => h.zoom + h.dolly;

async function hoverDrag(browser, sections) {
  const { ctx, page } = await open(browser, "hub=similar");
  const t = await middle(page, /^(?!hub:)/);
  check(!!t, "similar: a cover on screen", t?.id);
  if (!t) return ctx.close();
  if (sections.includes("hover")) {
    await page.mouse.move(t.x - 30, t.y - 30);
    await page.mouse.move(t.x, t.y, { steps: 4 });
    await sleep(900);
    const h = await handle(page);
    check(h.hovered === t.id && h.lift > 0.08, "hover: the cover lifts toward you", `hovered=${h.hovered} lift=${h.lift}`);
  }
  if (sections.includes("drag")) {
    const before = await page.evaluate(() => JSON.stringify(window.__world.location));
    await page.mouse.move(t.x, t.y);
    await page.mouse.down();
    await page.mouse.move(t.x + 140, t.y, { steps: 10 });
    await page.mouse.up();
    await sleep(300);
    const h = await handle(page);
    const after = await page.evaluate(() => JSON.stringify(window.__world.location));
    check((h.spin[t.id] ?? 0) > 0.5, "drag: dragging the cover turns it", `spin=${h.spin[t.id]}`);
    check(before === after, "drag: a drag doesn't open it");
  }
  if (sections.includes("wheel")) {
    const a = closeness(await handle(page));
    await page.mouse.move(720, 700);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 120); await sleep(60); }
    await sleep(500);
    const b = closeness(await handle(page));
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -120); await sleep(60); }
    await sleep(500);
    const c = closeness(await handle(page));
    check(b > a + 0.3 && c < b - 0.3, "wheel: scroll moves closer and back", `${a} → ${b} → ${c}`);
  }
  if (sections.includes("keys")) {
    await page.mouse.move(5, 890); // away from everything: the keys aim, not the mouse
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    const a = closeness(await handle(page));
    await page.keyboard.press("+"); await page.keyboard.press("+");
    await sleep(300);
    const b = closeness(await handle(page));
    await page.keyboard.press("-");
    await sleep(300);
    const c = closeness(await handle(page));
    check(b > a + 0.3 && c < b - 0.1, "keys: + moves closer, − back", `${a} → ${b} → ${c}`);
    await page.keyboard.press("ArrowRight");
    await sleep(500);
    const aimed = (await handle(page)).hovered;
    const s0 = (await handle(page)).spin[aimed] ?? 0;
    await page.keyboard.press("q"); await page.keyboard.press("q");
    await sleep(900);
    const s1 = (await handle(page)).spin[aimed] ?? 0;
    await page.keyboard.press("e");
    await sleep(900);
    const s2 = (await handle(page)).spin[aimed] ?? 0;
    check(!!aimed && s1 < s0 - 0.3 && s2 > s1, "keys: Q and E turn the aimed cover", `${aimed}: ${s0} → ${s1} → ${s2}`);
  }
  await ctx.close();
}

async function hologram(browser) {
  const { ctx, page } = await open(browser, "hub=characters&node=char:176754");
  await page.waitForFunction(() => window.__world.metrics.hologram, null, { timeout: 20_000 }).catch(() => {});
  await sleep(2500);
  await page.mouse.move(5, 890);
  for (let i = 0; i < 5; i++) await page.keyboard.press("e");
  await sleep(900);
  const k = (await handle(page)).holoSpin;
  check(k > 0.5 && k <= 0.96, "hologram: E turns it, up to its limit", `holoSpin=${k}`);
  const t = (await handle(page)).targets.find((x) => x.id === "char:176754");
  const box = await canvasBox(page);
  if (t) {
    await page.mouse.move(box.x + t.x, box.y + t.y);
    await page.mouse.down();
    await page.mouse.move(box.x + t.x - 200, box.y + t.y, { steps: 12 });
    await page.mouse.up();
    await sleep(300);
  }
  const d = (await handle(page)).holoSpin;
  check(!!t && d < k - 0.5, "hologram: dragging it turns it back", `holoSpin=${d}`);
  await ctx.close();
}

async function reduced(browser) {
  const { ctx, page } = await open(browser, "hub=similar", { reduced: true });
  const t = await middle(page, /^(?!hub:)/);
  if (t) { await page.mouse.move(t.x, t.y, { steps: 3 }); await sleep(700); }
  const h = await handle(page);
  check(!!t && h.hovered === t.id && h.lift === 0, "reduced: a hovered cover doesn't lift", `lift=${h.lift}`);
  await page.keyboard.press("e");
  await sleep(900); // the probe reports every few frames
  const s = (await handle(page)).spin[t?.id] ?? 0;
  check(s > 0.15, "reduced: E still turns it, at once", `spin=${s}`);
  await page.mouse.move(5, 890);
  const a = await handle(page);
  await page.keyboard.press("+");
  await sleep(900);
  const b = await handle(page);
  check(closeness(b) > closeness(a) + 0.1, "reduced: + still moves closer, in a step", `${closeness(a)} → ${closeness(b)}`);
  await ctx.close();
}

async function touch(browser) {
  const { ctx, page } = await open(browser, "hub=franchise", { size: PHONE });
  const cdp = await ctx.newCDPSession(page);
  const t = await middle(page);
  check(!!t, "phone: a cover on screen", t?.id ?? JSON.stringify((await handle(page)).targets));
  const touchAt = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
  if (t) {
    await touchAt("touchStart", [t]);
    for (let i = 1; i <= 8; i++) { await touchAt("touchMove", [{ x: t.x + i * 12, y: t.y }]); await sleep(16); }
    await touchAt("touchEnd", []);
    await sleep(300);
    const h = await handle(page);
    check((h.spin[t.id] ?? 0) > 0.4, "phone: a one-finger drag on a cover turns it", `spin=${h.spin[t.id]}`);
  }
  const a = closeness(await handle(page));
  const c = { x: 195, y: 600 };
  await touchAt("touchStart", [{ x: c.x - 30, y: c.y }, { x: c.x + 30, y: c.y }]);
  for (let i = 1; i <= 8; i++) { await touchAt("touchMove", [{ x: c.x - 30 - i * 10, y: c.y }, { x: c.x + 30 + i * 10, y: c.y }]); await sleep(16); }
  await touchAt("touchEnd", []);
  await sleep(400);
  const b = closeness(await handle(page));
  check(b > a + 0.2, "phone: a pinch moves closer", `${a} → ${b}`);
  await ctx.close();
}

async function pane(browser) {
  for (const [name, size] of [["desktop", DESKTOP], ["phone", PHONE]]) {
    const { ctx, page } = await open(browser, "hub=characters&node=char:176754", { size });
    const p = await page.evaluate(() => {
      const el = document.querySelector(".ow-panel");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { diegetic: el.hasAttribute("data-diegetic"), placed: el.hasAttribute("data-placed"), transform: getComputedStyle(el).transform, w: r.width, l: r.left, r: r.right, text: el.textContent.length };
    });
    check(!!p && p.diegetic && p.placed && p.transform.startsWith("matrix3d"), `pane ${name}: the record stands in the world`, p ? `w=${Math.round(p.w)} ${Math.round(p.l)}..${Math.round(p.r)}` : "none");
    if (name === "phone") check(!!p && p.l >= -2 && p.r <= 392, "pane phone: on screen at 390px");
    const sheet = await page.$(".ow-panel:not([data-diegetic]), .ow-sheet-handle");
    check(!sheet, `pane ${name}: no sheet or panel over the scene`);
    if (name === "desktop") {
      const hint = await page.$eval(".ow-hint", (el) => el.textContent).catch(() => "");
      check(/Q\/E/.test(hint) && /\+\/−/.test(hint), "HUD hint lists rotate (Q/E) and zoom (+/−)");
      const keys = await page.$eval(".ow-outline-keys", (el) => el.textContent).catch(() => "");
      check(/Q \/ E/.test(keys) && /\+ \/ −/.test(keys), "outline lists the controls");
    }
    await ctx.close();
  }
}

const browser = await chromium.launch({ executablePath: CHROMIUM, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const hd = SECTIONS.filter((s) => ["hover", "drag", "wheel", "keys"].includes(s));
  if (hd.length) await hoverDrag(browser, hd);
  if (SECTIONS.includes("hologram")) await hologram(browser);
  if (SECTIONS.includes("reduced")) await reduced(browser);
  if (SECTIONS.includes("touch")) await touch(browser);
  if (SECTIONS.includes("pane")) await pane(browser);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
