// The Construct's depth worker (docs/theme-worlds/PLAN.md §4.1): Depth Anything V2 Small on
// onnxruntime-web, WebGPU where the browser has it (through the runtime's JSPI build), else WASM
// with as many threads as the page's isolation allows. Started by ./depth.ts only once a viewer
// opens their first hologram on a desktop `high` device. The runtime and the model are our own
// files (scripts/fetch-depth-model.mjs, listed in /worlds/matrix/depth/manifest.json): nothing is
// fetched from anywhere else, and the portraits never leave the browser.
//
// The runtime is loaded with a plain import() of its own unbundled module, left alone by the
// bundler, so neither it nor its WASM is in any chunk; this worker's chunk is only this file and
// the small pure helpers it imports.

import type * as Ort from "onnxruntime-web";
import { MANIFEST_URL, encodeDepth, hex, inputSize, isManifest, toInput, type DepthManifest } from "@/lib/construct-depth";
import { cachedFetch, dropCached, putMap } from "@/lib/construct-depth-store";

export type DepthRequest = { type: "depth"; id: number; key: string; bitmap: ImageBitmap };
export type DepthStatus = {
  type: "status";
  state: "loading" | "ready" | "failed";
  backend?: "webgpu" | "wasm";
  threads?: number;
  isolated?: boolean;
  initMs?: number; // fetching (or reading from the cache), checking and compiling the model
  bytes?: number; // what came over the network this time (0 on a cached visit)
  fromCache?: boolean;
  error?: string;
};
export type DepthReply = { type: "depth"; id: number; key: string; map: Uint8Array | null; ms?: number; error?: string };

type Session = { ort: typeof Ort; session: Ort.InferenceSession; backend: "webgpu" | "wasm" };

const post = (msg: DepthStatus | DepthReply, transfer: Transferable[] = []) => self.postMessage(msg, { transfer });

async function manifest(): Promise<DepthManifest> {
  // Revalidated every time, so a new build's files are picked up; everything it names is
  // fingerprinted and immutable.
  const res = await fetch(MANIFEST_URL, { cache: "no-cache", credentials: "same-origin" });
  if (!res.ok) throw new Error(`no depth model on this build (${res.status})`);
  const m: unknown = await res.json();
  if (!isManifest(m)) throw new Error("bad depth manifest");
  return m;
}

// The model's bytes: its parts joined (each is under the static-asset limit), checked against
// its checksum. A cached copy that fails the check is dropped and fetched again, once.
async function modelBytes(m: DepthManifest, retry = true): Promise<{ bytes: Uint8Array; net: number; fromCache: boolean }> {
  const parts = await Promise.all(m.model.parts.map((p) => cachedFetch(p)));
  const bytes = new Uint8Array(m.model.size);
  let at = 0;
  for (const p of parts) {
    if (at + p.bytes.byteLength > bytes.length) break;
    bytes.set(new Uint8Array(p.bytes), at);
    at += p.bytes.byteLength;
  }
  const ok = at === m.model.size && hex(await crypto.subtle.digest("SHA-256", bytes)) === m.model.sha256;
  if (!ok) {
    await Promise.all(m.model.parts.map(dropCached));
    if (retry) return modelBytes(m, false);
    throw new Error("the depth model failed its checksum");
  }
  return { bytes, net: parts.reduce((s, p) => s + (p.fromCache ? 0 : p.bytes.byteLength), 0), fromCache: parts.every((p) => p.fromCache) };
}

type Adapter = { isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean; vendor?: string; architecture?: string; description?: string } };
type Gpu = { requestAdapter: () => Promise<Adapter | null> };

// A software adapter (SwiftShader, a CPU fallback) is slower than WASM on the same CPU.
const software = (a: Adapter) => a.isFallbackAdapter === true || a.info?.isFallbackAdapter === true
  || /swiftshader|llvmpipe|software|cpu/i.test(`${a.info?.vendor ?? ""} ${a.info?.architecture ?? ""} ${a.info?.description ?? ""}`);

