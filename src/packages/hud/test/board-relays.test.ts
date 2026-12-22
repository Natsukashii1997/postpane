// The whole board's 「等你」 line counts the relays that are the person's,
// as the peek and the card do (#654, owner 2026-12-22).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Snapshot } from "@agent-hud/protocol";
import { liveSessions } from "../src/panel/agent-board.ts";
import {
  boardPlaces,
  boardWaiting,
  boardWaitingTotal,
} from "../src/panel/place-sessions.ts";
import { peekWork } from "../src/workspace.ts";
import { scene } from "./scenes/scenes.ts";
import { approval, NOW, relay, session, WORKPLACES } from "./scenes/build.ts";

const line = (
  snapshot: Snapshot,
  blocks: readonly string[] = ["claude", "codex"],
  sources?: readonly string[],
) =>
  boardWaiting(
    boardPlaces(
      snapshot,
      blocks,
      liveSessions(snapshot.sessions, snapshot.approvals),
    ),
    NOW,
    snapshot,
    sources,
  );
const counts = (places: ReturnType<typeof line>) =>
  Object.fromEntries(places.map(({ source, count }) => [source, count]));

/** A relay answered, its auto round trip off, its doer idle (#654). */
const answered = (extra: Partial<Snapshot> = {}): Snapshot => ({
  ...scene("two-relays").snapshot,
  sessions: [
    session({ place: "claude", id: "c-1", title: "导入", state: "idle" }),
  ],
  approvals: [],
  handoffs: [
    relay({
      id: "h-1",
      title: "导入",
      doer: "claude",
      session: "c-1",
      chatgpt: "g-1",
      phase: "replied",
      minutesAgo: 10,
      auto: false,
    }),
  ],
  ...extra,
});

test("回信到了、自动往返已停、发起会话空闲：看板顶部也算等你，总数只算一件（#654）", () => {
  const places = line(answered());
  assert.deepEqual(counts(places), { claude: 1, chatgpt: 1 });
  assert.equal(boardWaitingTotal(places), 1);
});

test("九单接力：看板各家的等你和小收据一样，同一单不重复进总数（#654）", () => {
  const { snapshot } = scene("chatgpt-nine-relays");
  const places = line(snapshot);
  for (const place of WORKPLACES)
    assert.equal(
      counts(places)[place] ?? 0,
      peekWork(snapshot, place)?.waiting ?? 0,
      place,
    );
  assert.deepEqual(counts(places), { claude: 4, codex: 1, chatgpt: 5 });
  assert.equal(boardWaitingTotal(places), 5);
});

test("在动的接力不算等你；发起会话正等审批的照样算（#654）", () => {
  const moving = answered({
    handoffs: [
      relay({
        id: "h-1",
        title: "导入",
        doer: "claude",
        session: "c-1",
        chatgpt: "g-1",
        phase: "working",
        minutesAgo: 2,
      }),
    ],
  });
  assert.deepEqual(line(moving), []);
  const asked = {
    ...moving,
    approvals: [approval("claude", "c-1", "permission", 1, "删除目录")],
  };
  assert.deepEqual(counts(line(asked)), { claude: 1 });
  // Its relay the person's as well: two things wait, the request and the
  // relay, once each in the total.
  const both = answered({ approvals: asked.approvals });
  assert.deepEqual(counts(line(both)), { claude: 2, chatgpt: 1 });
  assert.equal(boardWaitingTotal(line(both)), 2);
});

test("发起会话在等你、没有审批卡：接力在动时照样算，接力也要你管时合成一件（#654 审查 P2-01、P2-04）", () => {
  const waiting = [
    session({ place: "claude", id: "c-1", title: "导入", state: "waiting" }),
  ];
  const moving = answered({
    sessions: waiting,
    handoffs: answered().handoffs?.map((handoff) => ({
      ...handoff,
      auto: true,
      phase: "working",
    })),
  });
  assert.deepEqual(counts(line(moving)), { claude: 1 });
  assert.equal(boardWaitingTotal(line(moving)), 1);
  // The relay's own row says to look there: one thing, not two.
  const both = answered({ sessions: waiting });
  assert.deepEqual(counts(line(both)), { claude: 1, chatgpt: 1 });
  assert.equal(boardWaitingTotal(line(both)), 1);
});

test("设置里关掉的那家不因为接力冒出来，这单仍算在另一家（#654 审查 P2-03）", () => {
  const base = answered();
  const off = (id: string) =>
    answered({
      providers: base.providers.map((provider) =>
        provider.id === id ? { ...provider, enabled: false } : provider,
      ),
    });
  assert.deepEqual(counts(line(off("chatgpt"))), { claude: 1 });
  assert.equal(boardWaitingTotal(line(off("chatgpt"))), 1);
  assert.deepEqual(counts(line(off("claude"), ["codex"])), { chatgpt: 1 });
});

test("布局只选了几家时，没选的那家的接力不算（#654）", () => {
  const places = line(answered(), ["claude", "codex"], ["codex"]);
  assert.deepEqual(places, []);
});

test("看板用的就是带接力的算法，总数去重（#654）", async () => {
  const { readFile } = await import("node:fs/promises");
  const blocks = await readFile(
    new URL("../src/panel/board-blocks.tsx", import.meta.url),
    "utf8",
  );
  assert.match(blocks, /boardWaiting\(places, now, snapshot, scope\.sources\)/);
  assert.match(blocks, /count=\{boardWaitingTotal\(places\)\}/);
});
