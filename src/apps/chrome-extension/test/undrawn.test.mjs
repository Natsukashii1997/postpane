// #782: a tab just loaded shows an empty `main` for a while before its turns
// and composer are drawn (real site, 2026-12-23: some 600 ms). Words for its
// conversation wait for them; what comes with them may still stop the words.
import assert from "node:assert/strict";
import { test } from "node:test";
import { OPENED, at, command } from "./content-fixture.mjs";

const TEXT = "【驿窗送审 h782~next】\n第二轮";

/** A page with nothing drawn yet: `draw()` draws all of it. */
const blank = () =>
  at("/c/" + OPENED, () => {
    const main = document.querySelector("main");
    const form = document.querySelector("form");
    const inner = [...main.childNodes];
    main.replaceChildren();
    form.remove();
    window.pressed = 0;
    form.addEventListener("click", (event) => {
      if (event.target.closest("button")) window.pressed++;
    });
    window.draw = () => {
      main.append(...inner);
      document.body.append(form);
    };
  });
/** Asks for the words, does `then` in the page 300 ms on, and gives the
 * answer with how often a button of the composer was pressed. */
async function sent(page, then, ms = 15000) {
  const asked = command(page, {
    op: "submit",
    text: TEXT,
    until: Date.now() + ms,
    conversation: OPENED,
    retrySince: Date.now(),
    trace: "t782",
  });
  await page.waitForTimeout(300);
  await page.evaluate(then);
  const result = await asked;
  return { result, pressed: await page.evaluate(() => window.pressed) };
}

test("the words wait for the turns, and go once", async () => {
  const page = await blank();
  const { result, pressed } = await sent(page, () => window.draw());
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(pressed, 1);
  await page.close();
});

test("the same request among the turns drawn is not sent again", async () => {
  const page = await blank();
  const { result, pressed } = await sent(page, () => {
    window.draw();
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="p782"><div data-user-message-bubble>【驿窗送审 h782~next】\n第二轮</div></div>',
      );
  });
  assert.equal(result.ok, false);
  assert.notEqual(result.pressed, false, "not vouched for as unsent");
  assert.equal(pressed, 0);
  await page.close();
});

test("a draft drawn with the turns stays, and the words do not go", async () => {
  const page = await blank();
  const { result, pressed } = await sent(page, () => {
    window.draw();
    document.querySelector(".ProseMirror").textContent = "常浩的草稿";
  });
  assert.deepEqual(result, { ok: false, reason: "draft", pressed: false });
  assert.equal(pressed, 0);
  assert.equal(
    await page.evaluate(
      () => document.querySelector(".ProseMirror").textContent,
    ),
    "常浩的草稿",
  );
  await page.close();
});

test("moved to another conversation meanwhile, the words do not go", async () => {
  const page = await blank();
  const { result, pressed } = await sent(page, () => {
    history.pushState({}, "", "/c/6aed31aa-e880-83ee-9327-000000000782");
    window.draw();
  });
  assert.equal(result.ok, false);
  assert.equal(pressed, 0);
  await page.close();
});

test("never drawn, the words are said not to have gone before time is up", async () => {
  const page = await blank();
  const began = Date.now();
  const { result, pressed } = await sent(page, () => {}, 4000);
  assert.deepEqual(result.pressed, false, JSON.stringify(result));
  assert.ok(Date.now() - began < 4000, "in time for the worker to hear");
  assert.equal(pressed, 0);
  await page.close();
});

test("another sending asked for meanwhile is turned away", async () => {
  const page = await blank();
  const first = sent(page, () => window.draw());
  await page.waitForTimeout(100);
  const second = await command(page, {
    op: "submit",
    text: TEXT,
    until: Date.now() + 5000,
    conversation: OPENED,
    trace: "t783",
  });
  assert.equal(second.reason, "busy");
  const { result, pressed } = await first;
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(pressed, 1);
  await page.close();
});
