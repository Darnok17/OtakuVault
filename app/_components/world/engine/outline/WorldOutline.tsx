"use client";

import type { MouseEvent } from "react";
import Link from "next/link";
import { worldHref } from "@/lib/anilist-shared";
import { hubSize, personIdOf, type Hub, type TitleGraph, type WebNode } from "@/lib/title-graph";
import { HOME, sameLocation, type Location } from "@/lib/world-location";
import { markLine } from "../list-marks";
import { markOf } from "../panel/cards";
import { useWorldHover } from "../store";
import type { Marks } from "../types";
import { locationHref } from "../use-location";

// The world as plain HTML: every hub, every node and what its card says, as real links. It's the
// DOM equivalent of whatever a theme's world draws (docs/theme-worlds/PLAN.md §3.2), in three
// roles: always there for screen readers (visually hidden, out of the tab order), the text view
// (T, or the HUD toggle), and the whole world where WebGL isn't available. Links are real hrefs,
// so it also works before (or without) JavaScript.

type Reachable = { id: string; label: string; go: () => void };

// Visible on keyboard focus only: the nodes reachable from where you are, as plain buttons — the
// quick way through the scene by keyboard. Focusing one lights its node in the scene.
export function QuickNav({ label, reachable, canBack, back }: { label: string; reachable: Reachable[]; canBack: boolean; back: () => void }) {
  const setHovered = useWorldHover((s) => s.setHovered);
  return (
    <nav className="ow-a11y" aria-label={label}>
      <ul>
        {canBack && <li><button type="button" onClick={back}>← Back</button></li>}
        {reachable.map((r) => (
          <li key={r.id}>
            <button type="button" data-target={r.id} onClick={r.go} onFocus={() => setHovered(r.id)} onBlur={() => setHovered(null)}>{r.label}</button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Place({ to, here, go, tab, children }: { to: Location; here: Location; go: (l: Location) => void; tab: boolean; children: React.ReactNode }) {
  const current = sameLocation(to, here);
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    go(to);
  };
  return <a href={locationHref(to)} onClick={onClick} aria-current={current ? "location" : undefined} tabIndex={tab ? undefined : -1}>{children}</a>;
}

// web: the open person web this node is a work in (its location is then that web's, plus the work).
function NodeLine({ node, hub, graph, marks, works, here, go, tab, web }: {
  node: WebNode; hub: Hub; graph: TitleGraph; marks: Marks; works: WebNode[] | null; here: Location; go: (l: Location) => void; tab: boolean;
  web?: Location;
}) {
  const d = node.detail;
  const at: Location = web ? { ...web, work: node.id } : { hub: hub.id, node: node.id, person: null, work: null };
  const personId = web ? null : personIdOf(hub.id, node.id);
  const mark = markOf(node, marks);
  const open = personId != null && here.node === node.id && here.person === personId;
  return (
    <li>
      <Place to={at} here={here} go={go} tab={tab}>{node.label}</Place>
      {node.sub && <span className="ow-outline-sub"> · {node.sub}</span>}
      {node.badge && <span className="ow-outline-sub"> · {node.badge}</span>}
      {d.type === "character" && d.voiceActors.length > 0 && (
        <span className="ow-outline-sub"> · voiced by {d.voiceActors.map((v) => `${v.name}${v.language ? ` (${v.language})` : ""}`).join(", ")}</span>
      )}
      {d.type === "person" && d.characters && <span className="ow-outline-sub"> · voices {d.characters.join(", ")}</span>}
      {d.type === "title" && (
        <>
          {[d.credit, d.format, d.year].some(Boolean) && <span className="ow-outline-sub"> · {[d.credit, d.format, d.year].filter(Boolean).join(" · ")}</span>}
          {marks && <span className="ow-outline-sub"> · {mark ? `in your list: ${markLine(mark, d.entryType)}` : "not in your list"}</span>}
          {" "}<Link href={worldHref(d.entryType, d.anilistId)} tabIndex={tab ? undefined : -1}>its world</Link>
          {" · "}<Link href={d.href} tabIndex={tab ? undefined : -1}>page</Link>
        </>
      )}
      {d.type === "link" && <>{" "}<a href={d.url} target="_blank" rel="noopener noreferrer" tabIndex={tab ? undefined : -1}>open ↗</a></>}
      {personId != null && (
        <>
          {" "}
          <Place to={{ ...at, person: personId }} here={here} go={go} tab={tab}>{hub.id === "cast" ? "their other roles" : "their other works"}</Place>
          {open && works && works.length > 0 && (
            <ul>
              {works.map((w) => (
                <NodeLine key={w.id} node={w} hub={hub} graph={graph} marks={marks} works={null} here={here} go={go} tab={tab} web={{ ...at, person: personId }} />
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}

// The franchise in story order (by start date, undated entries last in graph order), with this
// title in its own place among them: the order the experiences lay the timeline out in.
function storyOrder(graph: TitleGraph, nodes: WebNode[]): (WebNode | null)[] {
  const items = [{ node: null as WebNode | null, start: graph.start }, ...nodes.map((n) => ({ node: n, start: n.start ?? null }))];
  const dated = items.filter((i) => i.start != null).sort((a, b) => a.start! - b.start!);
  return [...dated, ...items.filter((i) => i.start == null)].map((i) => i.node);
}

// Staff by their group (Direction, Writing… or, in print, Creators, Assistants…), in the order the
// groups first appear: the columns and clusters the experiences arrange them in.
function byGroup(nodes: WebNode[]): [string, WebNode[]][] {
  const groups = new Map<string, WebNode[]>();
  for (const n of nodes) {
    const g = n.group ?? "Other";
    groups.set(g, [...(groups.get(g) ?? []), n]);
  }
  return [...groups];
}

export default function WorldOutline({ graph, marks, works, here, go, open, note, keys }: {
  graph: TitleGraph; marks: Marks; works: WebNode[] | null; here: Location; go: (l: Location) => void;
  open: boolean; // shown as the text view; otherwise visually hidden and out of the tab order
  note?: React.ReactNode; // shown above the contents (why there's no 3D view)
  keys?: { keys: string; does: string }[]; // the experience's own controls (ExperienceMeta.keys)
}) {
  const tab = open;
  return (
    <section className="ow-outline" data-open={open || undefined} aria-label="Contents of this world">
      <div className="ow-outline-inner">
        {note}
        <h2 className="ow-outline-title"><Place to={HOME} here={here} go={go} tab={tab}>{graph.title}</Place></h2>
        {[graph.romaji, graph.native].filter((n) => n && n !== graph.title).map((n) => <p className="ow-outline-sub" key={n}>{n}</p>)}
        {graph.hubs.map((hub) => {
          const nodes = hub.nodes.filter((n) => !n.anchor);
          return (
            <section className="ow-outline-hub" key={hub.id} aria-label={hub.label}>
              <h3>
                <Place to={{ hub: hub.id, node: null, person: null, work: null }} here={here} go={go} tab={tab}>
                  {hub.id === "details" ? "Details" : hub.label}
                </Place>
                {hub.kanji && <span className="ow-outline-sub" lang="ja"> · {hub.kanji}</span>}
                <span className="ow-outline-sub"> · {hubSize(hub)}</span>
              </h3>
              {hub.id === "details" && graph.synopsis.map((p, i) => <p key={i}>{p}</p>)}
              {hub.id === "details" ? (
                <ul className="ow-outline-facts">
                  {nodes.map((n) => <li key={n.id}><span className="ow-outline-sub">{n.sub}: </span><Place to={{ hub: hub.id, node: n.id, person: null, work: null }} here={here} go={go} tab={tab}>{n.label}</Place></li>)}
                </ul>
              ) : hub.id === "franchise" ? (
                <ol>
                  {storyOrder(graph, nodes).map((n) => n ? (
                    <NodeLine key={n.id} node={n} hub={hub} graph={graph} marks={marks} works={null} here={here} go={go} tab={tab} />
                  ) : (
                    <li key="this-title" className="ow-outline-this">This title · {graph.title}{graph.start ? ` · ${Math.floor(graph.start / 100)}` : ""}</li>
                  ))}
                </ol>
              ) : hub.id === "staff" ? (
                <ul>
                  {byGroup(nodes).map(([group, members]) => (
                    <li key={group}>
                      <span className="ow-outline-group">{group}</span>
                      <ul>
                        {members.map((n) => (
                          <NodeLine key={n.id} node={n} hub={hub} graph={graph} marks={marks} works={here.hub === hub.id ? works : null} here={here} go={go} tab={tab} />
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              ) : (
                <ul>
                  {nodes.map((n) => (
                    <NodeLine key={n.id} node={n} hub={hub} graph={graph} marks={marks} works={here.hub === hub.id ? works : null} here={here} go={go} tab={tab} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
        {keys && keys.length > 0 && (
          <section className="ow-outline-hub ow-outline-keys" aria-label="Controls">
            <h3>Controls</h3>
            <dl className="ow-facts">
              {keys.map((k) => <div key={k.keys}><dt>{k.keys}</dt><dd>{k.does}</dd></div>)}
            </dl>
          </section>
        )}
      </div>
    </section>
  );
}
