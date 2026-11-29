import { test } from "node:test";
import assert from "node:assert/strict";
import { entityOf, personIdOf, personWeb } from "./title-graph";
import { entityDescription } from "./anilist-shared";
import type { PersonWorks } from "./anilist-shared";

const work = (id: number, popularity: number) => ({
  anilistId: id, entryType: "anime" as const, title: `Show ${id}`, cover: null, format: "TV", year: 2020, popularity,
});
const person: PersonWorks = {
  id: 7, name: "P", image: null,
  roles: Array.from({ length: 40 }, (_, i) => ({ ...work(i + 1, 1000 - i), character: { id: 100 + i, name: `C${i}`, image: null, role: i ? "SUPPORTING" : "MAIN" } })),
  credits: [{ ...work(5, 900), role: "Director" }, { ...work(1, 1000), role: "Storyboard" }],
};

test("person ids come only from cast and staff nodes", () => {
  assert.equal(personIdOf("cast", "va:95185"), 95185);
  assert.equal(personIdOf("staff", "staff:12"), 12);
  assert.equal(personIdOf("characters", "char:12"), null);
  assert.equal(personIdOf("cast", "cast:char:3"), null);
});

test("a person web leaves out the show you came from and caps its size", () => {
  const roles = personWeb(person, "cast", 1);
  assert.equal(roles.length, 30);
  assert.ok(roles.every((n) => n.detail.type === "title" && n.detail.anilistId !== 1));
  assert.equal(roles[0].label, "C1");
  const credits = personWeb(person, "staff", 1);
  assert.deepEqual(credits.map((n) => n.id), ["pw:5"]);
  assert.equal(credits[0].detail.type === "title" && credits[0].detail.href, "/anime/5");
});

/* ---------- printed works ---------- */

import { buildTitleGraph, mediaBadge, staffGroup } from "./title-graph";
import type { TitleDetails } from "./anilist-shared";

const details = (over: Partial<TitleDetails>): TitleDetails => ({
  v: 3, fetchedAt: 0, anilistId: 30013, idMal: 13, siteUrl: "https://anilist.co/manga/30013", kind: "MANGA", entryType: "manga",
  title: "One Piece", romaji: "ONE PIECE", english: "One Piece", native: null, synonyms: [], cover: null, color: null, banner: null,
  description: null, format: "MANGA", status: "RELEASING", episodes: null, chapters: null, volumes: null, duration: null,
  startDate: { year: 1997, month: 7, day: 22 }, endDate: null, season: null, seasonYear: null, averageScore: 92, meanScore: 92,
  popularity: 1, popularityRank: null, favourites: null, source: "ORIGINAL", genres: ["Action"], tags: [], studios: [],
  staff: [
    { id: 1, name: "Editor", role: "Editing (2020-2023)", image: null },
    { id: 2, name: "Translator", role: "Translator (English)", image: null },
    { id: 3, name: "Oda", role: "Story & Art", image: null },
    { id: 4, name: "Helper", role: "Assistant (former)", image: null },
  ],
  characters: [{ id: 40, name: "Luffy", role: "MAIN", image: null, voiceActors: [{ id: 9, name: "Mayumi Tanaka", image: null, language: "Japanese" }] }],
  relations: [
    { id: 21, relationType: "ADAPTATION", entryType: "anime", format: "TV", title: "One Piece", cover: null, startDate: { year: 1999, month: 10, day: 20 } },
    { id: 96427, relationType: "SIDE_STORY", entryType: "novel", format: "NOVEL", title: "One Piece novel", cover: null, startDate: null },
    { id: 44414, relationType: "SIDE_STORY", entryType: "manga", format: "MANGA", title: "Side", cover: null, startDate: null },
  ],
  recommendations: [], streamingEpisodes: [],
  externalLinks: [{ url: "https://mangaplus.shueisha.co.jp/titles/100020", site: "MANGA Plus", language: "English", icon: null, color: null }],
  trailer: null,
  ...over,
});

test("a manga has no cast, its characters no voice actors, and reads instead of watching", () => {
  const g = buildTitleGraph(details({}));
  const hubs = Object.fromEntries(g.hubs.map((h) => [h.id, h]));
  assert.equal(hubs.cast, undefined);
  const luffy = hubs.characters.nodes[0].detail;
  assert.ok(luffy.type === "character" && luffy.voiceActors.length === 0);
  assert.equal(hubs.watch.label, "Read");
  assert.equal(hubs.watch.kanji, "読む");
});

test("a manga's staff web leads with its creators and groups print roles", () => {
  const staff = buildTitleGraph(details({})).hubs.find((h) => h.id === "staff")!.nodes;
  assert.equal(staff[0].label, "Oda");
  assert.equal(staff[0].weight, 0.9);
  assert.deepEqual(staff.map((n) => n.group), ["Creators", "Editing", "Translation", "Assistants"]);
  assert.equal(staffGroup("Original Story"), "Writing");
  assert.equal(staffGroup("Original Story", "webtoon"), "Creators");
  assert.equal(staffGroup("Illustration", "novel"), "Creators");
  assert.equal(staffGroup("Touch-up Art & Lettering (French)", "manga"), "Translation");
  assert.equal(staffGroup("Translator (English: vols 1, 3)", "novel"), "Translation");
});

test("a printed work's details show its run, not episodes, studios or a season", () => {
  const facts = buildTitleGraph(details({ status: "FINISHED", chapters: 201, volumes: 15, endDate: { year: 2023, month: 1, day: 1 } }))
    .hubs[0].nodes.map((n) => `${n.group}/${n.sub}/${n.label}`);
  assert.ok(facts.includes("Publication/Status/Finished"));
  assert.ok(facts.includes("Publication/Published/Jul 1997 – 2023"));
  assert.ok(facts.includes("Publication/Chapters/201 chapters"));
  assert.ok(facts.includes("Publication/Volumes/15 volumes"));
  assert.ok(!facts.some((f) => /Episodes|Season|Studio/.test(f)));
  const ongoing = buildTitleGraph(details({})).hubs[0].nodes.map((n) => n.label);
  assert.ok(ongoing.includes("Jul 1997 – now"));
});

