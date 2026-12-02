import type { Approval, Handoff, Session, Snapshot } from "@agent-hud/protocol";
import { doerOf, liveHandoffs } from "./alerts/handoff-doer.ts";
import { liveSessions, type LiveSession } from "./panel/agent-board.ts";
import { sourceID, sourcesForMark } from "./resting-agents.ts";
import { isReview } from "./chatgpt-desk.ts";
import { groupRelays } from "./relay-groups.ts";
import { placeId, placeOf } from "./places.ts";
import { inBacklog } from "./panel/backlog.ts";

export { isStale } from "./stale.ts";

// One workplace's work, the same shape for Claude, Codex, ChatGPT and
// DeepSeek (ADR-0001 「工作场所契约」, #354): the sidebar's card foot, its
// way into relays and the panel read a place's work from here, not each from
// its own branch by the agent's name.

/** The relays a place takes part in: the doer's (Claude Code or Codex), and
 * every one ChatGPT reviews; none for a place with no part in relays. */
export function relaysOf(
  handoffs: readonly Handoff[] | undefined,
  place: string,
): Handoff[] {
  const role = placeOf(place).relay;
  if (!role) return [];
  const live = liveHandoffs(handoffs ?? []);
  if (role === "reviewer") return live;
  const id = placeId(place);
  return live.filter((handoff) => doerOf(handoff) === id);
}

/** The relays a request card leads into (ADR-0001 C2): those its places take
 * part in, never another agent's. */
export function cardRelays(
  handoffs: readonly Handoff[] | undefined,
  requests: readonly Pick<Approval, "source">[],
): Handoff[] {
  const places = new Set(requests.map((request) => request.source));
  const seen = new Set<string>();
  return [...places]
    .flatMap((place) => relaysOf(handoffs, place))
    .filter(
      (handoff) => !seen.has(handoff.id) && Boolean(seen.add(handoff.id)),
    );
}

export interface Workspace {
  /** Waiting on you, those stale (「待核对」) last; each with its card, if any. */
  waiting: LiveSession[];
  running: LiveSession[];
  /** Whose last turn failed or hit a limit: not idle work (ADR-0001 「出错」). */
  failed: Session[];
  relays: Handoff[];
}

/** The work of the place behind a mark, by the mark's key. */
export function workspaceOf(
  snapshot: Pick<Snapshot, "providers" | "sessions" | "approvals" | "handoffs">,
  mark: string,
): Workspace {
  const sources = sourcesForMark(snapshot, mark);
  const own = snapshot.sessions.filter((session) =>
    sources.includes(sourceID(snapshot as Snapshot, session.source)),
  );
  const live = liveSessions(own, snapshot.approvals);
  const waiting = live.filter((entry) => entry.status === "waiting");
  return {
    waiting: [
      ...waiting.filter((entry) => !entry.stale),
      ...waiting.filter((entry) => entry.stale),
    ],
    running: live.filter((entry) => entry.status === "running"),
    failed: own.filter(
      (session) =>
        session.state === "idle" &&
        (session.liveFacts?.outcome === "failed" ||
          session.liveFacts?.outcome === "limited"),
    ),
    relays: [...new Set(sources)].flatMap((source) =>
      relaysOf(snapshot.handoffs, source),
    ),
  };
}

/** What a stub's peek counts on its work line (ADR-0001 C3): waiting on
 * you, as the board and the card count it (#640: not those 「待核对」 nor
 * the backlog); running; and the relays it takes part in, none for a place
 * with no part in relays. */
export interface PeekWork {
  waiting: number;
  running: number;
  relays: number | null;
}

/** The work line's counts for the place behind a mark; none for Hermes, the
 * Feishu desk, which is not a workplace (ADR-0001). ChatGPT counts its
 * relays as its card lists them (#427): the person's as waiting on you,
 * those under way as running, in place of its review conversations. */
export function peekWork(
  snapshot: Pick<
    Snapshot,
    "providers" | "sessions" | "approvals" | "handoffs" | "generatedAt"
  >,
  mark: string,
): PeekWork | undefined {
  const { kind, relay } = placeOf(mark);
  if (kind === "feishu") return undefined;
  const place = workspaceOf(snapshot, mark);
  const now = Date.parse(snapshot.generatedAt);
  const waiting = place.waiting.filter(
    (entry) => !entry.stale && !inBacklog(entry, now),
  );
  const relays = relay ? place.relays.length : null;
  if (relay !== "reviewer")
    return { waiting: waiting.length, running: place.running.length, relays };
  const handoffs = snapshot.handoffs ?? [];
  const own = (list: readonly LiveSession[]) =>
    list.filter((entry) => !isReview(entry.session, handoffs)).length;
  const groups = groupRelays(handoffs, snapshot.sessions, now);
  const count = (group: string) =>
    groups.filter((entry) => entry.group === group).length;
  return {
    waiting: own(waiting) + count("need"),
    running: own(place.running) + count("move"),
    relays,
  };
}
