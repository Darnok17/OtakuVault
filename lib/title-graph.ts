import {
  SEASON_INFO, descriptionParagraphs, titleHref, uniqueBy,
  type EntityKind, type FuzzyDate, type PersonWorks, type TitleCharacter, type TitleDetails, type TitleVoiceActor,
} from "@/lib/anilist-shared";
import type { EntryType } from "@/lib/types";

// The data behind the 3D "world" on a title page: the show at the centre, hubs around it, and each
// hub's own web of nodes. Pure and serializable — built on the server from TitleDetails and handed
// to the client, which only adds positions (lib/title-graph-layout.ts). Nothing here knows about
// three.js or themes; colours are named tones that the scene resolves from the theme's CSS tokens.

// Every node colour is one of the theme's accent tokens, resolved at runtime.
export type Tone = "acc-1" | "acc-2" | "acc-3" | "gold" | "azure" | "violet" | "rose" | "orange";

export type HubId = "details" | "characters" | "cast" | "staff" | "franchise" | "similar" | "watch";

export type NodeDetail =
  | { type: "character"; role: string | null; voiceActors: TitleVoiceActor[] }
  | { type: "person"; role: string | null; characters?: string[] }
  // credit: the person's part in it, on a person web (as Frieren · Main, Director)
  | { type: "title"; anilistId: number; entryType: EntryType; relation: string | null; format: string | null; year: number | null; href: string; credit?: string }
  | { type: "link"; url: string }
  | { type: "fact"; group: string };

export type WebNode = {
  id: string;
  label: string;
  sub: string | null; // a short second line: role, relation type, fact group
  image: string | null; // shown as a portrait disc; null renders a plain point
  tone: Tone;
  weight: number; // 0..1 importance: size, labels, and how close to the hub it sits
  detail: NodeDetail;
  // Layout hints, read by lib/title-graph-layout.ts:
  group: string | null; // sub-cluster within the hub: staff role group, cast language, fact group, franchise lane
  links?: string[]; // ids of nodes in the same hub this one is drawn connected to (a voice actor → their characters)
  anchor?: boolean; // a supporting node, not counted as one of the hub's own (the characters a cast web hangs from)
  start?: number | null; // sortable start date, yyyymm; orders the franchise timeline
  // A short media tag under the disc's label ("Manga", "Anime · TV"), for a title of another
  // medium than the page's own, so a franchise mixing anime, manga and novels reads at a glance.
  badge?: string;
};

export type Hub = {
  id: HubId;
  label: string;
  kanji: string;
  tone: Tone;
  nodes: WebNode[];
};

export type TitleGraph = {
  anilistId: number;
  entryType: EntryType;
  title: string;
  romaji: string;
  english: string | null;
  native: string | null;
  cover: string | null;
  color: string | null; // AniList's per-title colour; tints the scene
  score: number | null;
  status: string | null;
  synopsis: string[];
  start: number | null; // the show's own start date (yyyymm), its place on the franchise timeline
  hubs: Hub[]; // "details" is the core itself; the rest orbit it
};

// Caps keep the scene readable and fast. Ordered input means the cut drops the least important.
const MAX_NODES = 60;
const MAX_CAST_LANGUAGES = 3;
const MAX_FRANCHISE = 30; // long-running shows list dozens of specials; the cut keeps the path and side stories

// AniList enums as words: TV_SHORT → "TV Short", SPIN_OFF → "Spin Off", ONE_SHOT → "One Shot".
const ACRONYMS = new Set(["TV", "OVA", "ONA"]);
const enumLabel = (v: string | null) =>
  v ? v.split("_").map((w) => (ACRONYMS.has(w) ? w : w[0] + w.slice(1).toLowerCase())).join(" ") : null;

// A hub's own node count, leaving out supporting anchors.
export const hubSize = (hub: Hub) => hub.nodes.reduce((n, x) => n + (x.anchor ? 0 : 1), 0);

const yyyymm = (d: FuzzyDate | null) => (d?.year ? d.year * 100 + (d.month ?? 0) : null);

const KEY_ROLE = /^(director|original creator|music|character design|screenplay|series composition)/i;

