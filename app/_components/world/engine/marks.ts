"use client";

import { useEffect, useMemo, useState } from "react";
import { ENTRY_SAVED, type EntrySaved } from "@/lib/entry-events";
import type { ListMark } from "@/lib/types";
import { entryMark } from "./list-marks";
import type { Marks } from "./types";

// The signed-in user's marks on everything in view: this page's titles (a promise started per
// request and streamed in after the world draws — never through a shared cache), the open person
// web's, and anything saved from the HUD's list actions this visit, which wins.
export function useWorldMarks(marksPromise: Promise<Marks>, extra: Marks): Marks {
  const [pageMarks, setPageMarks] = useState<{ from: Promise<Marks>; marks: Marks } | null>(null);
  useEffect(() => {
    let live = true;
    marksPromise.then((marks) => { if (live) setPageMarks({ from: marksPromise, marks }); }, () => {});
    return () => { live = false; };
  }, [marksPromise]);

  const [liveMarks, setLiveMarks] = useState<Record<number, ListMark>>({});
  useEffect(() => {
    const onSaved = (e: Event) => {
      const { anilistId, entry } = (e as CustomEvent<EntrySaved>).detail;
      setLiveMarks((m) => ({ ...m, [anilistId]: entryMark(entry) }));
    };
    window.addEventListener(ENTRY_SAVED, onSaved);
    return () => window.removeEventListener(ENTRY_SAVED, onSaved);
  }, []);

  return useMemo<Marks>(() => {
    const page = pageMarks?.from === marksPromise ? pageMarks.marks : null;
    // Live saves only ever come from a signed-in user, so they never turn marks on when signed out.
    return page || extra ? { ...page, ...extra, ...liveMarks } : null;
  }, [pageMarks, marksPromise, extra, liveMarks]);
}
