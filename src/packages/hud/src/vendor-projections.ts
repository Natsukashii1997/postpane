// The marks worked out of a snapshot, kept while they hold: the strip, the
// bots and a drag each ask for them. Out of model.ts for the 300-line ratchet.
import type { Snapshot } from "@agent-hud/protocol";
import type { HUDMode, HUDVendor } from "./model.ts";
import type { OpenedChats } from "./opened-chats.ts";

type Projections = Map<
  HUDMode,
  { value: HUDVendor[]; observedAt: number; expiresAt: number }
>;

const kept = new WeakMap<
  Snapshot,
  { opened: OpenedChats; byMode: Projections }
>();

/** The snapshot's, by mode; none once another chat was opened, which goes off
 * ChatGPT's mark (#805). */
export function projections(
  snapshot: Snapshot,
  opened: OpenedChats,
): Projections {
  const held = kept.get(snapshot);
  if (held?.opened === opened) return held.byMode;
  const byMode: Projections = new Map();
  kept.set(snapshot, { opened, byMode });
  return byMode;
}
