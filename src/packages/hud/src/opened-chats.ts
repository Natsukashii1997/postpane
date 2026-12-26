// When each chat was last opened from the sidebar (owner, 2026-12-26, #803).
// A ChatGPT reply stays until it was seen, and ChatGPT does not tell what was
// (docs/session-data.md). What PostPane knows is what was opened from here:
// a reply there by then, or told of right after, has been seen, and its chat
// goes off ChatGPT's card, stub and receipt alike (`chatgptDesk`, #805). A
// reply only read in ChatGPT stays listed for the day.
import type { Session } from "@agent-hud/protocol";
import { lastAt } from "./chatgpt-desk.ts";
import type { PanelServices } from "./PanelContext";
import { placeOf } from "./places.ts";
import { storedRecord } from "./stored-record.ts";

/** Each chat opened, by its session id, with when it last was. */
export type OpenedChats = Readonly<Record<string, number>>;

const kept = 100;
const record = storedRecord(
  "postpane.openedChats",
  (at): at is number => typeof at === "number",
);
export const useOpenedChats: () => OpenedChats = record.use;
/** The same as it stands: the same object until another is opened. */
export const openedChats: () => OpenedChats = record.read;

/** `opened` with `session` opened at `now`: whatever this Mac's clock says,
 * no earlier than the reply its row lists. */
export function withOpened(
  opened: OpenedChats,
  session: Session,
  now: number,
): OpenedChats {
  const rest = Object.entries(opened).filter(([id]) => id !== session.id);
  return Object.fromEntries([
    ...rest.slice(-(kept - 1)),
    [session.id, Math.max(now, lastAt(session))],
  ]);
}

/** `services`, noting each session `openSession` brought to the front whose
 * place's replies stay until seen. */
export function notingOpened(services: PanelServices): PanelServices {
  const { openSession } = services;
  if (!openSession) return services;
  return {
    ...services,
    async openSession(session) {
      const opened = await openSession(session);
      if (opened === true && placeOf(session.source).replyStays === "seen")
        record.write(withOpened(record.read(), session, Date.now()));
      return opened;
    },
  };
}
