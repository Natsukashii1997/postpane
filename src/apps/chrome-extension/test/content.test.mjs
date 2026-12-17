// Runs content.js on the fixture with a stubbed extension runtime.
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

async function open(before = () => {}) {
  const page = await browser.newPage();
  await page.setContent(fixture);
  await page.evaluate(before);
  await page.evaluate(() => {
    window.told = [];
    window.chrome = {
      runtime: {
        sendMessage: (message) => (
          window.told.push(message),
          Promise.resolve()
        ),
        onMessage: {
          addListener(listener) {
            window.listener = listener;
          },
        },
      },
    };
  });
  for (const path of scripts) await page.addScriptTag({ path });
  return page;
}

const turns = (page) =>
  page.evaluate(() => window.told.filter((m) => m.type === "turn"));

/** The turns `page` told once `ready` holds of them, waited for up to `ms`:
 * on a slow machine the page may take longer to get to the end and tell. */
async function turnsWhen(page, ready, ms = 10000) {
  const until = Date.now() + ms;
  let told = await turns(page);
  while (!ready(told) && Date.now() < until) {
    await page.waitForTimeout(100);
    told = await turns(page);
  }
  return told;
}

test("a reply streamed without pause is reported once when it ends", async () => {
  const page = await open();
  await page.evaluate(async () => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    const main = document.querySelector("main");
    const turn = document.createElement("div");
    turn.innerHTML =
      '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="m3"><p data-d-component="text"></p></div>';
    main.append(turn);
    const text = turn.querySelector("p");
    // A chunk every 50 ms for 2 s: a debounce would never fire.
    for (let i = 0; i < 40; i++) {
      text.textContent += "字";
      await new Promise((r) => setTimeout(r, 50));
    }
    text.textContent += "。结论：通过";
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  });
  await page.waitForTimeout(1800);
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.equal(done.length, 1);
  assert.equal(done[0].messageId, "m3");
  assert.equal(done[0].reply, "字".repeat(40) + "。结论：通过");
  assert.equal(done[0].prompt, "请审核这次改动");
  const start = (await turns(page)).find((m) => m.phase === "start");
  assert.ok(start);
  // #542 round 7: the end tells when its turn began, as the start did.
  assert.equal(done[0].begunAt, start.at);
});

test("after its own send, a reply counts even if no stop button was seen", async () => {
  const page = await open();
  await page.evaluate(async () => {
    const result = await new Promise((resolve) =>
      window.listener({ op: "submit", text: "请审核" }, {}, resolve),
    );
    if (!result.ok) throw new Error(JSON.stringify(result));
    // Streaming ended before any sample saw it, as in a slow background tab.
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:7:assistant" data-chatgpt-search-message-ids="m4"><p data-d-component="text">好的</p></div>',
      );
  });
  await page.waitForTimeout(1500);
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.deepEqual(
    done.map((m) => [m.messageId, m.reply]),
    [["m4", "好的"]],
  );
});

// #410: an answer to a brief ChatGPT made an attachment is told, with the
// id of the prompt it answers, so PostPane holds it to the words it sent.
test("a reply to a prompt ChatGPT made an attachment is told with that prompt's id", async () => {
  const page = await open();
  await page.evaluate(async () => {
    const result = await new Promise((resolve) =>
      window.listener({ op: "submit", text: "很长的送审" }, {}, resolve),
    );
    if (!result.ok) throw new Error(JSON.stringify(result));
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="y:0:user" data-chatgpt-search-message-ids="p7"><span><span>粘贴的文本.txt</span><span>文档</span></span></div>' +
          '<div data-chatgpt-search-unit-key="y:2:assistant" data-chatgpt-search-message-ids="m7"><p data-d-component="text">复核结论</p></div>',
      );
  });
  await page.waitForTimeout(1500);
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.deepEqual(
    done.map((m) => [m.messageId, m.promptId, m.prompt]),
    [["m7", "p7", null]],
  );
  assert.equal(done[0].unreadable, true);
});

// #507 review round 5, P1-04: an answer begins before its prompt is drawn.
// The newest prompt then is the one before, answered already: the beginning
// does not name it, and is told again naming its own prompt once drawn.
test("an answer begun before its prompt is drawn names that prompt only once drawn", async () => {
  const page = await open(() => {
    const units = document.querySelectorAll(
      '[data-chatgpt-search-unit-key$=":user"]',
    );
    units[units.length - 1].setAttribute(
      "data-chatgpt-search-message-ids",
      "p1",
    );
  });
  await page.evaluate(async () => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    await new Promise((r) => setTimeout(r, 900));
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="y:0:user" data-chatgpt-search-message-ids="p2"><div data-message-author-role="user">又一问</div></div>',
      );
    await new Promise((r) => setTimeout(r, 900));
  });
  const starts = (await turns(page)).filter((m) => m.phase === "start");
  assert.deepEqual(
    starts.map((m) => [m.promptId, !!m.again]),
    [
      [null, false],
      ["p2", true],
    ],
  );
  assert.equal(starts[1].at, starts[0].at, "the same turn, begun when it did");
});

// #507 review round 6, P1-04: put in again over a copy from before this
// change, which hands over no `done`, while an answer is being written and
// its prompt is not drawn yet: the prompt before is not named; this one is,
// once drawn, and its end names it too.
test("put in over an older copy mid-answer, the answer names its prompt only once drawn", async () => {
  const page = await open(() => {
    const units = document.querySelectorAll(
      '[data-chatgpt-search-unit-key$=":user"]',
    );
    units[units.length - 1].setAttribute(
      "data-chatgpt-search-message-ids",
      "p1",
    );
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    // What a copy before this change hands over.
    globalThis.PostPaneContentStop = () => ({
      reported: "m2",
      expecting: true,
    });
  });
  await page.evaluate(async () => {
    // The page changes while only the prompt before is drawn: it is not
    // named (the fixture has no address, so no beginning is told at load).
    await new Promise((r) => setTimeout(r, 300));
    document.querySelector("main").append(document.createElement("span"));
    await new Promise((r) => setTimeout(r, 700));
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="y:0:user" data-chatgpt-search-message-ids="p2"><div data-message-author-role="user">又一问</div></div>' +
          '<div data-chatgpt-search-unit-key="y:1:assistant" data-chatgpt-search-message-ids="m9"><p data-d-component="text">答完了</p></div>',
      );
    await new Promise((r) => setTimeout(r, 700));
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  });
  await page.waitForTimeout(1500);
  const told = await turns(page);
  assert.deepEqual(
    told.map((m) => [m.phase, m.promptId, !!m.again]),
    [
      ["start", "p2", true],
      ["complete", "p2", false],
    ],
  );
});

test("an empty placeholder is not the reply that fills it later", async () => {
  // 2026-11-07 h1a1b1fed89e00: ChatGPT put an empty reply up first, the
  // extension reported it as finished, and the answer that then filled the
  // same message id was taken as already reported.
  const page = await open();
  await page.evaluate(async () => {
    const result = await new Promise((resolve) =>
      window.listener({ op: "submit", text: "请审核" }, {}, resolve),
    );
    if (!result.ok) throw new Error(JSON.stringify(result));
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:9:assistant" data-chatgpt-search-message-ids="m5"><h6 class="sr-only">ChatGPT 说：</h6><p data-d-component="text"></p></div>',
      );
    await new Promise((r) => setTimeout(r, 1500));
    document.querySelector(
      '[data-chatgpt-search-message-ids="m5"] p',
    ).textContent = "收到。结论：通过";
  });
  await page.waitForTimeout(1500);
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.deepEqual(
    done.map((m) => [m.messageId, m.reply]),
    [["m5", "收到。结论：通过"]],
  );
});

test("a reply still being written without a stop button waits until it stops changing", async () => {
  const page = await open();
  await page.evaluate(async () => {
    const result = await new Promise((resolve) =>
      window.listener({ op: "submit", text: "请审核" }, {}, resolve),
    );
    if (!result.ok) throw new Error(JSON.stringify(result));
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:11:assistant" data-chatgpt-search-message-ids="m6"><p data-d-component="text">一</p></div>',
      );
    const text = document.querySelector(
      '[data-chatgpt-search-message-ids="m6"] p',
    );
    for (const chunk of ["二", "三", "四", "。结论：通过"]) {
      await new Promise((r) => setTimeout(r, 300));
      text.textContent += chunk;
    }
  });
  await page.waitForTimeout(1500);
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.deepEqual(
    done.map((m) => [m.messageId, m.reply]),
    [["m6", "一二三四。结论：通过"]],
  );
});

test("history rendering after the page loads is not news", async () => {
  const page = await open();
  await page.evaluate(async () => {
    for (const id of ["h1", "h2"]) {
      document
        .querySelector("main")
        .insertAdjacentHTML(
          "beforeend",
          `<div data-chatgpt-search-unit-key="x:${id}:assistant" data-chatgpt-search-message-ids="${id}"><p data-d-component="text">旧回复</p></div>`,
        );
      await new Promise((r) => setTimeout(r, 300));
    }
  });
  await page.waitForTimeout(1500);
  assert.deepEqual(await turns(page), []);
});

test("replies already on the page are not news", async () => {
  const page = await open();
  await page.evaluate(() => document.body.append(document.createElement("i")));
  await page.waitForTimeout(1200);
  assert.deepEqual(await turns(page), []);
});

test("a new conversation's start is told again once its address has an id", async () => {
  // A relay opens a new conversation on the home page: the reply starts
  // before the address turns into /c/<id>.
  const page = await browser.newPage();
  await page.route("https://chatgpt.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: fixture }),
  );
  await page.goto("https://chatgpt.com/");
  await page.evaluate(() => {
    window.told = [];
    window.chrome = {
      runtime: {
        sendMessage: (message) => (
          window.told.push(message),
          Promise.resolve()
        ),
        onMessage: { addListener() {} },
      },
    };
  });
  for (const path of scripts) await page.addScriptTag({ path });
  await page.evaluate(() => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    history.pushState({}, "", "/c/6aed31aa-e880-83ee-9327-cd83363c9020");
    document.querySelector("main").append(document.createElement("div"));
  });
  await page.waitForTimeout(700);
  const starts = (await turns(page)).filter((m) => m.phase === "start");
  assert.deepEqual(
    starts.map((m) => m.conversation),
    [null, "6aed31aa-e880-83ee-9327-cd83363c9020"],
  );
});

// Streams one reply: stop button, words, send button back.
async function streamReply(page, id, text) {
  await page.evaluate(
    async ([id, text]) => {
      const slot = document.getElementById("slot");
      slot.type = "button";
      slot.setAttribute("aria-label", "停止");
      await new Promise((r) => setTimeout(r, 700));
      document
        .querySelector("main")
        .insertAdjacentHTML(
          "beforeend",
          `<div data-chatgpt-search-unit-key="x:${id}:assistant" data-chatgpt-search-message-ids="${id}"><p data-d-component="text">${text}</p></div>`,
        );
      await new Promise((r) => setTimeout(r, 500));
      slot.type = "submit";
      slot.setAttribute("aria-label", "发送");
    },
    [id, text],
  );
  await page.waitForTimeout(1500);
}

test("injected again into an open tab, the page reports each turn once", async () => {
  // background.js injects the scripts into tabs already open when the
  // extension is reloaded (#206); the manifest may inject them too.
  const page = await open();
  for (const path of scripts) await page.addScriptTag({ path });
  await streamReply(page, "m8", "第二份");
  const told = await turns(page);
  assert.equal(told.filter((m) => m.phase === "start").length, 1);
  assert.deepEqual(
    told.filter((m) => m.phase === "complete").map((m) => m.messageId),
    ["m8"],
  );
});

// #507: a script is put in again when the page did not say it is there in
// two seconds. A page that was only slow has its copy still running: what
// that one was waiting on is handed over, or the answer to words it sent
// would pass for one already there.
test("put in again while an answer is due, the script still reports that answer", async () => {
  const page = await open();
  await page.evaluate(async () => {
    const result = await new Promise((resolve) =>
      window.listener({ op: "submit", text: "请审核" }, {}, resolve),
    );
    if (!result.ok) throw new Error(JSON.stringify(result));
    // Streaming ended with nothing drawn yet, as in a slow background tab.
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  });
  await page.waitForTimeout(1200);
  for (const path of scripts) await page.addScriptTag({ path });
  await page.evaluate(() =>
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:7:assistant" data-chatgpt-search-message-ids="m4"><p data-d-component="text">好的</p></div>',
      ),
  );
  await page.waitForTimeout(1500);
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.deepEqual(
    done.map((m) => [m.messageId, m.reply]),
    [["m4", "好的"]],
  );
});

test("a copy cut off by an extension reload stops instead of throwing on every change", async () => {
  const page = await open();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.evaluate(() => {
    window.sends = 0;
    window.chrome.runtime.sendMessage = () => {
      window.sends++;
      throw new Error("Extension context invalidated.");
    };
  });
  await streamReply(page, "m9", "没人收");
  await streamReply(page, "m10", "也没人收");
  assert.equal(await page.evaluate(() => window.sends), 1);
  assert.deepEqual(errors, []);
});

// #507 review P1-03: words for a conversation go into no other. The tab may
// show another since it was asked whether it is there.
test("words for another conversation than the page shows are not put in or sent", async () => {
  const page = await open();
  const answer = await page.evaluate(
    () =>
      new Promise((resolve) =>
        window.listener(
          { op: "submit", text: "下一轮", conversation: "another" },
          {},
          resolve,
        ),
      ),
  );
  assert.deepEqual(answer, {
    ok: false,
    reason: "other-conversation",
    pressed: false,
  });
  const box = await page.evaluate(
    () => document.querySelector(".ProseMirror")?.textContent ?? "",
  );
  assert.equal(box, "");
  await page.close();
});

