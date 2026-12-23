// #782: a project's conversation opened at `/c/<id>` is moved by the site to
// its project's address within 3 seconds of loading, and the page it drew
// first stays before the one shown, not displayed (real site, 2026-12-23):
// two `main`s, each with its turns and its composer. Words put in the copy
// go in, and its send button never comes.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../page.js", import.meta.url));
const TEXT = "【驿窗送审 h1~send2】\n第二轮";
const LIMIT = "由于受到临时限制，此聊天暂时无法加载。请稍后重试。";

const turns = (answer = "上一轮回信") => `
  <div data-content-search-turn-key="t1">
    <div data-chatgpt-search-unit-key="k:0:user" data-chatgpt-search-message-ids="p1"><div data-user-message-bubble="true">第一轮</div></div>
    ${answer && `<div data-chatgpt-search-unit-key="k:1:assistant" data-chatgpt-search-message-ids="a1"><p data-d-component="text">${answer}</p></div>`}
  </div>`;
const FORM = `<form><div data-composer-attachments></div><div class="ProseMirror" contenteditable="true" role="textbox"></div><button type="button" aria-label="听写"></button></form>`;
const STOP = '<button type="button" data-testid="stop-button"></button>';
const FILE = "<span>附件.png</span>";
const main = (inner, shown = true) =>
  `<main${shown ? "" : ' style="display: none"'}>${inner}</main>`;
const both = (copy, shown) => main(copy, false) + main(shown);

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

/** A page of `html`. A composer on display lights send once it holds words,
 * and pressing it takes them, as the site's does; one not displayed never
 * does. */
async function open(html) {
  const page = await browser.newPage();
  await page.setContent(html);
  await page.addScriptTag({ path: script });
  await page.evaluate(() => {
    const draw = () => {
      for (const form of document.querySelectorAll("form")) {
        if (!form.checkVisibility()) continue;
        const box = form.querySelector(".ProseMirror");
        const send = form.querySelector('[type="submit"]');
        if (!box.textContent.trim()) send?.remove();
        else if (!send) {
          const button = document.createElement("button");
          button.type = "submit";
          button.onclick = (event) => {
            event.preventDefault();
            (window.sent ??= []).push(box.textContent);
            box.textContent = "";
            form.insertAdjacentHTML(
              "beforeend",
              '<button type="button" data-testid="stop-button"></button>',
            );
          };
          form.append(button);
        }
      }
    };
    new MutationObserver(draw).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  return page;
}
const bare = (text) => text.replace(/\s/g, "");
const words = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("form .ProseMirror")].map((box) =>
      box.textContent.replace(/\s/g, ""),
    ),
  );
const submit = (page, own = []) =>
  page.evaluate(
    ([text, own]) =>
      PostPanePage.submit(document, text, Date.now() + 25000, () => true, own),
    [TEXT, own],
  );

test("words go into the composer shown, not the hidden copy's", async () => {
  const page = await open(both(turns() + FORM, turns() + FORM));
  const result = await submit(page);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual((await page.evaluate(() => window.sent)).map(bare), [
    bare(TEXT),
  ]);
  assert.deepEqual(await words(page), ["", ""]);
  await page.close();
});

test("words an earlier try left in the hidden copy stop no sending", async () => {
  const page = await open(both(turns() + FORM, turns() + FORM));
  await page.evaluate((text) => {
    document.querySelector(".ProseMirror").textContent = text;
  }, TEXT);
  const result = await submit(page);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal((await page.evaluate(() => window.sent)).length, 1);
  await page.close();
});

test("send lit in the copy is not the page's", async () => {
  const lit = FORM.replace("</form>", '<button type="submit"></button></form>');
  const page = await open(both(turns() + lit, turns() + FORM));
  const result = await submit(page);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal((await page.evaluate(() => window.sent)).length, 1);
  await page.close();
});

/** The site's move, as the first piece of the words goes in. `emptied`: the
 * box was emptied meanwhile, as one whose words were sent is. */
async function movedMidway(emptied, after = turns() + FORM) {
  const page = await open(main(turns() + FORM));
  await page.evaluate(
    ([shown, emptied]) => {
      document.querySelector(".ProseMirror").addEventListener(
        "paste",
        (event) => {
          event.preventDefault();
          const box = event.currentTarget;
          box.textContent = emptied
            ? ""
            : event.clipboardData.getData("text/plain");
          box.closest("main").style.display = "none";
          document.body.insertAdjacentHTML("beforeend", shown);
        },
        { once: true },
      );
    },
    [main(after), emptied],
  );
  return page;
}

test("moved as the words go in: told as not sent, and the next try goes in the page shown", async () => {
  const page = await movedMidway(false);
  assert.deepEqual(await submit(page), {
    ok: false,
    reason: "composer-mismatch",
    pressed: false,
  });
  assert.equal(await page.evaluate(() => window.sent), undefined);
  const again = await submit(page, [TEXT]);
  assert.equal(again.ok, true, JSON.stringify(again));
  assert.equal((await page.evaluate(() => window.sent)).length, 1);
  await page.close();
});

