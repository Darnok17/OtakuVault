"use server";

import { headers } from "next/headers";
import { and, desc, eq, gt } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db, entries, entryStatus } from "@/lib/db";
import { findCollectionEntry, listMarks, toEntry } from "@/lib/entries-db";
import {
  browseTitles, getEntityDetails, getPersonWorks, getRecommendations, getSeasonalLineup, getTitleById, getTitleDetails, getTrendingNow, getTypeCounts, searchTitles,
} from "@/lib/catalog";
import {
  DEFAULT_FILTERS, ENTRY_TYPES, entryLengthFor,
  type AddResult, type BrowseFilters, type EntityDetails, type EntityKind, type PersonWorks, type BrowseSort, type BrowseStatus, type DetailsResult, type Season, type Title, type TitlePage,
} from "@/lib/anilist-shared";
import type { EntryStatus, EntryType, ListMark } from "@/lib/types";

// Thin, validated wrappers over lib/catalog. Every export here is a public endpoint, and a
// catalog miss can trigger a provider request, so inputs are checked before anything runs.

const SEASONS = new Set<string>(["WINTER", "SPRING", "SUMMER", "FALL"]);
const STATUSES = new Set<string>(["RELEASING", "FINISHED", "NOT_YET_RELEASED", "HIATUS"]);
const SORTS = new Set<string>(["popularity", "rating-desc", "rating-asc", "newest", "oldest"]);
const GENRES = new Set([
  "Action", "Adventure", "Comedy", "Drama", "Fantasy", "Horror", "Isekai", "Mecha", "Mystery", "Romance",
  "Sci-Fi", "Seinen", "Shonen", "Slice of Life", "Sports", "Supernatural", "Thriller",
]);

const isEntryType = (v: unknown): v is EntryType => ENTRY_TYPES.includes(v as EntryType);

function posInt(v: unknown, field: string, max: number) {
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > max) throw new Error(`Invalid ${field}`);
  return v as number;
}

function year(v: unknown) {
  return v == null ? null : posInt(v, "year", 2100);
}

function list<T extends string>(v: unknown, allowed: Set<string>, field: string): T[] {
  if (!Array.isArray(v) || v.length > allowed.size || v.some((x) => !allowed.has(x))) throw new Error(`Invalid ${field}`);
  return [...new Set(v as T[])];
}

async function sessionUserId() {
  return (await auth.api.getSession({ headers: await headers() }))?.user.id ?? null;
}

/* ---------- Catalog ---------- */

export async function searchTitlesAction(query: string, type?: EntryType): Promise<TitlePage> {
  if (typeof query !== "string" || query.trim().length < 2 || query.length > 100) throw new Error("Invalid query");
  if (type !== undefined && !isEntryType(type)) throw new Error("Invalid type");
  return searchTitles(query, type);
}

export async function getSeasonalLineupAction(y: number, season: Season): Promise<TitlePage> {
  if (!SEASONS.has(season)) throw new Error("Invalid season");
  return getSeasonalLineup(posInt(y, "year", 2100), season);
}

export async function getTrendingNowAction(type?: EntryType): Promise<TitlePage> {
  if (type !== undefined && !isEntryType(type)) throw new Error("Invalid type");
  return getTrendingNow(type);
}

export async function getTitleByIdAction(anilistId: number): Promise<Title> {
  return getTitleById(posInt(anilistId, "anilistId", 10_000_000));
}

export async function getTitleDetailsAction(anilistId: number, type: EntryType): Promise<DetailsResult> {
  if (!isEntryType(type)) throw new Error("Invalid type");
  return getTitleDetails(posInt(anilistId, "anilistId", 10_000_000), type);
}

// The title world's person web: a voice actor's or staff member's other works, plus, for a
// signed-in user, which of them are in their collection. Called when the web is opened, so the
// title page itself never carries it. Uncached per user: the marks are this session's alone.
export async function getPersonWorksAction(personId: number): Promise<{ person: PersonWorks | null; marks: Record<number, ListMark> | null }> {
  const [person, userId] = await Promise.all([getPersonWorks(posInt(personId, "personId", 10_000_000)), sessionUserId()]);
  if (!person || !userId) return { person, marks: null };
  const works = [...person.roles, ...person.credits];
  return { person, marks: await listMarks(userId, works.map((w) => ({ anilistId: w.anilistId, type: w.entryType, names: [w.title] }))) };
}

