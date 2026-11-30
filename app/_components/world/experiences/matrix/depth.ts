"use client";

import { MAP_SIZE } from "@/lib/construct-depth";
import { portraitCrop } from "@/lib/construct-hologram";
import { countMaps, getMap } from "@/lib/construct-depth-store";
import { loadImage } from "../../engine/assets";
import { metric } from "../../engine/test-hooks";
import type { DepthReply, DepthRequest, DepthStatus } from "./depth.worker";

// The main thread's side of the holograms' model depth (docs/theme-worlds/PLAN.md §4.1). A
// portrait's map comes from, in order: this visit's memory, IndexedDB (no model needed at all),
// or the worker (./depth.worker.ts), which is started by the first map that isn't stored, so
// the model downloads only once a viewer opens a hologram whose depth isn't known yet. The
// Construct asks only when the gate (lib/construct-depth.ts) passes.
//
// One per page, kept for a short while after the Construct unmounts, so a cross-title hop to the
// next world doesn't load the model again.

type Source = "memory" | "idb" | "model";
export type DepthReport = {
  state: "idle" | "loading" | "ready" | "failed";
  backend: DepthStatus["backend"] | null;
  threads: number | null;
  isolated: boolean | null;
  initMs: number | null;
  bytes: number | null; // fetched over the network for the model and runtime this visit
  modelFromCache: boolean | null;
  maps: { key: string; source: Source; ms: number }[]; // per portrait: where it came from, how long (inference only for "model")
  stored: number | null; // maps in IndexedDB
  error: string | null;
};


class HoloDepth {
  private worker: Worker | null = null;
  private seq = 0;
  private waiting = new Map<number, (map: Uint8Array | null) => void>();
  private memo = new Map<string, Promise<Uint8Array | null>>();
  private reused = new Set<string>();
  private users = 0;
  private idle: ReturnType<typeof setTimeout> | null = null;
  report: DepthReport = { state: "idle", backend: null, threads: null, isolated: null, initMs: null, bytes: null, modelFromCache: null, maps: [], stored: null, error: null };

  get started() { return this.worker != null; }

  acquire() {
    this.users++;
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    return () => {
      this.users--;
      if (this.users > 0) return;
      this.idle = setTimeout(() => this.stop(), 20_000);
    };
  }

  private publish() {
    metric("depth", { ...this.report, maps: [...this.report.maps] });
  }

  private note(key: string, source: Source, ms: number) {
    this.report.maps.push({ key, source, ms: Math.round(ms) });
    if (this.report.maps.length > 64) this.report.maps.shift();
    this.publish();
    void countMaps().then((n) => { this.report.stored = n; this.publish(); });
  }

  private spawn(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL("./depth.worker.ts", import.meta.url), { type: "module", name: "ov-depth" });
    w.addEventListener("message", (e: MessageEvent<DepthStatus | DepthReply>) => {
      const msg = e.data;
      if (msg.type === "status") {
        Object.assign(this.report, {
          state: msg.state, backend: msg.backend ?? this.report.backend, threads: msg.threads ?? this.report.threads,
          isolated: msg.isolated ?? this.report.isolated, initMs: msg.initMs ?? this.report.initMs,
          bytes: msg.bytes ?? this.report.bytes, modelFromCache: msg.fromCache ?? this.report.modelFromCache, error: msg.error ?? null,
        });
        this.publish();
        // A model that can't load fails every request still waiting, and the next ones.
        if (msg.state === "failed") for (const [id, done] of this.waiting) { this.waiting.delete(id); done(null); }
        return;
      }
      const done = this.waiting.get(msg.id);
      this.waiting.delete(msg.id);
      if (msg.map && msg.map.length === MAP_SIZE * MAP_SIZE) this.note(msg.key, "model", msg.ms ?? 0);
      done?.(msg.map && msg.map.length === MAP_SIZE * MAP_SIZE ? msg.map : null);
    });
    w.addEventListener("error", () => {
      this.report.state = "failed";
      this.report.error = "worker error";
      this.publish();
      for (const [id, done] of this.waiting) { this.waiting.delete(id); done(null); }
    });
    this.worker = w;
    return w;
  }

  private async compute(url: string): Promise<Uint8Array | null> {
    const t0 = performance.now();
    const stored = await getMap(url);
    if (stored) { this.note(url, "idb", performance.now() - t0); return stored; }
    if (this.report.state === "failed") return null;
    const img = await loadImage(url);
    const [sx, sy, sw, sh] = portraitCrop(img.naturalWidth, img.naturalHeight);
    // Down to about the model's input here (the worker sizes it exactly), off the main thread.
    const bitmap = await createImageBitmap(img, sx, sy, sw, sh, { resizeWidth: 288, resizeHeight: 432, resizeQuality: "high" });
    const w = this.spawn();
    const id = ++this.seq;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      w.postMessage({ type: "depth", id, key: url, bitmap } satisfies DepthRequest, [bitmap]);
    });
  }

  // A portrait's depth map (128×128, 255 nearest), or null if it can't be had.
  get(url: string): Promise<Uint8Array | null> {
    let hit = this.memo.get(url);
    if (hit) {
      // Reused within the visit: noted once per portrait, for the test hooks.
      if (!this.reused.has(url)) { this.reused.add(url); void hit.then((m) => { if (m) this.note(url, "memory", 0); }); }
      return hit;
    }
    hit = this.compute(url).catch(() => null);
    this.memo.set(url, hit);
    void hit.then((m) => { if (!m) this.memo.delete(url); });
    if (this.memo.size > 48) this.memo.delete(this.memo.keys().next().value!);
    return hit;
  }

  // Hover prefetch: only once the model has been asked for (never the first download).
  prefetch(url: string) {
    if (this.started && this.report.state !== "failed") void this.get(url);
  }

  private stop() {
    this.worker?.terminate();
    this.worker = null;
    for (const [id, done] of this.waiting) { this.waiting.delete(id); done(null); }
    this.memo.clear();
    if (this.report.state !== "failed") this.report.state = "idle";
    this.publish();
  }
}

let shared: HoloDepth | null = null;
export const holoDepth = () => (shared ??= new HoloDepth());
