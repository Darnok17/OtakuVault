#!/usr/bin/env node
// Acceptance checks for the Construct's model depth (docs/theme-worlds/PLAN.md §4.1,
// themes/matrix.md "Theme-specific acceptance"), against a `next dev` on :3003 with the model
// vendored (`pnpm depth:fetch`):
//
//   1. the gate: no depth file is requested on a phone, a tablet, the mid and low tiers, with
//      saveData, with less than 8 GB of memory, with effects off, under reduced motion, or with
//      the setting off (each on its own);
//   2. on a desktop `high` device: nothing is requested in the hub or on hover, the model loads only
//      once a hologram is opened (after the intro), every depth file comes from our own origin,
//      and the fake depth is replaced by the real one (the swap metric);
//   3. a second visit: a stored portrait needs no model at all, and a new one loads the model
//      from the Cache API (no model or WASM bytes over the network);
//   4. Settings → "Detailed holograms" off clears the cached model and depth maps, and the world
//      then refuses with reason "setting".
//
// Every request of every page is logged to <out>/requests.json. Headless Chromium has no
// hardware WebGPU (SwiftShader is refused as a software adapter), so this runs the WASM path.
//
//   node scripts/world-depth.mjs                # WORLD_BASE, WORLD_OUT, CHROMIUM as world-shots.mjs

import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.WORLD_BASE ?? "http://localhost:3003";
const OUT = process.env.WORLD_OUT ?? path.join(".world-shots", `depth-${new Date().toISOString().replace(/[:.]/g, "-")}`);
const CHROMIUM = process.env.CHROMIUM ?? path.join(homedir(), ".cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell");
const ORIGIN = new URL(BASE).origin;
const TITLE = "/anime/154587/world"; // Frieren
const CHAR_A = "char:176754", CHAR_B = "char:183965", CHAR_C = "char:184311";
// AniList's image CDN serves the portraits and covers themselves (PLAN §3.6); nothing else
// outside our origin may be asked for.
const ALLOWED_HOSTS = new Set([new URL(BASE).host, "s4.anilist.co"]);

const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const TABLET = { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const log = [];
let failures = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
  if (!ok) failures++;
};
const isDepth = (u) => new URL(u).pathname.startsWith("/worlds/matrix/depth/");
const isHeavy = (u) => /\/(part\d+\.bin|[^/]+\.wasm)$/.test(new URL(u).pathname);

async function context(browser, size, { theme = {}, init } = {}) {
  const ctx = await browser.newContext({ ...size, baseURL: BASE });
  await ctx.addCookies([{ name: "ov_theme", value: "matrix", domain: new URL(BASE).hostname, path: "/" }]);
  const state = { theme: "matrix", fx: true, holo: true, synced: null, ...theme };
  // Seeded once: later changes (Settings) must stick across loads.
  await ctx.addInitScript((s) => { try { if (localStorage.getItem("ov-theme") == null) localStorage.setItem("ov-theme", JSON.stringify({ state: s, version: 0 })); } catch {} }, state);
  if (init) await ctx.addInitScript(init);
  return ctx;
}

function watch(page, label) {
  const reqs = [];
  page.on("request", (r) => { reqs.push({ url: r.url(), at: Date.now() }); log.push({ label, url: r.url() }); });
  // Worker requests (the runtime's modules) surface on the context too.
  return reqs;
}

