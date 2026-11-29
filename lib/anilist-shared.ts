 import type { Entry, EntryType } from "@/lib/types";

// Client-safe title types and display helpers. Server-side reads are in lib/catalog.

export type MediaKind = "ANIME" | "MANGA";
export type Season = "WINTER" | "SPRING" | "SUMMER" | "FALL";

// A normalized title as pages use it, read from the catalog (lib/catalog).
export type Title = {
  anilistId: number;
  kind: MediaKind;
  entryType: EntryType;
  title: string;
  romaji: string;
  native: string | null;
  format: string | null;
  status: string | null;
  episodes: number | null;
  // Episodes aired so far, for anime AniList has no final count for (long-runners such as One
  // Piece). Null when nothing is scheduled; absent on titles cached before it was added.
  airedEpisodes?: number | null;
  chapters: number | null;
  volumes: number | null;
  score: number | null; // averageScore, 0–100
  popularity: number | null;
  genres: string[];
  cover: string | null;
  // Small cover for lists (absent on titles cached before it was added; fall back to cover).
  thumb?: string | null;
  banner: string | null;
  color: string | null;
  season: Season | null;
  seasonYear: number | null;
  startYear: number | null;
  // Present once fetched through getTitleById.
  description?: string | null;
  studios?: string[];
};

export type TitlePage = { items: Title[]; total: number; hasNext: boolean };

export type BrowseSort = "popularity" | "rating-desc" | "rating-asc" | "newest" | "oldest";
export type BrowseStatus = "RELEASING" | "FINISHED" | "NOT_YET_RELEASED" | "HIATUS";

export type BrowseFilters = {
  types: EntryType[]; // empty = every type
  statuses: BrowseStatus[];
  genres: string[];
  yearFrom: number | null;
  yearTo: number | null;
  minStars: number; // 0–5
  sort: BrowseSort;
};

export const ENTRY_TYPES: EntryType[] = ["anime", "manga", "webtoon", "novel"];

export const DEFAULT_FILTERS: BrowseFilters = {
  types: [...ENTRY_TYPES], statuses: [], genres: [], yearFrom: null, yearTo: null, minStars: 0, sort: "popularity",
};

// AniList keeps these as tags rather than genres.
export const TAG_GENRES = new Set(["Isekai", "Seinen", "Shounen", "Shonen"]);

export type AddResult =
  | { status: "added"; entry: Entry }
  | { status: "exists"; entry: Entry }
  | { status: "signin" };

/* ---------- Detail pages ---------- */

export const TITLE_ROUTES: Record<EntryType, string> = { anime: "anime", manga: "manga", webtoon: "webtoons", novel: "novels" };

export const titleHref = (type: EntryType, anilistId: number) => `/${TITLE_ROUTES[type]}/${anilistId}`;
// The title's 3D world, a route of its own under the title page.
export const worldHref = (type: EntryType, anilistId: number) => `${titleHref(type, anilistId)}/world`;

export type FuzzyDate = { year: number | null; month: number | null; day: number | null };

export type TitleVoiceActor = { id: number; name: string; image: string | null; language: string | null };
export type TitleCharacter = { id: number; name: string; role: string | null; image: string | null; voiceActors: TitleVoiceActor[] };
export type TitleStaff = { id: number; name: string; role: string | null; image: string | null };
export type TitleRelation = {
  id: number; relationType: string | null; entryType: EntryType; format: string | null; title: string; cover: string | null;
  startDate: FuzzyDate | null; // orders the franchise timeline in the title world
};
export type TitleLink = { url: string; site: string; language: string | null; icon: string | null; color: string | null };

// A voice actor's or staff member's other works, for the title world's person sub-web. Fetched on
// demand (lib/catalog/live.ts getPersonWorks), never part of a title's own details.
export type PersonWork = {
  anilistId: number; entryType: EntryType; title: string; cover: string | null; format: string | null; year: number | null;
  popularity: number;
};
// One per character voiced (in the most popular show they appear in), and one per staff credit.
export type PersonRole = PersonWork & { character: { id: number; name: string; image: string | null; role: string | null } };
export type PersonCredit = PersonWork & { role: string | null };
export type PersonWorks = { id: number; name: string; image: string | null; roles: PersonRole[]; credits: PersonCredit[] };

// A character's or staff member's own details, for the title world's focus card. Fetched on
// demand (lib/catalog/live.ts getEntityDetails) when a node is opened. Public catalogue data:
// cacheable, and never carries anyone's list marks.
export type EntityKind = "character" | "staff";
export type DescSegment = { text: string; spoiler: boolean };
export type EntityFact = { label: string; value: string };
export type EntityDetails = {
  kind: EntityKind;
  id: number;
  name: string;
  native: string | null;
  alternative: string[];
  image: string | null;
  // Paragraphs of segments; a spoiler segment is hidden until revealed.
  description: DescSegment[][];
  facts: EntityFact[]; // age, birthday, occupation…, from AniList's fields and the description's own "__Height:__ 160 cm" lines
  favourites: number | null;
  // A character's other appearances (most popular first), for "also appears in".
  appearsIn: { anilistId: number; entryType: EntryType; title: string; format: string | null }[];
};

