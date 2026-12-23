// Runs page.js against a saved-structure fixture in real Chromium.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const here = new URL(".", import.meta.url);
const fixture = readFileSync(
  new URL("fixtures/conversation.html", here),
  "utf8",
);
const script = fileURLToPath(new URL("../page.js", here));

let browser;
let page;
before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
  await page.setContent(fixture);
  await page.addScriptTag({ path: script });
});
after(() => browser?.close());

test("last reply becomes Markdown", async () => {
  const reply = await page.evaluate(() => PostPanePage.lastReply(document));
  assert.equal(reply.messageId, "m2");
  assert.equal(
    reply.markdown,
    [
      "## 审核意见",
      "1. 修好边界\n2. 检查 **挂件位置** 和 `pendantLayout`\n3. 补测试\n  - 底边",
      "| 项目 | 状态 |\n| --- | --- |\n| 连接 | 正常 |",
      "```python\na = 1\nprint(a)\n```",
      '```bash\necho "开始"\nls -la\n```',
      "结论：[PR](https://github.com/x/y/pull/1) 需修改",
    ].join("\n\n"),
  );
});

test("prompt, title and conversation id", async () => {
  assert.equal(
    await page.evaluate(() => PostPanePage.lastPrompt(document)),
    "请审核这次改动",
  );
  assert.equal(
    await page.evaluate(() => PostPanePage.title(document)),
    "驿窗接力测试",
  );
  const ids = await page.evaluate(() =>
    [
      "https://chatgpt.com/c/6aec83b7-cc00-83ee-88af-09d3b38538de",
      "https://chatgpt.com/g/g-p-abc/c/6aec83b7-cc00-83ee-88af-09d3b38538de?model=x",
      "https://chatgpt.com/",
      "https://chatgpt.com/g/g-p-abc/project",
    ].map((url) => PostPanePage.conversationId(url)),
  );
  assert.deepEqual(ids, [
    "6aec83b7-cc00-83ee-88af-09d3b38538de",
    "6aec83b7-cc00-83ee-88af-09d3b38538de",
    null,
    null,
  ]);
});

test("submit fills the composer, sends, and sees streaming start", async () => {
  assert.equal(
    await page.evaluate(() => PostPanePage.streaming(document)),
    false,
  );
  const result = await page.evaluate(() =>
    PostPanePage.submit(document, "请审核：第二轮"),
  );
  assert.deepEqual(result, { ok: true });
  assert.equal(await page.evaluate(() => window.sent), "请审核：第二轮");
  assert.equal(
    await page.evaluate(() => PostPanePage.streaming(document)),
    true,
  );
  assert.deepEqual(
    await page.evaluate(() => PostPanePage.submit(document, "again")),
    { ok: false, reason: "busy", pressed: false },
  );
});

// #410: words of PostPane's an earlier turn left in the box (a draft ChatGPT
// kept) go out in front of the new ones unless the box is emptied first.
test("words of PostPane's put in and not sent are emptied for the same ones again, a file beside them not", async () => {
  const text = "【驿窗送审 h1~format5】\n补四行，写全";
  const held = (page) =>
    page.evaluate(() => document.querySelector(".ProseMirror").textContent);
  // A piece of them, their request named whole, as a first try leaves it.
  const again = await composer({ draft: "【驿窗送审 h1~format5】补四" });
  assert.deepEqual(await send(again, text), { ok: true });
  assert.equal(
    (await again.evaluate(() => window.sent)).replace(/\s/g, ""),
    text.replace(/\s/g, ""),
  );
  await again.close();
  // With a file of Changhao's: nothing is emptied.
  const filed = await composer({ draft: text });
  await filed.evaluate(() =>
    document
      .querySelector("form")
      .insertAdjacentHTML(
        "afterbegin",
        "<div data-composer-attachments><div></div></div>",
      ),
  );
  assert.equal((await send(filed, text)).reason, "draft");
  assert.equal(await held(filed), text);
  await filed.close();
});

test("submit empties PostPane's own words left in the composer before sending", async () => {
  const fresh = await browser.newPage();
  await fresh.setContent(fixture);
  await fresh.addScriptTag({ path: script });
  await fresh.evaluate(() => {
    document.querySelector(".ProseMirror").textContent =
      "【驿窗送审 h1~send2】上一轮的送审：第 2 轮复审";
  });
  const result = await fresh.evaluate(() =>
    PostPanePage.submit(document, "P1-05 专项复核", Infinity, () => true, [
      "【驿窗送审 h1~send2】上一轮的送审：第 2 轮复审",
    ]),
  );
  assert.deepEqual(result, { ok: true });
  assert.equal(await fresh.evaluate(() => window.sent), "P1-05 专项复核");
  await fresh.close();
});

// Review PP670-P1-03: any other words in the box are Changhao's, and were
// deleted for PostPane's to go in. They stay, and PostPane's do not go.
test("a draft of Changhao's in the composer is kept, and nothing is sent", async () => {
  for (const [draft, leftover] of [
    ["我自己还没发的问题", false],
    ["我自己还没发的问题", true],
    // Quoting PostPane's words does not make them PostPane's; nor does
    // beginning as they do, a request of PostPane's named or not.
    ["看看这段：【驿窗送审 h1~send2】第 2 轮", false],
    ["【驿窗送审 这几个字是什么意思？", false],
    ["【驿窗送审 h1~send2】第 2 轮，我改了两句", false],
    ["【驿窗送审 h1~form", false],
    ["【驿窗", true],
  ]) {
    const fresh = await composer({ draft, leftover });
    assert.deepEqual(await send(fresh, "【驿窗送审 h1~format5】\n补四行"), {
      ok: false,
      reason: "draft",
      pressed: false,
    });
    assert.equal(
      await fresh.evaluate(
        () => document.querySelector(".ProseMirror").textContent,
      ),
      draft,
    );
    assert.equal(await fresh.evaluate(() => window.sent), undefined);
    await fresh.close();
  }
});

// #728: chatgpt.com keeps what was in a new chat's box and puts it back on
// the next new chat's page, words PostPane sent from there included
// (2026-12-14: its review of 12:21, sent and answered, back in the box of a
// new chat at 13:3x). Opening a conversation, the words of an earlier
// opening are emptied out when the box holds them word for word, as the
// extension's fingerprints of them tell; anything else is Changhao's.
const EARLIER =
  "【驿窗送审 h1a272c8962b02~0】\nL2 · my-skills #147 完成度复评\n审查 https://github.com/x/y/pull/227";
const NOW = "【驿窗送审 h1a2730922f305~0】\n这一次的送审";

test("on a new chat's page, an earlier opening's words, word for word, are emptied and these sent", async () => {
  for (const left of [
    EARLIER,
    "自检 2026-12-13，只回 OK",
    "没有请求行的旧开场",
  ]) {
    const fresh = await composer({ draft: left, secure: true });
    const prints = await printsOf(fresh, ["别的一段", left]);
    assert.deepEqual(await open(fresh, NOW, prints), { ok: true }, left);
    assert.equal(
      (await fresh.evaluate(() => window.sent)).replace(/\s/g, ""),
      NOW.replace(/\s/g, ""),
      left,
    );
    await fresh.close();
  }
});

test("on a new chat's page, any other draft is Changhao's and kept", async () => {
  for (const [draft, how = {}] of [
    ["我自己还没发的问题"],
    // #729 review P1-01: his words after PostPane's, this opening's or an
    // earlier one's, as a second try or a closing finds them.
    [`${EARLIER}\n我又加了一句`],
    [`${NOW}\n我补一句`],
    // A character fewer is not the words either.
    [EARLIER.slice(0, -1)],
    // #729 review P1-02: a request named as PostPane names one, in a draft
    // of his, is no proof.
    ["【驿窗送审 h1a272c8962b02~0】是什么意思？"],
    ["【驿窗送审 h1a272c8962b02~0】\n上一次的送审"],
    // The very words, with no fingerprint of them kept (nothing to go by).
    [EARLIER, { prints: [] }],
    // With a file of Changhao's beside them (as #669 reads one).
    [EARLIER, { file: true }],
  ]) {
    const fresh = await composer({ draft, secure: true });
    if (how.file) await withFile(fresh);
    const prints = how.prints ?? (await printsOf(fresh, [EARLIER, NOW]));
    assert.deepEqual(
      await open(fresh, NOW, prints),
      { ok: false, reason: "draft", pressed: false },
      draft,
    );
    assert.equal(
      await fresh.evaluate(
        () => document.querySelector(".ProseMirror").textContent,
      ),
      draft,
    );
    assert.equal(await fresh.evaluate(() => window.sent), undefined);
    await fresh.close();
  }
});

