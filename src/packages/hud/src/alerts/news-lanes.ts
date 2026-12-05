import type { Approval, IslandEvent } from "@agent-hud/protocol";
import { agentArtworkKey } from "../agent-artwork.ts";
import { foldsByItself } from "./reply-stays.ts";
import { isFailure, takeLine } from "./failure-list.ts";
import { answersElsewhere } from "../permissions/approval-list.ts";
import { newestFirstBy } from "../newest-first.ts";

/** One card of the sidebar's news queue (IslandNews keeps the queue). */
export type LaneCard =
  | {
      type: "request";
      id: string;
      at: string;
      /** Only the client can take it: it leads last (#331). */
      elsewhere?: boolean;
    }
  | {
      type: "news";
      id: string;
      at: string;
      event: IslandEvent;
      inUsagePanel?: boolean;
    };

/** One agent's share of the queue: its tag and its card show only these (#162). */
export interface NewsLane {
  /** The agent's mark on the strip (vendorKey). */
  vendor: string;
  /** What its tag shows: the queue's front for the first lane, else the
   * agent's newest waiting request (#328), else its first card. */
  front: LaneCard;
  cards: LaneCard[];
}

/** How strongly a card leads the queue: a request answerable here, then one
 * only its client can take (#331), then a notice. */
const leads = (card: LaneCard) =>
  card.type !== "request" ? 0 : card.elsewhere ? 1 : 2;

/** The queue with the newest waiting request in front (owner, 2026-11-14,
 * #328; it was the one waiting longest, after IslandAlertQueue.dismiss()),
 * one answerable here before one only its client can take (#331): requests
 * come before notices, which keep their order. */
export function promoteNewestWaiting(pending: LaneCard[]): LaneCard[] {
  if (pending.length < 2) return pending;
  const best = pending.reduce((at, card, index) => {
    const prior = pending[at];
    const ahead = leads(card) - leads(prior);
    return card.type === "request" &&
      (ahead > 0 || (ahead === 0 && Date.parse(card.at) > Date.parse(prior.at)))
      ? index
      : at;
  }, 0);
  return [pending[best], ...pending.filter((_, index) => index !== best)];
}

/** A waiting request as the queue holds it. */
export const requestCard = (request: Approval): LaneCard => ({
  type: "request",
  id: request.id,
  at: request.createdAt,
  elsewhere: answersElsewhere(request),
});

/** The queue with the newest request in front, unless a notice is (#328). */
export const newestAskFirst = (queue: LaneCard[]) =>
  queue[0]?.type === "request" ? promoteNewestWaiting(queue) : queue;

/** `next` with the newest request in front when a request arrived since
 * `previous`: a new question opens at once. A notice in front keeps its
 * place; nothing new keeps a line the owner opened (#328). */
export function askedInFront(
  previous: readonly LaneCard[],
  next: LaneCard[],
): LaneCard[] {
  const arrived = next.some(
    (card) =>
      card.type === "request" && !previous.some((each) => each.id === card.id),
  );
  return arrived ? newestAskFirst(next) : next;
}

/** The queue once its front card is put away: the newest request next (#328). */
export function dismissIslandCard(previous: LaneCard[]): LaneCard[] {
  return promoteNewestWaiting(previous.slice(1));
}

/** The queue without the cards `ids` (replies put away from the reply
 * card, quota notices from the quota card); a request left in front is the
 * newest (#328). */
export function dropIslandCards(
  previous: LaneCard[],
  ids: readonly string[],
): LaneCard[] {
  const next = previous.filter((card) => !ids.includes(card.id));
  return next[0]?.id === previous[0]?.id ? next : promoteNewestWaiting(next);
}

/** The waiting requests of one agent's lane, in the order given. */
export function laneRequests(
  lane: NewsLane | undefined,
  requests: readonly Approval[],
): Approval[] {
  return lane
    ? requests.filter(
        (request) => agentArtworkKey(request.source) === lane.vendor,
      )
    : [];
}

/** The requests a reply's card lists under 「待审批」: all but the card in
 * front, newest first like the waiting card (owner 2026-11-14, #325; #653).
 * They come in oldest first, the order the tag tells them (#563). */
export const listedRequests = <T extends Pick<Approval, "id" | "createdAt">>(
  requests: readonly T[],
  currentID: string,
): T[] =>
  newestFirstBy(
    requests.filter((request) => request.id !== currentID),
    (request) => request.createdAt,
  );

/** The queue without the requests no longer waiting, settled as the queue
 * itself will be a render later. The snapshot drops an answered request
 * first; read from the queue alone, that render had no card in front, and
 * the open card folded away into the small tag (owner, 2026-11-07). */
export function liveQueue(
  queue: LaneCard[],
  requests: readonly Approval[],
): LaneCard[] {
  const waiting = (card: LaneCard) =>
    card.type !== "request" || requests.some((each) => each.id === card.id);
  if (queue.every(waiting)) return queue;
  const kept = queue.filter(waiting);
  return waiting(queue[0]) ? kept : promoteNewestWaiting(kept);
}

/** The agent a card is about; a request no longer waiting has none. */
export function cardVendor(
  card: LaneCard,
  requests: readonly Approval[],
): string | undefined {
  if (card.type === "news") return agentArtworkKey(card.event.source);
  const request = requests.find((each) => each.id === card.id);
  return request ? agentArtworkKey(request.source) : undefined;
}

