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

/** The ChatGPT mark is keyed by its artwork, `openai` (agent-artwork.ts). */
const MARKS: Readonly<Record<string, string>> = { openai: "chatgpt" };

/** A place's source id from its id, its mark's key or its name as the panel
 * shows it ("Claude"). Only these: a source that merely shares a mark
 * (`codex-cli`, `claude-code`) is a client of its own, whose capabilities
 * the host does not grant (PP641-P2-01). */
export const placeId = (name: string): string => {
  const id = name.trim().toLowerCase();
  return MARKS[id] ?? id;
};

/** A source's place by `placeId`; any other client's for one not listed. */
export const placeOf = (source: string): Place =>
  TABLE[placeId(source)] ?? OTHER;

/** The workplaces' source ids. */
export const WORKPLACES: readonly string[] = Object.keys(TABLE).filter(
  (key) => TABLE[key].kind === "workplace",
);

/** The places' source ids, each with its table row. */
export const PLACES: ReadonlyArray<readonly [string, Place]> =
  Object.entries(TABLE);

/** Where a mark's relay stamps go, by the sources behind it (PP641-P2-01):
 * ChatGPT's review stamp for the reviewer, a doer's own, none for a mark
 * whose sources take no part. Order does not matter: a real doer among
 * look-alikes (`codex-cli` beside `codex`) still answers. */
export function relayEnd(
  sources: readonly string[],
): "chatgpt" | "claude" | "codex" | null {
  const ids = sources.map(placeId);
  if (ids.some((id) => placeOf(id).relay === "reviewer")) return "chatgpt";
  const doer = ids.find((id) => placeOf(id).relay === "doer");
  return doer === "claude" || doer === "codex" ? doer : null;
}

/** A stub's relay end: by `name`, the source its mark was listed by, and
 * the providers sharing that mark that are detected and switched on. The
 * snapshot lists Claude's and Codex's own providers whether or not they are
 * here, so a listed one alone does not lend its relays to a look-alike
 * (PP641-P2-01). The mark only groups; it grants nothing. */
export const markRelayEnd = (
  snapshot: Pick<Snapshot, "providers">,
  name: string,
) => {
  const mark = agentArtworkKey(name);
  return relayEnd([
    name,
    ...snapshot.providers
      .filter(
        (provider) =>
          provider.detected &&
          provider.enabled &&
          agentArtworkKey(provider.id) === mark,
      )
      .map((provider) => provider.id),
  ]);
};

/** A swipe still waiting on a doer's session (#282): Claude Code's or a
 * Codex thread's, matched by its doer and the session's id together
 * (PP641-P3-01); one told with no doer is Claude's. */
export function launchFor(
  snapshot: Pick<Snapshot, "relayLaunches">,
  session: { source: string; id: string },
): RelayLaunch | undefined {
  if (placeOf(session.source).relay !== "doer") return undefined;
  const doer = placeId(session.source);
  return snapshot.relayLaunches?.find(
    (launch) =>
      launch.session === session.id && (launch.doer ?? "claude") === doer,
  );
}
