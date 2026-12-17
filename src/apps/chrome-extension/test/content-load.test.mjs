// content.js as it is, in a tab that shows a conversation and writes
// nothing: what it tells as it begins, what it answers, and that a copy put
// in over it steps aside (its reads of a page are in content.test.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";

const ID = "6aed31aa-e880-83ee-9327-cd83363c9021";
const told = [];
const listeners = new Set();
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis, {
  location: { href: `https://chatgpt.com/c/${ID}` },
  document: { ...target, visibilityState: "visible", documentElement: {} },
  window: target,
  MutationObserver: class {
    observe() {}
    disconnect() {}
  },
  chrome: {
    runtime: {
      sendMessage: async (message) => void told.push(message),
      onMessage: {
        addListener: (listener) => listeners.add(listener),
        removeListener: (listener) => listeners.delete(listener),
      },
    },
  },
  PostPanePage: {
    WATCHED: [],
    conversationId: (href) => href.split("/c/")[1] ?? null,
    streaming: () => false,
    answered: () => true,
    behind: () => false,
    lastReply: () => ({ messageId: "m2", markdown: "好" }),
    lastPromptId: () => "p1",
  },
});
await import("../content.js");

const ask = (command) =>
  new Promise((reply) => {
    for (const listener of listeners) listener(command, {}, reply);
  });

test("a tab that writes nothing tells its page, and no turn", () => {
  assert.deepEqual(told, [
    { type: "page", conversation: ID, hidden: false, streaming: false },
  ]);
});

test("asked whether it is there, it names its conversation", async () => {
  assert.deepEqual(await ask({ op: "alive" }), {
    conversation: ID,
    hidden: false,
  });
});

test("words for another conversation are refused, send not pressed", async () => {
  assert.deepEqual(await ask({ op: "submit", text: "x", conversation: "y" }), {
    ok: false,
    reason: "other-conversation",
    pressed: false,
  });
});

test("told to step aside, it hands over what it told last and listens no more", () => {
  const { reported, expecting, done } = globalThis.PostPaneContentStop();
  assert.deepEqual([reported, expecting, done], ["m2", false, "p1"]);
  assert.equal(listeners.size, 0);
});