// The fingerprint background.js keeps is the one page.js makes of the box:
// spaces aside, SHA-256 in hex.
test("an opening's fingerprint is the words', spaces aside", async () => {
  const fresh = await composer({ draft: EARLIER, secure: true });
  const [spaced, bare] = await printsOf(fresh, [
    EARLIER,
    EARLIER.replace(/\s/g, ""),
  ]);
  assert.equal(spaced, bare);
  assert.match(spaced, /^[0-9a-f]{64}$/);
  assert.equal(
    await fresh.evaluate(
      (prints) => PostPanePage.leftBefore(document, prints),
      [spaced],
    ),
    EARLIER.replace(/\s/g, ""),
  );
  assert.equal(
    await fresh.evaluate(() => PostPanePage.leftBefore(document, [])),
    "",
  );
  await fresh.close();
});

// A new chat's page holding only an earlier opening's words loses nothing
// loaded again or closed (#728): a tab a failed opening left is closed once
// its relay ends. Only while the box holds just what was found to be them;
// nor with a file beside them.
test("an earlier opening's words are no draft while the box holds just them", async () => {
  const drafting = (page, left) =>
    page.evaluate((left) => PostPanePage.drafting(document, [], left), left);
  const found = (page) =>
    printsOf(page, [EARLIER]).then((prints) =>
      page.evaluate(
        (prints) => PostPanePage.leftBefore(document, prints),
        prints,
      ),
    );
  const fresh = await composer({ draft: EARLIER, secure: true });
  const left = await found(fresh);
  assert.equal(left, EARLIER.replace(/\s/g, ""));
  assert.equal(await drafting(fresh, left), false);
  assert.equal(await drafting(fresh, ""), true);
  await fresh.evaluate(() => {
    document.querySelector(".ProseMirror").textContent += "我补一句";
  });
  assert.equal(await drafting(fresh, left), true, "changed since");
  const filed = await composer({ draft: EARLIER, secure: true });
  await withFile(filed);
  assert.equal(await drafting(filed, await found(filed)), true);
  await Promise.all([fresh, filed].map((page) => page.close()));
});

// #758: what stands unsent on a page before it is loaded again or closed.
// Both structures are as seen on the real site on 2026-12-23. On a new chat's
// page in Codex mode the box is in no form, and its send button neither. A
// conversation opened at `/c/<id>` that the site moves to its project's
// address leaves a hidden copy of the page, with a box of its own, before the
// one shown.
const CODEX = (words) =>
  `<main><div data-composer-body><div class="ProseMirror" contenteditable="true" role="textbox" data-codex-composer="true">${words}</div><button type="button" aria-label="发送">↑</button></div></main>`;
const COPIED = (hidden, shown, send = "") =>
  `<div style="display:none"><main><form><div class="ProseMirror" contenteditable="true">${hidden}</div></form></main></div><main><form><div class="ProseMirror" contenteditable="true">${shown}</div>${send}</form></main>`;
const OURS = "【驿窗送审 h1~send1】第二轮正文";
const SEND = '<button type="submit" aria-label="发送">↑</button>';
for (const [name, html, draft] of [
  ["words in the Codex box", CODEX("<p>帮我改个脚本</p>"), true],
  ["an empty Codex box", CODEX("<p><br></p>"), false],
  [
    "a file alone beside the Codex box",
    CODEX("<p><br></p>").replace(
      "<div class",
      "<div data-composer-attachments><span>图.png</span></div><div class",
    ),
    true,
  ],
  [
    "a document open beside an empty composer",
    '<main><form><div class="ProseMirror" contenteditable="true"></div></form></main><div class="ProseMirror" contenteditable="true">文稿正文</div>',
    false,
  ],
  [
    "his words shown, PostPane's in the hidden copy",
    COPIED(OURS, "我自己的话", SEND),
    true,
  ],
  [
    "his words shown, the hidden copy empty and send not lit",
    COPIED("", "我自己的话"),
    true,
  ],
  [
    "PostPane's words shown, the hidden copy empty",
    COPIED("", OURS, SEND),
    false,
  ],
  ["PostPane's words in the hidden copy alone", COPIED(OURS, ""), false],
  ["two empty boxes", COPIED("", ""), false],
  ["two empty boxes with send lit, a file waiting", COPIED("", "", SEND), true],
  ["words in the Codex box alike PostPane's", CODEX(`<p>${OURS}</p>`), true],
]) {
  test(`#758 ${name}: ${draft ? "a draft" : "no draft"}`, async () => {
    const fresh = await browser.newPage();
    try {
      await fresh.setContent(html);
      await fresh.addScriptTag({ path: script });
      assert.equal(
        await fresh.evaluate(
          (own) => PostPanePage.drafting(document, own),
          [OURS],
        ),
        draft,
      );
    } finally {
      await fresh.close();
    }
  });
}

// #729 review P1-03: words he types while the fingerprint is made are his.
// The box is looked at again, after, and nothing is emptied.
test("words typed while the fingerprint is made keep the box as it is", async () => {
  const fresh = await composer({ draft: EARLIER, secure: true });
  const prints = await printsOf(fresh, [EARLIER]);
  await fresh.evaluate(() => {
    const subtle = crypto.subtle;
    const made = subtle.digest.bind(subtle);
    subtle.digest = async (...args) => {
      const digest = await made(...args);
      document.querySelector(".ProseMirror").textContent += "我补一句";
      return digest;
    };
  });
  assert.deepEqual(await open(fresh, NOW, prints), {
    ok: false,
    reason: "draft",
    pressed: false,
  });
  assert.equal(
    await fresh.evaluate(
      () => document.querySelector(".ProseMirror").textContent,
    ),
    `${EARLIER}我补一句`,
  );
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  await fresh.close();
});

// #729 review round 3: the box drawn anew while the fingerprint is made,
// his words in the new one, focused. Neither is touched, nothing is sent,
// and a page asked then holds a draft.
test("a box drawn anew while the fingerprint is made is left as it is", async () => {
  const fresh = await composer({ draft: EARLIER, secure: true });
  const prints = await printsOf(fresh, [EARLIER]);
  await fresh.evaluate(() => {
    const subtle = crypto.subtle;
    const made = subtle.digest.bind(subtle);
    subtle.digest = async (...args) => {
      const digest = await made(...args);
      const old = document.querySelector(".ProseMirror");
      const drawn = old.cloneNode(false);
      drawn.textContent = old.textContent + "我补一句";
      old.replaceWith(drawn);
      drawn.focus();
      window.drawn = drawn;
      window.old = old;
      return digest;
    };
  });
  const said = await open(fresh, NOW, prints);
  assert.equal(said.ok, false);
  assert.equal(said.pressed, false);
  assert.equal(
    await fresh.evaluate(() => window.drawn.textContent),
    `${EARLIER}我补一句`,
  );
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  // `still` holds to the box on the page: the old one, words and all, is not.
  assert.equal(
    await fresh.evaluate(
      (left) => {
        document.querySelector(".ProseMirror").textContent =
          window.old.textContent;
        return PostPanePage.drafting(document, [], left);
      },
      EARLIER.replace(/\s/g, ""),
    ),
    false,
    "the box now on the page, holding just them, is not a draft",
  );
  await fresh.close();
});

// In a conversation the rule is as it was (#669): PostPane's words there are
// known by what it put in, and an earlier opening's are not among them.
test("in a conversation, an earlier opening's words are still taken for a draft", async () => {
  const fresh = await composer({ draft: EARLIER, secure: true });
  assert.equal(
    (await send(fresh, "【驿窗送审 h1~send2】\n续审")).reason,
    "draft",
  );
  assert.equal(
    await fresh.evaluate(
      () => document.querySelector(".ProseMirror").textContent,
    ),
    EARLIER,
  );
  await fresh.close();
});