/** The queue split by agent, in the order the agents first appear. */
export function newsLanes(
  queue: readonly LaneCard[],
  requests: readonly Approval[],
): NewsLane[] {
  const lanes = new Map<string, LaneCard[]>();
  for (const card of queue) {
    const vendor = cardVendor(card, requests);
    if (!vendor) continue;
    const cards = lanes.get(vendor);
    if (cards) cards.push(card);
    else lanes.set(vendor, [card]);
  }
  return [...lanes].map(([vendor, cards], index) => {
    if (index === 0 && cards[0] === queue[0])
      return { vendor, front: cards[0], cards };
    const waiting = promoteNewestWaiting(
      cards.filter((card) => card.type === "request"),
    )[0];
    return { vendor, front: waiting ?? cards[0], cards };
  });
}

/** A lane's notices of one kind, as they came. */
export function laneEvents(
  lane: NewsLane | undefined,
  kind: IslandEvent["kind"],
): IslandEvent[] {
  return (lane?.cards ?? []).flatMap((card) =>
    card.type === "news" && card.event.kind === kind ? [card.event] : [],
  );
}

/** A lane's failures: failed or limited turns, a Hermes bot down or its
 * task not run (#359, #498). */
export const laneFailures = (lane: NewsLane | undefined): IslandEvent[] =>
  (lane?.cards ?? []).flatMap((card) =>
    card.type === "news" && isFailure(card.event) ? [card.event] : [],
  );

/** A notice other than a reply or a failure waits out its own agent's
 * request: another agent's request no longer holds it back. */
export function blocksNotice(
  queue: readonly LaneCard[],
  requests: readonly Approval[],
  event: IslandEvent,
): boolean {
  if (event.kind === "completion" || isFailure(event)) return false;
  const vendor = agentArtworkKey(event.source);
  return queue.some(
    (card) => card.type === "request" && cardVendor(card, requests) === vendor,
  );
}

/** The lanes after the first, each by its mark on the strip (its index in
 * `marks`); an agent without a mark there hangs no tag. */
export function sideLanes(
  lanes: readonly NewsLane[],
  marks: readonly string[],
): { lane: NewsLane; mark: number }[] {
  return lanes.slice(1).flatMap((lane) => {
    const mark = marks.indexOf(lane.vendor);
    return mark < 0 ? [] : [{ lane, mark }];
  });
}

/** The queue once `requests` and the news `visible` are in: a request no
 * longer waiting leaves, a new one joins, and each notice joins unless its
 * own agent's request holds it back; a failure takes its line's place. A
 * notice is shown in the usage panel only when it is not a reply or a
 * failure (`inUsagePanel`). */
export function reconcileIslandCards(
  previous: LaneCard[],
  requests: Approval[],
  visible: IslandEvent[],
  newRequests: Approval[] = requests,
  inUsagePanel = false,
): LaneCard[] {
  const frontRemoved =
    previous.length > 0 &&
    previous[0].type === "request" &&
    !requests.some((request) => request.id === previous[0].id);
  const kept = previous.filter(
    (card) =>
      card.type !== "request" ||
      requests.some((request) => request.id === card.id),
  );
  let next = frontRemoved ? promoteNewestWaiting(kept) : kept;
  for (const request of newRequests) {
    if (!next.some((card) => card.id === request.id)) {
      next.push(requestCard(request));
    }
  }
  for (const arrived of visible) {
    if (blocksNotice(next, requests, arrived)) continue;
    const line = takeLine(next, arrived);
    const event = line.event;
    next = line.queue;
    const card: LaneCard = {
      type: "news",
      id: event.id,
      at: event.at,
      event,
      inUsagePanel:
        event.kind !== "completion" && !isFailure(event) && inUsagePanel,
    };
    // A session that answers again keeps its one line, now its newest reply.
    const key = replyLine(event);
    const at = key
      ? next.findIndex(
          (each) => each.type === "news" && replyLine(each.event) === key,
        )
      : -1;
    if (at >= 0) next[at] = card;
    else next.push(card);
  }
  // Persistent requests are never evicted by a burst of informational events;
  // a new notice is kept, an older one makes room (#221).
  return roomForNews(next);
}

/** The line a reply is told on: its source and session, the sidebar's unit
 * being one session (owner, 2026-11-28); a reply naming no session has a
 * line of its own. */
function replyLine(event: IslandEvent): string | null {
  return event.kind === "completion" && event.sessionId
    ? `${event.source}:${event.sessionId}`
    : null;
}

/** The queue with at most `limit` notices: past that, the oldest notice that
 * folds away by itself makes room, else the oldest one, never the card in
 * front nor the one just come; requests are never put away (#221). */
export function roomForNews(queue: LaneCard[], limit = 32): LaneCard[] {
  const next = [...queue];
  let news = next.filter((card) => card.type === "news").length;
  while (news > limit) {
    const notices = next.flatMap((card, index) =>
      index > 0 && index < next.length - 1 && card.type === "news"
        ? [{ card, index }]
        : [],
    );
    const out =
      notices.find(({ card }) => foldsByItself(card.event)) ?? notices[0];
    next.splice(out.index, 1);
    news -= 1;
  }
  return next;
}