// The title world's focus card: a character's or staff member's own details. Public catalogue
// data, cached; it never carries list marks.
export async function getEntityAction(kind: EntityKind, id: number): Promise<EntityDetails | null> {
  if (kind !== "character" && kind !== "staff") throw new Error("Invalid kind");
  return getEntityDetails(kind, posInt(id, "id", 10_000_000));
}

export async function browseTitlesAction(filters: BrowseFilters, page = 1): Promise<TitlePage> {
  const f = filters ?? DEFAULT_FILTERS;
  if (!SORTS.has(f.sort)) throw new Error("Invalid sort");
  if (!Number.isInteger(f.minStars) || f.minStars < 0 || f.minStars > 5) throw new Error("Invalid minStars");
  return browseTitles({
    types: list<EntryType>(f.types, new Set(ENTRY_TYPES), "types"),
    statuses: list<BrowseStatus>(f.statuses, STATUSES, "statuses"),
    genres: list(f.genres, GENRES, "genres"),
    yearFrom: year(f.yearFrom),
    yearTo: year(f.yearTo),
    minStars: f.minStars,
    sort: f.sort as BrowseSort,
  }, posInt(page, "page", 200));
}

export async function getTypeCountsAction(): Promise<number[] | null> {
  return getTypeCounts();
}

/* ---------- Personal ---------- */

export type Recommendations =
  | { status: "signin" }
  | { status: "empty" } // signed in, but nothing rated yet
  | { status: "ok"; basis: string[]; items: Title[] };

// The user's top 3 rated entries → AniList recommendations for each → de-duped, minus
// anything already in the collection, 12 shown. With a type, both the rated entries and the
// results are limited to it (AniList happily recommends a manhwa off an anime).
export async function getRecommendationsAction(type?: EntryType): Promise<Recommendations> {
  if (type !== undefined && !isEntryType(type)) throw new Error("Invalid type");
  const userId = await sessionUserId();
  if (!userId) return { status: "signin" };

  const top = await db.select({ title: entries.title, type: entries.type }).from(entries)
    .where(and(eq(entries.userId, userId), gt(entries.rating, 0), type ? eq(entries.type, type) : undefined))
    .orderBy(desc(entries.rating), desc(entries.createdAt))
    .limit(3);
  if (!top.length) return { status: "empty" };

  // Entries are free text, so match each to its best AniList search hit (cached like any search).
  const lookups = await Promise.allSettled(top.map((e) => searchTitles(e.title, e.type)));
  const sources = lookups.flatMap((r) => (r.status === "fulfilled" && r.value.items[0] ? [r.value.items[0]] : []));
  if (!sources.length) {
    // Every lookup failing means AniList trouble, not an empty collection.
    if (lookups.every((r) => r.status === "rejected")) throw (lookups[0] as PromiseRejectedResult).reason;
    return { status: "empty" };
  }

  const owned = new Set((await db.select({ title: entries.title }).from(entries).where(eq(entries.userId, userId)))
    .map((e) => e.title.toLowerCase()));
  const items = (await getRecommendations(sources.map((t) => t.anilistId)))
    .filter((t) => (!type || t.entryType === type) && !owned.has(t.title.toLowerCase()) && !owned.has(t.romaji.toLowerCase()))
    .slice(0, 12);
  return { status: "ok", basis: top.map((e) => e.title), items };
}

// "Add to Collection" from a poster or a detail page. Title data comes from our cache/AniList,
// never from the client.
export async function addToCollectionFromAnilist(anilistId: number, type: EntryType, status: EntryStatus): Promise<AddResult> {
  if (!isEntryType(type)) throw new Error("Invalid type");
  if (!(entryStatus.enumValues as readonly string[]).includes(status)) throw new Error("Invalid status");
  const userId = await sessionUserId();
  if (!userId) return { status: "signin" };

  const t = await getTitleById(posInt(anilistId, "anilistId", 10_000_000));
  if (t.entryType !== type) throw new Error("Invalid type");
  const dupe = await findCollectionEntry(userId, t.anilistId, type, [t.title, t.romaji, t.native]);
  if (dupe) return { status: "exists", entry: toEntry(dupe) };

  const length = entryLengthFor(t);
  const [row] = await db.insert(entries).values({
    userId,
    anilistId: t.anilistId,
    title: t.title.slice(0, 300),
    type,
    status,
    genre: t.genres.slice(0, 3).join(", "),
    totalEps: length.label,
    imageUrl: t.cover ?? "",
    progressTotal: length.total,
  }).returning();
  return { status: "added", entry: toEntry(row) };
}