// #542 review round 4, P1-06: words that open a conversation go from a new
// chat's page only: not into one the tab shows, nor once it moves on to one
// as they go in.
const OPENED = "6aed31aa-e880-83ee-9327-cd83363c9021";
/** A page at chatgpt.com `path`, `before` run in it (with `arg`) first. */
async function at(path, before = () => {}, arg = null) {
  const page = await browser.newPage();
  await page.route("https://chatgpt.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: fixture }),
  );
  await page.goto(`https://chatgpt.com${path}`);
  await page.evaluate(before, arg);
  await page.evaluate(() => {
    window.told = [];
    window.chrome = {
      runtime: {
        sendMessage: (message) => (
          window.told.push(message),
          Promise.resolve()
        ),
        onMessage: {
          addListener(listener) {
            window.listener = listener;
          },
        },
      },
    };
  });
  for (const path of scripts) await page.addScriptTag({ path });
  return page;
}
const command = (page, message) =>
  page.evaluate(
    (message) =>
      new Promise((resolve) => window.listener(message, {}, resolve)),
    message,
  );

test("words that open a conversation go from a new chat's page only", async () => {
  const shown = await at(`/c/${OPENED}`);
  assert.deepEqual(
    await command(shown, { op: "submit", text: "第 1 轮", conversation: null }),
    { ok: false, reason: "other-conversation", pressed: false },
  );
  assert.equal(await shown.evaluate(() => window.sent), undefined);
  await shown.close();
  // Moved on to a conversation as the words go in: not sent there.
  const moved = await at("/", () => {
    const box = document.querySelector(".ProseMirror");
    new MutationObserver(() => {
      if (location.pathname === "/")
        history.pushState({}, "", "/c/6aed31aa-e880-83ee-9327-cd83363c9022");
    }).observe(box, { childList: true, subtree: true, characterData: true });
  });
  const answer = await command(moved, {
    op: "submit",
    text: "第 1 轮",
    conversation: null,
  });
  assert.equal(answer.reason, "other-conversation");
  assert.equal(answer.pressed, false);
  assert.equal(await moved.evaluate(() => window.sent), undefined);
  await moved.close();
  const blank = await at("/");
  const sent = await command(blank, {
    op: "submit",
    text: "第 1 轮",
    conversation: null,
  });
  assert.equal(sent.ok, true);
  assert.equal(await blank.evaluate(() => window.sent), "第 1 轮");
  await blank.close();
});

// #728: chatgpt.com put an earlier opening's words back in a new chat's
// box. Opening a conversation, they are emptied and the words go, and the
// page holding them may be closed, when they are the words of one of the
// fingerprints sent along, word for word. Changed by a character (#729
// review P1-01), or in a conversation, they are a draft still.
test("an earlier opening's words in a new chat's box neither stop an opening nor keep the page", async () => {
  const LEFT = "【驿窗送审 h1a272c8962b02~0】\n上一次开对话的送审";
  const box = (page, text) =>
    page.evaluate((text) => {
      document.querySelector(".ProseMirror").textContent = text;
    }, text);
  const blank = await at("/");
  const prints = await blank.evaluate(
    (text) => Promise.all([PostPanePage.print(text)]),
    LEFT,
  );
  await box(blank, `${LEFT}我改了一句`);
  assert.equal(
    await command(blank, { op: "closable", conversation: null, prints }),
    false,
  );
  await box(blank, LEFT);
  assert.equal(
    await command(blank, { op: "closable", conversation: null }),
    false,
  );
  assert.equal(
    await command(blank, { op: "closable", conversation: null, prints }),
    true,
  );
  // #729 review P1-03: changed while the fingerprint is made, it is his.
  await blank.evaluate(() => {
    const subtle = crypto.subtle;
    const made = subtle.digest.bind(subtle);
    subtle.digest = async (...args) => {
      const digest = await made(...args);
      if (window.typeOnce) {
        window.typeOnce = false;
        document.querySelector(".ProseMirror").textContent += "我补一句";
      }
      return digest;
    };
    window.typeOnce = true;
  });
  assert.equal(
    await command(blank, { op: "closable", conversation: null, prints }),
    false,
  );
  await box(blank, LEFT);
  const sent = await command(blank, {
    op: "submit",
    text: "【驿窗送审 h1a2730922f305~0】\n这一次",
    conversation: null,
    prints,
  });
  assert.equal(sent.ok, true);
  assert.equal(
    (await blank.evaluate(() => window.sent)).replace(/\s/g, ""),
    "【驿窗送审h1a2730922f305~0】这一次",
  );
  await blank.close();
  const shown = await at(`/c/${OPENED}`);
  await box(shown, LEFT);
  assert.equal(
    await command(shown, { op: "closable", conversation: OPENED, prints }),
    false,
  );
  const held = await command(shown, {
    op: "submit",
    text: "【驿窗送审 h1~send2】\n续审",
    conversation: OPENED,
    prints,
  });
  assert.equal(held.reason, "draft");
  await shown.close();
});

// Round 5, review test 5: moved on to a conversation of his as send was
// pressed, before the words' prompt showed: the newest prompt there is not
// told as theirs.
test("words sent from a page moved on as they went name no prompt of the page it went to", async () => {
  const page = await at("/", () => {
    document.getElementById("slot").addEventListener("click", () => {
      history.pushState({}, "", "/c/6aed31aa-e880-83ee-9327-cd83363c9024");
      document
        .querySelector("main")
        .insertAdjacentHTML(
          "beforeend",
          `<div data-chatgpt-search-unit-key="h1:0:user" data-chatgpt-search-message-ids="pHis"><div data-user-message-bubble="true">我自己的问题</div></div>`,
        );
    });
  });
  const sent = await command(page, {
    op: "submit",
    text: "第 1 轮",
    conversation: null,
  });
  assert.deepEqual(sent, { ok: true });
  // Not moved on, the prompt the words became is told.
  const stay = await at("/", () => {
    document.getElementById("slot").addEventListener("click", () => {
      document
        .querySelector("main")
        .insertAdjacentHTML(
          "beforeend",
          `<div data-chatgpt-search-unit-key="n1:0:user" data-chatgpt-search-message-ids="pNew"><div data-user-message-bubble="true">第 1 轮</div></div>`,
        );
    });
  });
  assert.deepEqual(
    await command(stay, { op: "submit", text: "第 1 轮", conversation: null }),
    { ok: true, promptId: "pNew" },
  );
  await page.close();
  await stay.close();
});

// #544 (2026-12-02, twice): after send, the page drew an old prompt before
// the words' own; another id than the newest's was taken for theirs, and
// the answer to them never was.
test("words sent are known by the prompt that names them, not by an old one drawn again", async () => {
  const TEXT = "【驿窗送审 h7~send2】\n第 2 轮，先看 `a.rs`";
  const PLAIN = "【驿窗送审 h7~send2】<br>第 2 轮，先看 <code>a.rs</code>";
  // After send: `first` drawn at once in place of every turn, `then` after it.
  const sent = async (first, then) => {
    const page = await at(
      `/c/${OPENED}`,
      ([first, then]) => {
        const main = document.querySelector("main");
        const turn = (key, id, words) =>
          `<div data-chatgpt-search-unit-key="${key}:0:user" data-chatgpt-search-message-ids="${id}">${
            words === null
              ? "<span>粘贴的文本.txt</span>"
              : `<div data-user-message-bubble="true">${words}</div>`
          }</div>`;
        main.innerHTML = turn("t1", "p1", "第 1 轮") + turn("t2", "p2", "插话");
        document.getElementById("slot").addEventListener("click", () => {
          main.innerHTML = first.map((one) => turn(...one)).join("");
          if (then)
            setTimeout(
              () => main.insertAdjacentHTML("beforeend", turn(...then)),
              300,
            );
        });
      },
      [first, then],
    );
    const said = await command(page, {
      op: "submit",
      text: TEXT,
      conversation: OPENED,
    });
    await page.close();
    return said;
  };
  const old = ["t1", "p1", "第 1 轮"];
  const last = ["t2", "p2", "插话"];
  assert.deepEqual(await sent([old], ["t3", "p3", PLAIN]), {
    ok: true,
    promptId: "p3",
  });
  // Never drawn: no id told, not the old one's.
  assert.deepEqual(await sent([old], null), { ok: true });
  // #665 round 1, P2-01: a bubble with no words in it yet is no file, and
  // no proof, wherever it stands.
  assert.deepEqual(await sent([old, last], ["t3", "p3", ""]), { ok: true });
  // Nor is the request's line quoted before other words (P1-02).
  const quoted = `【驿窗送审 h7~send2】<br>这条是我自己问的：刚才那轮审到哪了？`;
  assert.deepEqual(await sent([old, last], ["t3", "p3", quoted]), { ok: true });
  // A long paste made a file shows its name only: known as the one after the
  // newest before send; with that one not drawn, not known.
  assert.deepEqual(await sent([old, last], ["t3", "p3", null]), {
    ok: true,
    promptId: "p3",
  });
  assert.deepEqual(await sent([["t0", "p0", null]], null), { ok: true });
});

/** What a new chat's page says of `text` sent: `first` is drawn as send is
 * pressed, `then` in its place 300 ms later, and the page has its address
 * 300 ms after that. Each `{bubble}`, or `{file}`: a pasted file's name. */
async function fresh(text, first, then = null) {
  const page = await at(
    "/",
    ([first, then]) => {
      const main = document.querySelector("main");
      main.innerHTML = "";
      const draw = (id, { bubble, file }) => {
        const words = bubble
          ? `<div data-user-message-bubble="true">${bubble}</div>`
          : `<span>${file}</span>`;
        main.innerHTML = `<div data-chatgpt-search-unit-key="${id}:0:user" data-chatgpt-search-message-ids="${id}">${words}</div>`;
      };
      document.getElementById("slot").addEventListener("click", () => {
        draw("first", first);
        if (then) setTimeout(() => draw("then", then), 300);
        setTimeout(() => {
          history.pushState({}, "", "/c/6aed31aa-e880-83ee-9327-cd83363c9025");
          main.append(document.createElement("i"));
        }, 600);
      });
    },
    [first, then],
  );
  const said = await command(page, { op: "submit", text, conversation: null });
  await page.close();
  return said;
}

// #665 round 2, P2-01: a long paste made a file has nothing to know it by on
// a new chat's page: the last shown alone there, not the first.
test("a file made of the words on a new chat's page is the last one shown there", async () => {
  const TEXT = "【驿窗送审 h7~0】\n" + "长".repeat(7000);
  const FILE = { file: "粘贴的文本 (1).txt文档" };
  assert.deepEqual(await fresh(TEXT, FILE, FILE), {
    ok: true,
    promptId: "then",
  });
  assert.deepEqual(await fresh(TEXT, FILE), { ok: true, promptId: "first" });
  // Other words drawn after it: not known.
  const HIS = { bubble: "我自己的问题" };
  assert.deepEqual(await fresh(TEXT, FILE, HIS), { ok: true });
});

// #665 round 1, P1-01: the daily self-check's words name no request: on a new
// chat's page, too, its prompt is known by just them, not by being there.
test("words naming no request are known on a new chat's page by just them", async () => {
  const CHECK = "自检 2026-12-09，只回 OK";
  const HIS = { bubble: "我自己的问题" };
  assert.deepEqual(await fresh(CHECK, HIS, { bubble: CHECK }), {
    ok: true,
    promptId: "then",
  });
  assert.deepEqual(await fresh(CHECK, HIS), { ok: true });
});

test("asked whether it shows the words it was opened with, a page answers by its prompts", async () => {
  const LONG = "长".repeat(7000);
  // The page holding one prompt only: `words`, or none of its own (null).
  const one = (words) => [
    (words) => {
      for (const node of document.querySelectorAll(
        '[data-chatgpt-search-unit-key$=":user"]',
      ))
        node.remove();
      document
        .querySelector("main")
        .insertAdjacentHTML(
          "beforeend",
          `<div data-chatgpt-search-unit-key="t9:0:user" data-chatgpt-search-message-ids="p9">${
            words === null
              ? ""
              : `<div data-user-message-bubble="true">${words}</div>`
          }</div>`,
        );
    },
    words,
  ];

  const opened = async ([before, arg], text, more = {}) => {
    const page = await at(`/c/${OPENED}`, before, arg);
    const said = await command(page, {
      op: "opened",
      conversation: OPENED,
      text,
      ...more,
    });
    await page.close();
    return said.ours;
  };
  // Its only prompt, beginning as the words do, their first line naming
  // their request; spaces aside.
  const NAMED = "【驿窗送审 h7~0】\n第 1 轮 请审核";
  assert.equal(
    await opened(one("【驿窗送审 h7~0】\n第 1 轮\n请审核"), NAMED),
    true,
  );
  // Round 6: the same words with no request named are no proof: a prompt
  // of his own may be just these.
  assert.equal(await opened(one("第 1 轮 请审核"), "第 1 轮 请审核"), false);
  assert.equal(await opened(one("第 1 轮 请审核"), NAMED), false);
  assert.equal(
    await opened(one("【驿窗送审 h8~0】\n第 1 轮 请审核"), NAMED),
    false,
  );
  // #544 (2026-12-05): inline code near the beginning, drawn without its
  // marks: told by the line naming the request alone.
  assert.equal(
    await opened(
      one("【驿窗送审 h7~0】\n先 <code>git worktree</code> 再审"),
      "【驿窗送审 h7~0】\n先 `git worktree` 再审",
    ),
    true,
  );
  // #544 (2026-12-03, 12-09): the daily self-check's words name no request;
  // said to be one of a kind, its only prompt is just them, whole.
  const CHECK = "自检 2026-12-09，只回 OK";
  const whole = { whole: true };
  assert.equal(await opened(one(CHECK), CHECK, whole), true);
  assert.equal(await opened(one(CHECK), CHECK), false);
  assert.equal(await opened(one(`${CHECK}，谢谢`), CHECK, whole), false);
  assert.equal(await opened(one(null), CHECK, whole), false);
  // Another's words, or more than one prompt: one of his own.
  assert.equal(await opened(one("我自己的问题"), "第 1 轮"), false);
  assert.equal(await opened([() => {}], "请审核这次改动"), false);
  // The prompt the words became, newest: theirs, whatever else is there.
  const newest = () =>
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        `<div data-chatgpt-search-unit-key="t9:0:user" data-chatgpt-search-message-ids="p9"><div data-user-message-bubble="true">附件</div></div>`,
      );
  assert.equal(await opened([newest], "x", { promptId: "p9" }), true);
  assert.equal(await opened([newest], "x", { promptId: "p8" }), false);
  // Its id known and not the newest: no other proof counts (round 5).
  assert.equal(
    await opened(one("第 1 轮"), "第 1 轮", { promptId: "p8" }),
    false,
  );
  // No words of its own: no proof, a long paste ChatGPT made a file or not
  // (round 5).
  assert.equal(await opened(one(null), LONG), false);
  assert.equal(await opened(one(null), "第 1 轮"), false);
  // Another conversation than the one asked of.
  const other = await at(
    "/c/6aed31aa-e880-83ee-9327-cd83363c9023",
    ...one("第 1 轮"),
  );
  const said = await command(other, {
    op: "opened",
    conversation: OPENED,
    text: "第 1 轮",
  });
  assert.equal(said.ours, false);
  assert.equal(said.conversation, "6aed31aa-e880-83ee-9327-cd83363c9023");
  await other.close();
});

