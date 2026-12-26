// When each chat was last opened from the sidebar (owner, 2026-12-26, #803).
// A ChatGPT reply stays until it was seen, and ChatGPT does not tell what was
// (docs/session-data.md). What PostPane knows is what was opened from here:
// a reply there by then, or told of right after, has been seen, and its 「已回」
// row goes. A reply only read in ChatGPT stays listed for the day.
import type { Session } from "@agent-hud/protocol";
import { lastAt, type DeskChat } from "./chatgpt-desk.ts";
import type { PanelServices } from "./PanelContext";
import { placeOf } from "./places.ts";
import { storedRecord } from "./stored-record.ts";

/** Each chat opened, by its session id, with when it last was. */
export type OpenedChats = Readonly<Record<string, number>>;

const kept = 100;
/** How long after its chat was opened a reply is still taken for one read
 * there, ms: a tab not shown tells of an answer's end only once it is, and
 * the app can move the time of the same reply by seconds. */
const readThere = 10_000;
const record = storedRecord(
  "postpane.openedChats",
  (at): at is number => typeof at === "number",
);
export const useOpenedChats: () => OpenedChats = record.use;

type Replied = Extract<DeskChat, { state: "replied" | "unheard" }>;

/** The chats answered since they were last opened. By time, not by the reply
 * seen: ChatGPT can tell of the same one again a few seconds later. */
export const unseenReplies = (
  day: readonly DeskChat[],
  opened: OpenedChats,
): Replied[] =>
  day.filter(
    (chat): chat is Replied =>
      chat.state === "replied" && chat.at > (opened[chat.id] ?? 0) + readThere,
  );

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