test("moved with the words gone from the box: not known whether they went", async () => {
  const page = await movedMidway(true);
  assert.deepEqual(await submit(page), { ok: false, reason: "busy" });
  await page.close();
});

test("a file beside the composer shown stops a sending, one in the copy does not", async () => {
  const filed = FORM.replace("></div>", `>${FILE}</div>`);
  const mine = await open(both(turns() + FORM, turns() + filed));
  assert.equal((await submit(mine)).reason, "composer-mismatch");
  await mine.close();
  const copy = await open(both(turns() + filed, turns() + FORM));
  assert.equal((await submit(copy)).ok, true);
  await copy.close();
});

const read = (page) =>
  page.evaluate(() => ({
    streaming: PostPanePage.streaming(document),
    answered: PostPanePage.answered(document),
    reply: PostPanePage.lastReply(document)?.markdown ?? null,
    cutOff: PostPanePage.cutOff(document),
    limited: PostPanePage.chatLimited(document),
    missing: PostPanePage.shape(document, true),
  }));
const WHOLE = {
  streaming: false,
  answered: true,
  reply: "写完的回信",
  cutOff: false,
  limited: false,
  missing: [],
};
const CUT = '<div class="text-chatgpt-recovery">连接已中断</div>';
const notice = `<div role="alert">${LIMIT}</div><button type="button">再试一次</button>`;
for (const [name, copy, shown, expected] of [
  [
    "an answer half written, its stop button and its cut-off notice in the copy are the page's no more",
    turns("写到一") + CUT + FORM.replace("</form>", `${STOP}</form>`),
    turns("写完的回信") + FORM,
    WHOLE,
  ],
  [
    "an answer being written on the page shown is",
    turns("写到一") + FORM,
    turns("写完的回信") + FORM.replace("</form>", `${STOP}</form>`),
    { ...WHOLE, streaming: true },
  ],
  [
    "an answer the page shown has not drawn is not read from the copy",
    turns("写到一") + FORM,
    turns("") + FORM,
    { ...WHOLE, answered: false, reply: null },
  ],
  [
    "a composer in the copy alone is missing",
    turns("写完的回信") + FORM,
    turns("写完的回信"),
    { ...WHOLE, missing: ["composer"] },
  ],
  [
    "a limit on the page shown is told, whatever the copy holds",
    turns("写完的回信") + FORM,
    notice,
    {
      ...WHOLE,
      answered: false,
      reply: null,
      limited: true,
      missing: ["composer", "turns"],
    },
  ],
])
  test(name, async () => {
    const page = await open(both(copy, shown));
    assert.deepEqual(await read(page), expected);
    await page.close();
  });

test("with no page shown, the ones there are read as before", async () => {
  const page = await open(main(turns("写完的回信") + FORM, false));
  assert.deepEqual(await read(page), WHOLE);
  await page.close();
});

test("the end is brought back on the page shown", async () => {
  const button = (name) =>
    `<button class="scroll-to-bottom" onclick="window.pressed = '${name}'"></button>`;
  const page = await open(
    both(turns() + button("copy"), turns() + button("shown")),
  );
  await page.evaluate(() => PostPanePage.reveal(document));
  assert.equal(await page.evaluate(() => window.pressed), "shown");
  await page.close();
});

test("moved before the page shown has its box: told as not sent", async () => {
  const page = await movedMidway(false, turns());
  assert.deepEqual(await submit(page), {
    ok: false,
    reason: "composer-mismatch",
    pressed: false,
  });
  await page.close();
});

test("words in a box taken off the page may have been sent", async () => {
  const page = await open(main(turns() + FORM));
  await page.evaluate((form) => {
    document
      .querySelector(".ProseMirror")
      .addEventListener("paste", (event) => {
        event.preventDefault();
        const box = event.currentTarget;
        box.textContent = event.clipboardData.getData("text/plain");
        box.closest("form").outerHTML = form;
      });
  }, FORM);
  assert.deepEqual(await submit(page), { ok: false, reason: "busy" });
  await page.close();
});

// One page alone: a box that only stops being a composer hides nothing.
test("words in a box no longer to be typed in may have been sent", async () => {
  const page = await open(main(turns() + FORM));
  await page.evaluate(() => {
    document
      .querySelector(".ProseMirror")
      .addEventListener("paste", (event) => {
        event.preventDefault();
        const box = event.currentTarget;
        box.textContent = event.clipboardData.getData("text/plain");
        box.setAttribute("contenteditable", "false");
      });
  });
  assert.deepEqual(await submit(page), { ok: false, reason: "busy" });
  await page.close();
});

test("moved with a file beside the box shown: not tried again", async () => {
  const page = await movedMidway(
    false,
    turns() + FORM.replace("></div>", `>${FILE}</div>`),
  );
  assert.deepEqual(await submit(page), { ok: false, reason: "busy" });
  await page.close();
});

