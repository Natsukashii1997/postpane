// Which sessions the board lists and where (ADR-0001 C1, owner chose 甲 on
// 2026-11-14): each place's under its own block, not in one list at the
// foot. Kept free of the UI so the tests can run it.
import type { PanelLayout, Session, Snapshot } from "@agent-hud/protocol";
import { agentArtworkKey as vendorKey } from "../agent-artwork.ts";
import { sourceID, sourcesForMark } from "../resting-agents.ts";
import type { LiveSession } from "./agent-board.ts";
import { inBacklog } from "./backlog.ts";
import { PLACES, placeId, placeOf } from "../places.ts";
import { sure } from "../stale.ts";
import { placeRelays, relayRow } from "../workspace.ts";

/** Past this many running sessions, a place's fold into one line. */
export const RUNNING_FOLD = 3;

/** On one agent's card, how many running sessions show before 「还有 n
 * 条」 (owner, 2026-11-15); those waiting show `SHOWN_ENTRIES`. */
export const RUNNING_SHOWN = 6;

/** The sessions a panel lists: one agent's, or those the layout picks, by
 * agent and by project. `sources` is the agents picked, none for every. */
export function sessionScope(
  snapshot: Pick<Snapshot, "providers">,
  layout: PanelLayout["sessions"] = {},
  focusVendor?: string,
) {
  const sources = focusVendor
    ? sourcesForMark(snapshot, focusVendor)
    : layout.agents?.length
      ? layout.agents.map((source) => sourceID(snapshot as Snapshot, source))
      : undefined;
  const has = (session: Session) =>
    (!sources ||
      sources.includes(sourceID(snapshot as Snapshot, session.source))) &&
    (!layout.projects?.length ||
      layout.projects.includes(session.project ?? session.cwd ?? "unassigned"));
  return { sources, has };
}

/** A place's rows: those waiting on you, then those running, 「待核对」 last
 * of each; past `RUNNING_FOLD` running ones they fold into one line
 * (`folded`, how many) unless it was opened. The others never fold. */
export function placeRows(rows: readonly LiveSession[], unfolded: boolean) {
  const waiting = rows.filter((entry) => entry.status === "waiting");
  const listed = rows.filter((entry) => entry.status === "running");
  const running = sure(listed);
  const folds = running.length > RUNNING_FOLD;
  return {
    waiting: [...sure(waiting), ...waiting.filter((entry) => entry.stale)],
    running: [
      ...(folds && !unfolded ? [] : running),
      ...listed.filter((entry) => entry.stale),
    ],
    folded: folds ? running.length : 0,
  };
}

/** The sessions under one block of the board. */
export interface BoardPlace {
  /** The block's key; `sessions:<source>` for a place with no block of its
   * own (ChatGPT's web channel has no quota, #135), listed after them. */
  key: string;
  /** The agent its block names. */
  source: string;
  rows: LiveSession[];
}

/** The board's sessions by the block they go under: each block's, by its
 * agent's mark, in the blocks' order; then a place for each agent listed
 * with no block. */
export function boardPlaces(
  snapshot: Pick<Snapshot, "providers">,
  blocks: readonly string[],
  live: readonly LiveSession[],
): BoardPlace[] {
  const places: BoardPlace[] = [];
  const byMark = new Map<string, BoardPlace>();
  const add = (key: string, source: string) => {
    const place: BoardPlace = { key, source, rows: [] };
    byMark.set(vendorKey(source), place);
    places.push(place);
    return place;
  };
  for (const key of blocks) {
    const source = key.replace(/^api:/, "");
    if (!byMark.has(vendorKey(source))) add(key, source);
  }
  for (const entry of live) {
    const source = sourceID(snapshot as Snapshot, entry.session.source);
    (
      byMark.get(vendorKey(source)) ?? add(`sessions:${source}`, source)
    ).rows.push(entry);
  }
  return places;
}

/** One place on the board's 「等你」 line: how many things wait on you
 * there, and which of them are relays. */
export interface PlaceWaiting {
  key: string;
  source: string;
  count: number;
  relays: string[];
}

/** The board's 「等你」 line: each place with work waiting on you, not that
 * 「待核对」 nor in the backlog, and how much. Hermes waits on no one
 * (ADR-0001). With the `snapshot`, the relays that are the person's count
 * too (#654, owner 2026-12-22), each in place of the session it stands for;
 * a session with a request to answer counts itself beside its relay, and so
 * does any session whose relay is under way. A relay's place with no block
 * and no session is listed last, unless it is switched off. `sources`: the
 * agents the layout picks, none for every. */
export function boardWaiting(
  places: readonly BoardPlace[],
  now = Date.now(),
  snapshot?: Pick<Snapshot, "providers" | "sessions" | "handoffs">,
  sources?: readonly string[],
): PlaceWaiting[] {
  const off = new Set(
    (snapshot?.providers ?? [])
      .filter((provider) => !provider.detected || !provider.enabled)
      .map((provider) => placeId(provider.id)),
  );
  const picked = sources && new Set(sources.map(placeId));
  const listed = new Set(places.map((place) => placeId(place.source)));
  const unlisted = (snapshot ? PLACES : [])
    .filter(([id, place]) => place.relay && !listed.has(id) && !off.has(id))
    .map(([id]) => ({ key: `relays:${id}`, source: id, rows: [] }));
  return [...places, ...unlisted]
    .filter((place) => placeOf(place.source).kind !== "feishu")
    .map((place) => {
      const own =
        snapshot && (!picked || picked.has(placeId(place.source)))
          ? placeRelays(snapshot, place.source, now)
          : undefined;
      const yours = (own?.waiting ?? []).map((entry) => entry.handoff);
      const sessions = place.rows.filter(
        (entry) =>
          entry.status === "waiting" &&
          !entry.stale &&
          !inBacklog(entry, now) &&
          (entry.approval || !relayRow(entry.session, yours)),
      );
      return {
        key: place.key,
        source: place.source,
        count: sessions.length + yours.length,
        relays: yours.map((handoff) => handoff.id),
      };
    })
    .filter((place) => place.count > 0);
}

/** How many things wait on you on the whole board: a relay counts under its
 * doer and under ChatGPT, once here. */
export const boardWaitingTotal = (places: readonly PlaceWaiting[]) =>
  places.reduce((sum, place) => sum + place.count - place.relays.length, 0) +
  new Set(places.flatMap((place) => place.relays)).size;

/** The card's 「等待处理 · n」: its waiting rows not 「待核对」 nor in the
 * backlog, as the peek and the board count them (#640, PP644-P2-02). The
 * 「待核对」 rows still show, last. */
export const cardWaiting = (entries: readonly LiveSession[], now: number) =>
  sure(splitWork(entries, now).waiting).length;

/** On one agent's card (owner, 2026-11-14): 「等待处理」 then 「正在进行」:
 * the waiting rows, 「待核对」 last, those waited on 48 hours apart as the
 * backlog (#563), and the running ones. */
export function splitWork(entries: readonly LiveSession[], now = Date.now()) {
  const waiting = entries.filter((entry) => entry.status === "waiting");
  const current = waiting.filter((entry) => !inBacklog(entry, now));
  return {
    waiting: [
      ...current.filter((entry) => !entry.stale),
      ...current.filter((entry) => entry.stale),
    ],
    backlog: waiting.filter((entry) => inBacklog(entry, now)),
    running: entries.filter((entry) => entry.status === "running"),
  };
}