// Open a node through the outline's own link (the world's navigation, no reload). Its href is
// URL-encoded (char%3A…), so it's matched decoded.
const openNode = (page, id) => page.evaluate((id) => {
  const a = [...document.querySelectorAll(".ow-outline a")].find((x) => decodeURIComponent(x.getAttribute("href") ?? "").endsWith(`node=${id}`));
  a?.click();
  return !!a;
}, id);
const metrics = (page) => page.evaluate(() => window.__world?.metrics ?? {});
async function openWorld(page, query) {
  await page.goto(`${TITLE}?${query}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__world?.ready === true, null, { timeout: 90_000 });
}

async function gates(browser) {
  const cases = [
    ["phone", PHONE, "worldtier=high", {}, "phone"],
    ["tablet (coarse pointer, wide)", TABLET, "worldtier=high", {}, "phone"],
    ["mid tier", DESKTOP, "worldtier=mid", {}, "tier"],
    ["low tier", DESKTOP, "worldtier=low", {}, "tier"],
    ["saveData", DESKTOP, "worldtier=high", { init: () => Object.defineProperty(navigator, "connection", { get: () => ({ saveData: true }) }) }, "saveData"],
    ["deviceMemory 4", DESKTOP, "worldtier=high", { init: () => Object.defineProperty(navigator, "deviceMemory", { get: () => 4 }) }, "memory"],
    ["effects off", DESKTOP, "worldtier=high", { theme: { fx: false } }, "effects"],
    ["reduced motion", DESKTOP, "worldtier=high", { reduced: true }, "reduced"],
    ["setting off", DESKTOP, "worldtier=high", { theme: { holo: false } }, "setting"],
  ];
  for (const [name, size, tier, opts, reason] of cases) {
    const ctx = await context(browser, size, opts);
    const page = await ctx.newPage();
    if (opts.reduced) await page.emulateMedia({ reducedMotion: "reduce" });
    const reqs = watch(page, `gate:${name}`);
    await openWorld(page, `hub=characters&node=${CHAR_A}&${tier}`);
    await page.waitForTimeout(6000);
    const m = await metrics(page);
    const depthReqs = reqs.filter((r) => isDepth(r.url));
    check(depthReqs.length === 0 && m.depthGate?.ok === false && m.depthGate?.reason === reason,
      `gate: ${name} → no model`, `reason=${m.depthGate?.reason} depth requests=${depthReqs.length} hologram=${m.hologram ? `${m.hologram.points} pts` : "billboard"}`);
    await ctx.close();
  }
}

async function desktop(browser) {
  const ctx = await context(browser, DESKTOP);
  // 2. the first visit
  {
    const page = await ctx.newPage();
    const reqs = watch(page, "visit1");
    await openWorld(page, `hub=characters&worldtier=high`);
    await page.waitForTimeout(4000);
    // Hover every pedestal's outline entry (the engine prefetches on hover) without opening one.
    await page.evaluate(() => { for (const a of [...document.querySelectorAll(".ow-outline a")].filter((a) => decodeURIComponent(a.getAttribute("href") ?? "").includes("node=char:"))) a.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
    await page.waitForTimeout(2000);
    check(!reqs.some((r) => isDepth(r.url)), "no depth request in the hall before a hologram is opened", `requests so far=${reqs.length}`);
    const opened = Date.now();
    check(await openNode(page, CHAR_A), "the hall's outline link opens the first hologram");
    await page.waitForFunction(() => window.__world.metrics.depthSwap, null, { timeout: 120_000 }).catch(() => {});
    const m = await metrics(page);
    const first = reqs.find((r) => isDepth(r.url));
    check(!!first && first.at >= opened, "the model loads only after the first hologram opens", first ? `+${first.at - opened} ms after opening` : "never requested");
    check(m.depth?.state === "ready" && m.depth.maps?.some((x) => x.source === "model"), "the depth map comes from the model",
      `backend=${m.depth?.backend} threads=${m.depth?.threads} init=${m.depth?.initMs} ms inference=${m.depth?.maps?.map((x) => `${x.ms} ms`).join(",")} downloaded=${(m.depth?.bytes / 1048576).toFixed(1)} MiB`);
    check(!!m.depthSwap, "the fake depth draws first and the real depth eases in after the build", m.depthSwap ? `swap began ${m.depthSwap.waitedMs} ms after the map arrived` : "no swap");
    // A second portrait in the same visit, through the world's own navigation.
    await openNode(page, CHAR_B);
    await page.waitForFunction((id) => window.__world.metrics.depth?.maps?.some((x) => x.key.includes(`/b${id.slice(5)}-`)), CHAR_B, { timeout: 60_000 }).catch(() => {});
    const m2 = await metrics(page);
    console.log(`     per portrait: ${m2.depth?.maps?.map((x) => `${x.source}:${x.ms} ms`).join(", ")}`);
    const hosts = [...new Set(reqs.map((r) => new URL(r.url).host))];
    const foreign = reqs.filter((r) => !ALLOWED_HOSTS.has(new URL(r.url).host));
    const depthForeign = reqs.filter((r) => !ALLOWED_HOSTS.has(new URL(r.url).host) && /onnx|huggingface|hf\.co|jsdelivr|unpkg|cdn/i.test(r.url));
    check(foreign.length === 0 && depthForeign.length === 0, "no request outside our origin (beyond AniList's image CDN)", `hosts=${hosts.join(", ")}`);
    check(reqs.filter((r) => isDepth(r.url)).every((r) => new URL(r.url).origin === ORIGIN), "every depth file from our origin",
      reqs.filter((r) => isDepth(r.url)).map((r) => new URL(r.url).pathname.split("/").slice(-2).join("/")).join(" "));
    await page.close();
  }
  // 3. the second visit, same browser profile
  {
    const page = await ctx.newPage();
    const reqs = watch(page, "visit2");
    await openWorld(page, `hub=characters&node=${CHAR_A}&worldtier=high`);
    await page.waitForFunction(() => window.__world.metrics.depth?.maps?.length, null, { timeout: 60_000 }).catch(() => {});
    const m = await metrics(page);
    check(m.depth?.maps?.[0]?.source === "idb" && !reqs.some((r) => isDepth(r.url)), "second visit: a stored portrait's depth map from IndexedDB, no model needed",
      `source=${m.depth?.maps?.[0]?.source} depth requests=${reqs.filter((r) => isDepth(r.url)).length}`);
    await openNode(page, CHAR_C);
    await page.waitForFunction((id) => window.__world.metrics.depth?.maps?.some((x) => x.key.includes(`/b${id.slice(5)}-`)), CHAR_C, { timeout: 120_000 }).catch(() => {});
    const m2 = await metrics(page);
    const heavy = reqs.filter((r) => isHeavy(r.url));
    check(m2.depth?.modelFromCache === true && m2.depth?.bytes === 0, "second visit: a new portrait loads the model from the Cache API, nothing re-downloaded",
      `fromCache=${m2.depth?.modelFromCache} bytes=${m2.depth?.bytes} init=${m2.depth?.initMs} ms; network requests for model/WASM files=${heavy.length} (served from the cache: ${reqs.filter((r) => isDepth(r.url)).map((r) => new URL(r.url).pathname.split("/").pop()).join(" ")})`);
    await page.close();
  }
  return ctx;
}

async function settings(browser, ctx) {
  // 4. sign up (local database), turn the setting off, and check both stores are gone.
  const page = await ctx.newPage();
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const email = `depth-${Date.now()}@example.test`;
  const res = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: ORIGIN },
    data: { email, password: "depth-check-1234", name: "Depth check", agreedToTerms: true, desiredUsername: `depth${Date.now() % 1e8}` },
  });
  if (!res.ok()) { check(false, "sign-up for the Settings check", `${res.status()}`); return; }
  const before = await page.evaluate(async () => ({ caches: await caches.keys(), dbs: (await indexedDB.databases()).map((d) => d.name) }));
  await page.goto("/settings#appearance", { waitUntil: "domcontentloaded" });
  const toggle = page.locator("label.ov-toggle", { hasText: "Detailed holograms" }).locator("input");
  await toggle.waitFor({ state: "attached", timeout: 60_000 });
  check(await toggle.isChecked(), "Settings: Detailed holograms is on by default");
  await page.locator("label.ov-toggle", { hasText: "Detailed holograms" }).click();
  await page.waitForTimeout(1500);
  const after = await page.evaluate(async () => ({ caches: await caches.keys(), dbs: (await indexedDB.databases()).map((d) => d.name), attr: document.documentElement.getAttribute("data-holo") }));
  check(before.caches.includes("ov-depth-model-v1") && before.dbs.includes("ov-depth") && !after.caches.includes("ov-depth-model-v1") && !after.dbs.includes("ov-depth") && after.attr === "off",
    "Settings: turning it off clears the cached model and depth maps", `before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
  const reqs = watch(page, "after-setting-off");
  await openWorld(page, `hub=characters&node=${CHAR_A}&worldtier=high`);
  await page.waitForTimeout(5000);
  const m = await metrics(page);
  check(m.depthGate?.reason === "setting" && !reqs.some((r) => isDepth(r.url)), "with the setting off the world keeps the fake depth", `reason=${m.depthGate?.reason}`);
  await page.close();
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROMIUM,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  if (!process.argv.includes("--no-gates")) await gates(browser);
  const ctx = await desktop(browser);
  await settings(browser, ctx);
  await ctx.close();
  await browser.close();
  await writeFile(path.join(OUT, "requests.json"), JSON.stringify(log, null, 2));
  console.log(`\n${failures ? `${failures} failed` : "all passed"}; ${log.length} requests logged in ${path.join(OUT, "requests.json")}`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
