import type { Approval, Handoff, Session, Snapshot } from "@agent-hud/protocol";
import { doerOf, handoffFor, liveHandoffs } from "./alerts/handoff-doer.ts";
import { liveSessions, type LiveSession } from "./panel/agent-board.ts";
import { sourceID, sourcesForMark } from "./resting-agents.ts";
import { isReview } from "./chatgpt-desk.ts";
import { groupRelays, splitRelays } from "./relay-groups.ts";
import { placeId, placeOf } from "./places.ts";
import { inBacklog } from "./panel/backlog.ts";
import { sure } from "./stale.ts";

export { isStale } from "./stale.ts";

// One workplace's work, the same shape for Claude, Codex, ChatGPT,
// Antigravity and DeepSeek (ADR-0001 「工作场所契约」, #354, #640): what each
// can do is in places.ts. The sidebar's card foot, its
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
  /** At work, those stale last. */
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
 * the backlog); running, not those 「待核对」 either; and the relays it takes
 * part in, none for a place with no part in relays. */
export interface PeekWork {
  waiting: number;
  running: number;
  relays: number | null;
}

/** Whether a session's row stands for one of its place's relays: ChatGPT's
 * review conversation, or the doer's session a relay is about. On a card the
 * relay's own row takes its place (#427, #640). */
export function relayRow(
  session: Session,
  handoffs: readonly Handoff[],
): boolean {
  const role = placeOf(session.source).relay;
  if (role === "reviewer") return isReview(session, handoffs);
  if (role === "doer")
    return Boolean(handoffFor(handoffs, session.source, session.id));
  return false;
}

/** A place's relays by its card's sections (#427; Claude's and Codex's too,
 * #640): the person's in 「等待处理」, the rest in 「正在进行」; none for a
 * place with no part in relays. */
export function placeRelays(
  snapshot: Pick<Snapshot, "sessions" | "handoffs">,
  place: string,
  now: number,
) {
  if (!placeOf(place).relay) return undefined;
  const own = new Set(relaysOf(snapshot.handoffs, place).map((h) => h.id));
  return splitRelays(
    groupRelays(snapshot.handoffs, snapshot.sessions, now).filter((entry) =>
      own.has(entry.handoff.id),
    ),
  );
}

/** The work line's counts for the place behind a mark; none for Hermes, the
 * Feishu desk, which is not a workplace (ADR-0001). A place in relays counts
 * them as its card lists them (#427, #640): the person's as waiting on you,
 * those under way as running, in place of the sessions they stand for. */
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
  const running = sure(place.running);
  if (!relay)
    return { waiting: waiting.length, running: running.length, relays: null };
  const handoffs = snapshot.handoffs ?? [];
  const own = (list: readonly LiveSession[]) =>
    list.filter((entry) => !relayRow(entry.session, handoffs)).length;
  const split = placeRelays(snapshot, mark, now)!;
  return {
    waiting: own(waiting) + split.waiting.length,
    running:
      own(running) +
      split.running.filter((entry) => entry.group === "move").length,
    relays: place.relays.length,
  };
}
