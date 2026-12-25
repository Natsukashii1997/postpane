import type { Snapshot } from "@agent-hud/protocol";

/** Each snapshot as the sidebar reads it, so one snapshot gives one object. */
const shown = new WeakMap<Snapshot, Snapshot>();

/** The snapshot with the person's own sessions only (#796). Core says on each
 * other one why it stays off (`offSidebar`) and keeps it in the list, which
 * quotas, relays, messages and the Sessions page go by. */
export function sidebarSnapshot(snapshot: Snapshot): Snapshot {
  const known = shown.get(snapshot);
  if (known) return known;
  const sessions = snapshot.sessions.filter((session) => !session.offSidebar);
  const own =
    sessions.length === snapshot.sessions.length
      ? snapshot
      : { ...snapshot, sessions };
  shown.set(snapshot, own);
  return own;
}