// #429: chatgpt.com turns one paste of between 8000 and 10000 characters into
// an attachment (2026-11-19: 8000 stayed text, 10000 became 「粘贴的文本.txt」).
// The page then shows no prompt bubble and the words are not on it, so the
// answer was never read back. A stand-in for that composer: a paste up to
// `limit` goes in as text, a longer one (or any from paste `attachFrom` on)
// becomes an attachment beside the box that lights send. `leftover` puts one
// there before the words come, as a failed earlier try would leave it;
// `draft` leaves words in the box; `keep` takes in only that share of each
// paste, as a page cutting it short would; `alter` takes each paste in with
// its first character changed, as many characters but not the words.
const composer = async ({
  limit = 9000,
  attachFrom = Infinity,
  leftover = false,
  draft = "",
  keep = 1,
  alter = false,
  secure = false,
} = {}) => {
  const fresh = await browser.newPage();
  if (secure) {
    // At chatgpt.com, as the page is: a secure page, which has
    // `crypto.subtle` for fingerprints (#728); about:blank does not.
    await fresh.route("https://chatgpt.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: fixture }),
    );
    await fresh.goto("https://chatgpt.com/");
  } else await fresh.setContent(fixture);
  await fresh.addScriptTag({ path: script });
  await fresh.evaluate(
    ({ limit, attachFrom, leftover, draft, keep, alter }) => {
      window.pastes = [];
      const box = document.querySelector(".ProseMirror");
      box.textContent = draft;
      const attach = () => {
        const tile = document.createElement("div");
        tile.className = "attachment";
        tile.textContent = "粘贴的文本.txt";
        box.before(tile);
        document.getElementById("slot").disabled = false;
      };
      // An attachment keeps send lit with the box empty, as on the page.
      new MutationObserver(() => {
        if (document.querySelector(".attachment"))
          document.getElementById("slot").disabled = false;
      }).observe(box, { childList: true, subtree: true, characterData: true });
      if (leftover) attach();
      box.addEventListener("paste", (event) => {
        event.preventDefault();
        const text = event.clipboardData.getData("text/plain");
        window.pastes.push(text);
        if (text.length <= limit && window.pastes.length <= attachFrom) {
          let kept = text.slice(0, Math.ceil(text.length * keep));
          if (alter) kept = "某" + kept.slice(1);
          // Chromium's insertText takes seconds here, and up to minutes on a
          // hosted Mac, over thousands of newlines: they go in as they are.
          const blank = /^\n{1000,}/.exec(kept)?.[0];
          if (blank) {
            box.append(blank);
            document.getSelection().collapse(box, box.childNodes.length);
            kept = kept.slice(blank.length);
          }
          document.execCommand("insertText", false, kept);
        } else attach();
      });
    },
    {
      limit,
      attachFrom: Number.isFinite(attachFrom) ? attachFrom : 1e9,
      leftover,
      draft,
      keep,
      alter,
    },
  );
  return fresh;
};
const brief = (lines) =>
  Array.from(
    { length: lines },
    (_, n) => `第 ${n} 行：送审说明，改了什么、为什么这样改。`,
  ).join("\n");
const send = (page, text, own) =>
  page.evaluate(
    ([text, own]) =>
      PostPanePage.submit(document, text, Infinity, () => true, own),
    [text, own],
  );
/** A file waiting beside the box, as page.js knows one (#669). */
const withFile = (page) =>
  page.evaluate(() =>
    document
      .querySelector("form")
      .insertAdjacentHTML(
        "afterbegin",
        "<div data-composer-attachments><div></div></div>",
      ),
  );
/** `submit` as an opening asks it, on a new chat's page with the
 * fingerprints of earlier openings' words (#728). */
const open = (page, text, prints) =>
  page.evaluate(
    ([text, prints]) =>
      PostPanePage.submit(document, text, Infinity, () => true, [], prints),
    [text, prints],
  );
/** The fingerprints page.js makes of `texts`. */
const printsOf = (page, texts) =>
  page.evaluate(
    (texts) => Promise.all(texts.map((text) => PostPanePage.print(text))),
    texts,
  );
const attachments = (page) =>
  page.evaluate(() => document.querySelectorAll(".attachment").length);

test("a long brief goes in as text, pasted a piece at a time", async () => {
  const fresh = await composer();
  const text = brief(800);
  assert.ok(text.length > 20000);
  assert.deepEqual(await send(fresh, text), { ok: true });
  const bare = (words) => words.replace(/\s/g, "");
  const sent = bare(await fresh.evaluate(() => window.sent));
  assert.ok(
    sent === bare(text),
    `sent ${sent.length} of ${bare(text).length} characters`,
  );
  const pastes = await fresh.evaluate(() => window.pastes);
  assert.ok(pastes.length > 1, `pasted ${pastes.length} times`);
  assert.ok(pastes.join("") === text, "the pieces make up the words");
  assert.ok(
    pastes.slice(0, -1).every((piece) => piece.endsWith("\n")),
    "each piece but the last ends with its line",
  );
  const largest = Math.max(...pastes.map((piece) => piece.length));
  assert.ok(largest <= 6000, `largest piece ${largest}`);
  assert.equal(await attachments(fresh), 0);
  await fresh.close();
});

test("one line longer than a piece is cut within", async () => {
  const fresh = await composer();
  const text = "长".repeat(13000);
  assert.deepEqual(await send(fresh, text), { ok: true });
  assert.equal(await fresh.evaluate(() => window.sent), text);
  assert.deepEqual(
    await fresh.evaluate(() => window.pastes.map((piece) => piece.length)),
    [6000, 6000, 1000],
  );
  await fresh.close();
});

// A character outside the BMP (an emoji) is two UTF-16 units: a cut between
// them would paste half a character at each end.
test("a long line is not cut inside a character", async () => {
  const fresh = await composer();
  const text = "a" + "😀".repeat(4000);
  assert.deepEqual(await send(fresh, text), { ok: true });
  const pastes = await fresh.evaluate(() => window.pastes);
  assert.ok(pastes.join("") === text, "the pieces make up the words");
  assert.ok(
    pastes.every((piece) => piece.isWellFormed()),
    `pieces ${pastes.map((piece) => piece.length)}`,
  );
  await fresh.close();
});

test("words that did not go in as text are not sent", async () => {
  const fresh = await composer({ limit: 1000 });
  assert.deepEqual(await send(fresh, brief(100)), {
    ok: false,
    reason: "composer-mismatch",
    pressed: false,
  });
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  await fresh.close();
});

test("a later piece turned attachment stops the sending", async () => {
  const fresh = await composer({ attachFrom: 1 });
  assert.deepEqual(await send(fresh, brief(800)), {
    ok: false,
    reason: "composer-mismatch",
    pressed: false,
  });
  assert.equal(await fresh.evaluate(() => window.pastes.length), 2);
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  await fresh.close();
});

// An attachment left from an earlier try sits beside the box, where emptying
// the box does not reach: short words sent now would take it along, and
// ChatGPT would review the old words.
test("an attachment already in the composer is not sent along", async () => {
  const fresh = await composer({ leftover: true });
  assert.deepEqual(await send(fresh, "P1-05 专项复核"), {
    ok: false,
    reason: "composer-mismatch",
    pressed: false,
  });
  assert.equal(await fresh.evaluate(() => window.pastes.length), 0);
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  await fresh.close();
});

// #466: PostPane takes words send was never pressed for as not sent, and
// lets them go again; pressed with nothing seen to start, they may have
// gone, so it stays unsure of them.
test("a press that starts nothing is told as pressed", async () => {
  const fresh = await composer();
  await fresh.evaluate(() => {
    document.getElementById("slot").addEventListener(
      "click",
      (event) => {
        window.pressed = true;
        event.stopImmediatePropagation();
      },
      true,
    );
  });
  assert.deepEqual(await send(fresh, "P1-05 专项复核"), {
    ok: false,
    reason: "send-failed",
    pressed: true,
  });
  assert.equal(await fresh.evaluate(() => window.pressed), true);
  await fresh.close();
});