// #356: put in while a reply is being written (the extension installed,
// updated or reloaded), the script reports that reply once it ends.
// #507 review round 4, P1-04: no change to writing is seen by a script that
// begins mid-answer, so the beginning is told as it begins: PostPane holds
// words back by it. Not writing, nothing is told.
test("a script that begins mid-answer tells the beginning at once", async () => {
  const id = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const at = async (writing) => {
    const page = await browser.newPage();
    await page.route("https://chatgpt.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: fixture }),
    );
    await page.goto(`https://chatgpt.com/c/${id}`);
    await page.evaluate((writing) => {
      window.told = [];
      window.chrome = {
        runtime: {
          sendMessage: (message) => (
            window.told.push(message),
            Promise.resolve()
          ),
          onMessage: { addListener() {} },
        },
      };
      if (!writing) return;
      const slot = document.getElementById("slot");
      slot.type = "button";
      slot.setAttribute("aria-label", "停止");
    }, writing);
    for (const path of scripts) await page.addScriptTag({ path });
    const told = await turns(page);
    await page.close();
    return told.map((m) => [m.phase, m.again, m.conversation]);
  };
  assert.deepEqual(await at(true), [["start", true, id]]);
  assert.deepEqual(await at(false), []);
});

test("a script put in mid-reply reports that reply when it ends", async () => {
  const page = await open(() => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    const turn = document.createElement("div");
    turn.innerHTML =
      '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="m3"><p data-d-component="text">写到一半</p></div>';
    document.querySelector("main").append(turn);
  });
  await page.evaluate(async () => {
    const text = document.querySelector(
      '[data-chatgpt-search-message-ids="m3"] p',
    );
    text.textContent += "，写完了。结论：通过";
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  });
  await page.waitForTimeout(1800);
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.equal(done.length, 1);
  assert.equal(done[0].messageId, "m3");
  assert.equal(done[0].reply, "写到一半，写完了。结论：通过");
});

// #356: PostPane asks for a turn it heard nothing of; the newest reply is
// told again once written, never while it is being written.
test("asked to read again, the newest written reply is told again", async () => {
  const page = await open();
  const ask = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          window.listener({ op: "reread" }, {}, resolve),
        ),
    );
  const answer = await ask();
  assert.deepEqual(answer, {
    ok: true,
    streaming: false,
    told: true,
    loaded: true,
  });
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.equal(done.length, 1);
  assert.equal(done[0].messageId, "m2");
  assert.equal(done[0].reread, true);
  await page.evaluate(() => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
  });
  assert.deepEqual(await ask(), {
    ok: true,
    streaming: true,
    told: false,
    loaded: true,
  });
  assert.equal(
    (await turns(page)).filter((m) => m.phase === "complete").length,
    1,
  );
});

// #507: before words go to a tab, the extension asks whether its page is
// there: a tab Chrome discarded or froze says nothing.
test("asked whether it is there, the page says which conversation it shows", async () => {
  const page = await open(() => {});
  const answer = await page.evaluate(
    () =>
      new Promise((resolve) => window.listener({ op: "alive" }, {}, resolve)),
  );
  assert.deepEqual(Object.keys(answer), ["conversation", "hidden"]);
  assert.equal(answer.hidden, false);
  const shown = await page.evaluate(() => location.href);
  assert.equal(answer.conversation, shown.split("/c/")[1] ?? null);
  await page.close();
});

// #509: PostPane looks for words it sent: they begin with a line naming
// their request. Every prompt the page holds is read, not only the newest
// (round 1 P1-01): Changhao may have asked something after them.
const prompt = (n, words) =>
  `<div data-chatgpt-search-unit-key="t${n}:0:user" data-chatgpt-search-message-ids="p${n}"><div data-user-message-bubble="true">${words}</div></div>`;
/** The fixture with `html` added to its conversation. */
async function withTurns(html) {
  const page = await open();
  await page.evaluate((html) => {
    document.querySelector("main").insertAdjacentHTML("beforeend", html);
  }, html);
  return page;
}
const ask = (page, command) =>
  page.evaluate(
    (command) =>
      new Promise((resolve) =>
        window.listener({ op: "asked", ...command }, {}, resolve),
      ),
    command,
  );

test("asked whether words are there, the page reads every prompt it holds", async () => {
  const page = await withTurns(
    `<div style="height:0;overflow:hidden">${
      prompt(7, "上一轮") +
      prompt(8, "【驿窗送审 h1~send5】\n第二轮") +
      prompt(9, "顺便问一句：【驿窗送审 h1~send6】")
    }</div>${prompt(9, "顺便问一句：【驿窗送审 h1~send6】")}`,
  );
  const conversation = await page.evaluate(
    () => location.href.split("/c/")[1] ?? null,
  );
  // Not the newest prompt, and found all the same, by its id (P1-02).
  assert.deepEqual(
    await ask(page, { conversation, request: "h1~send5", after: "p7" }),
    {
      here: true,
      loaded: true,
      there: true,
      twice: false,
      promptId: "p8",
      anchored: true,
      unreadable: false,
      streaming: false,
    },
  );
  // Named only inside a prompt, not as its first line: not theirs.
  const quoted = await ask(page, { conversation, request: "h1~send6" });
  assert.deepEqual([quoted.there, quoted.promptId], [false, null]);
  // Words not there; the prompt before them is on the page, or is not.
  const absent = await ask(page, {
    conversation,
    request: "h1~send9",
    after: "p7",
  });
  assert.deepEqual(
    [absent.there, absent.anchored, absent.unreadable],
    [false, true, false],
  );
  for (const after of ["p1", undefined])
    assert.equal(
      (await ask(page, { conversation, request: "h1~send9", after })).anchored,
      false,
    );
  // Another conversation's page says nothing of this one, and that it is
  // not this one's (#507 review P1-01: it is not loaded again to look).
  const other = await ask(page, {
    conversation: "another",
    request: "h1~send5",
  });
  assert.deepEqual(
    [other.here, other.loaded, other.there],
    [false, false, false],
  );
  await page.close();
});

// #509 round 1 P1-01, P1-02: words that may be in a prompt drawn with no
// words (ChatGPT made it an attachment, #410), or two prompts naming them.
test("asked whether words are there, a prompt without words, or a request named twice, is told", async () => {
  const page = await withTurns(
    prompt(7, "上一轮") +
      `<div data-chatgpt-search-unit-key="t8:0:user" data-chatgpt-search-message-ids="p8"><div>brief.md</div></div>` +
      prompt(9, "【驿窗送审 h1~send5】\n第二轮") +
      prompt(10, "【驿窗送审 h1~send5】\n第二轮"),
  );
  const conversation = await page.evaluate(
    () => location.href.split("/c/")[1] ?? null,
  );
  const named = await ask(page, {
    conversation,
    request: "h1~send5",
    after: "p7",
  });
  assert.deepEqual(
    [named.there, named.twice, named.promptId, named.unreadable],
    [false, true, null, true],
  );
  // Before the prompt known to have gone in, a prompt without words is
  // older than the words looked for.
  const past = await ask(page, {
    conversation,
    request: "h1~send9",
    after: "p10",
  });
  assert.equal(past.unreadable, false);
  await page.close();
});

// #509 round 2 P1-01: a prompt's turn not drawn yet (no bubble, or an
// empty one) after the last prompt known to have gone in may hold the
// words; a turn drawn in one copy and still empty in another is read.
test("asked whether words are there, a prompt not drawn yet is told", async () => {
  const empty = (n, inner) =>
    `<div data-chatgpt-search-unit-key="t${n}:0:user" data-chatgpt-search-message-ids="p${n}">${inner}</div>`;
  const conversationOf = (page) =>
    page.evaluate(() => location.href.split("/c/")[1] ?? null);
  for (const drawing of ["", '<div data-user-message-bubble="true"></div>']) {
    const page = await withTurns(
      prompt(7, "上一轮") + empty(8, drawing) + prompt(9, "又问了一句"),
    );
    const said = await ask(page, {
      conversation: await conversationOf(page),
      request: "h1~send5",
      after: "p7",
    });
    assert.deepEqual(
      [said.there, said.anchored, said.unreadable],
      [false, true, true],
      drawing,
    );
    await page.close();
  }
  // Drawn in the hidden copy, still empty where it is drawn: read.
  const page = await withTurns(
    `<div style="height:0;overflow:hidden">${
      prompt(7, "上一轮") + prompt(8, "【驿窗送审 h1~send5】\n第二轮")
    }</div>${empty(8, '<div data-user-message-bubble="true"></div>')}${prompt(
      9,
      "又问了一句",
    )}`,
  );
  const said = await ask(page, {
    conversation: await conversationOf(page),
    request: "h1~send5",
    after: "p7",
  });
  assert.deepEqual(
    [said.there, said.promptId, said.unreadable],
    [true, "p8", false],
  );
  await page.close();
});

// #509 round 1 P1-03: the page loads itself again to look only when it
// shows the conversation, writes nothing and holds no words in hand.
test("asked to load again to look, a page writing, holding a draft or showing another conversation does not", async () => {
  // Not loaded again, it says why (#702).
  const DRAFT = { reload: false, why: "draft" };
  const reload = (page, conversation) =>
    page.evaluate(
      (conversation) =>
        new Promise((resolve) =>
          window.listener({ op: "reload", conversation }, {}, resolve),
        ),
      conversation,
    );
  const page = await open();
  const conversation = await page.evaluate(
    () => location.href.split("/c/")[1] ?? null,
  );
  assert.deepEqual(await reload(page, "another"), {
    reload: false,
    why: "elsewhere",
  });
  await page.evaluate(() => {
    document.querySelector(".ProseMirror").textContent = "还没发的问题";
  });
  assert.deepEqual(await reload(page, conversation), DRAFT);
  await page.evaluate(() => {
    document.querySelector(".ProseMirror").textContent = "";
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="t3:0:user"><textarea>改一下</textarea></div>',
      );
  });
  assert.deepEqual(
    await reload(page, conversation),
    DRAFT,
    "a prompt being edited",
  );
  // Round 2 P1-03: edited in an editable box of its turn.
  await page.evaluate(() => {
    document.querySelector("textarea").outerHTML =
      '<div contenteditable="true">改一下</div>';
  });
  assert.deepEqual(await reload(page, conversation), DRAFT, "edited in a box");
  // Round 2 P1-03: send lit with the box empty, a file waiting beside it.
  await page.evaluate(() => {
    document.querySelector('main [contenteditable="true"]').remove();
    document.getElementById("slot").disabled = false;
  });
  assert.deepEqual(await reload(page, conversation), DRAFT, "a file waiting");
  await page.evaluate(() => {
    document.getElementById("slot").disabled = true;
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
  });
  assert.deepEqual(
    await reload(page, conversation),
    { reload: false, why: "writing" },
    "an answer being written",
  );
  await page.close();
});

// #542: an ended relay's tab is closed only when its page says it may: it
// shows the conversation, writes nothing and holds no words in hand.
test("asked whether it may be closed, a page says no while writing, holding a draft or showing another conversation", async () => {
  const closable = (page, conversation) =>
    page.evaluate(
      (conversation) =>
        new Promise((resolve) =>
          window.listener({ op: "closable", conversation }, {}, resolve),
        ),
      conversation,
    );
  const page = await open();
  const conversation = await page.evaluate(
    () => location.href.split("/c/")[1] ?? null,
  );
  await page.evaluate(() => (window.stillHere = true));
  assert.equal(await closable(page, conversation), true);
  assert.equal(await closable(page, "another"), false);
  await page.evaluate(() => {
    document.querySelector(".ProseMirror").textContent = "还没发的问题";
  });
  assert.equal(await closable(page, conversation), false, "a draft");
  await page.evaluate(() => {
    document.querySelector(".ProseMirror").textContent = "";
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
  });
  assert.equal(await closable(page, conversation), false, "writing");
  assert.equal(
    await page.evaluate(() => window.stillHere),
    true,
    "the page is not loaded again",
  );
  await page.close();
});

// #356: words sent and not answered yet leave the reply before them as the
// last one; it is an older turn's, so asking again tells nothing.
test("asked to read again before the newest prompt is answered, nothing is told", async () => {
  const page = await open(() => {
    const turn = document.createElement("div");
    turn.innerHTML =
      '<div data-user-message-bubble="true">第三轮：只看 P1-10</div>';
    document.querySelector("main").append(turn);
  });
  const answer = await page.evaluate(
    () =>
      new Promise((resolve) => window.listener({ op: "reread" }, {}, resolve)),
  );
  assert.deepEqual(answer, {
    ok: true,
    streaming: false,
    told: false,
    loaded: false,
  });
  assert.equal(
    (await turns(page)).filter((m) => m.phase === "complete").length,
    0,
  );
});

const reread = (page, command = {}) =>
  page.evaluate(
    (command) =>
      new Promise((resolve) =>
        window.listener({ op: "reread", ...command }, {}, resolve),
      ),
    command,
  );

