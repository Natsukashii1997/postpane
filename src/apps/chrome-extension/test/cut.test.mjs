// #669: the machine slept, or the network went, while ChatGPT wrote
// (2026-12-11, handoff h1a26495611404). The page lost its answer midway: the
// stop button went, 1205 of 3534 characters drawn, and the half was told as
// done. Words sent the same second were drawn, then came back to the box.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const here = new URL(".", import.meta.url);
const fixture = readFileSync(
  new URL("fixtures/conversation.html", here),
  "utf8",
);
const scripts = ["../page.js", "../content.js"].map((file) =>
  fileURLToPath(new URL(file, here)),
);

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

/** The fixture with the content script, and what the page does in it:
 * `write(text)` ChatGPT writes on in answer m3, `halt()` its stop button
 * goes, `asleep(ms)` the clock jumps as it does over a sleep. */
async function open() {
  const page = await browser.newPage();
  await page.setContent(fixture);
  await page.evaluate(() => {
    window.told = [];
    window.chrome = {
      runtime: {
        sendMessage: (message) => (
          window.told.push(message),
          Promise.resolve()
        ),
        onMessage: { addListener: (listener) => (window.listener = listener) },
      },
    };
    const now = Date.now;
    let slept = 0;
    Date.now = () => now() + slept;
    window.asleep = (ms) => (slept += ms);
    const button = document.getElementById("slot");
    window.write = (text) => {
      button.type = "button";
      button.setAttribute("aria-label", "停止");
      if (!document.getElementById("m3"))
        document
          .querySelector("main")
          .insertAdjacentHTML(
            "beforeend",
            '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="p3"><div data-user-message-bubble>下一轮</div></div>' +
              '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="m3"><p id="m3" data-d-component="text"></p></div>',
          );
      document.getElementById("m3").textContent = text;
    };
    window.halt = () => {
      button.type = "submit";
      button.setAttribute("aria-label", "发送");
    };
  });
  for (const path of scripts) await page.addScriptTag({ path });
  return page;
}
const pause = (page, ms = 1500) => page.waitForTimeout(ms);
const told = (page, phase = "complete") =>
  page.evaluate(
    (phase) =>
      window.told.filter((m) => m.type === "turn" && m.phase === phase),
    phase,
  );
const ask = (page, command) =>
  page.evaluate(
    (command) =>
      new Promise((resolve) => window.listener(command, {}, resolve)),
    command,
  );

const HALF = "## 审查结论（初步）发现一条 P2";
const WHOLE = `${HALF}，其余通过。审查出口：通过。结论：通过`;

test("an answer the machine slept through is told cut off, and not again until the page is loaded anew", async () => {
  const page = await open();
  await page.evaluate((half) => window.write(half), HALF);
  await pause(page, 600);
  // 18:32:55 to 18:59:21, and the stop button is gone as it wakes.
  await page.evaluate(() => {
    window.asleep(26 * 60 * 1000);
    window.halt();
  });
  await pause(page);
  assert.deepEqual(
    (await told(page)).map((m) => [m.messageId, m.reply, m.cut]),
    [["m3", HALF, true]],
  );
  // Asked to read again, it says the page is not to be gone by.
  const said = await ask(page, { op: "reread" });
  assert.deepEqual([said.told, said.stale], [false, true]);
  assert.equal((await told(page)).length, 1);
  // Put in again, the script still knows.
  await page.addScriptTag({ path: scripts[1] });
  assert.equal((await ask(page, { op: "reread" })).stale, true);
  await page.close();
});

// #754 document rule: a document that lost its network vouches for nothing
// it shows from then on, the answer it picks up by itself included. Told cut
// off, that answer is read whole from the page loaded again.
test("an answer written while the network went is told cut off; the next one too, till the page is loaded again", async () => {
  const page = await open();
  await page.evaluate((half) => window.write(half), HALF);
  await pause(page, 600);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.halt();
  });
  await pause(page);
  assert.equal((await told(page))[0].cut, true);
  // The page picks the answer up by itself: written to its end, it is told.
  await page.evaluate((whole) => window.write(whole), WHOLE);
  await pause(page, 600);
  await page.evaluate(() => window.halt());
  await pause(page);
  assert.deepEqual(
    (await told(page)).map((m) => [m.messageId, m.reply, m.cut]),
    [
      ["m3", HALF, true],
      ["m3", WHOLE, true],
    ],
  );
  const said = await ask(page, { op: "reread" });
  assert.deepEqual([said.told, said.stale], [false, true]);
  await page.close();
});

