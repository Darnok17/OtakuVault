#!/usr/bin/env node
// Behaviour checks for the Matrix world (Phase 1 closing verification, docs/theme-worlds/PLAN.md
// §5 and §6.1), against a `next dev` on :3003. world-shots.mjs covers the frames; this covers
// what a frame can't show:
//
//   intro      the full intro on a fresh session, the short one after it, and skip (S) mid-intro;
//   keyboard   Tab into the quick nav → arrows → Enter → Enter → Enter (person web) → Esc ×3,
//              through every level, for the cast (anime) and staff (manga) hubs;
//   cross      "Fly to its world" from Similar: the dissolve, the navigation, the short intro on arrival;
//   parity     every label the scene draws (DOM label layer) is also in the outline, every hub;
//   sound      off for a first-timer, M turns it on and it persists across a reload, M again off;
//   glitch     ?worldglitch=stress for 9 s: drawn glitch bands per second stay ≤ 3;
//   budgets    renderer.info per hub at each tier against PLAN §4.
//
//   node scripts/world-matrix-check.mjs [sections…]     # WORLD_BASE, CHROMIUM as world-shots.mjs

import { homedir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.WORLD_BASE ?? "http://localhost:3003";
const CHROMIUM = process.env.CHROMIUM ?? path.join(homedir(), ".cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell");
const ANIME = "/anime/154587/world", MANGA = "/manga/30002/world", WEBTOON = "/webtoons/105398/world", NOVEL = "/novels/85470/world";
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const BUDGET = { high: { calls: 150, tris: 1_500_000 }, mid: { calls: 80, tris: 400_000 }, low: { calls: 40, tris: 120_000 } };
const SECTIONS = process.argv.slice(2).length ? process.argv.slice(2) : ["intro", "keyboard", "cross", "parity", "sound", "glitch", "budgets"];

let failures = 0;
const check = (ok, what, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`); if (!ok) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newContext(browser, size = DESKTOP) {
  const ctx = await browser.newContext({ ...size, baseURL: BASE });
  await ctx.addCookies([{ name: "ov_theme", value: "matrix", domain: new URL(BASE).hostname, path: "/" }]);
  return ctx;
}
const ready = (page) => page.waitForFunction(() => window.__world?.ready === true, null, { timeout: 90_000 });
const idle = (page, timeout = 20_000) => page.waitForFunction(() => window.__world && !window.__world.busy, null, { timeout });
const loc = (page) => page.evaluate(() => window.__world.location);
// Press a key and wait for the location it should lead to, then for the transition and the
// quick nav to settle (the nav swaps at the transition's reveal, a beat after the location).
async function press(page, key, want) {
  const before = JSON.stringify(await loc(page));
  await page.keyboard.press(key);
  await page.waitForFunction((b) => JSON.stringify(window.__world.location) !== b, before, { timeout: 15_000 }).catch(() => {});
  await sleep(200);
  await idle(page, 30_000).catch(() => {});
  await sleep(900);
  return want ? want(await loc(page)) : true;
}
const fmt = (l) => `${l.hub ?? "·"}/${l.node ?? "·"}/${l.person ?? "·"}${l.work ? `/${l.work}` : ""}`;

// How long the first transition (the intro) keeps the world busy.
async function introLength(page) {
  await page.waitForFunction(() => window.__world?.busy === true || window.__world?.ready === true, null, { timeout: 90_000 });
  const t0 = Date.now();
  await idle(page, 30_000);
  return Date.now() - t0;
}

async function intro(browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.goto(`${ANIME}?worldtier=high`, { waitUntil: "domcontentloaded" });
  const full = await introLength(page);
  check(full > 3500, "intro: the full one on a fresh session", `${full} ms busy`);
  await page.goto(`${ANIME}?worldtier=high`, { waitUntil: "domcontentloaded" });
  const short = await introLength(page);
  check(short < 2500 && short < full, "intro: the short one on the next visit", `${short} ms busy`);
  // Skip: a fresh session again, S as soon as it starts.
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(`${ANIME}?worldtier=high`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__world?.busy === true, null, { timeout: 90_000 });
  await sleep(300);
  const t0 = Date.now();
  await page.keyboard.press("s");
  await idle(page, 5000).catch(() => {});
  const skipped = Date.now() - t0;
  check(skipped < 800, "intro: S skips it", `idle ${skipped} ms after S`);
  await ctx.close();
}

// Tab until the focus is in the quick nav (the keyboard's way into the scene).
async function tabIn(page) {
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(() => !!document.activeElement?.closest(".ow-a11y") && !!document.activeElement.getAttribute("data-target"))) return true;
  }
  return false;
}
const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute("data-target") ?? document.activeElement?.textContent ?? null);

async function keyboardPath(browser, title, hub, label) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.addInitScript(() => sessionStorage.setItem("ov-world-intro-seen", "1"));
  await page.goto(`${title}?worldtier=high&worldclock=12`, { waitUntil: "domcontentloaded" });
  await ready(page); await idle(page); await sleep(800);
  const steps = [];
  check(await tabIn(page), `keyboard (${label}): Tab reaches the scene's targets`, `focus=${await focused(page)}`);
  // Arrows walk the doorways until the hub's.
  let found = false;
  for (let i = 0; i < 12 && !found; i++) {
    if ((await focused(page)) === `hub:${hub}`) found = true;
    else { await page.keyboard.press("ArrowRight"); await sleep(250); }
  }
  check(found, `keyboard (${label}): arrows move between doorways to hub:${hub}`);
  await press(page, "Enter");
  let l = await loc(page); steps.push(fmt(l));
  check(l.hub === hub && !l.node, `keyboard (${label}): Enter dives into ${hub}`, fmt(l));
  // Into the room: the focus stays in the quick nav, now on the room's targets.
  if (!(await page.evaluate(() => !!document.activeElement?.getAttribute("data-target")))) await tabIn(page);
  const a = await focused(page);
  await page.keyboard.press("ArrowRight"); await sleep(300);
  const b = await focused(page);
  check(!!a && !!b && a !== b, `keyboard (${label}): arrows move between targets in the room`, `${a} → ${b}`);
  await press(page, "Enter");
  l = await loc(page); steps.push(fmt(l));
  check(!!l.node, `keyboard (${label}): Enter opens a node`, fmt(l));
  // Enter again on the open node jacks into its person web (the Construct's "deeper").
  const target = await focused(page);
  if (target !== l.node) await page.evaluate((id) => document.querySelector(`.ow-a11y [data-target='${id}']`)?.focus(), l.node);
  await press(page, "Enter");
  await sleep(800);
  l = await loc(page); steps.push(fmt(l));
  check(l.person != null, `keyboard (${label}): Enter again opens the person web`, fmt(l));
  // Inside the web: an arrow to one of their works, Enter opens it (the fourth level).
  await page.waitForFunction(() => document.querySelectorAll(".ow-a11y [data-target]").length > 0, null, { timeout: 20_000 }).catch(() => {});
  if (!(await page.evaluate(() => !!document.activeElement?.getAttribute("data-target")))) await tabIn(page);
  await page.keyboard.press("ArrowRight"); await sleep(300);
  await press(page, "Enter");
  l = await loc(page); steps.push(`${fmt(l)}/${l.work ?? "·"}`);
  check(l.work != null, `keyboard (${label}): arrow + Enter opens a work in the web`, `${fmt(l)} work=${l.work}`);
  // Esc surfaces one level each time.
  for (const want of [(x) => x.work == null && x.person != null, (x) => x.person == null && !!x.node, (x) => !x.node && !!x.hub, (x) => !x.hub]) {
    await press(page, "Escape");
    l = await loc(page); steps.push(fmt(l));
    check(want(l), `keyboard (${label}): Esc steps out one level`, fmt(l));
  }
  const kept = await page.evaluate(() => !!document.activeElement?.closest(".ow-a11y"));
  check(kept, `keyboard (${label}): focus kept in the quick nav after surfacing`, steps.join(" → "));
  await ctx.close();
}

async function cross(browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.addInitScript(() => sessionStorage.setItem("ov-world-intro-seen", "1"));
  await page.goto(`${ANIME}?hub=similar&worldtier=high`, { waitUntil: "domcontentloaded" });
  await ready(page); await idle(page);
  const href = await page.$$eval(".ow-outline a[href^='?hub=similar&node=']", (as) => as[0]?.getAttribute("href"));
  await page.goto(`${ANIME}${href}&worldtier=high`, { waitUntil: "domcontentloaded" });
  await ready(page); await idle(page); await sleep(800);
  const from = page.url();
  // Only the arrival flag may make the next intro short.
  await page.evaluate(() => sessionStorage.removeItem("ov-world-intro-seen"));
  const fly = page.locator("a", { hasText: "Fly to its world" }).first();
  check(await fly.count() > 0, "cross-title: the card offers Fly to its world");
  await fly.click();
  const dissolving = await page.waitForFunction(() => window.__world?.busy === true, null, { timeout: 5000 }).then(() => true, () => false);
  await page.waitForURL((u) => u.pathname !== new URL(from).pathname, { timeout: 30_000 });
  const arrived = page.url();
  await page.waitForFunction(() => window.__world?.ready === true && window.__world.location != null, null, { timeout: 90_000 });
  const t0 = Date.now();
  await idle(page, 20_000);
  const introMs = Date.now() - t0;
  const flag = await page.evaluate(() => sessionStorage.getItem("ov-world-arrived"));
  check(dissolving && arrived !== from && introMs < 2500 && flag == null, "cross-title: exit dissolve → navigate → short intro on arrival",
    `${new URL(from).pathname} → ${new URL(arrived).pathname}, intro ${introMs} ms, arrival flag consumed=${flag == null}`);
  await ctx.close();
}

async function parity(browser) {
  for (const [title, label] of [[ANIME, "anime"], [MANGA, "manga"], [WEBTOON, "webtoon"], [NOVEL, "novel"]]) {
    const ctx = await newContext(browser);
    const page = await ctx.newPage();
    await page.addInitScript(() => sessionStorage.setItem("ov-world-intro-seen", "1"));
    await page.goto(`${title}?worldtier=high&worldclock=12`, { waitUntil: "domcontentloaded" });
    await ready(page);
    const hubs = [...new Set(await page.$$eval(".ow-outline a[href^='?hub=']", (as) => as.map((a) => a.getAttribute("href")).filter((h) => /^\?hub=[^&]+$/.test(h))))];
    const missing = [];
    let total = 0;
    for (const q of ["", ...hubs]) {
      if (q) { await page.goto(`${title}${q}&worldtier=high&worldclock=12`, { waitUntil: "domcontentloaded" }); await ready(page); }
      await idle(page); await sleep(500);
      // Read twice, two seconds apart: a label caught mid-scramble (ScrambleText) isn't a miss.
      const read = () => page.evaluate(() => {
        const norm = (s) => s.replace(/\s+/g, " ").trim().toLowerCase();
        const outline = norm(document.querySelector(".ow-outline")?.textContent ?? "");
        // A label's sub may join two facts with " · " (a doorway's kanji and its count): each part is checked.
        // The Relay's ring captions name their streams' glyph set (katakana, Latin…): decoration, not a fact.
        const sets = new Set(["カタカナ", "0-9", "latin", "한글", "кириллица", "ελληνικά", "汉字", "عربي", "ไทย"].map((x) => x.toLowerCase()));
        const texts = [...document.querySelectorAll(".cx-label")].flatMap((l) => [...l.querySelectorAll(".cx-label-text, .cx-label-sub, .cx-label-badge")]
          .flatMap((e) => (e.classList.contains("cx-label-sub") ? (e.textContent ?? "").split(" · ") : [e.textContent ?? ""]).map(norm)))
          .filter((t) => t && !/^[\d\s·/%]+$/.test(t) && !sets.has(t));
        return { total: texts.length, missing: [...new Set(texts.filter((t) => !outline.includes(t)))] };
      });
      const r1 = await read();
      await sleep(2000);
      const r2 = await read();
      const r = { total: r2.total, missing: r2.missing.filter((m) => r1.missing.includes(m)) };
      total += r.total;
      missing.push(...r.missing.map((m) => `${q || "atrium"}: ${m}`));
    }
    check(missing.length === 0, `parity (${label}): every label in the scene is in the outline`, `${total} label texts over ${hubs.length + 1} spaces${missing.length ? `; missing: ${missing.slice(0, Number(process.env.PARITY_SHOW ?? 12)).join(" | ")}` : ""}`);
    await ctx.close();
  }
}

async function sound(browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.goto(`${ANIME}?worldtier=high`, { waitUntil: "domcontentloaded" });
  await ready(page); await idle(page, 30_000);
  const first = await page.evaluate(() => ({ ls: localStorage.getItem("ov-world-audio"), pressed: document.querySelector(".ow-sound-toggle")?.getAttribute("aria-pressed") }));
  check(first.ls == null && first.pressed === "false", "sound: off for a first-time viewer", JSON.stringify(first));
  await page.keyboard.press("m"); await sleep(400);
  const on = await page.evaluate(() => ({ ls: localStorage.getItem("ov-world-audio"), pressed: document.querySelector(".ow-sound-toggle")?.getAttribute("aria-pressed") }));
  await page.reload({ waitUntil: "domcontentloaded" }); await ready(page); await idle(page, 30_000); await sleep(500);
  const kept = await page.evaluate(() => ({ ls: localStorage.getItem("ov-world-audio"), pressed: document.querySelector(".ow-sound-toggle")?.getAttribute("aria-pressed") }));
  await page.keyboard.press("m"); await sleep(400);
  const off = await page.evaluate(() => ({ ls: localStorage.getItem("ov-world-audio"), pressed: document.querySelector(".ow-sound-toggle")?.getAttribute("aria-pressed") }));
  check(JSON.parse(on.ls ?? "{}").on === true && kept.pressed === "true" && JSON.parse(off.ls ?? "{}").on === false && off.pressed === "false",
    "sound: M on → persisted across a reload → M off (muted persisted)", `on=${on.ls} reload=${kept.pressed} off=${off.ls}`);
  await ctx.close();
}

async function glitch(browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.goto(`${ANIME}?hub=characters&node=char:176754&worldtier=high&worldglitch=stress`, { waitUntil: "domcontentloaded" });
  await ready(page);
  await sleep(9000);
  const g = await page.evaluate(() => window.__world.metrics.glitch);
  check(g && g.maxPerSecond <= 3 && g.drawn > 0, "glitch: drawn bands ≤ 3 per second under a 20/s request storm", JSON.stringify(g));
  await ctx.close();
}

async function budgets(browser) {
  for (const [tier, size] of [["high", DESKTOP], ["mid", PHONE], ["low", DESKTOP]]) {
    const ctx = await newContext(browser, size);
    const page = await ctx.newPage();
    await page.addInitScript(() => sessionStorage.setItem("ov-world-intro-seen", "1"));
    const rows = [];
    for (const q of ["", "hub=details", "hub=characters", "hub=characters&node=char:176754", "hub=cast", "hub=cast&node=va:112215&person=112215", "hub=staff", "hub=franchise", "hub=similar", "hub=watch"]) {
      await page.goto(`${ANIME}?${q}${q ? "&" : ""}worldtier=${tier}&worldclock=12`, { waitUntil: "domcontentloaded" });
      await ready(page); await idle(page, 30_000).catch(() => {}); await sleep(2500);
      const s = await page.evaluate(() => ({ ...window.__world.stats, holo: window.__world.metrics.hologram?.points ?? null }));
      rows.push({ q: q || "atrium", ...s });
    }
    const maxCalls = Math.max(...rows.map((r) => r.calls)), maxTris = Math.max(...rows.map((r) => r.triangles)), maxTex = Math.max(...rows.map((r) => r.textures));
    check(maxCalls <= BUDGET[tier].calls && maxTris <= BUDGET[tier].tris, `budgets (${tier}): draw calls and triangles within PLAN §4`,
      `max calls=${maxCalls}/${BUDGET[tier].calls} tris=${maxTris}/${BUDGET[tier].tris} textures=${maxTex} dpr=${rows[0].dpr}`);
    for (const r of rows) console.log(`     ${tier} ${r.q}: calls=${r.calls} tris=${r.triangles} tex=${r.textures} geo=${r.geometries} dpr=${r.dpr}${r.holo ? ` holo=${r.holo}` : ""}`);
    await ctx.close();
  }
}

const browser = await chromium.launch({ executablePath: CHROMIUM, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const run = {
  intro: () => intro(browser),
  keyboard: async () => { await keyboardPath(browser, ANIME, "cast", "anime cast"); await keyboardPath(browser, MANGA, "staff", "manga staff"); },
  cross: () => cross(browser), parity: () => parity(browser), sound: () => sound(browser), glitch: () => glitch(browser), budgets: () => budgets(browser),
};
for (const s of SECTIONS) {
  try { await run[s](); } catch (e) { check(false, `${s}: threw`, String(e).split("\n")[0]); }
}
await browser.close();
console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