// #356 P2-01: the stop button gone, the last words may still be drawn; asked
// then, the reply is told only once it stays the same for 600 ms, in full.
test("asked to read again while the reply still changes, only the finished reply is told", async () => {
  const page = await open();
  const asking = reread(page);
  await page.evaluate(() => {
    document.querySelector(
      '[data-chatgpt-search-message-ids="m2 m2"] [data-d-component="text"]',
    ).textContent += "（补一句）";
  });
  assert.equal((await asking).told, false);
  assert.equal(
    (await turns(page)).filter((m) => m.phase === "complete").length,
    0,
  );
  assert.equal((await reread(page)).told, true);
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.equal(done.length, 1);
  assert.ok(done[0].reply.includes("修好边界（补一句）"));
});

// #356 P2-02: the command names its conversation and a tab showing another
// tells nothing; a page that has not drawn its history says so.
test("asked to read again, a tab checks its conversation and says whether its history is there", async () => {
  const page = await open();
  assert.deepEqual(await reread(page, { conversation: "6af7-other" }), {
    ok: false,
    reason: "other-conversation",
  });
  await page.evaluate(() => {
    for (const node of document.querySelectorAll(
      '[data-user-message-bubble], [data-chatgpt-search-unit-key$=":assistant"]',
    ))
      node.remove();
  });
  // #548: what it lacks is told; see "a reply with no prompt drawn yet".
  assert.deepEqual(await reread(page), {
    ok: true,
    streaming: false,
    told: false,
    loaded: false,
    missing: ["prompt-ids", "answers", "bubbles"],
  });
  assert.equal(
    (await turns(page)).filter((m) => m.phase === "complete").length,
    0,
  );
});

// #356 P1-02: put in while a stop button shows that is not this turn's (or
// is seen by mistake), with the newest prompt still unanswered: when it goes,
// the older reply is not news.
test("a stop button going away does not make a reply before the newest prompt news", async () => {
  const page = await open(() => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    const turn = document.createElement("div");
    turn.innerHTML =
      '<div data-user-message-bubble="true">第三轮：只看 P1-10</div>';
    document.querySelector("main").append(turn);
  });
  await page.evaluate(() => {
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  });
  await page.waitForTimeout(1800);
  assert.equal(
    (await turns(page)).filter((m) => m.phase === "complete").length,
    0,
  );
});

// #356 P1-02: replies drawn before their prompts (the history loading)
// answer nothing known yet.
test("a reply with no prompt drawn yet is not taken as answered", async () => {
  const page = await open(() => {
    for (const node of document.querySelectorAll(
      '[data-user-message-bubble], [data-chatgpt-search-unit-key$=":user"]',
    ))
      node.remove();
  });
  const answer = await reread(page);
  // #548: it says it lacks turns; PostPane acts only on two reads minutes
  // apart, past a history still drawing.
  assert.deepEqual(answer, {
    ok: true,
    streaming: false,
    told: false,
    loaded: false,
    missing: ["turns"],
  });
});

// #356 P2-02 (round 2): the prompt drawn before its answer is not the history
// loaded; asked again once the answer shows, the answer is told.
test("a page showing the newest prompt without its answer yet is not loaded", async () => {
  const page = await open(() => {
    const turn = document.createElement("div");
    turn.id = "late";
    turn.innerHTML =
      '<div data-user-message-bubble="true">第三轮：只看 P1-10</div>';
    document.querySelector("main").append(turn);
  });
  assert.equal((await reread(page)).loaded, false);
  await page.evaluate(() => {
    document
      .getElementById("late")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:7:assistant" data-chatgpt-search-message-ids="m7"><p data-d-component="text">P1-10 已关闭。结论：通过</p></div>',
      );
  });
  const answer = await reread(page);
  assert.deepEqual(answer, {
    ok: true,
    streaming: false,
    told: true,
    loaded: true,
  });
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.equal(done.at(-1).messageId, "m7");
});

// #410: the newest turn answered, its answer only in the page's hidden copy
// (the drawn one shows older turns): nothing is told, and the conversation
// is scrolled to its end so the answer gets drawn.
test("an answer held only in the hidden copy is not told, and the page scrolls to it", async () => {
  const page = await open(() => {
    const main = document.querySelector("main");
    main.style.cssText = "height:200px;overflow-y:auto";
    // The hidden copy lists every turn, the fixture's and a later one.
    const hidden = [0, 1, 2, 3]
      .map(
        (n) =>
          `<div data-chatgpt-search-unit-key="fallback-turn-0:${n}:${n % 2 ? "assistant" : "user"}"></div>`,
      )
      .join("");
    main.insertAdjacentHTML(
      "afterbegin",
      `<div style="height:0;overflow:hidden">${hidden}` +
        '<div data-chatgpt-search-unit-key="later:0:user"><div data-user-message-bubble="true">专项复核</div></div>' +
        '<div data-chatgpt-search-unit-key="later:2:assistant" data-chatgpt-search-message-ids="m9 m9"></div>' +
        "</div>",
    );
    main.insertAdjacentHTML("beforeend", '<div style="height:3000px"></div>');
  });
  const answer = await reread(page);
  assert.deepEqual(answer, {
    ok: true,
    streaming: false,
    told: false,
    loaded: true,
    undrawn: true,
  });
  assert.ok(
    await page.evaluate(() => document.querySelector("main").scrollTop > 0),
  );
  assert.equal(
    (await turns(page)).filter((m) => m.phase === "complete").length,
    0,
  );
});

// #544 (2026-11-29 21:40, conversation 6b0c2215): a tab scrolled away from
// the conversation's end. ChatGPT draws only the turns near the view and
// keeps no hidden copy in a tab that saw the turns come in, so the newest
// turn is not in the page at all: the last drawn reply, an older round's,
// was told as the answer and PostPane waited for one that never came.
// `scrolledUp` draws only the first turn with room below it for the rest;
// ChatGPT's own scroll-to-bottom button draws the end again, with the
// newest turn (m9, or `window.newest`). Scrolling the box by hand does not: the page puts it
// back (seen on chatgpt.com 2026-11-30).
const scrolledUp = () => {
  const main = document.querySelector("main");
  main.style.cssText = "height:200px;overflow-y:auto";
  const later = [...main.children].slice(1);
  for (const node of later) node.remove();
  const room = document.createElement("div");
  room.style.height = "3000px";
  main.append(room);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "group/scroll-to-bottom";
  button.setAttribute("aria-label", "滚动到底部");
  button.addEventListener("click", () => {
    window.toEnd = (window.toEnd ?? 0) + 1;
    // ChatGPT drops a click made while the answer is still settling.
    if ((window.dropped ?? 0) > 0) return void window.dropped--;
    room.remove();
    main.append(...later);
    main.insertAdjacentHTML(
      "beforeend",
      window.newest ??
        '<div data-chatgpt-search-unit-key="t9:0:user"><div data-user-message-bubble="true">第三轮复审</div></div>' +
          '<div data-chatgpt-search-unit-key="t9:2:assistant" data-chatgpt-search-message-ids="m9 m9"><p data-d-component="text">第三轮结论：通过</p></div>',
    );
    main.scrollTop = main.scrollHeight;
  });
  document.body.append(button);
};

test("asked to read again away from the conversation's end, the tab goes to its end before telling a reply", async () => {
  const page = await open(scrolledUp);
  assert.deepEqual(await reread(page), {
    ok: true,
    streaming: false,
    told: false,
    loaded: false,
  });
  assert.equal(await page.evaluate(() => window.toEnd), 1);
  assert.equal(
    (await turns(page)).filter((m) => m.phase === "complete").length,
    0,
  );
  // Asked again shortly (`loaded: false`), the newest turn is there.
  assert.equal((await reread(page)).told, true);
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.deepEqual(
    done.map((m) => m.messageId),
    ["m9"],
  );
  assert.equal(done[0].prompt, "第三轮复审");
});

test("a background tab away from the conversation's end asks to be put in front", async () => {
  const page = await open(
    `Object.defineProperty(document, "visibilityState", { get: () => "hidden" });
    (${scrolledUp})();`,
  );
  assert.deepEqual(await reread(page), {
    ok: true,
    streaming: false,
    told: false,
    loaded: true,
    undrawn: true,
  });
  assert.equal(
    (await turns(page)).filter((m) => m.phase === "complete").length,
    0,
  );
});

test("an answer ending while the page is scrolled up is not told as an older turn's reply", async () => {
  const page = await open();
  await page.evaluate(async (scrolledUp) => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    await new Promise((r) => setTimeout(r, 900));
    // The page drops the first two clicks to its end, as a slow one does
    // (#710 review: the check of #704 failed so).
    window.dropped = 2;
    // Changhao scrolls up to read while it is written.
    new Function(`(${scrolledUp})()`)();
    await new Promise((r) => setTimeout(r, 900));
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  }, scrolledUp.toString());
  // The page goes to the end (a click each second) before it tells: waited
  // for, not a fixed time (the check of #704 failed at 2.5 s).
  const complete = (told) => told.filter((m) => m.phase === "complete");
  const first = await turnsWhen(page, (t) => complete(t).length > 0);
  assert.ok(complete(first).length > 0, "no answer told within 10 s");
  // A moment more: an answer told twice would show by now (#710 review).
  await page.waitForTimeout(1000);
  const done = complete(await turns(page));
  assert.deepEqual(
    done.map((m) => m.messageId),
    ["m9"],
  );
});

// #544 (2026-11-30, real chatgpt.com): a click on the button made while the
// tab was not shown did nothing until it was shown. One that is lost is
// made again, a few times.
test("a click on the scroll-to-bottom button the page drops is made again", async () => {
  const page = await open();
  await page.evaluate(async (scrolledUp) => {
    window.dropped = 1;
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    await new Promise((r) => setTimeout(r, 900));
    new Function(`(${scrolledUp})()`)();
    await new Promise((r) => setTimeout(r, 900));
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  }, scrolledUp.toString());
  await page.waitForTimeout(4000);
  assert.equal(await page.evaluate(() => window.toEnd), 2);
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.deepEqual(
    done.map((m) => m.messageId),
    ["m9"],
  );
});

// #544, the same view (同类): words PostPane sent, newer than every turn
// drawn, are not in the page; read as not there, they would be sent again.
test("asked whether words are there away from the conversation's end, the tab goes to its end first", async () => {
  const page = await open(
    `window.newest = ${JSON.stringify(prompt(9, "【驿窗送审 h1~send9】\n第三轮"))};
    (${scrolledUp})();`,
  );
  const conversation = await page.evaluate(
    () => location.href.split("/c/")[1] ?? null,
  );
  const first = await ask(page, { conversation, request: "h1~send9" });
  assert.equal(first.loaded, false);
  assert.equal(first.there, false);
  assert.equal(await page.evaluate(() => window.toEnd), 1);
  const again = await ask(page, { conversation, request: "h1~send9" });
  assert.equal(again.loaded, true);
  assert.equal(again.there, true);
  assert.equal(again.promptId, "p9");
});

// #526 (owner 2026-11-24 「12改」): an answer stopped before a word of it
// was written ends no turn PostPane hears of, and held words back 30
// minutes. Read twice 2 s apart, nothing after the newest prompt but an
// empty placeholder or nothing at all, the page tells it stopped.
const stoppedEmpty = (placeholder) => async () => {
  const page = await open(() => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    const turn = document.createElement("div");
    turn.innerHTML =
      '<div data-user-message-bubble="true">我自己问的，然后点了停止</div>';
    document.querySelector("main").append(turn);
  });
  await page.evaluate((placeholder) => {
    if (placeholder)
      document
        .querySelector("main")
        .insertAdjacentHTML(
          "beforeend",
          '<div data-chatgpt-search-unit-key="x:9:assistant" data-chatgpt-search-message-ids="m9"><h6 class="sr-only">ChatGPT 说：</h6><p data-d-component="text"></p></div>',
        );
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  }, placeholder);
  const stopped = async () =>
    (await turns(page)).filter((m) => m.phase === "stopped");
  await page.waitForTimeout(1500);
  assert.equal((await stopped()).length, 0, "not on one read");
  await page.waitForTimeout(2500);
  const told = await stopped();
  assert.equal(told.length, 1, JSON.stringify(told));
  const start = (await turns(page)).find((m) => m.phase === "start");
  assert.equal(told[0].promptId, start?.promptId ?? null, "the turn it began");
  assert.equal(
    (await turns(page)).filter((m) => m.phase === "complete").length,
    0,
  );
};
test(
  "an answer stopped before a word of it is told stopped",
  stoppedEmpty(false),
);
test(
  "an answer stopped on an empty placeholder is told stopped",
  stoppedEmpty(true),
);

test("an answer written within the second read is not told stopped", async () => {
  const page = await open(() => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    const turn = document.createElement("div");
    turn.innerHTML = '<div data-user-message-bubble="true">再问一句</div>';
    document.querySelector("main").append(turn);
  });
  await page.evaluate(async () => {
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:9:assistant" data-chatgpt-search-message-ids="m9"><h6 class="sr-only">ChatGPT 说：</h6><p data-d-component="text"></p></div>',
      );
    await new Promise((r) => setTimeout(r, 1200));
    document.querySelector(
      '[data-chatgpt-search-message-ids="m9"] p',
    ).textContent = "写出来了";
  });
  await page.waitForTimeout(3500);
  const phases = (await turns(page)).map((m) => m.phase);
  assert.ok(!phases.includes("stopped"), JSON.stringify(phases));
});

// #431: the attachment user unit is constructed from the documented unit key.
test("an attachment-only user turn is reported as unreadable instead of the old prompt", async () => {
  const page = await open();
  await page.evaluate(async () => {
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
    await new Promise((r) => setTimeout(r, 600));
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="attachment:0:user" data-chatgpt-search-message-ids="p-attachment"><svg></svg></div>' +
          '<div data-chatgpt-search-unit-key="attachment:1:assistant" data-chatgpt-search-message-ids="a-attachment"><p data-d-component="text">附件回答</p></div>',
      );
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  });
  await page.waitForFunction(() =>
    window.told.some((m) => m.type === "turn" && m.phase === "complete"),
  );
  const done = (await turns(page)).filter((m) => m.phase === "complete");
  assert.equal(done[0].prompt, null);
  assert.equal(done[0].unreadable, true);
  assert.equal(done[0].promptId, "p-attachment");
  await page.close();
});

