"use client";

import { useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { worldHref, type DescSegment } from "@/lib/anilist-shared";
import { entityOf, hubSize, type Hub, type TitleGraph, type WebNode } from "@/lib/title-graph";
import type { EntryType, ListMark } from "@/lib/types";
import { entityKey, useWorldEntities, type PersonState } from "../entities";
import { STATUS_TONE, markLine, statusText } from "../list-marks";
import type { Marks } from "../types";

// The focus panel's cards: what the world shows about the hub, node or person web in focus. The
// same cards in every theme's world (themes may skin them); detailed info lives only here.

export const tone = (t: string) => ({ "--c": `var(--${t})` }) as CSSProperties;
export const markOf = (node: WebNode, marks: Marks) => (node.detail.type === "title" ? marks?.[node.detail.anilistId] : undefined);

// A plain <img>: the scene's texture loader copes with the non-CORS cache copy this leaves.
function CardImg({ src, className }: { src: string; className: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- remote AniList images, as on the detail page
  return <img className={className} src={src} alt="" />;
}

// "In your list" on a title's card. Signed out (marks null): nothing at all.
function ListLine({ mark, type, marks, franchise }: { mark: ListMark | undefined; type: EntryType; marks: Marks; franchise?: boolean }) {
  if (!marks) return null;
  if (!mark) return <p className="ow-card-mark is-empty">{franchise ? "Not started" : "Not in your list"}</p>;
  return <p className="ow-card-mark" style={tone(STATUS_TONE[mark.status])}><span className="ow-card-mark-k">In your list</span> {markLine(mark, type)}</p>;
}

/* ---------- a character's or person's own details ---------- */

// A spoiler stays out of the DOM until revealed, so screen readers skip it too.
function Spoiler({ seg }: { seg: DescSegment }) {
  const [open, setOpen] = useState(false);
  if (open) return <span className="ow-spoiler is-open">{seg.text}</span>;
  return <button type="button" className="ow-spoiler" onClick={() => setOpen(true)}>Spoiler · show</button>;
}

function EntityInfo({ nodeId, showId }: { nodeId: string; showId: number }) {
  const ref = entityOf(nodeId);
  const kind = ref?.kind, id = ref?.id;
  const load = useWorldEntities((s) => s.load);
  const state = useWorldEntities((s) => (kind && id ? s.entities[entityKey(kind, id)] : undefined));
  useEffect(() => { if (kind && id) load(kind, id); }, [kind, id, load]);
  if (!ref) return null;
  if (!state || state.status === "loading") return <p className="ow-card-sub ow-card-wait">Looking them up…</p>;
  if (state.status === "error") {
    return (
      <div className="ow-card-actions">
        <button type="button" className="btn btn-ghost" onClick={() => load(ref.kind, ref.id)}>Couldn&apos;t load their details · retry</button>
      </div>
    );
  }
  const e = state.entity;
  if (!e) return null;
  const also = e.appearsIn.filter((t) => t.anilistId !== showId).slice(0, 5);
  return (
    <div className="ow-entity">
      {e.native && <p className="ow-card-sub ow-entity-native">{e.native}</p>}
      {e.facts.length > 0 && (
        <dl className="ow-facts">
          {e.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
        </dl>
      )}
      {e.description.length > 0 && (
        <div className="ow-card-scroll ow-entity-desc">
          {e.description.map((p, i) => (
            <p key={i}>{p.map((seg, j) => (seg.spoiler ? <Spoiler key={j} seg={seg} /> : <span key={j}>{seg.text}</span>))}</p>
          ))}
        </div>
      )}
      {also.length > 0 && (
        <div className="ow-card-list">
          <div className="ow-card-sub">Also appears in</div>
          {also.map((t) => (
            <div className="ow-card-row" key={t.anilistId}>
              <Link href={worldHref(t.entryType, t.anilistId)}>{t.title}</Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- cards ---------- */

export function NodeCard({ node, hub, marks, showId, onOpenPerson }: {
  node: WebNode; hub: Hub; marks: Marks; showId: number; onOpenPerson: (() => void) | null;
}) {
  const d = node.detail;
  return (
    <article className="ow-card bp-node" style={tone(node.tone)}>
      <span className="bp-tag">{node.sub ?? hub.label}</span>
      {node.image && <CardImg className="ow-card-img" src={node.image} />}
      <h2 className="ow-card-title">{node.label}</h2>
      {d.type === "character" && d.voiceActors.length > 0 && (
        <div className="ow-card-list">
          <div className="ow-card-sub">Voiced by</div>
          {d.voiceActors.map((va) => (
            <div className="ow-card-row" key={va.id}>
              {va.image && <CardImg className="ow-card-face" src={va.image} />}
              <span>{va.name}</span><span className="bp-dim">{va.language}</span>
            </div>
          ))}
        </div>
      )}
      {d.type === "person" && (
        <>
          {d.role && <p className="ow-card-sub">{d.role}</p>}
          {d.characters && <p className="bp-text">Voices {d.characters.join(", ")}</p>}
          {onOpenPerson && (
            <div className="ow-card-actions">
              <button type="button" className="btn btn-primary" onClick={onOpenPerson}>
                ◈ {hub.id === "cast" ? "Their other roles" : "Their other works"}
              </button>
            </div>
          )}
        </>
      )}
      {d.type === "title" && (
        <>
          {d.credit && <p className="ow-card-sub">{d.credit}</p>}
          {(d.format || d.year) && <p className="ow-card-sub">{[d.format, d.year].filter(Boolean).join(" · ")}</p>}
          <ListLine mark={markOf(node, marks)} type={d.entryType} marks={marks} franchise={hub.id === "franchise"} />
          <div className="ow-card-actions">
            {/* Into the other show's own world — the web links outward. */}
            <Link className="btn btn-primary" href={worldHref(d.entryType, d.anilistId)}>Fly to its world</Link>
            <Link className="btn btn-ghost" href={d.href}>Page</Link>
          </div>
        </>
      )}
      {d.type === "link" && (
        <div className="ow-card-actions">
          <a className="btn btn-primary" href={d.url} target="_blank" rel="noopener noreferrer">Open ↗</a>
        </div>
      )}
      {d.type === "fact" && <p className="ow-card-sub">{d.group}</p>}
      <EntityInfo key={node.id} nodeId={node.id} showId={showId} />
    </article>
  );
}

// The franchise in story order, this show included, each entry coloured by how far you've got.
type Stop = { id: string; label: string; type: EntryType; start: number | null; mark: ListMark | undefined; here?: boolean };
export function franchiseStops(hub: Hub, graph: TitleGraph, marks: Record<number, ListMark>): Stop[] {
  const stops: Stop[] = [
    { id: "here", label: graph.title, type: graph.entryType, start: graph.start, mark: marks[graph.anilistId], here: true },
    ...hub.nodes.map((n) => ({
      id: n.id, label: n.label, type: n.detail.type === "title" ? n.detail.entryType : graph.entryType, start: n.start ?? null, mark: markOf(n, marks),
    })),
  ];
  // Undated entries last; ties keep the web's order.
  return stops.map((s, i) => [s, i] as const)
    .sort(([a, i], [b, j]) => (a.start ?? Infinity) - (b.start ?? Infinity) || i - j).map(([s]) => s);
}

function FranchiseProgress({ hub, graph, marks }: { hub: Hub; graph: TitleGraph; marks: Record<number, ListMark> }) {
  const stops = franchiseStops(hub, graph, marks);
  const done = stops.filter((s) => s.mark?.status === "completed").length;
  const watching = stops.filter((s) => s.mark?.status === "watching").length;
  const unstarted = stops.filter((s) => !s.mark).length;
  // "watching" or "reading" when the franchise is one medium; a mixed one is just under way.
  const going = new Set(stops.map((s) => s.type)).size === 1 ? statusText("watching", graph.entryType).toLowerCase() : "in progress";
  return (
    <div className="ow-progress">
      <p className="ow-card-sub">
        <strong>{done} of {stops.length}</strong> completed{watching > 0 && ` · ${watching} ${going}`}{unstarted > 0 && ` · ${unstarted} not started`}
      </p>
      <ol className="ow-progress-bar" aria-label="Your progress through the franchise, oldest first">
        {stops.map((s) => (
          <li key={s.id} data-status={s.mark?.status ?? "none"} data-here={s.here || undefined} style={s.mark ? tone(STATUS_TONE[s.mark.status]) : undefined}
            title={`${s.label}: ${s.mark ? statusText(s.mark.status, s.type) : "not started"}`}>
            <span className="ow-sr">{s.label}: {s.mark ? statusText(s.mark.status, s.type) : "not started"}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function HubCard({ hub, graph, marks }: { hub: Hub; graph: TitleGraph; marks: Marks }) {
  if (hub.id === "details") {
    return (
      <article className="ow-card bp-node" style={tone(hub.tone)}>
        <span className="bp-tag">Synopsis · {hub.kanji}</span>
        <h2 className="ow-card-title">{graph.title}</h2>
        <div className="ow-card-scroll">
          {graph.synopsis.length > 0 ? graph.synopsis.map((p, i) => <p key={i}>{p}</p>) : <p className="bp-dim">No synopsis yet.</p>}
        </div>
      </article>
    );
  }
  const inList = marks ? hub.nodes.filter((n) => markOf(n, marks)).length : 0;
  return (
    <article className="ow-card bp-node" style={tone(hub.tone)}>
      <span className="bp-tag">{hub.kanji}</span>
      <h2 className="ow-card-title">{hub.label}</h2>
      <p className="ow-card-sub">{hubSize(hub)} in this web — pick one to look closer.</p>
      {hub.id === "franchise" && marks && <FranchiseProgress hub={hub} graph={graph} marks={marks} />}
      {hub.id === "similar" && inList > 0 && <p className="ow-card-sub">{inList} already in your list.</p>}
    </article>
  );
}

export function PersonCard({ node, hub, state, works, marks, onBack, onRetry }: {
  node: WebNode; hub: Hub; state: PersonState | undefined; works: WebNode[] | null; marks: Marks; onBack: () => void; onRetry: () => void;
}) {
  const inList = works && marks ? works.filter((w) => markOf(w, marks)).length : 0;
  const what = hub.id === "cast" ? "other roles" : "other works";
  return (
    <article className="ow-card ow-card-person bp-node" style={tone(node.tone)}>
      <span className="bp-tag">{hub.id === "cast" ? "Voice roles" : "Credits"}</span>
      {node.image && <CardImg className="ow-card-img" src={node.image} />}
      <h2 className="ow-card-title">{node.label}</h2>
      {(!state || state.status === "loading") && <p className="ow-card-sub ow-card-wait">Gathering their {what}…</p>}
      {state?.status === "error" && (
        <>
          <p className="ow-card-sub">Couldn&apos;t reach AniList for their {what}.</p>
          <div className="ow-card-actions"><button type="button" className="btn btn-primary" onClick={onRetry}>Try again</button></div>
        </>
      )}
      {works && (
        <>
          <p className="ow-card-sub">{works.length > 0 ? `${works.length} ${what} — pick one to look closer.` : `No ${what} on AniList.`}</p>
          {inList > 0 && <p className="ow-card-sub">{inList} of them in your list.</p>}
        </>
      )}
      <div className="ow-card-actions"><button type="button" className="btn btn-ghost" onClick={onBack}>← Back to {hub.label.toLowerCase()}</button></div>
    </article>
  );
}
