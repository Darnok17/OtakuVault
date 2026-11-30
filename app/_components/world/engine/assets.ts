"use client";

// Images for the world's GL (covers, portraits), loaded with CORS so a canvas or texture can read
// them. If the page already showed an image as a plain <img> (the list view, the Index), the
// browser's cache holds a copy without CORS headers and refuses it here; a one-off query string
// makes it a fresh request (AniList's CDN ignores the parameter). Cached per URL for the visit.
// Experiences use this; the web fallback keeps its own copy of the same trick.

const images = new Map<string, Promise<HTMLImageElement>>();

function once(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image failed: ${src}`));
    img.src = src;
  });
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  let hit = images.get(url);
  if (!hit) {
    hit = once(url).catch(() => once(`${url}${url.includes("?") ? "&" : "?"}ov-cors=1`));
    hit.catch(() => images.delete(url));
    images.set(url, hit);
  }
  return hit;
}