// #466 review P1-01: past the time PostPane waits for word, send is not
// pressed: said after that, "not pressed" would not be heard.
test("out of time before send is pressed, it is not pressed", async () => {
  const fresh = await composer();
  const late = await fresh.evaluate(
    (text) => PostPanePage.submit(document, text, Date.now() - 1),
    "P1-05 专项复核",
  );
  assert.deepEqual(late, { ok: false, reason: "timeout", pressed: false });
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  // Nor is the box touched (#466 review P1-02).
  const box = () =>
    fresh.evaluate(() => [
      window.pastes.length,
      document.querySelector(".ProseMirror").textContent,
    ]);
  assert.deepEqual(await box(), [0, ""]);
  // In time, the same words go.
  const inTime = await fresh.evaluate(
    (text) => PostPanePage.submit(document, text, Date.now() + 20000),
    "P1-05 专项复核",
  );
  assert.equal(inTime.ok, true);
  assert.equal(await fresh.evaluate(() => window.sent), "P1-05 专项复核");
  await fresh.close();
});

// #507 review P1-03: the page may be moved to another conversation while the
// words go in. Looked to before each thing done to the box, and before send.
test("moved to another conversation before send is pressed, it is not pressed", async () => {
  const fresh = await composer();
  // As PostPane's words go into a conversation that holds a review: their
  // first line names their request.
  const text = `【驿窗送审 h1a2~send1795233002405】\n${brief(800)}`;
  const moved = await fresh.evaluate((text) => {
    // The first piece in, the page shows another conversation.
    let shows = true;
    document.addEventListener("paste", () => (shows = false), { once: true });
    return PostPanePage.submit(document, text, Date.now() + 20000, () => shows);
  }, text);
  assert.deepEqual(moved, {
    ok: false,
    reason: "other-conversation",
    pressed: false,
  });
  const pastes = await fresh.evaluate(() => window.pastes.length);
  assert.equal(pastes, 1, `pasted ${pastes} times`);
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  // The piece that went in is taken out again (review P2-03): it would sit
  // in the other conversation's box for the person to send by hand.
  const boxOf = (page) =>
    page.evaluate(() => document.querySelector(".ProseMirror").textContent);
  assert.equal(await boxOf(fresh), "");
  // Not the conversation's from the start: the box is not touched.
  const never = await composer();
  const untouched = await never.evaluate(
    (text) =>
      PostPanePage.submit(document, text, Date.now() + 20000, () => false),
    text,
  );
  assert.equal(untouched.reason, "other-conversation");
  assert.equal(await never.evaluate(() => window.pastes.length), 0);
  // Moved just as send is to be pressed: the words are in, and not sent.
  const last = await composer();
  const short = "【驿窗送审 h1a2~send1795233002409】\nP1-03 专项复核";
  const unpressed = await last.evaluate((text) => {
    let shows = true;
    const box = document.querySelector(".ProseMirror");
    new MutationObserver(() => {
      if (box.textContent.includes("P1-03 专项复核")) shows = false;
    }).observe(box, { childList: true, subtree: true, characterData: true });
    return PostPanePage.submit(document, text, Date.now() + 20000, () => shows);
  }, short);
  assert.deepEqual(unpressed, {
    ok: false,
    reason: "other-conversation",
    pressed: false,
  });
  assert.equal(await last.evaluate(() => window.sent), undefined);
  assert.equal(await boxOf(last), "", "all of them in: taken out again");
  // What the box holds by then is not only these words: the person wrote
  // on, or it is the other conversation's draft. Left, and said so.
  const written = await composer();
  const kept = await written.evaluate((text) => {
    let shows = true;
    const box = document.querySelector(".ProseMirror");
    // The first piece in (the box's own listener ran first), the person
    // writes in the box, and the page shows another conversation.
    const moved = () => {
      box.prepend("我自己写的：");
      shows = false;
    };
    document.addEventListener("paste", moved, { once: true });
    return PostPanePage.submit(document, text, Date.now() + 20000, () => shows);
  }, text);
  assert.deepEqual(kept, {
    ok: false,
    reason: "other-conversation",
    pressed: false,
    left: true,
  });
  assert.match(await boxOf(written), /^我自己写的：/);
  // The other conversation's own draft, alike to the words but not naming
  // a request of PostPane's whole (round 4 review P2-03): words alike are no
  // proof they are these. Left, and said so.
  for (const [words, draft] of [
    [brief(800), brief(800).slice(0, 12)],
    [text, text.slice(0, 8)],
  ]) {
    const alike = await composer();
    const said = await alike.evaluate(
      ([words, draft]) => {
        let shows = true;
        const box = document.querySelector(".ProseMirror");
        const moved = () => {
          box.textContent = draft;
          shows = false;
        };
        document.addEventListener("paste", moved, { once: true });
        return PostPanePage.submit(
          document,
          words,
          Date.now() + 20000,
          () => shows,
        );
      },
      [words, draft],
    );
    assert.equal(said.left, true, draft);
    assert.equal(await boxOf(alike), draft);
    await alike.close();
  }
  // Moved before anything of these went in: what the box holds is the other
  // conversation's own draft, not touched and not said to be left by these.
  const drafted = await composer({ draft: "另一个会话的草稿" });
  const own = await drafted.evaluate((text) => {
    let asked = 0;
    const shows = () => ++asked < 2;
    return PostPanePage.submit(document, text, Date.now() + 20000, shows);
  }, text);
  assert.deepEqual(own, {
    ok: false,
    reason: "other-conversation",
    pressed: false,
  });
  assert.equal(await boxOf(drafted), "另一个会话的草稿");
  // Out of time and moved at once: even taking back the first piece would
  // be a write after the agreed cutoff (#754). Keep it and report it.
  const both = await composer();
  const lateToo = await both.evaluate((text) => {
    const until = Date.now() + 20000;
    let shows = true;
    const moved = () => {
      shows = false;
      Date.now = () => until;
    };
    document.addEventListener("paste", moved, { once: true });
    return PostPanePage.submit(document, text, until, () => shows);
  }, text);
  assert.deepEqual(lateToo, {
    ok: false,
    reason: "timeout",
    pressed: false,
    left: true,
  });
  assert.equal(await both.evaluate(() => window.pastes.length), 1);
  assert.equal(
    (await boxOf(both)).replace(/\s/g, ""),
    (await both.evaluate(() => window.pastes[0])).replace(/\s/g, ""),
  );
  assert.equal(await both.evaluate(() => window.sent), undefined);
  await fresh.close();
  await never.close();
  await last.close();
  await written.close();
  await drafted.close();
  await both.close();
});

// #507 review P1-04: a page just loaded may not have drawn yet that an
// answer is being written (the person's own prompt, in the tab beside it).
test("an answer begun while the words went in: send is not pressed", async () => {
  const fresh = await composer();
  const text = "P1-04 专项复核";
  const busy = await fresh.evaluate((text) => {
    const box = document.querySelector(".ProseMirror");
    new MutationObserver(() => {
      if (!box.textContent.includes(text)) return;
      if (document.querySelector("[data-testid=stop-button]")) return;
      const stop = document.createElement("button");
      stop.dataset.testid = "stop-button";
      document.querySelector("main").append(stop);
    }).observe(box, { childList: true, subtree: true, characterData: true });
    return PostPanePage.submit(document, text, Date.now() + 20000);
  }, text);
  assert.deepEqual(busy, { ok: false, reason: "busy", pressed: false });
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  await fresh.close();
});

test("out of time between pieces, no more is put in the box", async () => {
  const fresh = await composer();
  const text = brief(800);
  const late = await fresh.evaluate((text) => {
    // The first piece in, the time is up, to the millisecond: the same
    // moment the extension counts as none left (#466 review P2-03).
    const until = Date.now() + 20000;
    document.addEventListener("paste", () => (Date.now = () => until), {
      once: true,
    });
    return PostPanePage.submit(document, text, until);
  }, text);
  assert.deepEqual(late, { ok: false, reason: "timeout", pressed: false });
  const [pastes, held] = await fresh.evaluate(() => [
    window.pastes,
    document.querySelector(".ProseMirror").textContent,
  ]);
  assert.equal(pastes.length, 1, `pasted ${pastes.length} times`);
  const bare = (words) => words.replace(/\s/g, "");
  assert.ok(bare(held) === bare(pastes[0]), "nor typed in instead");
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  await fresh.close();
});