// Facts sit in small sub-clusters around the core (the node's `group`); `detail.group` is the
// finer label shown on the card. Weight ≥ 0.7 is labelled from afar, the rest once you lean in.
// Studios is anime's corner; printed works put their publication run there instead, so the two
// never meet and share a place in the layout.
export const FACT_GROUPS = ["Genres", "Stats", "Studios", "Publication", "Tags"] as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthYear = (d: FuzzyDate | null) => (d?.year ? (d.month ? `${MONTHS[d.month - 1]} ${d.year}` : String(d.year)) : null);

// A printed work's run: "Jul 1997 – now", "Mar 2018 – 2023", "Jul 2021" for a one-shot.
function publishedRun(d: TitleDetails) {
  const from = monthYear(d.startDate);
  if (!from) return null;
  if (d.status === "RELEASING" || d.status === "HIATUS") return `${from} – now`;
  const to = d.endDate?.year ? String(d.endDate.year) : null;
  return to && to !== String(d.startDate!.year) ? `${from} – ${to}` : from;
}

const PRINT_STATUS: Record<string, string> = {
  RELEASING: "Releasing", FINISHED: "Finished", HIATUS: "On hiatus", NOT_YET_RELEASED: "Upcoming", CANCELLED: "Cancelled",
};

const plural = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

function details(d: TitleDetails): WebNode[] {
  const fact = (cluster: (typeof FACT_GROUPS)[number], group: string, label: string, tone: Tone, weight: number): WebNode => ({
    id: `fact:${group}:${label}`, label, sub: group, image: null, tone, weight, detail: { type: "fact", group }, group: cluster,
  });
  const facts = (cluster: (typeof FACT_GROUPS)[number], tone: Tone, rows: [string, string | null][]) =>
    rows.flatMap(([g, v]) => (v ? [fact(cluster, g, v, tone, 0.75)] : []));
  const tags = [...d.tags].sort((a, b) => b.rank - a.rank).slice(0, 14);
  const score: [string, string | null] = ["Score", d.averageScore != null ? `${d.averageScore}%` : null];
  const anime = d.entryType === "anime";
  const season = d.season && d.seasonYear ? `${SEASON_INFO[d.season].label} ${d.seasonYear}` : null;
  return [
    ...d.genres.map((g) => fact("Genres", "Genre", g, "acc-1", 0.9)),
    ...(anime ? [
      ...d.studios.map((s) => fact("Studios", s.isMain ? "Studio" : "Producer", s.name, "violet", s.isMain ? 0.85 : 0.4)),
      ...facts("Stats", "gold", [
        ["Format", enumLabel(d.format)], ["Source", enumLabel(d.source)], ["Season", season],
        ["Episodes", d.episodes ? `${d.episodes} episodes` : null], score,
      ]),
    ] : [
      // AniList keeps no magazine or serialization for printed works; the run is what it has.
      ...facts("Stats", "gold", [["Format", enumLabel(d.format)], ["Source", enumLabel(d.source)], score]),
      ...facts("Publication", "violet", [
        ["Status", d.status ? PRINT_STATUS[d.status] ?? enumLabel(d.status) : null], ["Published", publishedRun(d)],
        ["Chapters", d.chapters ? plural(d.chapters, "chapter") : null], ["Volumes", d.volumes ? plural(d.volumes, "volume") : null],
      ]),
    ]),
    // Capped below 0.7: tags are the long tail, labelled only up close.
    ...tags.map((t) => fact("Tags", "Tag", t.name, "acc-3", 0.2 + (t.rank / 100) * 0.45)),
  ];
}

function characters(d: TitleDetails): WebNode[] {
  // AniList lists the anime's voice actors on a manga's characters too; a printed work has none.
  const voiced = d.entryType === "anime";
  // AniList already orders by relevance; mains first keeps them on the inner ring.
  const sorted = [...d.characters].sort((a, b) => Number(b.role === "MAIN") - Number(a.role === "MAIN"));
  return sorted.slice(0, MAX_NODES).map((c) => ({
    id: `char:${c.id}`, label: c.name, sub: enumLabel(c.role), image: c.image,
    tone: c.role === "MAIN" ? "acc-1" : "rose", weight: c.role === "MAIN" ? 1 : 0.45,
    detail: { type: "character", role: c.role, voiceActors: voiced ? c.voiceActors : [] }, group: c.role === "MAIN" ? "main" : "supporting",
  }));
}

