"use client";

import { create } from "zustand";
import { getEntityAction, getPersonWorksAction } from "@/app/actions/anilist";
import type { EntityDetails, EntityKind, PersonWorks } from "@/lib/anilist-shared";
import type { ListMark } from "@/lib/types";

// What the world fetches on demand and keeps for the rest of the visit: person webs (a voice
// actor's or staff member's other works) and entity details (a character's or person's own
// description and facts). Both load the first time they're asked for — a click, a shared link —
// and calling load again is a no-op while loading or loaded; after an error it retries.

// Person webs carry the signed-in user's marks for those works; they live only here.
export type PersonState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; person: PersonWorks | null; marks: Record<number, ListMark> | null };

type WorldPeople = { people: Record<number, PersonState>; load: (id: number) => void };

export const useWorldPeople = create<WorldPeople>((set, get) => ({
  people: {},
  load: (id) => {
    const was = get().people[id];
    if (was && was.status !== "error") return;
    const put = (state: PersonState) => set((s) => ({ people: { ...s.people, [id]: state } }));
    put({ status: "loading" });
    getPersonWorksAction(id).then((r) => put({ status: "ready", ...r }), () => put({ status: "error" }));
  },
}));

// Public catalogue data: no marks, nothing per user.
export type EntityState = { status: "loading" } | { status: "error" } | { status: "ready"; entity: EntityDetails | null };

export const entityKey = (kind: EntityKind, id: number) => `${kind}:${id}`;

type WorldEntities = { entities: Record<string, EntityState>; load: (kind: EntityKind, id: number) => void };

export const useWorldEntities = create<WorldEntities>((set, get) => ({
  entities: {},
  load: (kind, id) => {
    const key = entityKey(kind, id);
    const was = get().entities[key];
    if (was && was.status !== "error") return;
    const put = (state: EntityState) => set((s) => ({ entities: { ...s.entities, [key]: state } }));
    put({ status: "loading" });
    getEntityAction(kind, id).then((entity) => put({ status: "ready", entity }), () => put({ status: "error" }));
  },
}));