// #431: retain #509's decided search across all prompts, even when the last
// user unit has no bubble. This unit is constructed, not a live DOM capture.
test("a known request before an unreadable latest user unit is still found", async () => {
  const page = await withTurns(
    prompt(7, "【驿窗送审 h1~send5】\n审核") +
      '<div data-chatgpt-search-unit-key="attachment:0:user" data-chatgpt-search-message-ids="p8"><svg></svg></div>',
  );
  const said = await ask(page, {
    conversation: await page.evaluate(
      () => location.href.split("/c/")[1] ?? null,
    ),
    request: "h1~send5",
    after: "p7",
  });
  assert.deepEqual(
    [said.loaded, said.there, said.promptId, said.unreadable],
    [true, true, "p7", true],
  );
  await page.close();
});

// #548 page check: each thing PostPane reads that a reread cannot find on
// the page is told by name, so a redesign is not taken for ChatGPT being
// slow. A page with all of it says nothing more.
test("asked to read again, a page with everything PostPane reads tells nothing missing", async () => {
  const page = await open();
  const answer = await reread(page);
  assert.equal(answer.told, true);
  assert.equal(answer.missing, undefined);
});

test("asked to read again, a page whose answers or message ids go by another name tells what is missing", async () => {
  const ids = await open(() => {
    const from = "data-chatgpt-search-message-ids";
    for (const node of document.querySelectorAll(`[${from}]`)) {
      node.setAttribute("data-message-ids", node.getAttribute(from));
      node.removeAttribute(from);
    }
  });
  assert.deepEqual((await reread(ids)).missing, ["prompt-ids"]);
  const answers = await open(() => {
    for (const node of document.querySelectorAll(
      '[data-chatgpt-search-unit-key$=":assistant"]',
    ))
      node.setAttribute("data-chatgpt-search-unit-key", "x:9:reply");
  });
  assert.deepEqual((await reread(answers)).missing, ["answers"]);
});

// Not the send button: on the real page an empty composer shows a voice
// button in its place (2026-11-27).
test("asked to read again, a page without the composer tells it is missing, and one with no send button does not", async () => {
  const box = await open(() =>
    document.querySelector(".ProseMirror").classList.remove("ProseMirror"),
  );
  assert.deepEqual((await reread(box)).missing, ["composer"]);
  const voice = await open(() => {
    document.getElementById("slot").type = "button";
    document.getElementById("slot").setAttribute("aria-label", "开始语音");
  });
  assert.equal((await reread(voice)).missing, undefined);
});

test("asked to read again, a page with no turns of the conversation tells they are missing", async () => {
  const page = await open(() => {
    for (const node of document.querySelectorAll("[data-turn-key]"))
      node.remove();
  });
  const answer = await reread(page);
  assert.equal(answer.loaded, false);
  assert.deepEqual(answer.missing, ["turns"]);
});

// #717: loaded again in a minimized window (2026-12-13, #693's third sleep),
// the page drew nothing at all. It says it is not shown, so what it lacks is
// not taken for ChatGPT's page having changed.
test("asked to read again, a page not shown says so with what it lacks", async () => {
  const page = await open(
    `Object.defineProperty(document, "visibilityState", { get: () => "hidden" });
    for (const node of document.querySelectorAll("[data-turn-key]")) node.remove();`,
  );
  const answer = await reread(page);
  assert.deepEqual(
    [answer.loaded, answer.missing, answer.away],
    [false, ["turns"], true],
  );
  // Shown, it does not.
  const shown = await open(() => {
    for (const node of document.querySelectorAll("[data-turn-key]"))
      node.remove();
  });
  assert.equal((await reread(shown)).away, undefined);
});

test("relay recovery: a changed prompt during the stability wait cannot claim the old answer", async () => {
  const page = await open();
  const result = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const prompt = document.querySelector(
          '[data-chatgpt-search-unit-key$=":2:user"]',
        );
        prompt.setAttribute("data-chatgpt-search-message-ids", "original");
        window.listener({ op: "reread" }, {}, resolve);
        prompt.setAttribute("data-chatgpt-search-message-ids", "other");
      }),
  );
  assert.equal(result.told, false);
  assert.ok(!(await turns(page)).some((m) => m.phase === "complete"));
});
test("relay recovery: a stale or broken page during the stability wait never reports success", async () => {
  const page = await open();
  const result = await page.evaluate(
    () =>
      new Promise((resolve) => {
        window.listener({ op: "reread" }, {}, resolve);
        const marker = document.createElement("div");
        marker.className = "text-chatgpt-recovery";
        document.body.append(marker);
      }),
  );
  assert.equal(result.told, false);
  assert.ok(!(await turns(page)).some((m) => m.phase === "complete"));
});

for (const expire of ["writing", "clicking", "never"]) {
  test(
    "send 754: progress contains no words and grants no extra time - " + expire,
    async () => {
      const page = await at("/", () => {
        const box = document.querySelector(".ProseMirror");
        window.limit754 = Date.now() + 20000;
        window.pastes754 = 0;
        box.addEventListener("paste", (e) => {
          window.pastes754++;
          e.preventDefault();
          box.textContent = e.clipboardData.getData("text/plain");
        });
        document.getElementById("slot").addEventListener("click", () => {
          history.pushState({}, "", "/c/6aed31aa-e880-83ee-9327-cd83363c9021");
        });
      });
      const until = await page.evaluate((expire) => {
        const send = chrome.runtime.sendMessage;
        chrome.runtime.sendMessage = (message) => {
          if (message.stage === expire) Date.now = () => window.limit754;
          return send(message);
        };
        return window.limit754;
      }, expire);
      const reply = await command(page, {
        op: "submit",
        conversation: null,
        text: "private",
        target: "https://chatgpt.com/",
        trace: "t754",
        until,
      });
      const state = await page.evaluate(() => ({
        stages: window.told.filter((m) => m.type === "sendStage"),
        sent: window.sent,
        pastes: window.pastes754,
      }));
      const expected =
        expire === "writing" ? ["writing"] : ["writing", "clicking"];
      if (expire === "never") expected.push("clicked");
      assert.deepEqual(
        state.stages,
        expected.map((stage) => ({ type: "sendStage", trace: "t754", stage })),
      );
      assert.equal(state.pastes, expire === "writing" ? 0 : 1);
      assert.equal(state.sent, expire === "never" ? "private" : undefined);
      if (expire !== "never")
        assert.deepEqual(reply, {
          ok: false,
          reason: "timeout",
          pressed: false,
        });
      else assert.equal(reply.ok, true);
      await page.close();
    },
  );
}

// Freeze only the ordinary 400ms sampling timer after a real start. The stop
// mutation must initiate its own 600ms stability check, never bypass it.
for (const change of [
  "label",
  "removed",
  "second copy",
  "new prompt",
  "resumed",
  "brief resume",
]) {
  test(
    "timing 754: bounded stop detection and same-turn evidence - " + change,
    async () => {
      const page = await at("/c/" + OPENED);
      await page.evaluate(() => {
        const slot = document.getElementById("slot");
        slot.type = "button";
        slot.setAttribute("aria-label", "停止");
        document
          .querySelector("main")
          .insertAdjacentHTML(
            "beforeend",
            '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q754"><div data-user-message-bubble>【驿窗送审 test~0】pending</div></div>' +
              '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a754"><p data-d-component="text">complete</p></div>',
          );
      });
      const starts = await turnsWhen(
        page,
        (ms) => ms.some((m) => m.promptId === "q754"),
        3000,
      );
      const start = starts.find(
        (m) => m.phase === "start" && m.promptId === "q754",
      );
      assert.ok(start);
      const edge = await page.evaluate(async (change) => {
        const later = window.setTimeout;
        if (change !== "resumed" && change !== "new prompt")
          window.setTimeout = (run, ms, ...rest) =>
            later(run, ms === 400 ? 30000 : ms, ...rest);
        const slot = document.getElementById("slot");
        if (change === "second copy") {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "afterbegin",
              '<div data-chatgpt-search-unit-key="x:0:user" data-chatgpt-search-message-ids="older"><div data-user-message-bubble>【驿窗送审 test~0】pending</div></div>',
            );
        }
        const chunk = Date.now();
        document.querySelector(
          '[data-chatgpt-search-message-ids="a754"] p',
        ).firstChild.data += "!";
        await new Promise((resolve) => later(resolve, 0));
        const before = Date.now();
        if (change === "removed") slot.remove();
        else {
          if (change === "new prompt")
            document.getElementById("q754").dataset.chatgptSearchMessageIds =
              "other";
          slot.type = "submit";
          slot.setAttribute("aria-label", "发送");
        }
        await new Promise((resolve) => later(resolve, 0));
        return { chunk, before, after: Date.now() };
      }, change);
      assert.ok(!(await turns(page)).some((m) => m.phase === "complete"));
      if (change === "resumed" || change === "brief resume") {
        await page.evaluate(() => {
          const slot = document.getElementById("slot");
          slot.type = "button";
          slot.setAttribute("aria-label", "停止");
        });
        await page.waitForTimeout(change === "resumed" ? 900 : 50);
        assert.ok(!(await turns(page)).some((m) => m.phase === "complete"));
        await page.evaluate(() => {
          const slot = document.getElementById("slot");
          slot.type = "submit";
          slot.setAttribute("aria-label", "发送");
        });
      }
      const all = await turnsWhen(
        page,
        (ms) => ms.some((m) => m.phase === "complete"),
        2500,
      );
      const done = all.filter((m) => m.phase === "complete");
      if (change === "new prompt") {
        assert.ok(
          done.every((m) => !("webWritingAt" in m || "webDoneAt" in m)),
        );
        assert.deepEqual(
          done,
          [],
          "the old answer cannot belong to another prompt",
        );
        assert.equal((await reread(page)).told, false);
        await page.evaluate(() => {
          const slot = document.getElementById("slot");
          slot.type = "button";
          slot.setAttribute("aria-label", "停止");
        });
        const other = await turnsWhen(page, (ms) =>
          ms.some((m) => m.phase === "start" && m.promptId === "other"),
        );
        assert.ok(
          other.some((m) => m.phase === "start" && m.promptId === "other"),
        );
        await page.evaluate(() => {
          const answer = document.querySelector(
            '[data-chatgpt-search-message-ids="a754"]',
          );
          answer.dataset.chatgptSearchMessageIds = "another";
          answer.querySelector("p").textContent = "new answer";
          const slot = document.getElementById("slot");
          slot.type = "submit";
          slot.setAttribute("aria-label", "发送");
        });
        const again = await turnsWhen(
          page,
          (ms) => ms.some((m) => m.phase === "complete"),
          3000,
        );
        assert.deepEqual(
          again
            .filter((m) => m.phase === "complete")
            .map((m) => [m.promptId, m.messageId, m.reply]),
          [["other", "another", "new answer"]],
        );
      } else {
        assert.equal(done.length, 1);
        const [reply] = done;
        assert.equal(reply.reply, "complete!");
        assert.equal(reply.promptId, "q754");
        assert.equal(reply.webCopies, change === "second copy" ? 2 : 1);
        assert.ok(reply.webWritingAt >= start.at);
        assert.ok(reply.webWritingAt >= edge.chunk);
        assert.ok(reply.webWritingAt <= reply.webDoneAt);
        assert.ok(reply.at >= reply.webDoneAt + 590);
        if (change === "resumed" || change === "brief resume") {
          assert.ok(reply.webWritingAt >= edge.after);
          assert.ok(reply.webDoneAt > edge.after);
        } else
          assert.ok(
            reply.webDoneAt >= edge.before && reply.webDoneAt <= edge.after,
          );
      }
      await page.close();
    },
  );
}

test("send 754: only the completed attempt can be read back, without consuming its retry", async () => {
  const page = await at("/", () => {
    document.querySelector("main").replaceChildren();
    window.box754 = document.querySelector(".ProseMirror");
    window.box754.remove();
  });
  const read = (trace) =>
    page.evaluate((trace) => {
      let value;
      window.listener(
        { op: "submitStatus", trace },
        {},
        (result) => (value = result),
      );
      return value;
    }, trace);
  const attempt = {
    op: "submit",
    text: "not public",
    until: Date.now() + 15000,
    conversation: null,
    target: "https://chatgpt.com/",
    retrySince: Date.now(),
    trace: "step1",
  };
  await page.evaluate((attempt) => {
    window.try754 = new Promise((resolve) =>
      window.listener(attempt, {}, resolve),
    );
  }, attempt);
  assert.equal(await read("step1"), null);
  await page.evaluate(() => {
    const box = window.box754;
    box.addEventListener("focus", () => box.replaceWith(box.cloneNode(true)), {
      once: true,
    });
    document.querySelector("form").prepend(box);
  });
  const first = await page.evaluate(() => window.try754);
  assert.ok(first.retryTurn?.key);
  assert.equal(await read("not ours"), null);
  assert.deepEqual(await read("step1"), first);
  assert.deepEqual(await read("step1"), first);
  assert.ok(!JSON.stringify(first).includes(attempt.text));
  const retry = await command(page, {
    ...attempt,
    retryTurn: first.retryTurn,
    trace: "step2",
    until: 0,
  });
  assert.equal(retry.reason, "timeout");
  assert.equal(await read("step1"), null);
  assert.deepEqual(await read("step2"), retry);
  for (const path of scripts) await page.addScriptTag({ path });
  assert.equal(await read("step2"), null);
  await page.close();
});

test("send 754: validate a project on a browser without URL.canParse", async () => {
  const page = await at("/g/g-p-test/project", () => {
    URL.canParse = undefined;
    document.querySelector(".ProseMirror").textContent = "draft";
  });
  const send = (target) =>
    command(page, { op: "submit", text: "test", target, conversation: null });
  assert.equal((await send("not a url")).reason, "other-conversation");
  assert.equal(
    (await send("https://chatgpt.com/g/g-p-test/project")).reason,
    "draft",
  );
  await page.close();
});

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

