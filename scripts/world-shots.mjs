#!/usr/bin/env node
// Screenshots of the title world for human review (docs/theme-worlds/PLAN.md §5): every theme ×
// {anime, manga} × {desktop, phone} × {overview, a hub, a node, a person web, reduced motion}.
// Headless Chromium draws WebGL through SwiftShader, so frame rates mean nothing here; draw
// calls, triangles and textures (window.__world.stats) are what to check against the budgets.
// There is no pixel-diff gate (GL output varies across drivers): it only asserts that the canvas
// isn't blank, and it collects console errors.
//
//   node scripts/world-shots.mjs                    # all of it, against a `next dev` on :3003
//   WORLD_THEMES=matrix,rustic node scripts/world-shots.mjs
//   WORLD_BASE=http://localhost:3003 WORLD_OUT=.world-shots/run1 node scripts/world-shots.mjs
//
// Env: WORLD_BASE (server), WORLD_OUT (folder, default .world-shots/<timestamp>), WORLD_THEMES,
// WORLD_MEDIA (anime,manga), WORLD_VIEWPORTS (desktop,phone), WORLD_STATES (overview,hub,node,
// person,reduced), WORLD_CLOCK (the frozen time in seconds, default 12), WORLD_TIER (pins the
// tier: "device" pins what the viewport stands for, high on desktop and mid on phones, as real
// devices get; "auto" lets SwiftShader be detected, which is low; or high/mid/low), CHROMIUM (executable),
// WORLD_LD_LIBRARY_PATH (extra shared-library folder for Chromium, if the system lacks some).
//
// Pages the engine's test hooks don't run on (a production build, or a build from before them)
// still work: it then waits a fixed settle time instead of on window.__world (set WORLD_HOOKS=0
// to skip waiting for them).

import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import sharp from "sharp";

const env = (k, d) => process.env[k] ?? d;
const list = (k, d) => env(k, d).split(",").map((s) => s.trim()).filter(Boolean);

const BASE = env("WORLD_BASE", "http://localhost:3003");
const OUT = env("WORLD_OUT", path.join(".world-shots", new Date().toISOString().replace(/[:.]/g, "-")));
const CLOCK = Number(env("WORLD_CLOCK", "12"));
const THEMES = list("WORLD_THEMES", "matrix,rustic,retro,minimal,comic-strip,manga");
const MEDIA = list("WORLD_MEDIA", "anime,manga");
const VIEWPORTS = list("WORLD_VIEWPORTS", "desktop,phone");
const STATES = list("WORLD_STATES", "overview,hub,node,person,reduced");
const TIER = env("WORLD_TIER", "device");
const tierFor = (vp) => (TIER === "auto" ? null : TIER === "device" ? (vp === "phone" ? "mid" : "high") : TIER);
const CHROMIUM = env("CHROMIUM", path.join(homedir(), ".cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell"));

const SIZES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