/** The site's move as send is pressed, the words `taken` or not. */
const movedAtPress = async (taken) => {
  const page = await open(main(turns() + FORM));
  await page.evaluate(
    ([shown, taken]) => {
      document.addEventListener(
        "click",
        (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (taken) document.querySelector(".ProseMirror").textContent = "";
          document.querySelector("main").style.display = "none";
          document.body.insertAdjacentHTML("beforeend", shown);
        },
        { capture: true, once: true },
      );
    },
    [main(turns() + FORM), taken],
  );
  return page;
};

test("moved after a press the site did not take: not told as sent", async () => {
  const page = await movedAtPress(false);
  assert.deepEqual(await submit(page), {
    ok: false,
    reason: "send-failed",
    pressed: true,
  });
  await page.close();
});

test("moved after a press the site took: told as sent", async () => {
  const page = await movedAtPress(true);
  assert.equal((await submit(page)).ok, true);
  await page.close();
});

// The two pages both kept from view: as before, the first is read.
test("with two pages and neither shown, they are read as before", async () => {
  const one = main(turns("写完的回信") + FORM, false);
  const page = await open(one + one);
  assert.deepEqual(await read(page), WHOLE);
  await page.close();
});

/** A page's box holding `words`. */
const holding = (words) =>
  FORM.replace("></div><button", `>${words}</div><button`);
const OLD = "【驿窗送审 h0~send1】早先一轮的正文";
for (const [name, copy, shown, draft] of [
  ["PostPane's words of a round done, in the copy", OLD, "", false],
  ["the same words in the box shown", "", OLD, true],
  ["his words in the copy, typed before the move", "我打的字", "", true],
  ["words in the copy that only begin alike", "【驿窗送审 没写完", "", true],
])
  test(`${name}: ${draft ? "a draft" : "no draft"}`, async () => {
    const page = await open(
      both(turns() + holding(copy), turns() + holding(shown)),
    );
    assert.equal(
      await page.evaluate(() => PostPanePage.drafting(document, [])),
      draft,
    );
    await page.close();
  });

test("a file waiting on the page shown is his, with PostPane's words in the copy", async () => {
  const lit = FORM.replace("</form>", '<button type="submit"></button></form>');
  const page = await open(both(turns() + holding(OLD), turns() + lit));
  assert.equal(
    await page.evaluate(() => PostPanePage.drafting(document, [])),
    true,
  );
  await page.close();
});

test("a file alone in the copy, send lit there, is his", async () => {
  const lit = FORM.replace("</form>", '<button type="submit"></button></form>');
  const page = await open(both(turns() + lit, turns() + FORM));
  assert.equal(
    await page.evaluate(() => PostPanePage.drafting(document, [])),
    true,
  );
  await page.close();
});

test("PostPane's words in the copy with a file beside them are his", async () => {
  const filed = holding(OLD).replace("></div><div", `>${FILE}</div><div`);
  const page = await open(both(turns() + filed, turns() + FORM));
  assert.equal(
    await page.evaluate(() => PostPanePage.drafting(document, [])),
    true,
  );
  await page.close();
});

test("whether words went in, and the turns before, are told of the page shown", async () => {
  const sent = `<div data-chatgpt-search-unit-key="k:2:user" data-chatgpt-search-message-ids="p2"><div data-user-message-bubble="true">【驿窗送审 h1~send2】</div></div>`;
  const page = await open(both(turns("旧") + sent + FORM, turns("新") + FORM));
  const got = await page.evaluate(() => {
    const prior = PostPanePage.priorTurns(document, null);
    return {
      marked: PostPanePage.marked(document, "h1~send2", "p1").marked,
      prompt: PostPanePage.lastPromptId(document),
      questions: [...prior.questions],
      order: [...PostPanePage.promptOrder(document)].length,
    };
  });
  assert.deepEqual(got, {
    marked: [],
    prompt: "p1",
    questions: ["p1"],
    order: 1,
  });
  await page.close();
});

// #410, L-51: inside the page shown, the copy that holds every turn in order
// is still what tells which is the newest.
test("the hidden list of all turns within the page shown still gives their order", async () => {
  const unit = (n, who, id, words) =>
    `<div data-chatgpt-search-unit-key="k:${n}:${who}" data-chatgpt-search-message-ids="${id}">${
      who === "user"
        ? `<div data-user-message-bubble="true">${words}</div>`
        : `<p data-d-component="text">${words}</p>`
    }</div>`;
  const list = [
    unit(0, "user", "p1", "一"),
    unit(1, "assistant", "a1", ""),
    unit(2, "user", "p2", "二"),
    unit(3, "assistant", "a2", ""),
  ].join("");
  const drawn =
    unit(2, "user", "p2", "二") +
    unit(3, "assistant", "a2", "第二答") +
    unit(0, "user", "p1", "一") +
    unit(1, "assistant", "a1", "第一答");
  const page = await open(
    both(
      turns("旧") + FORM,
      `<div style="display: none">${list}</div>${drawn}${FORM}`,
    ),
  );
  const got = await read(page);
  assert.equal(got.reply, "第二答");
  assert.equal(
    await page.evaluate(() => PostPanePage.lastPromptId(document)),
    "p2",
  );
  await page.close();
});