// #466 review P2-03: the extension counts the moment the time is up as none
// left; so does the page, and it looks before each thing it does to the box.
test("at the moment the time is up nothing is put in the box or pressed", async () => {
  const untouched = { ok: false, reason: "timeout", pressed: false };
  const state = (page) =>
    page.evaluate(() => [
      window.pastes.length,
      document.querySelector(".ProseMirror").textContent,
      window.sent,
    ]);
  // Asked at that moment.
  const asked = await composer();
  const atOnce = await asked.evaluate((text) => {
    const until = Date.now();
    Date.now = () => until;
    return PostPanePage.submit(document, text, until);
  }, "P2-03 定向复核");
  assert.deepEqual(atOnce, untouched);
  assert.deepEqual(await state(asked), [0, "", undefined]);
  await asked.close();
  // Up as the box is taken hold of: nothing is pasted after.
  const focused = await composer();
  const onFocus = await focused.evaluate((text) => {
    const until = Date.now() + 20000;
    const box = document.querySelector(".ProseMirror");
    const focus = box.focus.bind(box);
    box.focus = () => {
      focus();
      Date.now = () => until;
    };
    return PostPanePage.submit(document, text, until);
  }, "P2-03 定向复核");
  assert.deepEqual(onFocus, untouched);
  assert.deepEqual(await state(focused), [0, "", undefined]);
  await focused.close();
  // Up after the last wait, as the page is read before the press: not
  // pressed.
  const lit = await composer();
  const onPress = await lit.evaluate((text) => {
    const until = Date.now() + 20000;
    const box = document.querySelector(".ProseMirror");
    let pasted = false;
    box.addEventListener("paste", () => (pasted = true));
    // The newest prompt's id is read just before the press, and only then.
    const all = document.querySelectorAll.bind(document);
    document.querySelectorAll = (selector) => {
      if (pasted) Date.now = () => until;
      return all(selector);
    };
    return PostPanePage.submit(document, text, until);
  }, "P2-03 定向复核");
  assert.deepEqual(onPress, untouched);
  const [pastes, , sent] = await state(lit);
  assert.deepEqual([pastes, sent], [1, undefined]);
  await lit.close();
});

// #466 review P2-03, round 5: the look comes right before what changes the
// box, not a few steps ahead of it.
test("the time up as the box is about to be changed, it is not changed", async () => {
  const untouched = { ok: false, reason: "timeout", pressed: false };
  const state = (page) =>
    page.evaluate(() => [
      window.pastes.length,
      document.querySelector(".ProseMirror").textContent,
      window.sent,
    ]);
  // Sends with the time up once `step` of getting ready is taken.
  const upAt = (page, step) =>
    page.evaluate(
      ([text, step]) => {
        const until = Date.now() + 20000;
        const up = () => (Date.now = () => until);
        if (step === "selection") {
          // Up once the place to paste is set, before the paste goes out.
          const selection = document.getSelection.bind(document);
          document.getSelection = () => {
            const found = selection();
            const collapse = found.collapseToEnd.bind(found);
            found.collapseToEnd = () => {
              collapse();
              up();
            };
            return found;
          };
        } else {
          const command = document.execCommand.bind(document);
          document.execCommand = (name, ...rest) => {
            const done = command(name, ...rest);
            if (name === "selectAll") up();
            return done;
          };
        }
        return PostPanePage.submit(document, text, until, () => true, [
          "【驿窗送审 h1~send2】上一轮留下的",
        ]);
      },
      ["P2-03 定向复核", step],
    );
  // As the place to paste is set: no paste goes out.
  const pasting = await composer();
  assert.deepEqual(await upAt(pasting, "selection"), untouched);
  assert.deepEqual(await state(pasting), [0, "", undefined]);
  await pasting.close();
  // As PostPane's own words left are selected to be taken out: they stay.
  const left = "【驿窗送审 h1~send2】上一轮留下的";
  const drafted = await composer({ draft: left });
  assert.deepEqual(await upAt(drafted, "selectAll"), untouched);
  assert.deepEqual(await state(drafted), [0, left, undefined]);
  await drafted.close();
  // Paste not taken, as all is selected to type over: nothing is typed.
  const typed = await composer({ keep: 0 });
  assert.deepEqual(await upAt(typed, "selectAll"), untouched);
  const [pastes, held, sent] = await state(typed);
  assert.deepEqual([pastes, held, sent], [1, "", undefined]);
  await typed.close();
});

test("send that never lights is told as not pressed", async () => {
  const fresh = await composer();
  await fresh.evaluate(() => {
    const slot = document.getElementById("slot");
    // Whatever lights it, it is put out again (once: the same value set
    // again would call the observer again).
    new MutationObserver(() => {
      if (!slot.disabled) slot.disabled = true;
    }).observe(slot, { attributes: true });
  });
  assert.deepEqual(await send(fresh, "P1-05 专项复核"), {
    ok: false,
    reason: "send-failed",
    pressed: false,
  });
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  await fresh.close();
});

// #435 review P1-01: a cut right before a blank line left a piece of only a
// line break, and it was skipped: the words went out a line short, and
// counting them without spaces could not tell.
test("a blank line at a cut still goes in", async () => {
  const fresh = await composer();
  const text = "a".repeat(5999) + "\n\n" + "b".repeat(6000);
  assert.deepEqual(await send(fresh, text), { ok: true });
  const pastes = await fresh.evaluate(() => window.pastes);
  assert.ok(pastes.join("") === text, "the pieces make up the words");
  assert.ok(
    pastes.every((piece) => piece.trim()),
    `pieces ${JSON.stringify(pastes.map((piece) => piece.length))}`,
  );
  await fresh.close();
});

// #435 review round 2 P2-02: spaces glued to the next words without end made
// one piece of 10001 characters, an attachment again.
test("a long run of spaces or blank lines still goes in pieces", async () => {
  for (const run of [" ".repeat(10000), "\n".repeat(10000)]) {
    const fresh = await composer();
    const text = run + "x";
    assert.deepEqual(await send(fresh, text), { ok: true });
    const pastes = await fresh.evaluate(() => window.pastes);
    assert.ok(pastes.join("") === text, "the pieces make up the words");
    const largest = Math.max(...pastes.map((piece) => piece.length));
    assert.ok(largest <= 7000, `largest piece ${largest}`);
    assert.equal(await attachments(fresh), 0);
    await fresh.close();
  }
});

test("a piece that went in short stops the sending", async () => {
  const fresh = await composer({ keep: 0.9 });
  assert.deepEqual(await send(fresh, brief(800)), {
    ok: false,
    reason: "composer-mismatch",
    pressed: false,
  });
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  await fresh.close();
});

test("words the page changed, as many characters, are not sent", async () => {
  const fresh = await composer({ alter: true });
  assert.deepEqual(await send(fresh, brief(20)), {
    ok: false,
    reason: "composer-mismatch",
    pressed: false,
  });
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  await fresh.close();
});

test("a long line is not cut between its CR and LF", async () => {
  const fresh = await composer();
  const text = "x".repeat(5999) + "\r\n" + "y".repeat(100);
  assert.deepEqual(await send(fresh, text), { ok: true });
  const pastes = await fresh.evaluate(() => window.pastes);
  assert.ok(pastes.join("") === text, "the pieces make up the words");
  assert.ok(
    pastes.every((piece) => !piece.endsWith("\r")),
    `pieces ${JSON.stringify(pastes.map((piece) => piece.length))}`,
  );
  await fresh.close();
});

test("words of PostPane's with an attachment left beside them are not sent along", async () => {
  const fresh = await composer({
    draft: "【驿窗送审 h1~send2】上一轮的送审：第 2 轮复审",
    leftover: true,
  });
  const own = ["【驿窗送审 h1~send2】上一轮的送审：第 2 轮复审"];
  assert.deepEqual(await send(fresh, "P1-05 专项复核", own), {
    ok: false,
    reason: "composer-mismatch",
    pressed: false,
  });
  assert.equal(await fresh.evaluate(() => window.pastes.length), 0);
  assert.equal(await fresh.evaluate(() => window.sent), undefined);
  await fresh.close();
});

// #410: chatgpt.com holds the conversation twice: a hidden copy with every
// turn in order (answers not drawn), then the drawn one with only the turns
// near the view. The newest turn is read by conversation order, from its
// drawn copy when there is one.
const unit = (turn, n, role, body, ids = "") =>
  `<div data-chatgpt-search-unit-key="${turn}:${n}:${role}" data-chatgpt-search-message-ids="${ids}">${body}</div>`;