function cast(d: TitleDetails): WebNode[] {
  // Only anime has a cast. (AniList hangs the adaptation's voice actors off a manga's characters.)
  if (d.entryType !== "anime") return [];
  // One node per voice actor; someone voicing two characters links to both.
  const byId = new Map<number, { va: TitleVoiceActor; chars: TitleCharacter[]; main: boolean }>();
  for (const c of d.characters) for (const va of c.voiceActors) {
    const hit = byId.get(va.id);
    if (hit) { hit.chars.push(c); hit.main ||= c.role === "MAIN"; }
    else byId.set(va.id, { va, chars: [c], main: c.role === "MAIN" });
  }
  // Japanese cast first (it is the one every title has), mains before supporting.
  const rank = (x: { va: TitleVoiceActor; main: boolean }) => (x.va.language === "Japanese" ? 2 : 0) + (x.main ? 1 : 0);
  // Three languages at most, each its own ring: Japanese, English, then the largest other dub.
  // Ten rings of three dubbers each would bury the links the web is there to show.
  const count = new Map<string, number>();
  for (const { va } of byId.values()) count.set(va.language ?? "Other", (count.get(va.language ?? "Other") ?? 0) + 1);
  const langs = [...count.keys()].sort((a, b) =>
    Number(b === "Japanese") - Number(a === "Japanese") || Number(b === "English") - Number(a === "English") || count.get(b)! - count.get(a)!)
    .slice(0, MAX_CAST_LANGUAGES);
  const kept = [...byId.values()].filter((x) => langs.includes(x.va.language ?? "Other"))
    .sort((a, b) => rank(b) - rank(a)).slice(0, MAX_NODES);
  const actors = kept.map(({ va, chars, main }): WebNode => ({
    id: `va:${va.id}`, label: va.name, sub: va.language, image: va.image,
    tone: va.language === "Japanese" ? "azure" : "violet", weight: main ? 0.9 : 0.4,
    detail: { type: "person", role: va.language ? `${va.language} voice` : "Voice", characters: chars.map((c) => c.name) },
    group: va.language ?? "Other", links: [...new Set(chars.map((c) => `cast:char:${c.id}`))],
  }));
  // The characters they voice, as small anchors the web hangs from, in AniList's order.
  const voiced = new Set(kept.flatMap((x) => x.chars.map((c) => c.id)));
  const anchors = d.characters.filter((c) => voiced.has(c.id)).map((c): WebNode => ({
    id: `cast:char:${c.id}`, label: c.name, sub: enumLabel(c.role), image: c.image, tone: c.role === "MAIN" ? "acc-1" : "rose",
    weight: 0.25, detail: { type: "character", role: c.role, voiceActors: c.voiceActors }, group: "characters", anchor: true,
  }));
  return [...actors, ...anchors];
}

// Staff sub-clusters. Checked in this order, so "Animation Director" lands in animation and
// "Sound Director" in music before the plain director test sees them.
export const STAFF_GROUPS = ["Direction", "Writing", "Music & sound", "Animation & art", "Other"] as const;
const STAFF_TESTS: [RegExp, (typeof STAFF_GROUPS)[number]][] = [
  [/\b(adr|dub|locali[sz]ation|translat)/i, "Other"],
  [/music|sound|song|composer|lyric|vocal|arrange/i, "Music & sound"],
  [/animat|design|art\b|colou?r|background|\bcg\b|3d|photograph|layout|in-between/i, "Animation & art"],
  [/creator|original story|composition|script|screenplay|writ|story\b/i, "Writing"],
  [/director|storyboard|direction/i, "Direction"],
];
// A printed work's credits: who made it, who helped draw it, its editors, and the people who
// brought it into other languages (Translator (English: vols 1-13), Lettering (English)).
export const PRINT_STAFF_GROUPS = ["Creators", "Assistants", "Editing", "Translation", "Other"] as const;
const PRINT_STAFF_TESTS: [RegExp, (typeof PRINT_STAFF_GROUPS)[number]][] = [
  [/translat|letter|locali[sz]|touch-?up|typeset|\((english|french|german|spanish|polish|portuguese|italian|thai|vietnamese|chinese|korean|indonesian|russian)\b/i, "Translation"],
  [/assist/i, "Assistants"],
  [/edit/i, "Editing"],
  [/story|art\b|original|creator|illustrat|author|writ|character design|script/i, "Creators"],
];
type StaffGroup = (typeof STAFF_GROUPS)[number] | (typeof PRINT_STAFF_GROUPS)[number];

// A person's first listed role decides their group (commas inside "(eps 1, 5)" don't split).
export function staffGroup(role: string | null, type: EntryType = "anime"): StaffGroup {
  const first = (role ?? "").split(/,\s*(?![^()]*\))/)[0];
  const tests: [RegExp, StaffGroup][] = type === "anime" ? STAFF_TESTS : PRINT_STAFF_TESTS;
  return tests.find(([re]) => re.test(first))?.[1] ?? "Other";
}