async function start(): Promise<Session> {
  const t0 = performance.now();
  post({ type: "status", state: "loading" });
  const m = await manifest();
  // WebGPU needs the runtime's JSPI build (its other WebGPU builds are over the 25 MiB asset
  // limit); without JSPI, or without an adapter, the CPU build.
  const gpu = (navigator as Navigator & { gpu?: Gpu }).gpu;
  const jspi = typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === "function";
  const found = jspi && gpu ? await gpu.requestAdapter().catch(() => null) : null;
  const adapter = found && !software(found) ? found : null;
  const build = adapter ? m.ort.jspi : m.ort.wasm;
  const [ort, binary, model] = await Promise.all([
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ build.module) as Promise<typeof Ort>,
    cachedFetch(build.binary),
    modelBytes(m),
  ]);
  // Threads need a cross-origin-isolated page (SharedArrayBuffer); without it, one.
  const isolated = (self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
  const threads = isolated ? Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2))) : 1;
  ort.env.wasm.wasmPaths = { mjs: build.glue, wasm: build.binary };
  ort.env.wasm.wasmBinary = binary.bytes;
  ort.env.wasm.numThreads = threads;
  ort.env.wasm.proxy = false;
  ort.env.logLevel = "error";
  let session: Ort.InferenceSession | null = null;
  let backend: Session["backend"] = "wasm";
  if (adapter) {
    try {
      session = await ort.InferenceSession.create(model.bytes, { executionProviders: ["webgpu"], graphOptimizationLevel: "all", logSeverityLevel: 3 });
      backend = "webgpu";
    } catch { /* fall through to WASM */ }
  }
  session ??= await ort.InferenceSession.create(model.bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all", logSeverityLevel: 3 });
  post({
    type: "status", state: "ready", backend, threads: backend === "wasm" ? threads : undefined, isolated,
    initMs: Math.round(performance.now() - t0), bytes: model.net + (binary.fromCache ? 0 : binary.bytes.byteLength), fromCache: model.fromCache && binary.fromCache,
  });
  return { ort, session, backend };
}

let ready: Promise<Session> | null = null;
let queue: Promise<unknown> = Promise.resolve();

async function depth(s: Session, bitmap: ImageBitmap): Promise<{ map: Uint8Array; ms: number }> {
  const [w, h] = inputSize(bitmap.width / bitmap.height);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d context");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const px = ctx.getImageData(0, 0, w, h).data;
  const t0 = performance.now();
  const input = new s.ort.Tensor("float32", toInput(px, w, h), [1, 3, h, w]);
  const out = await s.session.run({ [s.session.inputNames[0]]: input });
  const pred = out[s.session.outputNames[0]];
  const data = (await pred.getData()) as Float32Array;
  const ms = performance.now() - t0;
  const dims = pred.dims;
  const ph = dims[dims.length - 2], pw = dims[dims.length - 1];
  input.dispose();
  pred.dispose();
  return { map: encodeDepth(data, pw, ph), ms };
}

self.addEventListener("message", (e: MessageEvent<DepthRequest>) => {
  const req = e.data;
  if (req?.type !== "depth") return;
  ready ??= start().catch((err: unknown) => {
    post({ type: "status", state: "failed", error: String((err as Error)?.message ?? err) });
    throw err;
  });
  // One portrait at a time: the model is the bottleneck, and a queue keeps memory flat.
  queue = queue.then(async () => {
    try {
      const s = await ready!;
      const { map, ms } = await depth(s, req.bitmap);
      await putMap(req.key, map);
      post({ type: "depth", id: req.id, key: req.key, map, ms: Math.round(ms) }, [map.buffer]);
    } catch (err) {
      req.bitmap.close?.();
      post({ type: "depth", id: req.id, key: req.key, map: null, error: String((err as Error)?.message ?? err) });
    }
  });
});