// Everything a detail page shows, assembled from a titles row and its extras. Normalized so lists
// are always arrays and absent values are null. Bump DETAILS_VERSION when the extras' shape changes.
export const DETAILS_VERSION = 3;

export type TitleDetails = {
  v: number;
  fetchedAt: number;
  anilistId: number;
  idMal: number | null;
  siteUrl: string | null;
  kind: MediaKind;
  entryType: EntryType;
  title: string; // english, else romaji
  romaji: string;
  english: string | null;
  native: string | null;
  synonyms: string[];
  cover: string | null;
  color: string | null;
  banner: string | null;
  description: string | null; // raw, as AniList sends it; see descriptionParagraphs
  format: string | null;
  status: string | null;
  episodes: number | null;
  chapters: number | null;
  volumes: number | null;
  duration: number | null;
  startDate: FuzzyDate | null;
  endDate: FuzzyDate | null;
  season: Season | null;
  seasonYear: number | null;
  averageScore: number | null;
  meanScore: number | null;
  popularity: number | null;
  popularityRank: number | null;
  favourites: number | null;
  source: string | null;
  genres: string[];
  tags: { name: string; rank: number }[];
  studios: { name: string; isMain: boolean }[];
  staff: TitleStaff[];
  characters: TitleCharacter[];
  relations: TitleRelation[];
  recommendations: Title[];
  streamingEpisodes: { title: string | null; thumbnail: string | null; url: string | null; site: string | null }[];
  externalLinks: TitleLink[];
  trailer: { id: string; site: string } | null;
};

// The part of TitleDetails that takes its own provider request per title; stored in titles.extras.
export type TitleExtras = Pick<TitleDetails,
  "staff" | "characters" | "relations" | "recommendations" | "streamingEpisodes" | "externalLinks" | "trailer"> & { v: number };

export type DetailsResult =
  | { status: "ok"; details: TitleDetails }
  | { status: "not-found" }
  | { status: "wrong-type"; entryType: EntryType }; // the id exists, under another route

// Collapses items sharing a key, keeping the first one's position. `merge` folds each later
// duplicate into the one already kept.
export function uniqueBy<T>(items: T[], keyOf: (item: T) => unknown, merge: (kept: T, dup: T) => T = (kept) => kept): T[] {
  const byKey = new Map<unknown, T>();
  for (const item of items) {
    const key = keyOf(item);
    const kept = byKey.get(key);
    byKey.set(key, kept === undefined ? item : merge(kept, item));
  }
  return [...byKey.values()];
}

// AniList repeats entries, e.g. a studio credited as both animator (isMain) and producer. This
// runs at render rather than in normalizeDetails so details already cached are covered too.
// Staff and relations stay distinct per role/type: the same person or title under a second label
// is real information, and the row shows that label.
export function dedupeDetails(d: TitleDetails): TitleDetails {
  return {
    ...d,
    synonyms: [...new Set(d.synonyms)],
    genres: [...new Set(d.genres)],
    tags: uniqueBy(d.tags, (t) => t.name, (a, b) => (b.rank > a.rank ? b : a)),
    studios: uniqueBy(d.studios, (s) => s.name.trim().toLowerCase(), (a, b) => ({ ...a, isMain: a.isMain || b.isMain })),
    staff: uniqueBy(d.staff, (s) => `${s.id}-${s.role}`),
    // AniList sorts by role, so the kept entry already has the most prominent one.
    characters: uniqueBy(d.characters, (c) => c.id, (a, b) => ({
      ...a, role: a.role ?? b.role, image: a.image ?? b.image, voiceActors: [...a.voiceActors, ...b.voiceActors],
    })).map((c) => ({ ...c, voiceActors: uniqueBy(c.voiceActors, (v) => v.id) })),
    relations: uniqueBy(d.relations, (r) => `${r.id}-${r.relationType}`),
    recommendations: uniqueBy(d.recommendations, (t) => t.anilistId),
  };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

// AniList descriptions are HTML-ish, with ~!spoiler!~ blocks. Returns plain-text paragraphs.
export function descriptionParagraphs(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .replace(/~!\s*[\s\S]*?!~/g, "")
    .replace(/\r/g, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&(\w+);/g, (m, name) => ENTITIES[name] ?? m)
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

// A character's or staff member's description: AniList writes them in markdown, with
// "__Label:__ value" fact lines up top and ~!spoiler!~ blocks that may span paragraphs. Returns the
// prose as paragraphs of segments (spoilers kept, flagged) and the fact lines pulled out of it.
// Fact lines inside a spoiler stay in the prose, hidden with it.
const FACT_LINE = /^\s*(?:__|\*\*)\s*([^_*:\n]{1,40}?)\s*:?\s*(?:__|\*\*)\s*:?\s*(.+?)\s*$/;
export function entityDescription(raw: string | null): { paragraphs: DescSegment[][]; facts: EntityFact[] } {
  if (!raw) return { paragraphs: [], facts: [] };
  const text = raw
    .replace(/\r/g, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&(\w+);/g, (m, name) => ENTITIES[name] ?? m)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"); // [link](url) → link
  const facts: EntityFact[] = [];
  const paragraphs: DescSegment[][] = [[]];
  const push = (t: string, spoiler: boolean) => {
    const para = paragraphs[paragraphs.length - 1];
    const clean = t.replace(/__|\*\*/g, "").replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,;:!?])/g, "$1$2").replace(/\s+/g, " ");
    if (!clean.trim()) return;
    const last = para[para.length - 1];
    if (last && last.spoiler === spoiler) last.text += clean;
    else para.push({ text: clean, spoiler });
  };
  let spoiler = false;
  for (const chunk of text.split(/(~!|!~)/)) {
    if (chunk === "~!") { spoiler = true; continue; }
    if (chunk === "!~") { spoiler = false; continue; }
    chunk.split(/(\n\s*\n)/).forEach((piece) => {
      if (/^\n\s*\n$/.test(piece)) {
        if (paragraphs[paragraphs.length - 1].length) paragraphs.push([]);
        return;
      }
      const lines = piece.split("\n").filter((line) => {
        const m = spoiler ? null : line.match(FACT_LINE);
        if (!m) return true;
        facts.push({ label: m[1].trim(), value: m[2].replace(/__|\*\*/g, "").trim() });
        return false;
      });
      push(lines.join(" "), spoiler);
    });
  }
  const out = paragraphs
    .map((p) => p.map((s, i) => ({ ...s, text: i === 0 ? s.text.trimStart() : s.text })).map((s, i, a) => ({ ...s, text: i === a.length - 1 ? s.text.trimEnd() : s.text })))
    .filter((p) => p.some((s) => s.text.trim()));
  return { paragraphs: out, facts };
}