// The credits to lead with, best first. Anime: the key production roles. Printed works: the
// original creator, then story, art and illustration (a translator's "(English)" never counts).
const PRINT_KEY: RegExp[] = [/^original (creator|story|work)/i, /^story\s*&\s*art/i, /^(story|author|writ)/i, /^(art|illustrat)/i, /^original character design/i];
function keyRank(role: string | null, type: EntryType): number {
  const r = (role ?? "").trim();
  if (type === "anime") return KEY_ROLE.test(r) ? 1 : 0;
  if (staffGroup(r, type) !== "Creators") return 0;
  const i = PRINT_KEY.findIndex((re) => re.test(r));
  return i < 0 ? 0.5 : PRINT_KEY.length - i;
}

function staff(d: TitleDetails): WebNode[] {
  const people = uniqueBy(d.staff, (s) => s.id, (a, b) => ({ ...a, role: [a.role, b.role].filter(Boolean).join(", ") }))
    .map((s) => ({ ...s, role: s.role?.trim() || null }));
  const rank = (s: { role: string | null }) => keyRank(s.role, d.entryType);
  // Stable sort: within a rank AniList's relevance order stands.
  return people.sort((a, b) => rank(b) - rank(a))
    .slice(0, MAX_NODES).map((s) => ({
      id: `staff:${s.id}`, label: s.name, sub: s.role, image: s.image, tone: "violet",
      weight: rank(s) > 0 ? 0.9 : 0.4, detail: { type: "person", role: s.role }, group: staffGroup(s.role, d.entryType),
    }));
}

// The badge for a title of another medium than the page's: "Manga", "Novel", "Anime · Movie".
const MEDIA_NAME: Record<EntryType, string> = { anime: "Anime", manga: "Manga", webtoon: "Webtoon", novel: "Novel" };
export function mediaBadge(type: EntryType, format: string | null, pageType: EntryType): string | undefined {
  if (type === pageType) return undefined;
  if (type !== "anime") return format === "ONE_SHOT" ? "One Shot" : MEDIA_NAME[type];
  const f = enumLabel(format);
  return f ? `Anime · ${f}` : "Anime";
}

function franchise(d: TitleDetails): WebNode[] {
  // The source (usually one manga or novel) is the way across to the original, so it never falls
  // to the cap. A printed work's adaptations (its anime, above all the TV series) are what people
  // come for, and a long-runner's dozens of one-shots and spin-offs would otherwise crowd them out.
  const order = d.entryType === "anime"
    ? ["PREQUEL", "SEQUEL", "PARENT", "SOURCE", "SIDE_STORY", "SPIN_OFF", "ALTERNATIVE", "ADAPTATION"]
    : ["PREQUEL", "SEQUEL", "PARENT", "ADAPTATION", "SOURCE", "SIDE_STORY", "SPIN_OFF", "ALTERNATIVE"];
  const rank = (r: TitleDetails["relations"][number]) => {
    const i = order.indexOf(r.relationType ?? "");
    const tv = d.entryType !== "anime" && r.relationType === "ADAPTATION" && r.format === "TV" ? -0.5 : 0;
    return (i < 0 ? order.length : i) + tv;
  };
  return [...d.relations].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_FRANCHISE).map((r) => {
    // Prequels and sequels make the timeline itself; everything else branches off it.
    const spine = r.relationType === "PREQUEL" || r.relationType === "SEQUEL";
    const year = r.startDate?.year ?? null;
    return {
      id: `rel:${r.id}:${r.relationType}`, label: r.title, sub: [enumLabel(r.relationType), year].filter(Boolean).join(" · "),
      image: r.cover, tone: spine ? "azure" : "violet", weight: spine ? 1 : 0.5,
      detail: {
        type: "title", anilistId: r.id, entryType: r.entryType, relation: enumLabel(r.relationType), format: enumLabel(r.format), year,
        href: titleHref(r.entryType, r.id),
      },
      group: spine ? "spine" : r.relationType ?? "OTHER", start: yyyymm(r.startDate), badge: mediaBadge(r.entryType, r.format, d.entryType),
    };
  });
}