const user = (turn, words) =>
  unit(turn, 0, "user", `<div data-user-message-bubble="true">${words}</div>`);
const answer = (turn, id, words = "") =>
  unit(
    turn,
    2,
    "assistant",
    words && `<p data-d-component="text">${words}</p>`,
    `${id} ${id}`,
  );

async function twice(hidden, drawn) {
  const two = await browser.newPage();
  await two.setContent(
    `<main><div style="height:0;overflow:hidden">${hidden}</div><div>${drawn}</div></main>`,
  );
  await two.addScriptTag({ path: script });
  return two;
}

test("the newest turn is read by conversation order, not the page's last node", async () => {
  // The drawn copy still shows only the first turn; the second is answered.
  const two = await twice(
    user("A", "第 2 轮复审") +
      answer("A", "a1") +
      user("B", "专项复核") +
      answer("B", "b1"),
    user("A", "第 2 轮复审") + answer("A", "a1", "第 2 轮的回信"),
  );
  assert.equal(
    await two.evaluate(() => PostPanePage.lastPrompt(document)),
    "专项复核",
  );
  assert.deepEqual(await two.evaluate(() => PostPanePage.lastReply(document)), {
    messageId: "b1",
    markdown: "",
  });
  assert.equal(await two.evaluate(() => PostPanePage.answered(document)), true);
  // Drawn now: its words are read from the drawn copy.
  await two.evaluate(
    (html) => {
      document
        .querySelector("main > div:last-child")
        .insertAdjacentHTML("beforeend", html);
    },
    user("B", "专项复核") + answer("B", "b1", "专项复核的回信"),
  );
  assert.deepEqual(await two.evaluate(() => PostPanePage.lastReply(document)), {
    messageId: "b1",
    markdown: "专项复核的回信",
  });
  await two.close();
});

test("a newest prompt not answered yet leaves the older answer before it", async () => {
  const two = await twice(
    user("A", "第 2 轮复审") + answer("A", "a1") + user("B", "专项复核"),
    user("A", "第 2 轮复审") + answer("A", "a1", "第 2 轮的回信"),
  );
  assert.equal(
    await two.evaluate(() => PostPanePage.lastPrompt(document)),
    "专项复核",
  );
  assert.equal(
    await two.evaluate(() => PostPanePage.answered(document)),
    false,
  );
  await two.close();
});

// #410 (2026-11-19): ChatGPT turned a long brief into an attachment, so the
// prompt had no bubble, only the file; the answer was never told and the
// handoff waited 30 minutes. The prompt is its turn, known by ChatGPT's id.
const attached = (turn, id) =>
  unit(
    turn,
    0,
    "user",
    '<div><span><button aria-label="粘贴的文本 (1).txt"></button><span><svg></svg><span>粘贴的文本 (1).txt</span><span>文档</span></span></span></div>',
    id,
  );

test("a prompt ChatGPT made an attachment is still the newest prompt, known by its id", async () => {
  const two = await twice(
    attached("A", "p1") + answer("A", "a1"),
    attached("A", "p1") + answer("A", "a1", "复核结论"),
  );
  assert.equal(
    await two.evaluate(() => PostPanePage.lastPrompt(document)),
    null,
  );
  assert.equal(
    await two.evaluate(() => PostPanePage.lastPromptId(document)),
    "p1",
  );
  assert.equal(await two.evaluate(() => PostPanePage.answered(document)), true);
  await two.close();
});

test("the newest prompt's id is its own, not an older one's", async () => {
  const two = await twice(
    unit(
      "A",
      0,
      "user",
      '<div data-user-message-bubble="true">第 1 轮</div>',
      "p1",
    ) +
      answer("A", "a1") +
      attached("B", "p2"),
    unit(
      "A",
      0,
      "user",
      '<div data-user-message-bubble="true">第 1 轮</div>',
      "p1",
    ) + answer("A", "a1", "第 1 轮的回信"),
  );
  assert.equal(
    await two.evaluate(() => PostPanePage.lastPromptId(document)),
    "p2",
  );
  assert.equal(
    await two.evaluate(() => PostPanePage.answered(document)),
    false,
  );
  await two.close();
});

test("submit reports the id of the prompt it sent", async () => {
  const fresh = await browser.newPage();
  await fresh.setContent(fixture);
  await fresh.addScriptTag({ path: script });
  // The page draws the sent prompt with its id a moment after the click.
  await fresh.evaluate(
    (html) => {
      document
        .getElementById("slot")
        .addEventListener("click", () =>
          setTimeout(
            () =>
              document
                .querySelector("main")
                .insertAdjacentHTML("beforeend", html),
            300,
          ),
        );
    },
    attached("N", "p9"),
  );
  const result = await fresh.evaluate(() =>
    PostPanePage.submit(document, "很长的送审"),
  );
  assert.deepEqual(result, { ok: true, promptId: "p9" });
  await fresh.close();
});

// #433：后台计时器一秒才醒一次，仍按墙钟截止，不累计轮询次数。
test("a throttled composer wait expires by wall time", async () => {
  const fresh = await browser.newPage();
  try {
    await fresh.setContent("<main></main>");
    await fresh.addScriptTag({ path: script });
    const result = await fresh.evaluate(async () => {
      const nativeTimer = window.setTimeout.bind(window);
      let now = 0;
      let timers = 0;
      Date.now = () => now;
      window.setTimeout = (callback, ms) => {
        timers++;
        return nativeTimer(() => {
          now += Math.max(1000, ms);
          callback();
        }, 0);
      };
      const answer = await PostPanePage.submit(document, "送审正文");
      return { answer, elapsed: now, timers };
    });
    assert.deepEqual(result.answer, {
      ok: false,
      reason: "no-composer",
      pressed: false,
    });
    assert.equal(result.elapsed, 15000);
    assert.equal(result.timers, 1);
  } finally {
    await fresh.close();
  }
});

// #758：总时限先到时，后台只等到时限为止。页面要赶在它之前说清没点过发送，
// 否则后台记成说不清，再多等 60 秒地址。
test("#758 no composer by the cutoff: said before it, send never pressed", async () => {
  const fresh = await browser.newPage();
  try {
    await fresh.setContent("<main></main>");
    await fresh.addScriptTag({ path: script });
    const result = await fresh.evaluate(async () => {
      const until = Date.now() + 3000;
      const answer = await PostPanePage.submit(document, "送审正文", until);
      return { answer, spare: until - Date.now() };
    });
    assert.deepEqual(result.answer, {
      ok: false,
      reason: "no-composer",
      pressed: false,
    });
    // A hidden tab's timer may wake a second late.
    assert.ok(result.spare > 1000, `${result.spare} ms before the cutoff`);
  } finally {
    await fresh.close();
  }
});

// #756：网页停在 Codex 模式时，输入框不在 form 里（2026-12-21 实测）。
// 不打字、不点发送，回单独的原因；真没有输入框、或只有正在编辑的消息和
// 「写作」块时，仍是 no-composer。
for (const [name, main, reason] of [
  [
    "the Codex composer, in no form",
    '<div><div class="ProseMirror" contenteditable="true" role="textbox"></div><button type="button" aria-label="发送">↑</button></div>',
    "codex-mode",
  ],
  [
    "a message being edited",
    '<div data-chatgpt-search-unit-key="b:2:user"><div class="ProseMirror" contenteditable="true"></div></div>',
    "no-composer",
  ],
  [
    "a message being edited, known by its author only",
    '<div data-message-author-role="user"><div class="ProseMirror" contenteditable="true"></div></div>',
    "no-composer",
  ],
  [
    "a writing block",
    '<div data-testid="chatgpt-writing-block"><div class="ProseMirror" contenteditable="true"></div></div>',
    "no-composer",
  ],
]) {
  test(`#756 no composer in a form, but ${name}: ${reason}`, async () => {
    const fresh = await browser.newPage();
    try {
      await fresh.setContent(`<main>${main}</main>`);
      await fresh.addScriptTag({ path: script });
      const result = await fresh.evaluate(async () => {
        const nativeTimer = window.setTimeout.bind(window);
        let now = 0;
        window.clicks = 0;
        document.addEventListener("click", () => window.clicks++);
        Date.now = () => now;
        window.setTimeout = (callback, ms) =>
          nativeTimer(() => {
            now += Math.max(1000, ms);
            callback();
          }, 0);
        const answer = await PostPanePage.submit(document, "送审正文");
        const box = document.querySelector(".ProseMirror");
        return { answer, words: box.textContent, clicks: window.clicks };
      });
      assert.deepEqual(result, {
        answer: { ok: false, reason, pressed: false },
        words: "",
        clicks: 0,
      });
    } finally {
      await fresh.close();
    }
  });
}