test("a network gone while nothing is written leaves the next answer to a page loaded again", async () => {
  const page = await open();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.asleep(26 * 60 * 1000);
  });
  await pause(page, 600);
  await page.evaluate((whole) => window.write(whole), WHOLE);
  await pause(page, 600);
  await page.evaluate(() => window.halt());
  await pause(page);
  assert.deepEqual(
    (await told(page)).map((m) => [m.reply, m.cut]),
    [[WHOLE, true]],
  );
  const said = await ask(page, { op: "reread" });
  assert.deepEqual([said.told, said.stale], [false, true]);
  await page.close();
});

// #754 round 6: an outage with nothing on its way does not lift the
// protection of words sent after it.
test("words sent after an idle outage are still on their way", async () => {
  const page = await open();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
    window.reach = 0;
    window.fetch = async () => {
      window.reach++;
      throw new TypeError("Failed to fetch");
    };
  });
  const reload = () =>
    ask(page, { op: "reload", conversation: null, own: WORDS });
  const asks = () => page.evaluate(() => window.reach);
  const sending = ask(page, { op: "submit", text: WORDS });
  await reload();
  assert.equal(await asks(), 0, "as they go in");
  assert.equal((await sending).ok, true);
  await page.evaluate(() => window.halt());
  await reload();
  assert.equal(await asks(), 0, "just gone, no stop button yet");
  await page.evaluate(() => window.asleep(31000));
  await reload();
  assert.equal(await asks(), 1, "half a minute on, it may");
  await page.close();
});

// Nothing said the page was cut off, and the half was told: written on, the
// same answer is told again once; a stop button seen with no more words is
// not news (#356 P1-02).
test("an answer told and then written on is told again, whole", async () => {
  const page = await open();
  await page.evaluate((half) => window.write(half), HALF);
  await pause(page, 600);
  await page.evaluate(() => window.halt());
  await pause(page);
  for (const text of [WHOLE, WHOLE]) {
    await page.evaluate((text) => window.write(text), text);
    await pause(page, 600);
    await page.evaluate(() => window.halt());
    await pause(page);
  }
  assert.deepEqual(
    (await told(page)).map((m) => m.reply),
    [HALF, WHOLE],
  );
  await page.close();
});

const WORDS = "【驿窗送审 h1~format5】\n请只重写末尾四行";

test("words that come back to the box after they went are told, and name the newest prompt", async () => {
  const page = await open();
  const sent = await ask(page, { op: "submit", text: WORDS });
  assert.equal(sent.ok, true, JSON.stringify(sent));
  await page.evaluate((words) => {
    window.halt();
    document.querySelector(".ProseMirror").textContent = words;
    // The prompt before, PostPane's words being gone again.
    [...document.querySelectorAll('[data-chatgpt-search-unit-key$=":user"]')]
      .pop()
      .setAttribute("data-chatgpt-search-message-ids", "p2");
  }, WORDS);
  await pause(page);
  const stale = await page.evaluate(() =>
    window.told.filter((m) => m.type === "stale"),
  );
  assert.equal(stale.length, 1);
  const said = await ask(page, { op: "reread" });
  assert.deepEqual([said.stale, said.promptId], [true, "p2"]);
  await page.close();
});

test("PostPane's own words in the box do not keep a page from being loaded again; Changhao's do, and so does no network", async () => {
  const page = await open();
  const conversation = null;
  await page.evaluate(() => {
    window.reach = [];
    window.fetch = async (url) => {
      window.reach.push(url);
      throw new TypeError("Failed to fetch");
    };
  });
  const asks = () => page.evaluate(() => window.reach.length);
  const box = (text) =>
    page.evaluate(
      (text) => (document.querySelector(".ProseMirror").textContent = text),
      text,
    );
  const reload = (own) => ask(page, { op: "reload", conversation, own });
  await box("还没发的问题");
  assert.deepEqual(await reload(WORDS), { reload: false, why: "draft" });
  await box(`${WORDS}，我又加了一句`);
  assert.deepEqual(
    await reload(WORDS),
    { reload: false, why: "draft" },
    "his words after PostPane's",
  );
  await box(WORDS);
  assert.deepEqual(
    await reload(),
    { reload: false, why: "draft" },
    "not known to be PostPane's",
  );
  assert.equal(await asks(), 0, "held back by the words, not the network");
  // A file of his beside PostPane's words (chatgpt.com 2026-12-11): his.
  await page.evaluate(() =>
    document
      .querySelector("form")
      .insertAdjacentHTML(
        "afterbegin",
        '<div data-composer-attachments data-visible-attachments=""><div><button type="button" aria-label="移除 a.txt"></button></div></div>',
      ),
  );
  assert.deepEqual(
    await reload(WORDS),
    { reload: false, why: "draft" },
    "a file beside them",
  );
  assert.equal(await asks(), 0);
  await page.evaluate(() =>
    document.querySelector("[data-composer-attachments] > *").remove(),
  );
  // Its own: only the network holds it back, and a page that cannot be
  // loaded is not let go of.
  assert.deepEqual(await reload(WORDS), { reload: false, why: "offline" });
  assert.equal(await asks(), 1);
  assert.equal(
    await ask(page, { op: "closable", conversation, own: WORDS }),
    true,
  );
  await page.close();
});

