import { test } from "node:test";
import assert from "node:assert/strict";
import type { Session } from "@agent-hud/protocol";
import { factsOf } from "../src/bots/session-facts.ts";
import { chatgptDesk } from "../src/chatgpt-desk.ts";
import { liveSessions } from "../src/panel/agent-board.ts";
import { liveSessionLine } from "../src/panel/live-line.ts";
import {
  boardWaiting,
  cardWaiting,
  placeRows,
  splitWork,
} from "../src/panel/place-sessions.ts";
import { isBusy, isStale } from "../src/stale.ts";
import { peekWork, workspaceOf } from "../src/workspace.ts";
import { scene } from "./scenes/scenes.ts";

const now = Date.parse("2026-11-14T06:00:00Z");
const heard = new Date(now - 40 * 60_000).toISOString();

const session = (over: Partial<Session>) =>
  ({
    id: "chatgpt:q",
    source: "chatgpt",
    title: "整理访谈要点",
    state: "unverified",
    updatedAt: heard,
    lastMessageAt: heard,
    liveFacts: { lastEventAt: heard, requests: [] },
    ...over,
  }) as unknown as Session;

test("a session at work when last heard of, long ago, is 「待核对」 (#796)", () => {
  assert.equal(isStale(session({})), true);
  assert.equal(isBusy(session({})), false);
  // One never heard of says nothing: not listed, as before.
  const silent = session({ liveFacts: undefined });
  assert.equal(isStale(silent), false);
  assert.deepEqual(liveSessions([silent], []), []);
});

const ids = (rows: readonly { session: { id: string } }[]) =>
  rows.map((row) => row.session.id);

test("it stands last among those at work, asking nothing of the person", () => {
  const others = ["r1", "r2", "r3", "r4"].map((id) =>
    session({ id, state: "running", liveFacts: undefined }),
  );
  const live = liveSessions([session({}), ...others], []);
  assert.deepEqual(
    live.map((entry) => [entry.session.id, entry.status, entry.stale]),
    [
      ...others.map((other) => [other.id, "running", false]),
      ["chatgpt:q", "running", true],
    ],
  );
  assert.equal(cardWaiting(live, now), 0);
  const split = splitWork(live, now);
  assert.deepEqual(ids(split.waiting), []);
  assert.equal(ids(split.running).at(-1), "chatgpt:q");
  // Four at work fold into a line that counts them; it stands below.
  const folded = placeRows(live, false);
  assert.equal(folded.folded, 4);
  assert.deepEqual(ids(folded.running), ["chatgpt:q"]);
  assert.equal(placeRows(live, true).running.length, 5);
  assert.equal(factsOf(session({}), []).phase, "idle");
});

test("ChatGPT's own scene: two at work, the two in doubt not counted", () => {
  const { snapshot } = scene("chatgpt-app");
  const place = workspaceOf(snapshot, "chatgpt");
  assert.deepEqual(ids(place.running), [
    "chatgpt:g-work",
    "chatgpt:g-elsewhere",
    "chatgpt:g-chat",
    "chatgpt:g-quiet",
  ]);
  assert.deepEqual(peekWork(snapshot, "chatgpt"), {
    waiting: 0,
    running: 2,
    relays: 0,
  });
  const rows = liveSessions(snapshot.sessions, snapshot.approvals);
  assert.deepEqual(
    boardWaiting([{ key: "chatgpt", source: "chatgpt", rows }], now, snapshot),
    [],
  );
});

test("ChatGPT's own scene: only those known to be answered are 「已回」", () => {
  const { snapshot } = scene("chatgpt-app");
  const desk = chatgptDesk(snapshot, now, true);
  assert.deepEqual(
    desk.day.map((chat) => [chat.id, chat.state]),
    [
      ["chatgpt:g-work", "answering"],
      ["chatgpt:g-elsewhere", "answering"],
      ["chatgpt:g-chat", "unheard"],
      ["chatgpt:g-done", "replied"],
      ["chatgpt:g-quiet", "unheard"],
      ["chatgpt:g-early", "replied"],
    ],
  );
});

test("a session in doubt says what is not known of it", () => {
  const line = (over: Partial<Session>) =>
    liveSessionLine(liveSessions([session(over)], [])[0], "zh");
  // How long it was quiet is no part of it: an ordinary chat of the ChatGPT
  // app stands in doubt from its first words on.
  assert.equal(line({}), "待核对：不知道答完没有");
  const request = { id: "r", kind: "question", stale: true };
  const liveFacts = { lastEventAt: heard, requests: [request] };
  assert.equal(
    line({ state: "waiting", liveFacts } as unknown as Partial<Session>),
    "待核对：很久没有新动静",
  );
});