// #433：条件通过 DOM 变化唤醒，不等后台标签页被限流的计时器。
test("DOM changes wake composer waits while timers are parked", async () => {
  const fresh = await browser.newPage();
  try {
    await fresh.setContent(fixture);
    await fresh.addScriptTag({ path: script });
    const answer = await fresh.evaluate(async () => {
      const nativeTimer = window.setTimeout.bind(window);
      const box = document.querySelector(".ProseMirror");
      const parent = box.parentElement;
      box.remove();
      document.addEventListener("paste", (event) => {
        event.preventDefault();
        box.textContent += event.clipboardData.getData("text/plain");
      });
      // The test's watchdog uses the original timer; page timers never fire.
      window.setTimeout = () => 0;
      document.getElementById("slot").addEventListener("click", () => {
        const prompt = document.createElement("div");
        prompt.setAttribute("data-chatgpt-search-unit-key", "new:user");
        prompt.setAttribute("data-chatgpt-search-message-ids", "new-prompt");
        prompt.textContent = "送审正文";
        document.querySelector("main").append(prompt);
      });
      const result = PostPanePage.submit(document, "送审正文");
      queueMicrotask(() => parent.prepend(box));
      return Promise.race([
        result,
        new Promise((resolve) =>
          nativeTimer(() => resolve("未被 DOM 唤醒"), 500),
        ),
      ]);
    });
    assert.deepEqual(answer, { ok: true, promptId: "new-prompt" });
  } finally {
    await fresh.close();
  }
});

// #431: constructed attachment units, not checked against a live attachment page.
for (const old of [false, true]) {
  test(`an unreadable newest user unit never falls back to an older bubble (${old})`, async () => {
    const fresh = await browser.newPage();
    await fresh.setContent(old ? fixture : "<main></main>");
    await fresh.evaluate(() =>
      document
        .querySelector("main")
        .insertAdjacentHTML(
          "beforeend",
          '<div data-chatgpt-search-unit-key="attachment:0:user" data-chatgpt-search-message-ids="p-attachment"><svg></svg></div>' +
            '<div data-chatgpt-search-unit-key="attachment:1:assistant" data-chatgpt-search-message-ids="a-attachment"><p data-d-component="text">附件回答</p></div>',
        ),
    );
    await fresh.addScriptTag({ path: script });
    const got = await fresh.evaluate(() => ({
      prompt: PostPanePage.lastPrompt(document),
      id: PostPanePage.lastPromptId(document),
      answered: PostPanePage.answered(document),
    }));
    assert.deepEqual(got, { prompt: null, id: "p-attachment", answered: true });
    await fresh.close();
  });
}

// #544-6: the daily self-check keeps a copy of the real page's structure,
// with every word replaced, as a fixture; it must still read as the page
// does, and hold none of the conversation's words.
test("the self-check's copy of a page keeps what PostPane reads and none of its words", async () => {
  // Words in attributes, as the real page holds them (2026-11-30): a
  // project's name on its button and in a data-* label, a chat's words.
  const html = await page.evaluate(() => {
    const extra = document.createElement("nav");
    extra.innerHTML =
      '<button aria-label="营销策划 的项目操作" data-sidebar-project-label="Marketing plan" data-note="汽配项目"></button>' +
      '<button aria-label="恢复浮动聊天：自检 OK"></button>';
    document.body.append(extra);
    const copy = PostPanePage.snapshot(document);
    extra.remove();
    return copy;
  });
  for (const words of [
    "审核意见",
    "修好边界",
    "营销策划",
    "Marketing plan",
    "汽配项目",
    "自检 OK",
  ])
    assert.ok(!html.includes(words), words);
  assert.ok(!/<script|<style|href=/.test(html));
  const copy = await browser.newPage();
  await copy.setContent(html);
  await copy.addScriptTag({ path: script });
  const read = await copy.evaluate(() => ({
    missing: PostPanePage.shape(document, true),
    reply: PostPanePage.lastReply(document)?.messageId,
    prompt: PostPanePage.lastPromptId(document),
  }));
  const real = await page.evaluate(() => ({
    missing: PostPanePage.shape(document, true),
    reply: PostPanePage.lastReply(document)?.messageId,
    prompt: PostPanePage.lastPromptId(document),
  }));
  assert.deepEqual(read, real);
  await copy.close();
});

// The newest copy the daily self-check saved from chatgpt.com on this
// machine (#544-6): a page ChatGPT changed fails here the next day, before a
// relay does. Not in the repository (the person's page); skipped without one.
const latest = join(
  homedir(),
  "Library/Application Support/app.postpane.mac/self-check/snapshot-latest.html",
);
test(
  "the newest real chatgpt.com page the self-check saved still has everything PostPane reads",
  { skip: !existsSync(latest) && "no self-check copy on this machine" },
  async () => {
    const copy = await browser.newPage();
    await copy.setContent(readFileSync(latest, "utf8"));
    await copy.addScriptTag({ path: script });
    const read = await copy.evaluate(() => ({
      missing: PostPanePage.shape(document, true),
      reply: !!PostPanePage.lastReply(document)?.messageId,
      prompt: !!PostPanePage.lastPromptId(document),
    }));
    assert.deepEqual(read, { missing: [], reply: true, prompt: true });
    await copy.close();
  },
);

// #702 (#693 sleep test, 2026-12-12): ChatGPT showed a long answer in a
// 「写作」 block, an editable ProseMirror inside the answer, before the
// composer. Taken for the composer, the page held a draft and was never
// loaded again; words to send would have gone into the answer.
async function writingBlock() {
  const two = await browser.newPage();
  await two.setContent(fixture);
  await two.evaluate(() => {
    const answers = document.querySelectorAll(
      '[data-chatgpt-search-unit-key$=":assistant"]',
    );
    const block = document.createElement("div");
    block.innerHTML = `<div data-oai-writing-block-surface="" data-writing-block-variant="document" data-markdown-copy="" data-testid="chatgpt-writing-block">
      <div><header><span><span>写作</span></span><button aria-label="复制"></button><button aria-label="打开编辑器"></button></header></div>
      <div><div><div data-markdown-copy-content=""><div>
        <div class="ProseMirror" contenteditable="true" role="textbox" aria-label="开始写作"><h1>睡眠之后</h1><p>先重新加载再读。</p></div>
      </div></div></div></div>
      <div><div><span>↪</span><span>把正文收束为八节</span></div><div><span>↪</span><span>压缩重复的表述</span></div></div>
      </div>`;
    answers[answers.length - 1].appendChild(block);
  });
  await two.addScriptTag({ path: script });
  return two;
}

test("a writing block in an answer is neither the composer nor a draft", async () => {
  const two = await writingBlock();
  assert.equal(
    await two.evaluate(() => PostPanePage.drafting(document, [])),
    false,
  );
  assert.equal(
    await two.evaluate(() =>
      PostPanePage.holdsOwn(document, ["睡眠之后先重新加载再读。"]),
    ),
    false,
  );
  const shape = await two.evaluate(() => PostPanePage.shape(document));
  assert.ok(!shape.includes("composer"), JSON.stringify(shape));
  await two.close();
});

// #703 review P2-03: another editable box on the page, outside the form and
// before it, is not the composer either.
test("only the box in the form is the composer", async () => {
  const two = await writingBlock();
  await two.evaluate(() =>
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "afterbegin",
        '<div class="ProseMirror" contenteditable="true">别处的编辑框</div>',
      ),
  );
  assert.equal(
    await two.evaluate(() => PostPanePage.holdsOwn(document, ["别处的编辑框"])),
    false,
  );
  assert.deepEqual(
    await two.evaluate(() => PostPanePage.submit(document, "请审核：第四轮")),
    { ok: true },
  );
  assert.equal(await two.evaluate(() => window.sent), "请审核：第四轮");
  await two.close();
});