function similar(d: TitleDetails): WebNode[] {
  return d.recommendations.slice(0, 24).map((t, i) => ({
    id: `sim:${t.anilistId}`, label: t.title, sub: t.startYear ? String(t.startYear) : null, image: t.thumb ?? t.cover, tone: "gold",
    weight: 1 - i / 24, group: null, badge: mediaBadge(t.entryType, t.format, d.entryType),
    detail: {
      type: "title", anilistId: t.anilistId, entryType: t.entryType, relation: null, format: enumLabel(t.format), year: t.startYear ?? null,
      href: titleHref(t.entryType, t.anilistId),
    },
  }));
}

// Where to watch it, or for a printed work where to read it: the same external links either way.
function watch(d: TitleDetails): WebNode[] {
  const links = uniqueBy([
    ...(d.trailer?.site === "youtube" ? [{ url: `https://www.youtube.com/watch?v=${d.trailer.id}`, site: "Trailer" }] : []),
    ...d.externalLinks.map((l) => ({ url: l.url, site: l.language ? `${l.site} (${l.language})` : l.site })),
    ...(d.siteUrl ? [{ url: d.siteUrl, site: "AniList" }] : []),
    ...(d.idMal ? [{ url: `https://myanimelist.net/${d.kind.toLowerCase()}/${d.idMal}`, site: "MyAnimeList" }] : []),
  ], (l) => l.url);
  return links.slice(0, MAX_NODES).map((l, i) => ({
    id: `link:${l.url}`, label: l.site, sub: i === 0 && l.site === "Trailer" ? "Watch the trailer" : d.entryType === "anime" ? "External link" : "Read or look it up",
    image: null, tone: "acc-3", weight: l.site === "Trailer" ? 1 : 0.6, detail: { type: "link", url: l.url }, group: null,
  }));
}

export function buildTitleGraph(d: TitleDetails): TitleGraph {
  const anime = d.entryType === "anime";
  const hubs: Hub[] = [
    { id: "details", label: "Details", kanji: "詳細", tone: "gold", nodes: details(d) },
    { id: "characters", label: "Characters", kanji: "登場人物", tone: "acc-1", nodes: characters(d) },
    { id: "cast", label: "Cast", kanji: "声優", tone: "azure", nodes: cast(d) },
    { id: "staff", label: "Staff", kanji: "スタッフ", tone: "violet", nodes: staff(d) },
    { id: "franchise", label: "Franchise", kanji: "関連作品", tone: "azure", nodes: franchise(d) },
    { id: "similar", label: "Similar", kanji: "おすすめ", tone: "gold", nodes: similar(d) },
    // The id stays "watch" (it's the ?hub= in shared links); printed works call it Read.
    anime ? { id: "watch", label: "Watch", kanji: "視聴", tone: "acc-3", nodes: watch(d) }
      : { id: "watch", label: "Read", kanji: "読む", tone: "acc-3", nodes: watch(d) },
  ];
  return {
    anilistId: d.anilistId, entryType: d.entryType, title: d.title, romaji: d.romaji, english: d.english, native: d.native, cover: d.cover,
    color: d.color, score: d.averageScore, status: d.status, synopsis: descriptionParagraphs(d.description), start: yyyymm(d.startDate),
    // A hub with nothing in it is left out rather than drawn empty. Details is the core and always stays.
    hubs: hubs.filter((h) => h.id === "details" || h.nodes.length > 0),
  };
}

/* ---------- person webs ---------- */

