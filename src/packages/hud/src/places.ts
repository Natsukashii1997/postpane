import type { RelayLaunch, Snapshot } from "@agent-hud/protocol";
import { agentArtworkKey } from "./agent-artwork.ts";

/** What a place can do (ADR-0001 「工作场所契约」, #640). Every part of the
 * sidebar reads a difference between places from this table, never from a
 * place's name: two places look different only where one has a capability
 * the other lacks. */
export interface Place {
  /** A workplace: one of the local apps the person talks to directly whose
   * card follows the contract; Hermes, a Feishu bot, is a desk of its own
   * that waits on no one (ADR-0001 第 6 条); any other client is other. */
  kind: "workplace" | "feishu" | "other";
  /** What its card reads: quota windows, a money balance, or nothing it
   * can read (ChatGPT's web page shows no quota). */
  reading: "quota" | "balance" | "none";
  /** Its part in relays: hands work over and takes the words back (doer),
   * reviews it (reviewer), or none. */
  relay: "doer" | "reviewer" | null;
  /** How its new reply leaves the sidebar: on the 4-second clock, or once
   * looked at (owner, 2026-11-05). */
  replyStays: "clock" | "seen";
}

/** Keyed by the place's source id. */
const TABLE: Readonly<Record<string, Place>> = {
  claude: {
    kind: "workplace",
    reading: "quota",
    relay: "doer",
    replyStays: "clock",
  },
  codex: {
    kind: "workplace",
    reading: "quota",
    relay: "doer",
    replyStays: "clock",
  },
  chatgpt: {
    kind: "workplace",
    reading: "none",
    relay: "reviewer",
    replyStays: "seen",
  },
  antigravity: {
    kind: "workplace",
    reading: "quota",
    relay: null,
    replyStays: "clock",
  },
  deepseek: {
    kind: "workplace",
    reading: "balance",
    relay: null,
    replyStays: "clock",
  },
  hermes: { kind: "feishu", reading: "quota", relay: null, replyStays: "seen" },
};

/** Any other client: no relays, its reply on the clock. */
const OTHER: Place = {
  kind: "other",
  reading: "quota",
  relay: null,
  replyStays: "clock",
};

const BY_ARTWORK = new Map(
  Object.entries(TABLE).map(([source, place]) => [
    agentArtworkKey(source),
    place,
  ]),
);

/** A source's place, by any of its names (`claude-code`, `openai`). */
export const placeOf = (source: string): Place =>
  BY_ARTWORK.get(agentArtworkKey(source)) ?? OTHER;

/** The workplaces' source ids. */
export const WORKPLACES: readonly string[] = Object.keys(TABLE).filter(
  (key) => TABLE[key].kind === "workplace",
);

/** The places' source ids, each with its table row. */
export const PLACES: ReadonlyArray<readonly [string, Place]> =
  Object.entries(TABLE);

/** A swipe still waiting on a doer's session (#282): Claude Code's or a
 * Codex thread's, matched by the session's id. */
export function launchFor(
  snapshot: Pick<Snapshot, "relayLaunches">,
  session: { source: string; id: string },
): RelayLaunch | undefined {
  if (placeOf(session.source).relay !== "doer") return undefined;
  return snapshot.relayLaunches?.find(
    (launch) => launch.session === session.id,
  );
}