// As chatgpt.com drew it on 2026-12-11 (`real-page.md`, #669): the network
// back, the stop button goes, the text stays at its half, and under the
// turn it says so. Nothing else is needed to know it by.
const NOTICE =
  '<div role="status"><span class="text-chatgpt-recovery">连接已中断，正在等待完整答复</span></div>';
const notice = (page) =>
  page.evaluate(
    (html) =>
      document.querySelector("main").insertAdjacentHTML("beforeend", html),
    NOTICE,
  );
const stales = (page) =>
  page.evaluate(() => window.told.filter((m) => m.type === "stale").length);

test("an answer the page itself says was cut off is told so", async () => {
  const page = await open();
  await page.evaluate((half) => window.write(half), HALF);
  await pause(page, 600);
  await page.evaluate(() => window.halt());
  await notice(page);
  await pause(page);
  assert.deepEqual(
    (await told(page)).map((m) => [m.reply, m.cut]),
    [[HALF, true]],
  );
  assert.equal(await stales(page), 1, "said once");
  assert.equal((await ask(page, { op: "reread" })).stale, true);
  await page.close();
});

// The network gone as send was pressed: the prompt is drawn, with its id,
// within 100 ms, and ChatGPT never has it. The box stays empty.
test("a prompt the page says was cut off as it went is told at once", async () => {
  const page = await open();
  const sent = await ask(page, { op: "submit", text: WORDS });
  assert.equal(sent.ok, true, JSON.stringify(sent));
  assert.equal(await stales(page), 0);
  await page.evaluate(() => window.halt());
  await notice(page);
  await pause(page);
  assert.equal(await stales(page), 1);
  assert.equal((await told(page)).length, 0);
  await page.close();
});

// ChatGPT broke its review off (2026-12-11 22:20, h1a2655f290108): under
// what it had written, 「出了点问题。请重试」, with a button.
test("an answer ChatGPT broke off is told cut off, and failed by a page loaded with it", async () => {
  const wrap = (page) =>
    page.evaluate(() => {
      const turn = document.createElement("div");
      turn.setAttribute("data-content-search-turn-key", "p3");
      const main = document.querySelector("main");
      const units = [
        ...main.querySelectorAll(":scope > [data-chatgpt-search-unit-key]"),
      ];
      turn.append(...units);
      turn.insertAdjacentHTML(
        "beforeend",
        '<aside role="alert"><div>出了点问题。请重试</div><button type="button">重试</button></aside>',
      );
      main.append(turn);
    });
  const page = await open();
  await page.evaluate((half) => window.write(half), HALF);
  await pause(page, 600);
  await page.evaluate(() => window.halt());
  await wrap(page);
  await pause(page);
  assert.deepEqual(
    (await told(page)).map((m) => m.cut),
    [true],
  );
  assert.equal((await ask(page, { op: "reread" })).stale, true);
  await page.close();
  // The page as it loads again: nothing is written, and nothing more comes.
  const again = await browser.newPage();
  await again.setContent(fixture);
  await again.evaluate(() => {
    window.told = [];
    window.chrome = {
      runtime: {
        sendMessage: async (message) => void window.told.push(message),
        onMessage: { addListener: (listener) => (window.listener = listener) },
      },
    };
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="p3"><div data-user-message-bubble>下一轮</div></div><div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="m3"><p>写到一半</p></div>',
      );
  });
  await wrap(again);
  for (const path of scripts) await again.addScriptTag({ path });
  const said = await ask(again, { op: "reread" });
  assert.deepEqual(
    [said.told, said.failed, said.stale],
    [false, true, undefined],
  );
  await pause(again, 800);
  assert.equal((await told(again)).length, 0);
  await again.close();
});

