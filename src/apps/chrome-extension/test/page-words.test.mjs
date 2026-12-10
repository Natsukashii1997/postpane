// What page.js says of addresses and words alone, with no page: loaded as
// it is (its reads of a page are in content.test.mjs and page.test.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import "../page.js";

const page = globalThis.PostPanePage;

test("a conversation is named by its address, in a project or not", () => {
  const id = "6aed31aa-e880-83ee-9327-cd83363c9021";
  for (const path of [`/c/${id}`, `/g/g-p-1/c/${id}?x=1`])
    assert.equal(page.conversationId(`https://chatgpt.com${path}`), id);
  for (const path of ["/", "/g/g-p-1/project", "/c/new"])
    assert.equal(page.conversationId(`https://chatgpt.com${path}`), null);
});

test("words are PostPane's only by their first line naming the request", () => {
  const text = "【驿窗送审 h7~send2】\n第 2 轮 请审核";
  assert.equal(page.begins("【驿窗送审 h7~send2】第 2 轮\n请审核", text), true);
  // Another request's, the words without the line, or none shown.
  for (const shown of [
    "【驿窗送审 h7~send3】\n第 2 轮 请审核",
    "第 2 轮 请审核",
    "",
    null,
  ])
    assert.equal(page.begins(shown, text), false, String(shown));
  // Words naming no request are no proof, the very same or not.
  assert.equal(page.begins("第 2 轮 请审核", "第 2 轮 请审核"), false);
});
