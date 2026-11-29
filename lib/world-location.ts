import { personIdOf, type Hub, type HubId, type TitleGraph, type WebNode } from "@/lib/title-graph";

// Where you are in a title's world, read from and written to the URL, one parameter per level:
//   ?hub=cast  →  &node=va:95185  →  &person=95185 (their web of other works)  →  &work=pw:…
// The same grammar in every theme's world, so a link shared from one opens at the same place in
// another. Pure: the engine binds it to history (app/_components/world/engine/use-location.ts).

export type Location = { hub: HubId | null; node: string | null; person: number | null; work: string | null };

export const HOME: Location = { hub: null, node: null, person: null, work: null };

type Params = { get(key: string): string | null };

// The location in some params, checked against the graph: an unknown hub, node or person (a stale
// link) falls back a level. The work can only be checked once the person's web has loaded, so
// pass its nodes when they're there; until then an asked-for work is dropped.
export function resolveLocation(graph: TitleGraph, params: Params, works: WebNode[] | null = null): {
  location: Location; hub: Hub | null; node: WebNode | null; personId: number | null; work: WebNode | null;
} {
  const hub = graph.hubs.find((h) => h.id === params.get("hub")) ?? null;
  const node = hub?.nodes.find((n) => n.id === params.get("node")) ?? null;
  // The person behind the node (cast and staff), whether or not their web is open.
  const personId = hub && node ? personIdOf(hub.id, node.id) : null;
  const person = personId != null && params.get("person") === String(personId) ? personId : null;
  const work = person != null ? works?.find((w) => w.id === params.get("work")) ?? null : null;
  return { location: { hub: hub?.id ?? null, node: node?.id ?? null, person, work: work?.id ?? null }, hub, node, personId, work };
}

// The params for a location, keeping any other params as they were. Each level needs the one
// above it: a node without a hub is dropped, and so on down.
export function locationQuery(current: URLSearchParams, to: Location): string {
  const sp = new URLSearchParams(current);
  const node = to.hub ? to.node : null;
  const person = node ? to.person : null;
  const work = person != null ? to.work : null;
  const put = (k: string, v: string | number | null) => { if (v != null) sp.set(k, String(v)); else sp.delete(k); };
  put("hub", to.hub); put("node", node); put("person", person); put("work", work);
  return sp.toString();
}

// One level up: the work closes first, then the person web, the node, the hub.
export function parentOf(l: Location): Location {
  if (l.work) return { ...l, work: null };
  if (l.person != null) return { ...l, person: null, work: null };
  if (l.node) return { ...l, node: null, person: null, work: null };
  return HOME;
}

// 0 = the title's overview, 1 = a hub, 2 = a node, 3 = a person web, 4 = a work in it.
export const levelOf = (l: Location) => (l.work ? 4 : l.person != null ? 3 : l.node ? 2 : l.hub ? 1 : 0);

export const sameLocation = (a: Location, b: Location) => a.hub === b.hub && a.node === b.node && a.person === b.person && a.work === b.work;