/* ---------- Seasons ---------- */

export const SEASON_INFO: Record<Season, { label: string; months: string; kanji: string }> = {
  WINTER: { label: "Winter", months: "JAN–MAR", kanji: "冬アニメ" },
  SPRING: { label: "Spring", months: "APR–JUN", kanji: "春アニメ" },
  SUMMER: { label: "Summer", months: "JUL–SEP", kanji: "夏アニメ" },
  FALL:   { label: "Fall",   months: "OCT–DEC", kanji: "秋アニメ" },
};

export function seasonOf(date: Date): { year: number; season: Season } {
  const seasons: Season[] = ["WINTER", "SPRING", "SUMMER", "FALL"];
  return { year: date.getFullYear(), season: seasons[Math.floor(date.getMonth() / 3)] };
}

/* ---------- Display ---------- */

export const badgeFor = (t: Title) =>
  t.entryType === "novel" ? "Novel" : t.entryType.charAt(0).toUpperCase() + t.entryType.slice(1);

export const ratingFor = (t: Title) => (t.score == null ? "—" : (t.score / 20).toFixed(1));

// First kanji/kana of the native title, standing in for cover art the way the old placeholders did.
// (Hangul is skipped: the glyph font is Noto Sans JP, which has none.)
export function glyphFor(t: Title) {
  const cjk = t.native?.match(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/u);
  return cjk ? cjk[0] : (t.title.match(/[A-Za-z0-9]/)?.[0] ?? "◆").toUpperCase();
}

// Snap AniList's cover color to the nearest site accent (teal / crimson / violet / gold / orange).
const HUES: [number, string][] = [[350, "crimson"], [8, "crimson"], [30, "orange"], [50, "gold"], [165, "teal"], [195, "teal"], [265, "violet"], [300, "violet"]];

export function hueFor(t: Title): string {
  const m = t.color?.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (m) {
    const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d > 0.12) {
      let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
      const dist = (a: number) => Math.min(Math.abs(a - h), 360 - Math.abs(a - h));
      return HUES.reduce((best, cur) => (dist(cur[0]) < dist(best[0]) ? cur : best))[1];
    }
  }
  return ["teal", "crimson", "violet", "gold", "orange"][t.anilistId % 5];
}

export const hueToVar = (hue: string) =>
  hue === "teal"    ? "acc-3" :
  hue === "crimson" ? "acc-1" :
  hue === "violet"  ? "acc-2" :
  hue === "gold"    ? "gold"  : "novel";

// Episode/chapter/volume count in the same shapes the collection already uses ("64 eps", "179 ch", "36 vol").
export function lengthFor(t: Title): { label: string; total: number } {
  const [n, unit] =
    t.entryType === "anime" ? [t.episodes, "eps"] :
    t.entryType === "novel" ? [t.volumes, "vol"] :
    [t.chapters, "ch"];
  return n ? { label: `${n} ${unit}`, total: n } : { label: "", total: 0 };
}

// The length a new collection entry starts with: the final count, or for an anime still airing
// without one, the episodes aired so far. AniList keeps no chapter or volume count for a manga,
// webtoon or novel that is still releasing, so those come back empty (`known: false`).
export function entryLengthFor(t: Title): { label: string; total: number; known: boolean } {
  const final = lengthFor(t);
  if (final.total) return { ...final, known: true };
  if (t.entryType === "anime" && t.airedEpisodes) return { label: `${t.airedEpisodes} eps`, total: t.airedEpisodes, known: true };
  return { ...final, known: false };
}
