// Helpers shared by the receipt tests (#754), split over several files so
// the extension suite can run them side by side.
import assert from "node:assert/strict";
import {
  OPENED,
  at,
  command,
  freshRead,
  reread,
  scripts,
  turns,
  turnsWhen,
} from "./content-fixture.mjs";

// Pause the existing 400ms sampler and 600ms stability callbacks separately,
// so each mutation can be placed after sampling and before certification.
async function stopping754(handover = false) {
  const page = await at("/c/" + OPENED);
  await page.evaluate(() => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-content-search-turn-key="q"><div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q754"><div data-user-message-bubble>pending</div></div>' +
          '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a754"><p data-d-component="text">text</p></div></div>',
      );
  });
  const start = await turnsWhen(
    page,
    (ms) => ms.some((m) => m.phase === "start" && m.promptId === "q754"),
    3000,
  );
  assert.ok(start.some((m) => m.promptId === "q754"));
  if (handover) await page.addScriptTag({ path: scripts[1] });
  await page.evaluate(() => {
    const later = window.setTimeout;
    const queues = { 400: [], 600: [] };
    window.setTimeout = (run, ms, ...args) => {
      if (!queues[ms]) return later(run, ms, ...args);
      queues[ms].push(() => run(...args));
      return -1;
    };
    window.take754 = (ms) => queues[ms].splice(0);
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  });
  const pending = await page.evaluate(() => {
    for (const run of window.take754(400)) run();
    window.first754 = window.take754(600);
    return window.first754.length;
  });
  assert.ok(pending >= 2);
  return page;
}

const tagged754 = "【驿窗送审 h754~once】\nreview";
const verify754 = (page) =>
  command(page, {
    op: "submit",
    verify: tagged754,
    conversation: OPENED,
    until: 0,
  });
const incoming754 = (ms) => ms.some((m) => m.phase === "complete");
// #754 document rule (PP754-P1-37/38/39, docs/chatgpt-channel.md): a
// document that moved on from one conversation to another, or lost its
// connection and saw no writing begin online since, tells only cut receipts
// and vouches for nothing in place; PostPane loads it again. The fixture
// keeps that rule apart from content.js (`anomaly754`). `recovered754`
// reads the fresh document, drawn with the words this one shows: only where
// those are ChatGPT's final answer.
const recovered754 = (page, promptId = "q2", id = "a2") =>
  freshRead(page, { verify: tagged754, promptId, id });
const anomaly754 = (page) => page.evaluate(() => window.anomaly754);
/** What `expected`, read in place, comes to under that rule: receipts cut,
 * no check passes, no words given. */
const inPlace754 = (expected) =>
  expected.map((x) =>
    Array.isArray(x)
      ? x.map((t) => (Array.isArray(t) ? [...t.slice(0, -1), true] : t))
      : x === true
        ? false
        : typeof x === "string"
          ? undefined
          : x,
  );
/** `actual` as `expected` says, unless that rule holds now: then as
 * `inPlace754`, and the words `expected` gave (for `[promptId, id]` of
 * `recover`) are read from a fresh document. */
async function expect754(page, actual, expected, recover = ["q2", "a2"]) {
  if (!(await anomaly754(page))) return assert.deepEqual(actual, expected);
  assert.deepEqual(actual, inPlace754(expected));
  const words = expected.find((x) => typeof x === "string");
  if (!recover) return;
  if (!words) {
    // Receipts told whole in place are read again from a fresh document.
    const whole = expected
      .flat()
      .filter((t) => Array.isArray(t) && t.length === 3 && t[2] === undefined);
    for (const [promptId, id] of whole) {
      const fresh = await recovered754(page, promptId, id);
      assert.equal(fresh[1], true);
      assert.ok(fresh[2]);
    }
    return;
  }
  const fresh = await recovered754(page, ...recover);
  assert.deepEqual(fresh.slice(0, 2), [true, true]);
  if (words !== recover[1]) assert.equal(fresh[2], words);
}
const received754 = (ms) =>
  ms
    .filter((m) => m.phase === "complete")
    .map((m) => [m.promptId, m.messageId, m.cut]);

// Both scenarios start with a real, already named pair in the reader.
async function redraw754(midAnswer) {
  const page = await at(
    "/c/" + OPENED,
    (writing) => {
      window.question754 = document.querySelector(
        '[data-chatgpt-search-unit-key$=":2:user"]',
      );
      const answer = document.querySelector(
        '[data-chatgpt-search-unit-key$=":3:assistant"]',
      );
      window.question754.dataset.chatgptSearchMessageIds = "q1";
      answer.id = "old754";
      answer.dataset.chatgptSearchMessageIds = "a1";
      answer.innerHTML = '<p data-d-component="text">old</p>';
      window.toggle754 = (on) => {
        const slot = document.getElementById("slot");
        slot.type = on ? "button" : "submit";
        slot.setAttribute("aria-label", on ? "停止" : "发送");
      };
      if (writing) window.toggle754(true);
    },
    midAnswer,
  );
  const now = Date.now();
  await page.clock.install({ time: new Date(now) });
  await page.clock.pauseAt(new Date(now + 2000));
  return page;
}

export {
  stopping754,
  tagged754,
  verify754,
  incoming754,
  recovered754,
  anomaly754,
  inPlace754,
  expect754,
  received754,
  redraw754,
};