// Known-good titles: Frieren (a big cast, a long franchise) and a manga. The manga's node and
// person web are found from its own outline, whose links carry every location.
const TITLES = {
  anime: {
    path: "/anime/154587/world",
    states: {
      overview: "",
      hub: "hub=cast",
      node: "hub=characters&node=char:176754",
      person: "hub=cast&node=va:112215&person=112215",
      reduced: "hub=cast&node=va:112215",
    },
  },
  manga: {
    path: "/manga/30002/world",
    states: { overview: "", hub: "hub=staff", node: "discover:node", person: "discover:person", reduced: "discover:node" },
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The canvas region's spread of values: a blank (single-colour) canvas has none.
async function canvasSpread(png, box) {
  const img = sharp(png);
  const meta = await img.metadata();
  const scale = meta.width / SIZES[box.vp].viewport.width;
  const left = Math.max(0, Math.round(box.x * scale)), top = Math.max(0, Math.round(box.y * scale));
  const width = Math.min(meta.width - left, Math.round(box.width * scale)), height = Math.min(meta.height - top, Math.round(box.height * scale));
  if (width < 4 || height < 4) return 0;
  const { channels } = await sharp(png).extract({ left, top, width, height }).stats();
  return Math.max(...channels.slice(0, 3).map((c) => c.stdev));
}

// The engine's view of the page when its test hooks run; null when they don't.
const worldState = (page) => page.evaluate(() => {
  const w = window.__world;
  return w ? { ready: w.ready, busy: w.busy, experience: w.experience, tier: w.tier, location: w.location, stats: w.stats } : null;
});

async function settle(page, label) {
  await page.waitForSelector(".ow-world", { timeout: 60_000 });
  // WORLD_HOOKS=0: a build without the test hooks (production, or one from before them).
  const hooked = process.env.WORLD_HOOKS !== "0"
    && await page.waitForFunction(() => window.__world?.ready === true, null, { timeout: 45_000 }).then(() => true, () => false);
  if (!hooked) {
    // No hooks (or no WebGL): wait on the canvas, then a fixed time for flights and portraits.
    await page.waitForSelector("canvas", { timeout: 20_000 }).catch(() => console.warn(`  ${label}: no canvas`));
    await sleep(4500);
    return;
  }
  await page.waitForFunction(() => window.__world && !window.__world.busy, null, { timeout: 20_000 }).catch(() => console.warn(`  ${label}: still in a transition`));
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  // Camera smoothing and label fades converge over about a second once a flight has landed.
  await sleep(2200);
}

// A manga node / person-web location, read from the outline's links (staff, since manga has no cast).
async function discover(page, what) {
  const hrefs = await page.$$eval(".ow-outline a[href^='?']", (as) => as.map((a) => a.getAttribute("href")));
  const pick = (re) => hrefs.find((h) => re.test(h));
  const href = what === "person" ? pick(/hub=staff.*person=/) : pick(/hub=staff&node=[^&]+$/);
  return href ? href.slice(1) : null;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROMIUM,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    env: { ...process.env, ...(process.env.WORLD_LD_LIBRARY_PATH ? { LD_LIBRARY_PATH: process.env.WORLD_LD_LIBRARY_PATH } : {}) },
  });
  const report = [];
  let failures = 0;
  const host = new URL(BASE).hostname;

  for (const theme of THEMES) {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({ ...SIZES[vp], baseURL: BASE });
      await context.addCookies([{ name: "ov_theme", value: theme, domain: host, path: "/" }]);
      for (const media of MEDIA) {
        const title = TITLES[media];
        let found = {};
        for (const state of STATES) {
          const label = `${theme}-${media}-${vp}-${state}`;
          const page = await context.newPage();
          const errors = [];
          page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
          page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
          await page.emulateMedia({ reducedMotion: state === "reduced" ? "reduce" : "no-preference" });
          try {
            let query = title.states[state];
            if (query?.startsWith("discover:")) {
              const what = query.slice("discover:".length);
              if (!(what in found)) {
                await page.goto(`${title.path}?worldclock=${CLOCK}`, { waitUntil: "domcontentloaded" });
                await page.waitForSelector(".ow-outline a", { state: "attached", timeout: 60_000 });
                found = { node: await discover(page, "node"), person: await discover(page, "person") };
              }
              query = found[what];
              if (!query) { console.warn(`  ${label}: nothing to discover, skipped`); await page.close(); continue; }
            }
            const tier = tierFor(vp);
            const url = `${title.path}?${[query, `worldclock=${CLOCK}`, tier && `worldtier=${tier}`].filter(Boolean).join("&")}`;
            await page.goto(url, { waitUntil: "domcontentloaded" });
            await settle(page, label);
            const png = await page.screenshot({ type: "png" });
            const file = path.join(OUT, `${label}.png`);
            await writeFile(file, png);
            const box = await page.$eval(".ow-world canvas", (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }).catch(() => null);
            const spread = box ? await canvasSpread(png, { ...box, vp }) : 0;
            const world = await worldState(page);
            const blank = spread < 2;
            if (blank) failures++;
            // AniList's CDN refuses the first, cached, non-CORS copy of a portrait; the texture
            // loader then retries with a cache-bust. Those errors are expected.
            const real = errors.filter((e) => !/CORS|Access-Control-Allow-Origin|net::ERR_FAILED/i.test(e));
            report.push({ label, url, spread: Number(spread.toFixed(1)), blank, world, errors: real });
            const s = world?.stats;
            console.log(`${blank ? "BLANK" : "ok   "} ${label}  spread=${spread.toFixed(1)}`
              + (world ? `  tier=${world.tier} exp=${world.experience}${s ? ` calls=${s.calls} tris=${s.triangles} tex=${s.textures} fps=${s.fps} dpr=${s.dpr}` : ""}` : "  (no hooks)")
              + (real.length ? `  errors=${real.length}` : ""));
            for (const e of real.slice(0, 3)) console.log(`        ${e.slice(0, 200)}`);
          } catch (e) {
            failures++;
            report.push({ label, error: String(e) });
            console.log(`FAIL  ${label}: ${String(e).split("\n")[0]}`);
          }
          await page.close();
        }
      }
      await context.close();
    }
  }
  await browser.close();
  await writeFile(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
  console.log(`\n${report.length} shots in ${OUT}${failures ? `, ${failures} failed or blank` : ""}`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