test("words go into the composer, not into a writing block", async () => {
  const two = await writingBlock();
  const result = await two.evaluate(() =>
    PostPanePage.submit(document, "请审核：第三轮"),
  );
  assert.deepEqual(result, { ok: true });
  assert.equal(await two.evaluate(() => window.sent), "请审核：第三轮");
  assert.ok(
    !(await two.evaluate(() =>
      document
        .querySelector('[aria-label="开始写作"]')
        .textContent.includes("第三轮"),
    )),
  );
  await two.close();
});

// #706 (#693 second sleep test): the block's own label 「写作」 and the
// follow-up suggestions ChatGPT draws under its card are not the answer;
// read in, the answer's last four lines were not its last, and PostPane
// asked ChatGPT to mend them.
test("only a writing block's text is the answer, not its label or suggestions", async () => {
  const two = await writingBlock();
  const reply = await two.evaluate(() => PostPanePage.lastReply(document));
  assert.ok(
    reply.markdown.endsWith(
      "结论：[PR](https://github.com/x/y/pull/1) 需修改\n\n# 睡眠之后\n\n先重新加载再读。",
    ),
    reply.markdown,
  );
  assert.ok(!reply.markdown.includes("写作"), reply.markdown);
  assert.ok(!reply.markdown.includes("收束"), reply.markdown);
  await two.close();
});

test("an answer in a writing block is read as the answer", async () => {
  const two = await writingBlock();
  const reply = await two.evaluate(() => PostPanePage.lastReply(document));
  assert.ok(reply.markdown.includes("睡眠之后"), reply.markdown);
  assert.ok(reply.markdown.includes("先重新加载再读。"), reply.markdown);
  await two.close();
});

// #707 review P1-01: the real page (2026-12-12 23:54): the follow-up
// suggestions sit beside the writing block in its widget, drawn twice, as
// buttons and once more as plain text. Only the block's text is the answer.
const realWriting = readFileSync(
  new URL("fixtures/writing-block.html", here),
  "utf8",
);
async function realWritingPage() {
  const two = await browser.newPage();
  await two.setContent(realWriting);
  await two.addScriptTag({ path: script });
  return two;
}

test("a writing block on the real page is read without its widget's suggestions", async () => {
  const two = await realWritingPage();
  const reply = await two.evaluate(() => PostPanePage.lastReply(document));
  assert.equal(reply.messageId, "m9");
  assert.ok(
    reply.markdown.startsWith("# 正文一\n\n## 正文二\n\n正文三"),
    reply.markdown,
  );
  assert.ok(reply.markdown.endsWith("结论：需修改"), reply.markdown);
  for (const word of ["写作", "补足", "递进"])
    assert.ok(!reply.markdown.includes(word), `${word}: ${reply.markdown}`);
  assert.deepEqual(
    await two.evaluate(() => PostPanePage.shape(document, true)),
    [],
  );
  await two.close();
});

// #707 review P1-02: a writing block whose text cannot be found is not read
// whole (its label and suggestions would be the answer again): the answer
// is not told, and the page check names it.
test("a writing block whose text cannot be found is not read as the answer", async () => {
  const two = await realWritingPage();
  await two.evaluate(() =>
    document
      .querySelector("[data-markdown-copy-content]")
      .removeAttribute("data-markdown-copy-content"),
  );
  const reply = await two.evaluate(() => PostPanePage.lastReply(document));
  assert.equal(reply.markdown, "");
  assert.ok(
    (await two.evaluate(() => PostPanePage.shape(document, true))).includes(
      "writing",
    ),
  );
  await two.close();
});

// #707 review round 2 P1-03, P2-03: the widget's own text is never the
// answer, but what the answer says around it is; and a widget whose block
// cannot be told is not read as an answer with its text left out.
async function realWritingBetween() {
  const two = await realWritingPage();
  await two.evaluate(() => {
    const widget = document.querySelector(
      '[data-client-defined-widget="writing_block"]',
    );
    widget.insertAdjacentHTML("beforebegin", "<p>写作前的说明</p>");
    widget.insertAdjacentHTML("afterend", "<p>写作后的说明</p>");
  });
  return two;
}

test("what the answer says around a writing widget is read with it", async () => {
  const two = await realWritingBetween();
  const reply = await two.evaluate(() => PostPanePage.lastReply(document));
  assert.ok(
    reply.markdown.startsWith("写作前的说明\n\n# 正文一"),
    reply.markdown,
  );
  assert.ok(
    reply.markdown.endsWith("结论：需修改\n\n写作后的说明"),
    reply.markdown,
  );
  assert.ok(!reply.markdown.includes("补足"), reply.markdown);
  await two.close();
});

test("a writing widget whose block cannot be told is not read as the answer", async () => {
  const two = await realWritingBetween();
  await two.evaluate(() =>
    document
      .querySelector('[data-testid="chatgpt-writing-block"]')
      .removeAttribute("data-testid"),
  );
  const reply = await two.evaluate(() => PostPanePage.lastReply(document));
  assert.equal(reply.markdown, "");
  assert.ok(
    (await two.evaluate(() => PostPanePage.shape(document, true))).includes(
      "writing",
    ),
  );
  await two.close();
});

test("recovery 734: a restored same-length opening after typed fallback is never sent", async () => {
  const fresh = await composer({ secure: true, keep: 0 });
  try {
    await fresh.evaluate(() => {
      const box = document.querySelector(".ProseMirror");
      const edit = document.execCommand.bind(document);
      document.execCommand = (op, ...args) => {
        const ok = edit(op, ...args);
        if (op === "insertText" && args[1] === "check B")
          box.textContent = "check A";
        return ok;
      };
    });
    const result = await open(
      fresh,
      "check B",
      await printsOf(fresh, ["check A"]),
    );
    assert.equal(await fresh.evaluate(() => window.sent), undefined);
    assert.equal(result.pressed, false);
  } finally {
    await fresh.close();
  }
});

test("recovery 734: an attachment arriving with the paste prevents the click", async () => {
  const fresh = await composer({ secure: true });
  try {
    await fresh.evaluate(() =>
      document.addEventListener(
        "paste",
        () =>
          document
            .querySelector("form")
            .insertAdjacentHTML(
              "afterbegin",
              "<div data-composer-attachments><div></div></div>",
            ),
        { once: true },
      ),
    );
    const result = await open(fresh, "check B", []);
    assert.equal(await fresh.evaluate(() => window.sent), undefined);
    assert.equal(result.pressed, false);
    assert.equal(
      await fresh.locator("[data-composer-attachments] > *").count(),
      1,
    );
  } finally {
    await fresh.close();
  }
});

test("recovery 734: another draft restoring as the old one clears is not pasted into", async () => {
  const fresh = await composer({ secure: true, draft: "check A" });
  try {
    await fresh.evaluate(() => {
      const edit = document.execCommand.bind(document);
      document.execCommand = (op, ...args) => {
        const ok = edit(op, ...args);
        if (op === "delete") {
          document.querySelector(".ProseMirror").textContent = "my words";
          document.getElementById("slot").disabled = true;
        }
        return ok;
      };
    });
    const result = await open(
      fresh,
      "check B",
      await printsOf(fresh, ["check A"]),
    );
    assert.equal(result.pressed, false);
    assert.equal(await fresh.locator(".ProseMirror").textContent(), "my words");
    assert.deepEqual(await fresh.evaluate(() => window.pastes), []);
  } finally {
    await fresh.close();
  }
});

// Time can run out in the last DOM and full-text comparisons, too.
test("send 754: the final send-button check cannot extend the deadline", async () => {
  const fresh = await composer();
  const result = await fresh.evaluate(async () => {
    const button = document.getElementById("slot");
    const get = button.getAttribute.bind(button);
    const now = Date.now;
    const until = now() + 20000;
    let checks = 0;
    button.getAttribute = (name) => {
      if (name === "aria-disabled" && !button.disabled && ++checks === 2)
        Date.now = () => now() + 20000;
      return get(name);
    };
    const reply = await PostPanePage.submit(document, "pending", until);
    return { reply, sent: window.sent, checks };
  });
  assert.ok(result.checks >= 2);
  assert.equal(result.sent, undefined);
  assert.deepEqual(result.reply, {
    ok: false,
    reason: "timeout",
    pressed: false,
  });
  await fresh.close();
});
