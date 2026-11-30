#!/usr/bin/env node
// Vendors the Construct's depth model and its runtime into public/worlds/matrix/depth/
// (docs/theme-worlds/PLAN.md §4.1), so at runtime both are served from our own origin and nothing
// is fetched from Hugging Face or a CDN.
//
//   node scripts/fetch-depth-model.mjs      # run by `pnpm build`; `pnpm depth:fetch` for `next dev`
//
// - The model: Depth Anything V2 Small, int8-quantized ONNX (onnx-community/depth-anything-v2-small,
//   Apache-2.0), pinned to a revision and checked against its sha256. It is 26.0 MiB, over the
//   Workers static-asset limit of 25 MiB per file, so it is split in two parts the worker
//   joins (and checks again) in the browser.
// - The runtime: onnxruntime-web's own unbundled ES modules and WASM binaries, copied from
//   node_modules (the CPU build, and the JSPI build for WebGPU), so its thread workers are plain
//   same-origin modules rather than pieces of a bundler chunk.
//
// None of it is committed (the folder is in .gitignore): the download is cached under
// node_modules/.cache/ov-depth and re-checked, so a rebuild costs nothing. If Hugging Face can't
// be reached, the script warns and leaves the model out; the world then keeps the fake depth
// (the worker finds no manifest). DEPTH_REQUIRED=1 makes that an error instead.

import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "public/worlds/matrix/depth");
const CACHE = path.join(ROOT, "node_modules/.cache/ov-depth");
const BASE = "/worlds/matrix/depth/";

const MODEL = {
  id: "onnx-community/depth-anything-v2-small",
  revision: "4472b7362082ad9968fee890ca0f1e5aca36b93d",
  file: "onnx/model_quantized.onnx",
  sha256: "fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d",
  size: 27258801,
};
const PARTS = 2; // ≈13 MB each, well under the 25 MiB limit
const LIMIT = 25 * 1024 * 1024;

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const exists = (p) => stat(p).then(() => true, () => false);

async function model() {
  const cached = path.join(CACHE, `${MODEL.sha256}.onnx`);
  if (await exists(cached)) {
    const buf = await readFile(cached);
    if (sha256(buf) === MODEL.sha256) return buf;
  }
  const url = `https://huggingface.co/${MODEL.id}/resolve/${MODEL.revision}/${MODEL.file}`;
  console.log(`depth: downloading ${MODEL.id}@${MODEL.revision.slice(0, 7)} ${MODEL.file} (${(MODEL.size / 1048576).toFixed(1)} MiB)`);
  const res = await fetch(url, { headers: { "user-agent": "otakuvault-build" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length !== MODEL.size || sha256(buf) !== MODEL.sha256) throw new Error(`checksum mismatch for ${MODEL.file}`);
  await mkdir(CACHE, { recursive: true });
  await writeFile(cached, buf);
  return buf;
}

async function main() {
  // The package's exports map hides package.json and dist/, so its folder is found from a file
  // it does export.
  const require = createRequire(path.join(ROOT, "package.json"));
  const ortDir = path.resolve(path.dirname(require.resolve("onnxruntime-web/ort-wasm-simd-threaded.wasm")), "..");
  const ortVersion = JSON.parse(await readFile(path.join(ortDir, "package.json"), "utf8")).version;
  const dist = path.join(ortDir, "dist");

  let buf;
  try {
    buf = await model();
  } catch (e) {
    const msg = `depth: model not vendored (${e.message}); holograms keep their fake depth`;
    if (process.env.DEPTH_REQUIRED === "1") throw new Error(msg);
    console.warn(msg);
    await rm(path.join(OUT, "manifest.json"), { force: true });
    return;
  }

  // Fingerprinted folders: the runtime by its version, the model by its checksum. public/_headers
  // marks everything under them immutable; only manifest.json is revalidated.
  const ortRel = `ort-${ortVersion}/`;
  const modelRel = `model-${MODEL.sha256.slice(0, 12)}/`;
  await rm(OUT, { recursive: true, force: true });
  await mkdir(path.join(OUT, ortRel), { recursive: true });
  await mkdir(path.join(OUT, modelRel), { recursive: true });

  const files = {
    wasm: { module: "ort.wasm.min.mjs", glue: "ort-wasm-simd-threaded.mjs", binary: "ort-wasm-simd-threaded.wasm" },
    jspi: { module: "ort.jspi.min.mjs", glue: "ort-wasm-simd-threaded.jspi.mjs", binary: "ort-wasm-simd-threaded.jspi.wasm" },
  };
  const ort = { version: ortVersion };
  for (const [build, f] of Object.entries(files)) {
    ort[build] = {};
    for (const [role, name] of Object.entries(f)) {
      const src = path.join(dist, name);
      if ((await stat(src)).size > LIMIT) throw new Error(`${name} is over 25 MiB`);
      await copyFile(src, path.join(OUT, ortRel, name));
      ort[build][role] = `${BASE}${ortRel}${name}`;
    }
  }

  const size = Math.ceil(buf.length / PARTS);
  const parts = [];
  for (let i = 0; i < PARTS; i++) {
    const name = `part${i}.bin`;
    await writeFile(path.join(OUT, modelRel, name), buf.subarray(i * size, Math.min(buf.length, (i + 1) * size)));
    parts.push(`${BASE}${modelRel}${name}`);
  }

  const manifest = { model: { ...MODEL, parts }, ort };
  await writeFile(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(`depth: vendored the model (${PARTS} parts) and onnxruntime-web ${ortVersion} into public${BASE}`);
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