// Review PP670-P1-01: words gone a moment ago, their answer not begun: the
// page loaded again could take the request with it.
test("a page whose words are on their way is not loaded again, until they were long enough", async () => {
  const page = await open();
  await page.evaluate(() => {
    window.reach = 0;
    window.fetch = async () => {
      window.reach++;
      throw new TypeError("Failed to fetch");
    };
  });
  const reload = () =>
    ask(page, { op: "reload", conversation: null, own: WORDS });
  const asks = () => page.evaluate(() => window.reach);
  // Going in: the box has some of them, send not pressed.
  const sending = ask(page, { op: "submit", text: WORDS });
  await reload();
  assert.equal(await asks(), 0, "as they go in");
  assert.equal((await sending).ok, true);
  await page.evaluate(() => window.halt());
  await reload();
  assert.equal(await asks(), 0, "just gone, no stop button yet");
  await page.evaluate(() => window.asleep(31000));
  await reload();
  assert.equal(await asks(), 1, "half a minute on, it may");
  await page.close();
});

// The same: words still in the box as send is taken are not back in it.
test("words still in the box after send, never seen out of it, are not told as back", async () => {
  const page = await open();
  await page.evaluate(() => {
    const box = document.querySelector(".ProseMirror");
    const slot = document.getElementById("slot");
    // Send goes dark with the words still drawn, as a slow page does.
    slot.addEventListener("click", () => {
      box.textContent = window.sent;
      slot.type = "submit";
      slot.setAttribute("aria-label", "发送");
      new MutationObserver(() => {
        if (!slot.disabled) slot.disabled = true;
      }).observe(slot, {
        attributes: true,
        attributeFilter: ["disabled"],
      });
      slot.disabled = true;
    });
  });
  const sent = await ask(page, { op: "submit", text: WORDS });
  assert.equal(sent.ok, true, JSON.stringify(sent));
  await pause(page, 1200);
  assert.equal(await stales(page), 0);
  await page.close();
});

// Review PP670-P1-01, round 2: send pressed and nothing seen to start, the
// words may be on their way all the same; and a script put in again as they
// go must know it.
test("words pressed with nothing seen to begin, or going as the script is put in again, keep the page", async () => {
  const setUp = async () => {
    const page = await open();
    await page.evaluate(() => {
      window.reach = 0;
      window.fetch = async () => {
        window.reach++;
        throw new TypeError("Failed to fetch");
      };
    });
    return page;
  };
  const reload = async (page) => {
    await ask(page, { op: "reload", conversation: null, own: WORDS });
    return page.evaluate(() => window.reach);
  };
  const dead = await setUp();
  // Pressed, and the page shows nothing of it.
  await dead.evaluate(() =>
    document
      .getElementById("slot")
      .addEventListener("click", (e) => e.stopImmediatePropagation(), true),
  );
  const sent = await ask(dead, { op: "submit", text: WORDS });
  assert.deepEqual([sent.ok, sent.pressed], [false, true]);
  assert.equal(await reload(dead), 0, "they may have gone");
  await dead.evaluate(() => window.asleep(31000));
  assert.equal(await reload(dead), 1);
  await dead.close();
  // Never pressed: nothing is on its way.
  const busy = await setUp();
  await busy.evaluate(() => {
    document.querySelector(".ProseMirror").textContent = "我的草稿";
  });
  const kept = await ask(busy, { op: "submit", text: WORDS });
  assert.deepEqual([kept.reason, kept.pressed], ["draft", false]);
  await busy.evaluate(() => {
    document.querySelector(".ProseMirror").textContent = "";
  });
  assert.equal(await reload(busy), 1);
  await busy.close();
  // Put in again as they go in.
  const again = await setUp();
  const going = ask(again, { op: "submit", text: WORDS });
  await again.addScriptTag({ path: scripts[1] });
  assert.equal(await reload(again), 0, "going still");
  assert.equal((await going).ok, true);
  await again.evaluate(() => window.halt());
  assert.equal(await reload(again), 0, "gone a moment ago");
  await again.close();
});

