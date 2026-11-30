// Where the Construct's model depth is kept in the browser (docs/theme-worlds/PLAN.md §4.1):
// the model's files in the Cache API (so a later visit downloads nothing), and one small
// depth map per portrait in IndexedDB, keyed by the portrait's URL and capped by LRU
// (lib/construct-depth.ts). Used by the world, its depth worker, and Settings, which clears both
// when "Detailed holograms" is turned off. Every call fails soft: no storage, no cache, and the
// caller carries on without it.

import { MAP_CAP, MAP_SIZE, lruEvict } from "./construct-depth";

export const MODEL_CACHE = "ov-depth-model-v1";
const DB = "ov-depth";
const STORE = "maps";

type MapRecord = { key: string; map: Uint8Array; at: number };

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "key" }); };
      req.onsuccess = () => {
        const db = req.result;
        // Settings deleting the database must not wait on this connection.
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function done(tx: IDBTransaction): Promise<boolean> {
  return new Promise((resolve) => { tx.oncomplete = () => resolve(true); tx.onerror = tx.onabort = () => resolve(false); });
}

// A portrait's stored map, touched as just used; null when there is none.
export async function getMap(key: string): Promise<Uint8Array | null> {
  const db = await open();
  if (!db) return null;
  try {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const rec = await new Promise<MapRecord | undefined>((resolve) => {
      const r = store.get(key);
      r.onsuccess = () => resolve(r.result as MapRecord | undefined);
      r.onerror = () => resolve(undefined);
    });
    const ok = rec && rec.map instanceof Uint8Array && rec.map.length === MAP_SIZE * MAP_SIZE;
    if (ok) store.put({ ...rec, at: Date.now() });
    await done(tx);
    return ok ? rec.map : null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

// Store a portrait's map, then evict the least recently used past the cap.
export async function putMap(key: string, map: Uint8Array, cap = MAP_CAP): Promise<void> {
  const db = await open();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    store.put({ key, map, at: Date.now() } satisfies MapRecord);
    const all = await new Promise<MapRecord[]>((resolve) => {
      const r = store.getAll();
      r.onsuccess = () => resolve(r.result as MapRecord[]);
      r.onerror = () => resolve([]);
    });
    for (const k of lruEvict(all.map((r) => ({ key: r.key, at: r.at })), cap)) store.delete(k);
    await done(tx);
  } catch {
    /* quota, or storage blocked: the map is simply recomputed next time */
  } finally {
    db.close();
  }
}

// How many maps are stored (for the test hooks).
export async function countMaps(): Promise<number> {
  const db = await open();
  if (!db) return 0;
  try {
    const tx = db.transaction(STORE, "readonly");
    return await new Promise<number>((resolve) => {
      const r = tx.objectStore(STORE).count();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(0);
    });
  } catch {
    return 0;
  } finally {
    db.close();
  }
}

// A same-origin file, from the model cache if it's there, else from the network into it.
// `fromCache` says which, for the test hooks and the download-cost report.
export async function cachedFetch(url: string): Promise<{ bytes: ArrayBuffer; fromCache: boolean }> {
  let cache: Cache | null = null;
  try { cache = await caches.open(MODEL_CACHE); } catch { /* no Cache API (an insecure origin) */ }
  const hit = cache ? await cache.match(url).catch(() => undefined) : undefined;
  if (hit) return { bytes: await hit.arrayBuffer(), fromCache: true };
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const bytes = await res.arrayBuffer();
  if (cache) await cache.put(url, new Response(bytes, { headers: { "content-type": res.headers.get("content-type") ?? "application/octet-stream" } })).catch(() => {});
  return { bytes, fromCache: false };
}

// Forget a cached file (one that failed its checksum).
export async function dropCached(url: string): Promise<void> {
  try { await (await caches.open(MODEL_CACHE)).delete(url); } catch { /* nothing to drop */ }
}

// Everything the model depth stored on this device: the model's files and every depth map.
export async function clearDepthStores(): Promise<void> {
  await Promise.all([
    (async () => { try { await caches.delete(MODEL_CACHE); } catch { /* no Cache API */ } })(),
    new Promise<void>((resolve) => {
      try {
        const req = indexedDB.deleteDatabase(DB);
        req.onsuccess = req.onerror = () => resolve();
        // An open world tab holds a connection; it closes on versionchange, and then this lands.
        req.onblocked = () => setTimeout(resolve, 1000);
      } catch {
        resolve();
      }
    }),
  ]);
}
