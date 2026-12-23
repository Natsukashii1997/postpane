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
    window.form = form;
    const prompts = inner
      .filter((node) => node.nodeType === 1)
      .flatMap((node) => [
        ...node.querySelectorAll('[data-chatgpt-search-unit-key$=":user"]'),
      ]);
    prompts.at(-1).dataset.chatgptSearchMessageIds = "p2";
    window.draw = () => {
      main.append(...inner);
      document.body.append(form);
    };
    /** The site's move to the project's address: a new page shown, with the
     * turns in it `ms` later, the one before kept hidden. */
    window.move = (ms) => {
      const next = main.cloneNode(true);
      const late = [...next.childNodes];
      next.replaceChildren();
      const copy = form.cloneNode(true);
      main.hidden = true;
      main.append(copy);
      main.after(next);
      history.replaceState({}, "", "/g/g-p-ok" + location.pathname);
      setTimeout(() => next.append(...late), ms);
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

// The last is past what the move itself is waited for.
for (const ms of [0, 100, 600, 2500])
  test(`moved to the project's address, its turns drawn ${ms} ms after, the words go once, in the page shown`, async () => {
    const page = await blank();
    await page.evaluate(() => {
      const box = window.form.querySelector(".ProseMirror");
      box.addEventListener(
        "beforeinput",
        () => (window.at ??= location.pathname),
      );
      box.addEventListener("paste", () => (window.at ??= location.pathname));
    });
    const { result, pressed } = await sent(
      page,
      `window.draw(); setTimeout(() => window.move(${ms}), 160);`,
    );
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(pressed, 1);
    assert.equal(
      await page.evaluate(() => window.at),
      "/g/g-p-ok/c/" + OPENED,
      "nothing is put in before the move",
    );
    await page.close();
  });

test("the composer drawn a second before the turns, the words wait", async () => {
  const page = await blank();
  const { result, pressed } = await sent(page, () => {
    document.body.append(window.form);
    setTimeout(window.draw, 1000);
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(pressed, 1);
  assert.equal(
    await page.evaluate(() => PostPaneWay.sentAfter),
    "p2",
    "the newest prompt drawn is the one before the words",
  );
  await page.close();
});

test("turns shown and not drawn again after the move, the words are said not to have gone", async () => {
  const page = await blank();
  const { result, pressed } = await sent(
    page,
    "window.draw(); setTimeout(() => window.move(60000), 160);",
    6000,
  );
  assert.deepEqual(result, {
    ok: false,
    reason: "page-unavailable",
    pressed: false,
  });
  assert.equal(pressed, 0);
  await page.close();
});

for (const [how, go] of [
  ["sent by hand", `way.action++; way.touchedAt = Date.now();`],
  [
    "found among the turns drawn",
    `document.querySelector("main").insertAdjacentHTML("beforeend",
       '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="p782"><div data-user-message-bubble>【驿窗送审 h782~next】\\n第二轮</div></div>');`,
  ],
])
  test(`the same words ${how}, then the page moved to an empty one, are not said to have stayed`, async () => {
    const page = await blank();
    const { result, pressed } = await sent(
      page,
      `{ const way = PostPaneWay; window.draw(); ${go}
         setTimeout(() => window.move(60000), 160); }`,
      6000,
    );
    assert.deepEqual(result, { ok: false, reason: "busy" });
    assert.equal(pressed, 0);
    await page.close();
  });

test("the answer drawn after its prompt, the words wait", async () => {
  const page = await blank();
  // At an address that stays, no move is waited for.
  await page.evaluate(() =>
    history.replaceState({}, "", "/g/g-p-ok" + location.pathname),
  );
  const { result, pressed } = await sent(page, () => {
    window.draw();
    const answer = [
      ...document.querySelectorAll(
        '[data-chatgpt-search-unit-key$=":assistant"]',
      ),
    ].at(-1);
    const turn = answer.parentNode;
    answer.remove();
    setTimeout(() => turn.append(answer), 300);
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(pressed, 1);
  await page.close();
});

for (const [how, go] of [
  [
    "to another conversation and back",
    `const at = location.pathname;
     history.pushState({}, "", "/c/6aed31aa-e880-83ee-9327-000000000782");
     history.pushState({}, "", at);`,
  ],
  [
    "out of the page and back",
    `window.dispatchEvent(new PageTransitionEvent("pagehide"));
     window.dispatchEvent(new PageTransitionEvent("pageshow"));`,
  ],
])
  test(`gone ${how} before the turns are drawn, the words do not go`, async () => {
    const page = await blank();
    const { result, pressed } = await sent(page, `${go} window.draw();`);
    assert.deepEqual(result, { ok: false, reason: "busy" });
    assert.equal(pressed, 0);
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
  assert.deepEqual(result, {
    ok: false,
    reason: "other-conversation",
    pressed: false,
  });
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
  const first = sent(page, () => setTimeout(window.draw, 1000));
  await page.waitForTimeout(100);
  const second = await command(page, {
    op: "submit",
    text: TEXT,
    until: Date.now() + 5000,
    conversation: OPENED,
    trace: "t783",
  });
  assert.equal(second.reason, "busy");
  assert.equal(
    await page.evaluate(() => document.querySelector("main").childElementCount),
    0,
    "at once, not after the turns",
  );
  const { result, pressed } = await first;
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(pressed, 1);
  await page.close();
});
