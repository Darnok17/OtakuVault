import { test } from "node:test";
import assert from "node:assert/strict";
import { HOME, levelOf, locationQuery, parentOf, resolveLocation, type Location } from "./world-location";
import type { TitleGraph, WebNode } from "./title-graph";

const node = (id: string): WebNode => ({ id, label: id, sub: null, image: null, tone: "acc-1", weight: 1, detail: { type: "fact", group: "x" }, group: null });
const graph = {
  anilistId: 1, entryType: "anime", title: "T", romaji: "T", english: null, native: null, cover: null, color: null, score: null, status: null,
  synopsis: [], start: null,
  hubs: [
    { id: "details", label: "Details", kanji: "", tone: "gold", nodes: [] },
    { id: "cast", label: "Cast", kanji: "", tone: "azure", nodes: [node("va:7"), node("cast:char:3")] },
    { id: "characters", label: "Characters", kanji: "", tone: "acc-1", nodes: [node("char:3")] },
  ],
} as TitleGraph;
const params = (q: string) => new URLSearchParams(q);

test("a location resolves level by level, dropping what doesn't exist", () => {
  assert.deepEqual(resolveLocation(graph, params("hub=cast&node=va:7&person=7")).location, { hub: "cast", node: "va:7", person: 7, work: null });
  assert.deepEqual(resolveLocation(graph, params("hub=nope&node=va:7")).location, HOME);
  assert.deepEqual(resolveLocation(graph, params("hub=cast&node=va:9")).location, { hub: "cast", node: null, person: null, work: null });
  // A person that isn't the node's own, or on a node that has no person web.
  assert.equal(resolveLocation(graph, params("hub=cast&node=va:7&person=8")).location.person, null);
  assert.equal(resolveLocation(graph, params("hub=characters&node=char:3&person=3")).location.person, null);
  assert.equal(resolveLocation(graph, params("hub=cast&node=va:7")).personId, 7);
});

test("a work resolves only once the person's web has loaded", () => {
  const q = params("hub=cast&node=va:7&person=7&work=pw:5:9");
  assert.equal(resolveLocation(graph, q).location.work, null);
  assert.equal(resolveLocation(graph, q, [node("pw:5:9")]).location.work, "pw:5:9");
  assert.equal(resolveLocation(graph, q, [node("pw:6:9")]).location.work, null);
});

test("writing a location keeps other params and drops orphaned levels", () => {
  assert.equal(locationQuery(params("x=1&hub=cast&node=va:7"), { hub: "characters", node: null, person: null, work: null }), "x=1&hub=characters");
  assert.equal(locationQuery(params(""), { hub: null, node: "va:7", person: 7, work: "w" }), "");
  assert.equal(locationQuery(params(""), { hub: "cast", node: "va:7", person: null, work: "w" }), "hub=cast&node=va%3A7");
  assert.equal(locationQuery(params(""), { hub: "cast", node: "va:7", person: 7, work: "pw:1" }), "hub=cast&node=va%3A7&person=7&work=pw%3A1");
});

test("stepping back goes up one level at a time", () => {
  let l: Location = { hub: "cast", node: "va:7", person: 7, work: "pw:1" };
  const levels = [levelOf(l)];
  while (levelOf(l) > 0) { l = parentOf(l); levels.push(levelOf(l)); }
  assert.deepEqual(levels, [4, 3, 2, 1, 0]);
  assert.deepEqual(parentOf(HOME), HOME);
});