for (const fault of ["cut", "error", "offline"]) {
  test(
    "stability 754: the last read catches a late " +
      fault +
      " before any ordinary sample",
    async () => {
      const page = await stopping754();
      await page.evaluate((fault) => {
        if (fault === "offline") window.dispatchEvent(new Event("offline"));
        else
          document
            .querySelector("[data-content-search-turn-key]")
            .insertAdjacentHTML(
              "beforeend",
              fault === "cut"
                ? '<i class="text-chatgpt-recovery"></i>'
                : '<aside role="alert">error</aside>',
            );
        for (const run of window.first754) run();
      }, fault);
      const done = (await turns(page)).filter((m) => m.phase === "complete");
      assert.deepEqual(
        done.map((m) => [m.messageId, m.cut, m.webDoneAt]),
        [["a754", true, undefined]],
      );
      const check = await reread(page);
      assert.equal(check.told, false);
      assert.equal(check.stale, true);
      await page.close();
    },
  );
}

for (const pulse of ["label", "test id", "temporary", "handover"]) {
  test(
    "stability 754: one batch of resumed writing cancels the first read - " +
      pulse,
    async () => {
      const page = await stopping754(pulse === "handover");
      await page.evaluate((pulse) => {
        const slot = document.getElementById("slot");
        window.listener(
          { op: "reread" },
          {},
          (status) => (window.reread754 = status),
        );
        window.first754.push(...window.take754(600));
        if (pulse === "temporary") {
          const stop = document.createElement("button");
          stop.dataset.testid = "stop-button";
          slot.after(stop);
          stop.remove();
        } else if (pulse === "test id") {
          slot.dataset.testid = "stop-button";
          delete slot.dataset.testid;
        } else {
          slot.type = "button";
          slot.setAttribute("aria-label", "停止");
          slot.type = "submit";
          slot.setAttribute("aria-label", "发送");
        }
      }, pulse);
      const told = await page.evaluate(() => {
        for (const run of window.first754) run();
        return window.reread754?.told;
      });
      assert.deepEqual(
        (await turns(page)).filter((m) => m.phase === "complete"),
        [],
      );
      assert.equal(told, false);
      await page.evaluate(() => {
        for (const run of window.take754(400)) run();
        for (const run of window.take754(600)) run();
      });
      const done = (await turns(page)).filter((m) => m.phase === "complete");
      assert.deepEqual(
        done.map((m) => [m.promptId, m.messageId, m.webDoneAt]),
        [["q754", "a754", undefined]],
      );
      await page.close();
    },
  );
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
const received754 = (ms) =>
  ms
    .filter((m) => m.phase === "complete")
    .map((m) => [m.promptId, m.messageId, m.cut]);

for (const state of ["streaming", "history", "drawn later"]) {
  test(
    "receipt 754: remember the initial answer even before observing its start - " +
      state,
    async () => {
      const page = await at(
        "/c/" + OPENED,
        (state) => {
          window.history754 = () =>
            document
              .querySelector("main")
              .insertAdjacentHTML(
                "beforeend",
                '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q1"><div data-user-message-bubble>initial</div></div>' +
                  '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a1"><p data-d-component="text">old</p></div>',
              );
          if (state !== "drawn later") window.history754();
          if (state === "streaming") {
            const slot = document.getElementById("slot");
            slot.type = "button";
            slot.setAttribute("aria-label", "停止");
          }
        },
        state,
      );
      if (state === "drawn later") {
        await page.evaluate(() => window.history754());
        await page.waitForTimeout(800);
      }
      await page.evaluate((text) => {
        const unit = document.getElementById("q754");
        unit.dataset.chatgptSearchMessageIds = "q2";
        unit.firstChild.textContent = text;
        const slot = document.getElementById("slot");
        slot.type = "submit";
        slot.setAttribute("aria-label", "发送");
      }, tagged754);
      await page.waitForTimeout(1100);
      const natural = received754(await turns(page));
      const verified = await verify754(page);
      const read = await reread(page);
      assert.deepEqual([natural, verified.ok, read.told], [[], false, false]);
      await page.evaluate(() => {
        const answer = document.getElementById("a754");
        answer.dataset.chatgptSearchMessageIds = "a2";
        answer.firstChild.textContent = "new";
      });
      assert.equal((await verify754(page)).ok, true);
      assert.equal((await reread(page)).told, true);
      assert.ok(
        received754(await turns(page)).every(
          ([q, a]) => q === "q2" && a === "a2",
        ),
      );
      await page.close();
    },
  );
}

test("receipt 754: a confirmed empty stop releases only that prompt for the next unsampled reply", async () => {
  const page = await at("/c/" + OPENED);
  await page.evaluate(() => {
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q1"><div data-user-message-bubble>first</div></div>' +
          '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a1"><p data-d-component="text"></p></div>',
      );
    const slot = document.getElementById("slot");
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
  });
  const phase = (which) => (ms) =>
    ms.some((m) => m.phase === which && m.promptId === "q1");
  assert.ok(phase("start")(await turnsWhen(page, phase("start"), 3000)));
  await page.evaluate(() => {
    const slot = document.getElementById("slot");
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
  });
  assert.ok(phase("stopped")(await turnsWhen(page, phase("stopped"), 5000)));
  await page.evaluate((text) => {
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:6:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
          '<div data-chatgpt-search-unit-key="x:7:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text">new</p></div>',
      );
    document.querySelector(
      '[data-chatgpt-search-message-ids="q2"] div',
    ).textContent = text;
  }, tagged754);
  const natural = received754(await turnsWhen(page, incoming754, 2500));
  const verified = await verify754(page);
  const read = await reread(page);
  assert.deepEqual(
    [natural, verified.ok, read.told],
    [[["q2", "a2", undefined]], true, true],
  );
  await page.evaluate(
    () =>
      (document.querySelector(
        '[data-chatgpt-search-message-ids="a2"]',
      ).dataset.chatgptSearchMessageIds = "a1"),
  );
  assert.equal((await verify754(page)).ok, false);
  assert.equal((await reread(page)).told, false);
  await page.close();
});

for (const scenario of [
  "unchanged",
  "handover",
  "empty until reconnect",
  "id on finish",
]) {
  test(
    "receipt 754: a brief resume cannot clear a cut answer without new words - " +
      scenario,
    async () => {
      const page = await at("/c/" + OPENED);
      await page.evaluate(
        ({ text, scenario }) => {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "beforeend",
              '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q1"><div data-user-message-bubble></div></div>' +
                '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a1"><p data-d-component="text">part</p></div>',
            );
          document.querySelector(
            '[data-chatgpt-search-message-ids="q1"] div',
          ).textContent = text;
          window.answer754 = document.querySelector(
            '[data-chatgpt-search-message-ids="a1"]',
          );
          if (scenario === "empty until reconnect")
            window.answer754.firstChild.textContent = "";
          if (scenario === "id on finish")
            window.answer754.removeAttribute("data-chatgpt-search-message-ids");
          window.toggle754 = (writing) => {
            const slot = document.getElementById("slot");
            slot.type = writing ? "button" : "submit";
            slot.setAttribute("aria-label", writing ? "停止" : "发送");
          };
          window.toggle754(true);
        },
        { text: tagged754, scenario },
      );
      const started = (ms) =>
        ms.some((m) => m.phase === "start" && m.promptId === "q1");
      assert.ok(started(await turnsWhen(page, started, 3000)));
      await page.evaluate(() => {
        window.dispatchEvent(new Event("offline"));
        window.toggle754(false);
      });
      await page.waitForTimeout(200);
      await page.evaluate(() => {
        window.answer754.firstChild.textContent = "part";
        window.dispatchEvent(new Event("online"));
        window.toggle754(true);
      });
      if (scenario === "handover")
        await page.addScriptTag({ path: scripts[1] });
      await page.waitForTimeout(50);
      await page.evaluate(() => {
        window.answer754.dataset.chatgptSearchMessageIds = "a1";
        window.toggle754(false);
      });
      const natural = received754(await turnsWhen(page, incoming754, 3000));
      const verified = await verify754(page);
      const read = await reread(page);
      assert.deepEqual(
        [natural, verified.ok, read.told, read.stale],
        [[["q1", "a1", true]], false, false, true],
      );
      await page.evaluate(() => {
        document.querySelector(
          '[data-chatgpt-search-message-ids="a1"] p',
        ).textContent += " completed";
        window.toggle754(true);
      });
      await page.waitForTimeout(700);
      await page.evaluate(() => window.toggle754(false));
      const all = await turnsWhen(
        page,
        (ms) => received754(ms).length === 2,
        3000,
      );
      assert.deepEqual(received754(all), [
        ["q1", "a1", true],
        ["q1", "a1", undefined],
      ]);
      assert.equal((await verify754(page)).ok, true);
      await page.close();
    },
  );
}

for (const edge of ["verify", "stop", "empty stop"]) {
  test("receipt 754: retain the first answer id seen at " + edge, async () => {
    const page = await at(
      "/c/" + OPENED,
      ({ edge, text }) => {
        const slot = document.getElementById("slot");
        const main = document.querySelector("main");
        window.start754 = () => {
          main.insertAdjacentHTML(
            "beforeend",
            '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q1"><div data-user-message-bubble></div></div>',
          );
          document.getElementById("q754").firstChild.textContent = text;
          slot.type = "button";
          slot.setAttribute("aria-label", "停止");
        };
        if (edge !== "empty stop") window.start754();
      },
      { edge, text: tagged754 },
    );
    const now = Date.now();
    await page.clock.install({ time: new Date(now) });
    await page.clock.pauseAt(new Date(now + 2000));
    if (edge === "empty stop") {
      await page.evaluate(() => window.start754());
      await page.clock.runFor(400);
      assert.ok(
        (await turns(page)).some(
          (m) => m.phase === "start" && m.promptId === "q1",
        ),
      );
    } else await page.clock.runFor(100);
    await page.evaluate((edge) => {
      document
        .querySelector("main")
        .insertAdjacentHTML(
          "beforeend",
          '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a1"><p data-d-component="text"></p></div>',
        );
      if (edge !== "empty stop")
        document.getElementById("a754").firstChild.textContent = "old";
      window.stop754 = () => {
        const slot = document.getElementById("slot");
        slot.type = "submit";
        slot.setAttribute("aria-label", "发送");
      };
      if (edge !== "verify") window.stop754();
    }, edge);
    if (edge === "verify") {
      // The receipt sees a1 before the first 400 ms sample.
      assert.deepEqual(await verify754(page), { ok: true, promptId: "q1" });
    } else if (edge === "stop") {
      // Change the prompt inside the stop edge's 600 ms stability window.
      await page.clock.runFor(100);
    } else {
      await page.clock.runFor(2600);
      assert.ok(
        (await turns(page)).some(
          (m) => m.phase === "stopped" && m.promptId === "q1",
        ),
      );
    }
    await page.evaluate(() => {
      document.getElementById("q754").dataset.chatgptSearchMessageIds = "q2";
      document.getElementById("a754").firstChild.textContent = "old";
      window.stop754();
    });
    await page.clock.runFor(1100);
    await page.clock.resume();
    const natural = received754(await turns(page));
    const verified = await verify754(page);
    const read = await reread(page);
    assert.deepEqual([natural, verified.ok, read.told], [[], false, false]);
    await page.evaluate(() => {
      const answer = document.getElementById("a754");
      answer.dataset.chatgptSearchMessageIds = "a2";
      answer.firstChild.textContent = "new";
    });
    assert.deepEqual(received754(await turnsWhen(page, incoming754, 3000)), [
      ["q2", "a2", undefined],
    ]);
    assert.equal((await verify754(page)).ok, true);
    assert.equal((await reread(page)).told, true);
    await page.close();
  });
}

for (const replacement of [null, "a2"]) {
  test(
    "receipt 754: a cut fragment remains suspect after losing its id - " +
      (replacement ?? "missing"),
    async () => {
      const page = await at("/c/" + OPENED);
      const now = Date.now();
      await page.clock.install({ time: now });
      await page.clock.pauseAt(now + 1000);
      await page.evaluate((text) => {
        document
          .querySelector("main")
          .insertAdjacentHTML(
            "beforeend",
            '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q1"><div data-user-message-bubble></div></div>' +
              '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a1"><p data-d-component="text">part</p></div>',
          );
        document.querySelector(
          '[data-chatgpt-search-message-ids="q1"] div',
        ).textContent = text;
        window.toggle754 = (writing) => {
          const slot = document.getElementById("slot");
          slot.type = writing ? "button" : "submit";
          slot.setAttribute("aria-label", writing ? "停止" : "发送");
        };
        window.toggle754(true);
      }, tagged754);
      await page.clock.runFor(400);
      assert.ok(
        (await turns(page)).some(
          (m) => m.phase === "start" && m.promptId === "q1",
        ),
      );
      await page.evaluate(() => {
        window.dispatchEvent(new Event("offline"));
        window.toggle754(false);
      });
      await page.clock.runFor(200);
      await page.evaluate(() => {
        window.dispatchEvent(new Event("online"));
        window.toggle754(true);
      });
      await page.clock.runFor(50);
      await page.evaluate((id) => {
        const answer = document.getElementById("a754");
        if (id) answer.dataset.chatgptSearchMessageIds = id;
        else delete answer.dataset.chatgptSearchMessageIds;
        window.toggle754(false);
      }, replacement);
      await page.clock.runFor(600);
      const natural = received754(await turns(page));
      await page.clock.resume();
      const verified = await verify754(page);
      const read = await reread(page);
      assert.deepEqual(
        [natural, verified.ok, read.told, read.stale],
        [[["q1", replacement, true]], false, false, true],
      );
      await page.evaluate(() => {
        const answer = document.getElementById("a754");
        answer.dataset.chatgptSearchMessageIds = "a1";
        answer.firstChild.textContent += " completed";
        window.toggle754(true);
      });
      await page.waitForTimeout(700);
      await page.evaluate(() => window.toggle754(false));
      const all = await turnsWhen(
        page,
        (ms) => received754(ms).length === 2,
        3000,
      );
      assert.deepEqual(received754(all), [
        ["q1", replacement, true],
        ["q1", "a1", undefined],
      ]);
      assert.equal((await verify754(page)).ok, true);
      assert.equal((await reread(page)).told, true);
      await page.close();
    },
  );
}