// Review PP670-P2-03: not loaded again under Changhao's hands.
test("a page Changhao is using just now is not loaded again", async () => {
  const page = await open();
  await page.evaluate(() => {
    window.reach = 0;
    window.fetch = async () => {
      window.reach++;
      throw new TypeError("Failed to fetch");
    };
  });
  const reload = async () => {
    await ask(page, { op: "reload", conversation: null });
    return page.evaluate(() => window.reach);
  };
  await page.mouse.move(200, 200);
  await page.mouse.wheel(0, 50);
  await pause(page, 200);
  assert.equal(await reload(), 0);
  await page.evaluate(() => window.asleep(61000));
  assert.equal(await reload(), 1);
  await page.close();
});

// Round 3 of the review: a copy from before this change hands over nothing of
// words on their way nor of hands at the page; and the network gone after a
// press with nothing seen to begin leaves the page not to be gone by.
test("put in over an older copy, the page is kept for a while; a press cut off by the network is known", async () => {
  const page = await browser.newPage();
  await page.setContent(fixture);
  await page.evaluate(() => {
    window.told = [];
    window.reach = 0;
    window.fetch = async () => {
      window.reach++;
      throw new TypeError("Failed to fetch");
    };
    window.chrome = {
      runtime: {
        sendMessage: async (message) => void window.told.push(message),
        onMessage: { addListener: (listener) => (window.listener = listener) },
      },
    };
    const now = Date.now;
    let slept = 0;
    Date.now = () => now() + slept;
    window.asleep = (ms) => (slept += ms);
    globalThis.PostPaneContentStop = () => ({
      reported: "m2",
      expecting: false,
      done: null,
    });
  });
  for (const path of scripts) await page.addScriptTag({ path });
  const reload = async () => {
    await ask(page, { op: "reload", conversation: null });
    return page.evaluate(() => window.reach);
  };
  assert.equal(await reload(), 0, "it may have been sending");
  await page.evaluate(() => window.asleep(61000));
  assert.equal(await reload(), 1);
  // Pressed, nothing seen to begin, and the network goes.
  await page.evaluate(() =>
    document
      .getElementById("slot")
      .addEventListener("click", (e) => e.stopImmediatePropagation(), true),
  );
  const sent = await ask(page, { op: "submit", text: WORDS });
  assert.deepEqual([sent.ok, sent.pressed], [false, true]);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  assert.equal((await ask(page, { op: "reread" })).stale, true);
  await page.close();
});

test("a page cut off and broken off says both; hands at it are known to a copy put in again", async () => {
  const page = await open();
  await page.evaluate((half) => window.write(half), HALF);
  await pause(page, 600);
  await page.evaluate(() => {
    const main = document.querySelector("main");
    const turn = document.createElement("div");
    turn.setAttribute("data-content-search-turn-key", "p3");
    turn.append(
      ...main.querySelectorAll(":scope > [data-chatgpt-search-unit-key]"),
    );
    turn.insertAdjacentHTML(
      "beforeend",
      '<aside role="alert">出了点问题</aside>',
    );
    main.append(turn);
    window.halt();
  });
  await pause(page);
  const said = await ask(page, { op: "reread" });
  assert.deepEqual([said.stale, said.failed, said.told], [true, true, false]);
  await page.evaluate(() => {
    window.reach = 0;
    window.fetch = async () => {
      window.reach++;
      throw new TypeError("Failed to fetch");
    };
  });
  await page.mouse.move(200, 200);
  await page.mouse.wheel(0, 50);
  await pause(page, 200);
  await page.addScriptTag({ path: scripts[1] });
  await ask(page, { op: "reload", conversation: null });
  assert.equal(await page.evaluate(() => window.reach), 0);
  await page.close();
});

test("recovery 754: offline before first writing sample cannot be cleared by that sample", async () => {
  const page = await open();
  await page.evaluate((half) => {
    window.write(half);
    window.dispatchEvent(new Event("offline"));
  }, HALF);
  await page.waitForFunction(() =>
    window.told.some((m) => m.phase === "start" && m.promptId === "p3"),
  );
  await page.evaluate(() => window.halt());
  await page.waitForFunction(() =>
    window.told.some((m) => m.phase === "complete"),
  );
  assert.deepEqual(
    (await told(page)).map((m) => [m.reply, m.cut, m.webDoneAt]),
    [[HALF, true, undefined]],
  );
  assert.equal((await ask(page, { op: "reread" })).stale, true);
  await page.close();
});