test("titles of another medium carry a badge and their own route", () => {
  const franchise = buildTitleGraph(details({})).hubs.find((h) => h.id === "franchise")!.nodes;
  const by = (id: number) => franchise.find((n) => n.detail.type === "title" && n.detail.anilistId === id)!;
  assert.deepEqual([21, 96427, 44414].map((id) => by(id).badge), ["Anime · TV", "Novel", undefined]);
  const anime = by(21).detail;
  assert.ok(anime.type === "title" && anime.href === "/anime/21");
  const novel = by(96427).detail;
  assert.ok(novel.type === "title" && novel.href === "/novels/96427");
  assert.equal(mediaBadge("manga", "ONE_SHOT", "anime"), "One Shot");
  assert.equal(mediaBadge("anime", "TV", "anime"), undefined);
});

test("an anime keeps its cast and watch hub", () => {
  const g = buildTitleGraph(details({ kind: "ANIME", entryType: "anime", format: "TV", studios: [{ name: "Toei", isMain: true }], episodes: 1100 }));
  const ids = g.hubs.map((h) => h.id);
  assert.ok(ids.includes("cast"));
  assert.equal(g.hubs.find((h) => h.id === "watch")!.label, "Watch");
  assert.ok(g.hubs[0].nodes.some((n) => n.group === "Studios"));
  assert.ok(!g.hubs[0].nodes.some((n) => n.group === "Publication"));
});

test("a long-running manga keeps its anime past the franchise cap, TV series first", () => {
  const spinOffs = Array.from({ length: 40 }, (_, i) => ({
    id: 1000 + i, relationType: "SPIN_OFF", entryType: "manga" as const, format: "ONE_SHOT", title: `Spin ${i}`, cover: null, startDate: null,
  }));
  const relations = [...spinOffs,
    { id: 3, relationType: "ADAPTATION", entryType: "anime" as const, format: "MOVIE", title: "Film", cover: null, startDate: null },
    { id: 21, relationType: "ADAPTATION", entryType: "anime" as const, format: "TV", title: "Series", cover: null, startDate: null }];
  const nodes = buildTitleGraph(details({ relations })).hubs.find((h) => h.id === "franchise")!.nodes;
  assert.equal(nodes.length, 30);
  assert.deepEqual(nodes.slice(0, 2).map((n) => n.label), ["Series", "Film"]);
  assert.equal(nodes[2].detail.type === "title" && nodes[2].detail.format, "One Shot");
  // An anime keeps its source manga past the cap too.
  const anime = buildTitleGraph(details({ kind: "ANIME", entryType: "anime",
    relations: [...spinOffs.map((r) => ({ ...r, entryType: "anime" as const })), { id: 30013, relationType: "SOURCE", entryType: "manga" as const, format: "MANGA", title: "Source", cover: null, startDate: null }] }));
  assert.ok(anime.hubs.find((h) => h.id === "franchise")!.nodes.some((n) => n.label === "Source"));
});

test("from a printed work, a creator's other printed works lead their person web", () => {
  const creator: PersonWorks = { id: 1, name: "Oda", image: null, roles: [], credits: [
    { ...work(2, 900), role: "Original Creator" },
    { ...work(3, 100), entryType: "manga", format: "MANGA", role: "Story & Art" },
  ] };
  assert.deepEqual(personWeb(creator, "staff", 30013, "manga").map((n) => [n.label, n.badge]), [["Show 3", undefined], ["Show 2", "Anime · TV"]]);
  assert.deepEqual(personWeb(creator, "staff", 21, "anime").map((n) => [n.label, n.badge]), [["Show 2", undefined], ["Show 3", "Manga"]]);
});

test("the character or staff member behind a node", () => {
  assert.deepEqual(entityOf("char:12"), { kind: "character", id: 12 });
  assert.deepEqual(entityOf("cast:char:12"), { kind: "character", id: 12 });
  assert.deepEqual(entityOf("pw:5:12"), { kind: "character", id: 12 });
  assert.deepEqual(entityOf("va:95185"), { kind: "staff", id: 95185 });
  assert.deepEqual(entityOf("staff:3"), { kind: "staff", id: 3 });
  assert.equal(entityOf("pw:5"), null);
  assert.equal(entityOf("rel:5:SEQUEL"), null);
  assert.equal(entityOf("fact:Genre:Action"), null);
});

test("descriptions: fact lines pulled out, spoilers kept and flagged", () => {
  const { paragraphs, facts } = entityDescription(
    "__Height:__ 160 cm\n__Affiliation:__ Hero Party\n\nAn elf mage. She is __very__ old.<br><br>~!She outlives\n\nthem all.!~ The [end](https://x).",
  );
  assert.deepEqual(facts, [{ label: "Height", value: "160 cm" }, { label: "Affiliation", value: "Hero Party" }]);
  assert.deepEqual(paragraphs, [
    [{ text: "An elf mage. She is very old.", spoiler: false }],
    [{ text: "She outlives", spoiler: true }],
    [{ text: "them all.", spoiler: true }, { text: " The end.", spoiler: false }],
  ]);
  assert.deepEqual(entityDescription(null), { paragraphs: [], facts: [] });
  // A fact line inside a spoiler stays hidden with it.
  assert.deepEqual(entityDescription("~!__Fate:__ dies!~").facts, []);
});