test("receipt 754: a known old answer cannot vouch for a fresh copy in another tab", async () => {
  const page = await at("/c/" + OPENED, () => {
    const turn = document.querySelector(
      '[data-chatgpt-search-unit-key$=":2:user"]',
    );
    turn.dataset.chatgptSearchMessageIds = "old";
  });
  try {
    await page.evaluate(() => {
      const turn = document.querySelector(
        '[data-chatgpt-search-unit-key$=":2:user"]',
      );
      turn.dataset.chatgptSearchMessageIds = "new";
      const slot = document.getElementById("slot");
      slot.type = "button";
      slot.setAttribute("aria-label", "停止");
    });
    const untrusted = await reread(page);
    assert.equal(untrusted.streaming, true);
    assert.equal(untrusted.promptId, "new");
    assert.deepEqual(untrusted.progress, { id: null, chars: 0 });
    await page.evaluate(() => {
      const reply = document.querySelector(
        '[data-chatgpt-search-unit-key$=":3:assistant"]',
      );
      reply.dataset.chatgptSearchMessageIds = "fresh";
    });
    const fresh = await reread(page);
    assert.equal(fresh.progress.id, "fresh");
    assert.ok(fresh.progress.chars > 0);
  } finally {
    await page.close();
  }
});

for (const mode of ["same node", "same unit", "changed key", "new unit"]) {
  test("receipt 754: a missing answer id on the " + mode, async () => {
    const page = await at(
      "/c/" + OPENED,
      (text) => {
        document
          .querySelector("main")
          .insertAdjacentHTML(
            "beforeend",
            '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q1"><div data-user-message-bubble></div></div>',
          );
        document.getElementById("q754").firstChild.textContent = text;
        const slot = document.getElementById("slot");
        slot.type = "button";
        slot.setAttribute("aria-label", "停止");
        window.stop754 = () => {
          slot.type = "submit";
          slot.setAttribute("aria-label", "发送");
        };
      },
      tagged754,
    );
    const now = Date.now();
    await page.clock.install({ time: new Date(now) });
    await page.clock.pauseAt(new Date(now + 2000));
    await page.clock.runFor(100);
    await page.evaluate((mode) => {
      document
        .querySelector("main")
        .insertAdjacentHTML(
          "beforeend",
          '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a1"><p data-d-component="text">old</p></div>',
        );
      if (mode === "same unit") window.stop754();
    }, mode);
    // The first read is either the stop edge or a receipt before sampling.
    if (mode === "same unit") await page.clock.runFor(100);
    else assert.deepEqual(await verify754(page), { ok: true, promptId: "q1" });
    await page.evaluate(() => {
      document.getElementById("q754").dataset.chatgptSearchMessageIds = "q2";
    });
    assert.equal((await verify754(page)).ok, false);
    await page.evaluate((mode) => {
      const old = document.getElementById("a754");
      if (mode === "new unit") {
        old.outerHTML =
          '<div data-chatgpt-search-unit-key="x:7:assistant"><p data-d-component="text">new</p></div>';
      } else {
        old.removeAttribute("data-chatgpt-search-message-ids");
        if (mode === "changed key")
          old.dataset.chatgptSearchUnitKey = "x:9:assistant";
        if (mode === "same unit") old.replaceWith(old.cloneNode(true));
      }
      window.stop754();
    }, mode);
    await page.clock.runFor(1100);
    await page.clock.resume();
    const check = async () => [
      received754(await turns(page)),
      (await verify754(page)).ok,
      (await reread(page)).told,
    ];
    if (mode === "new unit") {
      assert.deepEqual(await check(), [[["q2", null, undefined]], true, true]);
    } else {
      assert.deepEqual(await check(), [[], false, false]);
      await page.evaluate(() => {
        document.getElementById("a754").dataset.chatgptSearchMessageIds = "a1";
      });
      await page.waitForTimeout(1100);
      assert.deepEqual(await check(), [[], false, false]);
      await page.evaluate(() => {
        const answer = document.getElementById("a754");
        answer.dataset.chatgptSearchMessageIds = "a2";
        answer.firstChild.textContent = "new";
      });
      await turnsWhen(page, incoming754, 3000);
      assert.deepEqual(await check(), [[["q2", "a2", undefined]], true, true]);
    }
    await page.close();
  });
}

