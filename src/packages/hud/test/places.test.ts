import assert from "node:assert/strict";
import test from "node:test";
import type { Snapshot } from "@agent-hud/protocol";
import { REPLY_STAY } from "../src/alerts/reply-stays.ts";
import { launchFor, placeOf, WORKPLACES } from "../src/places.ts";
import { relaysOf } from "../src/workspace.ts";
import { trayKinds } from "../src/panel/relay-tray.ts";

// One table says what each place can do (#640): the sidebar reads a
// difference between places from it, never from a place's name.

test("the five workplaces are Claude, Codex, ChatGPT, Antigravity and DeepSeek; Hermes is a Feishu desk", () => {
  assert.deepEqual(
    [...WORKPLACES].sort(),
    ["antigravity", "claude", "codex", "chatgpt", "deepseek"].sort(),
  );
  assert.equal(placeOf("hermes").kind, "feishu");
  assert.equal(placeOf("cursor").kind, "other");
  assert.equal(placeOf("chatgpt"), placeOf("openai"));
  assert.equal(placeOf("claude-code"), placeOf("claude"));
});

test("a place reads quota windows, a balance, or nothing it can read", () => {
  assert.equal(placeOf("claude").reading, "quota");
  assert.equal(placeOf("codex").reading, "quota");
  assert.equal(placeOf("antigravity").reading, "quota");
  assert.equal(placeOf("deepseek").reading, "balance");
  assert.equal(placeOf("chatgpt").reading, "none");
});

test("Claude and Codex hand work over, ChatGPT reviews it, the rest take no part", () => {
  assert.equal(placeOf("claude").relay, "doer");
  assert.equal(placeOf("codex").relay, "doer");
  assert.equal(placeOf("chatgpt").relay, "reviewer");
  assert.equal(placeOf("antigravity").relay, null);
  assert.equal(placeOf("deepseek").relay, null);
  assert.equal(placeOf("hermes").relay, null);
  assert.equal(placeOf("cursor").relay, null);
});

test("every workplace's reply folds on its setting, Antigravity's on the clock like Claude's", () => {
  assert.equal(REPLY_STAY.antigravity, "clock");
  assert.equal(REPLY_STAY.claude, "clock");
  assert.equal(REPLY_STAY.chatgpt, "seen");
  assert.equal(REPLY_STAY.hermes, "seen");
});

test("a place with no part in relays has none, whoever the doer", () => {
  const handoffs = [
    { id: "a", status: "open", doer: "codex" },
    { id: "b", status: "open" },
  ] as unknown as Snapshot["handoffs"];
  assert.deepEqual(relaysOf(handoffs, "antigravity"), []);
  assert.deepEqual(relaysOf(handoffs, "deepseek"), []);
  assert.deepEqual(
    relaysOf(handoffs, "codex").map((h) => h.id),
    ["a"],
  );
  assert.equal(relaysOf(handoffs, "chatgpt").length, 2);
});

test("only a doer's local session gets the relay tray", () => {
  const kinds = (source: string, client?: string) =>
    trayKinds({ source, client } as never);
  assert.ok(kinds("claude").includes("review"));
  assert.ok(kinds("codex").includes("review"));
  assert.deepEqual(kinds("claude", "claude-cloud"), ["rm"]);
  assert.deepEqual(kinds("antigravity"), ["rm"]);
  assert.deepEqual(kinds("deepseek"), ["rm"]);
});

test("a Codex thread's swipe waiting shows on its row, as a Claude session's does", () => {
  const snapshot = {
    relayLaunches: [
      { session: "t1", kind: "review", at: 1, state: "queued" },
      { session: "s1", kind: "review", at: 1, state: "queued" },
    ],
  } as unknown as Snapshot;
  assert.equal(
    launchFor(snapshot, { source: "codex", id: "t1" })?.session,
    "t1",
  );
  assert.equal(
    launchFor(snapshot, { source: "claude", id: "s1" })?.session,
    "s1",
  );
  assert.equal(
    launchFor(snapshot, { source: "antigravity", id: "s1" }),
    undefined,
  );
});
