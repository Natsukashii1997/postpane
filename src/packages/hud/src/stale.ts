import type { Session } from "@agent-hud/protocol";

/** A session heard nothing from for a while that no one saw end (ADR-0001
 * 「待核对」): waiting on a request the transcript still holds open, or at
 * work when last heard of (a ChatGPT conversation, #796). Neither news to
 * answer nor an idle session. A request card from a hook is evidence enough,
 * so a session with one is never stale. */
export function isStale(
  session: Pick<Session, "state" | "liveFacts">,
): boolean {
  if (session.state === "unverified")
    return Boolean(session.liveFacts?.lastEventAt);
  const requests = session.liveFacts?.requests ?? [];
  return (
    session.state === "waiting" &&
    requests.length > 0 &&
    requests.every((request) => request.stale === true)
  );
}

/** Running, or waiting on a request not 「待核对」: work in flight. */
export const isBusy = (session: Pick<Session, "state" | "liveFacts">) =>
  session.state === "running" ||
  (session.state === "waiting" && !isStale(session));

/** Those listed that are not 「待核对」: what every count of them says. */
export const sure = <T extends { stale?: boolean }>(entries: readonly T[]) =>
  entries.filter((entry) => !entry.stale);