for (const edge of [
  "failed read",
  "handover",
  "writing sample",
  "visible conflict",
  "resume conflict",
  "resume handover",
]) {
  test(
    "receipt 754: a partial redraw cannot steal the pending answer - " + edge,
    async () => {
      const resume = edge.startsWith("resume");
      const page = await at(
        "/c/" + OPENED,
        (resume) => {
          document.querySelector(
            '[data-chatgpt-search-unit-key$=":2:user"]',
          ).dataset.chatgptSearchMessageIds = resume ? "q0" : "q1";
          document.querySelector(
            '[data-chatgpt-search-unit-key$=":3:assistant"]',
          ).dataset.chatgptSearchMessageIds = "a1";
        },
        resume,
      );
      try {
        const now = Date.now();
        await page.clock.install({ time: new Date(now) });
        await page.clock.pauseAt(new Date(now + 2000));
        await page.evaluate((text) => {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "beforeend",
              '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>',
            );
          document.getElementById("q754").firstChild.textContent = text;
          const slot = document.getElementById("slot");
          slot.type = "button";
          slot.setAttribute("aria-label", "停止");
        }, tagged754);
        await page.clock.runFor(400);
        const starts = async () =>
          (await turns(page))
            .filter((m) => m.phase === "start")
            .map((m) => m.promptId);
        assert.deepEqual(await starts(), ["q2"]);
        if (resume) {
          await page.evaluate(() => {
            const slot = document.getElementById("slot");
            slot.type = "submit";
            slot.setAttribute("aria-label", "发送");
          });
          await page.clock.runFor(300);
        }
        const partial = await page.evaluate(() => {
          document.querySelector(
            '[data-chatgpt-search-unit-key$=":2:user"]',
          ).dataset.chatgptSearchMessageIds = "q1";
          const main = document.querySelector("main");
          window.question754 = document.getElementById("q754");
          window.question754.remove();
          main.style.cssText = "height:200px;overflow-y:auto";
          main.insertAdjacentHTML(
            "beforeend",
            '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text"></p></div><div id="room754" style="height:3000px"></div>',
          );
          const p = window.PostPanePage;
          return [
            p.behind(document),
            p.lastPromptId(document),
            p.lastReply(document)?.messageId,
          ];
        });
        assert.deepEqual(partial, [true, "q1", "a2"]);
        const check = () =>
          reread(page, {
            op: "rereadSame",
            verifyOnly: true,
            conversation: OPENED,
            promptId: "q2",
            progress: { id: "a2", chars: 3 },
          });
        if (resume || edge === "visible conflict") {
          await page.evaluate(() => {
            document.getElementById("room754").style.height = "0px";
            document.querySelector("main").style.cssText = "";
          });
          assert.equal(
            await page.evaluate(() => window.PostPanePage.behind(document)),
            false,
          );
          if (resume) {
            await page.evaluate(() => {
              const slot = document.getElementById("slot");
              slot.type = "button";
              slot.setAttribute("aria-label", "停止");
            });
            if (edge === "resume handover")
              await page.addScriptTag({ path: scripts[1] });
          } else assert.equal((await check()).ok, false);
          await page.clock.runFor(400);
        } else if (edge === "writing sample") await page.clock.runFor(400);
        else {
          assert.equal((await check()).ok, false);
          if (edge === "handover")
            await page.addScriptTag({ path: scripts[1] });
        }
        await page.clock.runFor(100);
        assert.ok(!(await starts()).includes("q1"));
        await page.evaluate(() => {
          const answer = document.getElementById("a754");
          answer.before(window.question754);
          answer.firstChild.textContent = "new";
          document.getElementById("room754").remove();
          document.querySelector("main").style.cssText = "";
          const slot = document.getElementById("slot");
          slot.type = "submit";
          slot.setAttribute("aria-label", "发送");
        });
        await page.clock.runFor(1100);
        await page.clock.resume();
        const natural = received754(await turns(page));
        const verified = await verify754(page);
        const copy = (await check()).verified;
        const read = await reread(page);
        assert.deepEqual(
          [
            natural,
            verified.ok,
            read.told,
            copy?.promptId,
            copy?.messageId,
            copy?.reply,
          ],
          [[["q2", "a2", undefined]], true, true, "q2", "a2", "new"],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of ["early button", "fast handover", 600, 2600, "handover"]) {
  test(
    "receipt 754: the next answer after an empty stop - " + edge,
    async () => {
      const page = await at("/c/" + OPENED);
      try {
        const now = Date.now();
        await page.clock.install({ time: new Date(now) });
        await page.clock.pauseAt(new Date(now + 2000));
        const tick = (ms) => page.clock.runFor(ms);
        await page.evaluate(() => {
          const slot = document.getElementById("slot");
          window.toggle754 = (writing) => {
            slot.type = writing ? "button" : "submit";
            slot.setAttribute("aria-label", writing ? "停止" : "发送");
          };
          window.add754 = (n, text) => {
            document
              .querySelector("main")
              .insertAdjacentHTML(
                "beforeend",
                `<div id="q${n}" data-chatgpt-search-unit-key="x:${2 * n + 2}:user" data-chatgpt-search-message-ids="q${n}"><div data-user-message-bubble></div></div>` +
                  `<div id="a${n}" data-chatgpt-search-unit-key="x:${2 * n + 3}:assistant" data-chatgpt-search-message-ids="a${n}"><p data-d-component="text">${n === 1 ? "" : "new"}</p></div>`,
              );
            document.getElementById("q" + n).firstChild.textContent = text;
          };
          window.add754(1, "first");
          window.toggle754(true);
        });
        const prompts = async (phase) =>
          (await turns(page))
            .filter((m) => m.phase === phase)
            .map((m) => m.promptId);
        await tick(400);
        assert.deepEqual(await prompts("start"), ["q1"]);
        await page.evaluate(() => window.toggle754(false));
        const fast = edge === "fast handover";
        const writing = edge === "early button" || fast;
        if (writing) {
          // The next stop control is visible before its prompt.
          await tick(fast ? 300 : 2300);
          await page.evaluate(() => window.toggle754(true));
          await tick(fast ? 100 : 500);
        } else {
          const at = edge === "handover" ? 600 : edge;
          await tick(at - 100);
          const behind = (away) =>
            page.evaluate((away) => {
              const main = document.querySelector("main");
              main.style.cssText = away ? "height:200px;overflow-y:auto" : "";
              if (away)
                main.insertAdjacentHTML(
                  "beforeend",
                  '<div id="room754" style="height:3000px"></div>',
                );
              else document.getElementById("room754").remove();
              return window.PostPanePage.behind(document);
            }, away);
          assert.equal(await behind(true), true);
          await tick(200);
          assert.deepEqual(await prompts("stopped"), []);
          assert.equal(await behind(false), false);
          if (edge === "handover")
            await page.addScriptTag({ path: scripts[1] });
          await tick(6600);
        }
        const stops = await prompts("stopped");
        await page.evaluate((text) => window.add754(2, text), tagged754);
        if (writing) {
          await tick(fast ? 50 : 400);
          await page.evaluate(() => window.toggle754(false));
          if (fast) await page.addScriptTag({ path: scripts[1] });
        }
        await tick(3500);
        const natural = received754(await turns(page));
        await page.clock.resume();
        const check = async (id) => {
          const [verified, read, copy] = await Promise.all([
            verify754(page),
            reread(page),
            reread(page, {
              op: "rereadSame",
              verifyOnly: true,
              conversation: OPENED,
              promptId: "q2",
              progress: { id, chars: 3 },
            }),
          ]);
          return [verified.ok, read.told, copy.verified?.messageId];
        };
        const arrived = await check("a2");
        await page.evaluate(() => {
          document.getElementById("a2").dataset.chatgptSearchMessageIds = "a1";
        });
        assert.deepEqual(await check("a1"), [false, false, undefined]);
        assert.deepEqual(
          [stops, natural, arrived],
          [
            writing ? [] : ["q1"],
            [["q2", "a2", undefined]],
            [true, true, "a2"],
          ],
        );
      } finally {
        await page.close();
      }
    },
  );
}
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

for (const view of [
  "behind",
  "other prompt",
  "handover",
  "id lost",
  "id changed",
  "detached",
  "detached handover",
  "detached old prompt",
]) {
  test("receipt 754: a partial view cannot erase a cut - " + view, async () => {
    const page = await redraw754(false);
    try {
      await page.evaluate((text) => {
        document
          .querySelector("main")
          .insertAdjacentHTML(
            "beforeend",
            '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
              '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text">part</p></div>',
          );
        document.getElementById("q754").firstChild.textContent = text;
        window.toggle754(true);
      }, tagged754);
      await page.clock.runFor(400);
      assert.ok(
        (await turns(page)).some(
          (m) => m.phase === "start" && m.promptId === "q2",
        ),
      );
      if (view.endsWith("handover"))
        await page.addScriptTag({ path: scripts[1] });
      const behind = view !== "other prompt" && view !== "detached old prompt";
      const detached = view.startsWith("detached");
      const partial = await page.evaluate(
        ({ behind, detached }) => {
          const main = document.querySelector("main");
          window.current754 = document.getElementById("q754");
          if (behind) {
            main.style.cssText = "height:200px;overflow-y:auto";
            main.insertAdjacentHTML(
              "beforeend",
              '<div id="room754" style="height:3000px"></div>',
            );
          } else window.current754.remove();
          window.answer754 = document.getElementById("a754");
          if (detached) window.answer754.remove();
          window.dispatchEvent(new Event("offline"));
          window.toggle754(false);
          const p = window.PostPanePage;
          return [
            p.behind(document),
            p.lastPromptId(document),
            p.lastReply(document).messageId,
          ];
        },
        { behind, detached },
      );
      assert.deepEqual(partial, [
        behind,
        behind ? "q2" : "q1",
        detached ? "a1" : "a2",
      ]);
      await page.clock.runFor(200);
      await page.evaluate(() => {
        window.dispatchEvent(new Event("online"));
        window.toggle754(true);
      });
      await page.clock.runFor(50);
      const id =
        view === "id lost" ? null : view === "id changed" ? "a3" : "a2";
      await page.evaluate((id) => {
        document.querySelector("main").style.cssText = "";
        document.getElementById("room754")?.remove();
        const answer = window.answer754;
        if (!answer.isConnected) document.querySelector("main").append(answer);
        if (!window.current754.isConnected) answer.before(window.current754);
        if (id) answer.dataset.chatgptSearchMessageIds = id;
        else delete answer.dataset.chatgptSearchMessageIds;
        window.toggle754(false);
      }, id);
      await page.clock.runFor(600);
      await page.clock.resume();
      const natural = received754(await turns(page));
      const verified = await verify754(page);
      const copy = await reread(page, {
        op: "rereadSame",
        verifyOnly: true,
        conversation: OPENED,
        promptId: "q2",
        progress: { id: id ?? "a2", chars: 4 },
      });
      const read = await reread(page);
      assert.deepEqual(
        [natural, verified.ok, !!copy.verified, read.told, read.stale],
        [[["q2", id, true]], false, false, false, true],
      );
    } finally {
      await page.close();
    }
  });
}

for (const first of ["node", "key"]) {
  for (const mode of ["usual", "handover", "prompt missing", "one batch"]) {
    test(
      "receipt 754: keep old ownership across two redraws - " +
        first +
        " " +
        mode,
      async () => {
        const page = await redraw754(true);
        try {
          await page.evaluate(
            ({ text, first, mode }) => {
              window.question754.dataset.chatgptSearchMessageIds = "q2";
              window.question754.querySelector(
                "[data-user-message-bubble]",
              ).textContent = text;
              window.change754 = (what) => {
                const old = document.getElementById("old754");
                if (what === "node") old.replaceWith(old.cloneNode(true));
                else old.dataset.chatgptSearchUnitKey = "x:7:assistant";
              };
              delete document.querySelector(
                '[data-chatgpt-search-message-ids="a1"]',
              ).dataset.chatgptSearchMessageIds;
              window.change754(first);
              if (mode === "prompt missing")
                delete window.question754.dataset.chatgptSearchMessageIds;
              if (mode === "one batch") {
                window.change754(first === "node" ? "key" : "node");
                window.toggle754(false);
              }
            },
            { text: tagged754, first, mode },
          );
          await page.clock.runFor(400);
          if (mode === "handover")
            await page.addScriptTag({ path: scripts[1] });
          if (mode !== "one batch")
            await page.evaluate((first) => {
              window.question754.dataset.chatgptSearchMessageIds = "q2";
              window.change754(first === "node" ? "key" : "node");
              window.toggle754(false);
            }, first);
          await page.clock.runFor(1100);
          await page.clock.resume();
          assert.deepEqual(
            [
              received754(await turns(page)),
              (await verify754(page)).ok,
              (await reread(page)).told,
            ],
            [[], false, false],
          );
        } finally {
          await page.close();
        }
      },
    );
  }
}

for (const order of ["nki", "kni", "nik", "kin"]) {
  for (const batch of [false, true]) {
    test(
      "receipt 754: losing the old answer id during redraw - " +
        order +
        (batch ? " one batch" : ""),
      async () => {
        const page = await redraw754(true);
        try {
          await page.evaluate((text) => {
            window.question754.dataset.chatgptSearchMessageIds = "q2";
            window.question754.firstChild.textContent = text;
            window.change754 = (sequence) => {
              for (const key of sequence) {
                const answer = document.getElementById("old754");
                if (key === "n") answer.replaceWith(answer.cloneNode(true));
                if (key === "k")
                  answer.dataset.chatgptSearchUnitKey = "x:7:assistant";
                if (key === "i") delete answer.dataset.chatgptSearchMessageIds;
              }
            };
          }, tagged754);
          for (const step of batch ? [order] : [...order]) {
            await page.evaluate((step) => window.change754(step), step);
            await page.clock.runFor(50);
          }
          await page.evaluate(() => window.toggle754(false));
          await page.clock.runFor(1100);
          await page.clock.resume();
          assert.deepEqual(
            [
              received754(await turns(page)),
              (await verify754(page)).ok,
              (await reread(page)).told,
            ],
            [[], false, false],
          );
        } finally {
          await page.close();
        }
      },
    );
  }
}

for (const edge of [
  "button first",
  "same batch",
  "button last",
  "handover",
  "route",
  "route handover",
  "home",
]) {
  test(
    "receipt 754: a fresh pair replaces a pending turn - " + edge,
    async () => {
      const route = edge.startsWith("route");
      const home = edge === "home";
      const page = await at(
        home ? "/" : "/c/" + (route ? OPENED.slice(0, -1) + "2" : OPENED),
      );
      try {
        const now = Date.now();
        await page.clock.install({ time: new Date(now) });
        await page.clock.pauseAt(new Date(now + 2000));
        const tick = (ms) => page.clock.runFor(ms);
        await page.evaluate((text) => {
          const slot = document.getElementById("slot");
          window.writing754 = (on) => {
            slot.type = on ? "button" : "submit";
            slot.setAttribute("aria-label", on ? "停止" : "发送");
          };
          window.pair754 = (n, reuse = false) => {
            if (!reuse) {
              document
                .querySelector("main")
                .insertAdjacentHTML(
                  "beforeend",
                  `<div data-chatgpt-search-unit-key="x:${4 + 2 * n}:user"><div data-user-message-bubble></div></div>` +
                    `<div data-chatgpt-search-unit-key="x:${5 + 2 * n}:assistant"><p data-d-component="text"></p></div>`,
                );
              window.answer754 =
                document.querySelector("main").lastElementChild;
            }
            const q = window.answer754.previousElementSibling;
            q.dataset.chatgptSearchMessageIds = "q" + n;
            q.firstChild.textContent = n === 2 ? text : "earlier";
            window.answer754.dataset.chatgptSearchMessageIds = "a" + n;
            window.answer754.firstChild.textContent = ["history", "", "new"][n];
          };
        }, tagged754);
        if (!home) {
          await page.evaluate(() => {
            window.pair754(1);
            window.writing754(true);
          });
          await tick(400);
          assert.ok(
            (await turns(page)).some(
              (m) => m.phase === "start" && m.promptId === "q1",
            ),
          );
          await page.evaluate(() => window.writing754(false));
          await tick(200);
          if (edge === "button first")
            await page.evaluate(() => window.writing754(true));
          await tick(100);
        }
        if (route) {
          await page.evaluate((id) => {
            history.pushState({}, "", "/c/" + id);
            window.answer754.previousElementSibling.remove();
            window.answer754.remove();
            window.pair754(0);
          }, OPENED);
          if (edge === "route handover")
            await page.addScriptTag({ path: scripts[1] });
          await tick(1500);
          assert.deepEqual(received754(await turns(page)), []);
        }
        await page.evaluate(
          ({ reuse, late }) => {
            window.pair754(2, reuse);
            if (!late) window.writing754(true);
          },
          { reuse: !route && !home, late: edge === "button last" },
        );
        if (edge === "button last") {
          await tick(50);
          await page.evaluate(() => window.writing754(true));
        }
        if (edge === "handover") await page.addScriptTag({ path: scripts[1] });
        await tick(500);
        if (home) {
          await page.evaluate((id) => {
            history.pushState({}, "", "/c/" + id);
            window.answer754.firstChild.textContent = "new";
          }, OPENED);
          await tick(400);
        }
        await page.evaluate(() => window.writing754(false));
        await tick(3500);
        const natural = received754(await turns(page));
        await page.clock.resume();
        const check = async (id) => {
          const [verified, read, copy] = await Promise.all([
            verify754(page),
            reread(page),
            reread(page, {
              op: "rereadSame",
              verifyOnly: true,
              conversation: OPENED,
              promptId: "q2",
              progress: { id, chars: 3 },
            }),
          ]);
          return [verified.ok, read.told, copy.verified?.messageId];
        };
        const arrived = await check("a2");
        if (!home) {
          await page.evaluate(() => {
            window.answer754.dataset.chatgptSearchMessageIds = "a1";
          });
          assert.deepEqual(await check("a1"), [false, false, undefined]);
        }
        assert.deepEqual(
          [natural, arrived],
          [[["q2", "a2", undefined]], [true, true, "a2"]],
        );
      } finally {
        await page.close();
      }
    },
  );
}
for (const edge of ["verify", "reread", "stop", "history", "history reused"]) {
  test(
    "receipt 754: a cut keeps only this turn's latest read - " + edge,
    async () => {
      const page = await redraw754(false);
      const history = edge.startsWith("history");
      try {
        await page.evaluate((text) => {
          const main = document.querySelector("main");
          main.insertAdjacentHTML(
            "beforeend",
            '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
              '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text">part</p></div>',
          );
          document.getElementById("q754").firstChild.textContent = text;
          window.toggle754(true);
        }, tagged754);
        await page.clock.runFor(400);
        assert.ok(
          (await turns(page)).some(
            (m) => m.phase === "start" && m.promptId === "q2",
          ),
        );
        await page.clock.runFor(50);
        if (!history) {
          await page.evaluate(
            () =>
              (document.querySelector("#a754 p").textContent =
                "part continued"),
          );
          if (edge === "verify")
            assert.deepEqual(await verify754(page), {
              ok: true,
              promptId: "q2",
            });
          if (edge === "reread")
            assert.deepEqual((await reread(page)).progress, {
              id: "a2",
              chars: 14,
            });
          if (edge === "stop")
            await page.evaluate(() => window.toggle754(false));
        }
        const visible = await page.evaluate((history) => {
          const main = document.querySelector("main");
          window.recent754 = Array.from(main.children);
          if (history) {
            main.replaceChildren(main.firstElementChild);
            main.querySelector(
              '[data-chatgpt-search-unit-key$=":user"]',
            ).dataset.chatgptSearchMessageIds = "q0";
            const old = main.querySelector(
              '[data-chatgpt-search-unit-key$=":assistant"]',
            );
            old.dataset.chatgptSearchMessageIds = "a0";
            old.querySelector("p").textContent = "0".repeat(18);
          } else document.getElementById("a754").remove();
          main.style.cssText = "height:200px;overflow-y:auto";
          main.insertAdjacentHTML(
            "beforeend",
            '<div style="height:3000px"></div>',
          );
          window.dispatchEvent(new Event("offline"));
          window.toggle754(false);
          const p = window.PostPanePage;
          return [
            p.behind(document),
            p.lastPromptId(document),
            p.lastReply(document).messageId,
          ];
        }, history);
        assert.deepEqual(
          visible,
          history ? [true, "q0", "a0"] : [true, "q2", "a1"],
        );
        await page.clock.runFor(200);
        if (edge === "history reused")
          await page.evaluate(() => {
            const main = document.querySelector("main");
            main.style.cssText = "";
            main.querySelector(
              '[data-chatgpt-search-unit-key$=":user"]',
            ).dataset.chatgptSearchUnitKey = "x:4:user";
          });
        await page.evaluate(() => {
          window.dispatchEvent(new Event("online"));
          window.toggle754(true);
        });
        await page.clock.runFor(50);
        await page.evaluate((history) => {
          const main = document.querySelector("main");
          main.style.cssText = "";
          // Remove the transient history. Leaving it in the first
          // slot would put q2's key before q1 in conversation order.
          main.replaceChildren(...window.recent754.slice(history ? 1 : 0));
          if (history)
            document.querySelector("#a754 p").textContent = "part done";
          window.toggle754(false);
        }, history);
        assert.equal(
          await page.evaluate(() => window.PostPanePage.lastPromptId(document)),
          "q2",
        );
        await page.clock.runFor(600);
        await page.clock.resume();
        const natural = received754(await turns(page));
        const verified = await verify754(page);
        const copy = await reread(page, {
          op: "rereadSame",
          verifyOnly: true,
          conversation: OPENED,
          promptId: "q2",
          progress: { id: "a2", chars: 4 },
        });
        const read = await reread(page);
        assert.deepEqual(
          [natural, verified.ok, copy.verified?.reply, read.told],
          [
            [["q2", "a2", history ? undefined : true]],
            history,
            history ? "part done" : undefined,
            history,
          ],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "state",
  "takeover",
  "sample",
  "continued writing",
  "old page",
  "old page takeover",
  "old page growing",
]) {
  test(
    "receipt 754: a stop control outlives its conversation - " + edge,
    async () => {
      const page = await at("/c/" + OPENED);
      try {
        const start = Date.now();
        await page.clock.install({ time: new Date(start) });
        await page.clock.pauseAt(new Date(start + 2000));
        await page.evaluate(() => {
          const slot = document.getElementById("slot");
          slot.type = "button";
          slot.setAttribute("aria-label", "停止");
          window.pair754 = (id, n) => {
            document.querySelector("main").innerHTML =
              `<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q${id}"><div data-user-message-bubble>test</div></div>` +
              `<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a${id}"><p id="text754" data-d-component="text">${n}</p></div>`;
          };
          window.pair754(1, "unfinished");
        });
        await page.clock.runFor(400);
        assert.ok(
          (await turns(page)).some(
            (m) => m.phase === "start" && m.promptId === "q1",
          ),
        );
        await page.evaluate((edge) => {
          history.pushState({}, "", "/c/6aed31aa-e880-83ee-9327-cd83363c9022");
          if (!edge.startsWith("old page")) window.pair754(0, "history");
        }, edge);
        if (edge === "state") await command(page, { op: "state" });
        if (edge.endsWith("takeover"))
          await page.addScriptTag({ path: scripts[1] });
        await page.clock.runFor(edge === "state" ? 100 : 500);
        await page.evaluate(
          (more) => {
            if (more)
              document.getElementById("text754").textContent += " continued";
            const slot = document.getElementById("slot");
            slot.type = "submit";
            slot.setAttribute("aria-label", "发送");
          },
          edge === "continued writing" || edge === "old page growing",
        );
        await page.clock.runFor(1600);
        assert.deepEqual(
          received754(await turns(page)),
          edge === "continued writing" ? [["q0", "a0", undefined]] : [],
        );
      } finally {
        await page.close();
      }
    },
  );
}