// The hubs whose nodes are people with their own web of works, and the AniList staff id behind a
// node there (cast "va:95185", staff "staff:95185").
export const PERSON_HUBS: Partial<Record<HubId, string>> = { cast: "va:", staff: "staff:" };
export function personIdOf(hub: HubId, nodeId: string): number | null {
  const prefix = PERSON_HUBS[hub];
  if (!prefix || !nodeId.startsWith(prefix)) return null;
  const n = Number(nodeId.slice(prefix.length));
  return Number.isInteger(n) && n > 0 ? n : null;
}

// The character or staff member behind a node, whose own details (description, birthday…) the
// focus card can fetch: characters ("char:1", a cast web's "cast:char:1", a role in a voice
// actor's web "pw:<show>:1"), voice actors ("va:1") and staff ("staff:1"). Titles, facts and links
// have none.
export function entityOf(nodeId: string): { kind: EntityKind; id: number } | null {
  const m = nodeId.match(/^(?:(?:cast:)?char:|pw:\d+:)(\d+)$/) ?? null;
  const p = m ? null : nodeId.match(/^(?:va|staff):(\d+)$/);
  const id = Number((m ?? p)?.[1]);
  if (!Number.isInteger(id) || id <= 0) return null;
  return { kind: m ? "character" : "staff", id };
}

const MAX_PERSON_WORKS = 30;

// A person's other works as web nodes, most popular first (the layout puts those closest): for a
// voice actor the characters they voice, for staff the titles they worked on. This show is left
// out, it's the web you came from.
// Works of another medium than the page's carry a badge, as in the franchise web.
export function personWeb(person: PersonWorks, hub: HubId, showId: number, pageType: EntryType = "anime"): WebNode[] {
  const top = (popularity: number, max: number) => 0.35 + 0.65 * Math.sqrt(popularity / Math.max(max, 1));
  const title = (w: PersonWorks["credits"][number] | PersonWorks["roles"][number], credit: string): NodeDetail => ({
    type: "title", anilistId: w.anilistId, entryType: w.entryType, relation: null, format: enumLabel(w.format), year: w.year,
    href: titleHref(w.entryType, w.anilistId), credit,
  });
  if (hub === "cast") {
    const roles = person.roles.filter((r) => r.anilistId !== showId).slice(0, MAX_PERSON_WORKS);
    const max = roles[0]?.popularity ?? 1;
    return roles.map((r) => ({
      id: `pw:${r.anilistId}:${r.character.id}`, label: r.character.name, sub: r.title, image: r.character.image ?? r.cover,
      tone: r.character.role === "MAIN" ? "acc-1" : "rose", weight: top(r.popularity, max), group: null,
      badge: mediaBadge(r.entryType, r.format, pageType),
      detail: title(r, [`as ${r.character.name}`, enumLabel(r.character.role)].filter(Boolean).join(" · ")),
    }));
  }
  // From a printed work, the creator's other printed works lead and their anime adaptations
  // follow; otherwise a mangaka's one hit's films would crowd the rest of their work out.
  const print = pageType !== "anime";
  const credits = person.credits.filter((c) => c.anilistId !== showId)
    .sort((a, b) => (print ? Number(a.entryType === "anime") - Number(b.entryType === "anime") : 0)).slice(0, MAX_PERSON_WORKS);
  const max = credits[0]?.popularity ?? 1;
  return credits.map((c) => ({
    id: `pw:${c.anilistId}`, label: c.title, sub: c.role, image: c.cover, tone: "gold", weight: top(c.popularity, max), group: null,
    badge: mediaBadge(c.entryType, c.format, pageType),
    detail: title(c, c.role ?? "Staff"),
  }));
}

/* ---------- "in your list" ---------- */

// The titles in a graph a signed-in user may already have: this show and the franchise and
// similar webs. (Person webs ask for their own when they load.)
export function markQueries(graph: TitleGraph): { anilistId: number; type: EntryType; names: (string | null)[] }[] {
  const titles = graph.hubs.flatMap((h) => h.nodes.flatMap((n) =>
    n.detail.type === "title" ? [{ anilistId: n.detail.anilistId, type: n.detail.entryType, names: [n.label] }] : []));
  return uniqueBy([{ anilistId: graph.anilistId, type: graph.entryType, names: [graph.title, graph.romaji, graph.native] }, ...titles], (t) => t.anilistId);
}
