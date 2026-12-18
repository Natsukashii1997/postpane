// Runs content.js on the fixture with a stubbed extension runtime.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { appendFileSync } from "node:fs";
import { after, before, beforeEach } from "node:test";
import { fileURLToPath } from "node:url";

const here = new URL(".", import.meta.url);
const fixture = readFileSync(
  new URL("fixtures/conversation.html", here),
  "utf8",
);
const scripts = ["../page.js", "../content.js"].map((file) =>
  fileURLToPath(new URL(file, here)),
);
// Differential audit only: run another version of content.js.
if (process.env.POSTPANE_CONTENT) scripts[1] = process.env.POSTPANE_CONTENT;

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

// Differential audit only (POSTPANE_POSITIVES=<file>): logs every positive
// outcome a page gives, by test name, so two versions can be compared.
const LOG = process.env.POSTPANE_POSITIVES;
let current = "";
let freshening = false;
if (LOG) beforeEach((t) => (current = t.fullName ?? t.name));
async function audit(page) {
  const name = freshening ? current + " [fresh]" : current;
  let n = 0;
  await page.exposeFunction("__positive", (line) =>
    appendFileSync(LOG, JSON.stringify([name, n++, line]) + "\n"),
  );
  await page.evaluate(() => {
    const told = window.told;
    const push = told.push.bind(told);
    told.push = (m) => {
      if (
        m.type === "stale" ||
        (m.type === "turn" && m.phase === "complete" && m.cut)
      )
        window.__positive(["signal", m.type, m.conversation].join("|"));
      if (m.type === "turn" && m.phase === "complete" && !m.cut)
        window.__positive(
          ["complete", m.conversation, m.promptId, m.messageId, m.reply].join(
            "|",
          ),
        );
      return push(m);
    };
    let inner;
    Object.defineProperty(window, "listener", {
      configurable: true,
      get: () => inner,
      set(fn) {
        inner = (message, sender, respond) =>
          fn(message, sender, (r) => {
            const pos =
              r &&
              (r.told === true ||
                (message.op === "submit" && "verify" in message && r.ok) ||
                r.verified?.reply);
            if (r && (r.stale || r.stuck))
              window.__positive(
                ["signal", message.op, message.conversation].join("|"),
              );
            if (pos)
              window.__positive(
                [
                  message.op,
                  message.conversation,
                  r.promptId,
                  r.messageId ?? r.verified?.messageId,
                  r.reply ?? r.verified?.reply,
                ].join("|"),
              );
            return respond(r);
          });
      },
    });
  });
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

const OPENED = "6aed31aa-e880-83ee-9327-cd83363c9021";
/** A page at chatgpt.com `path`, `before` run in it (with `arg`) first. */
async function at(path, before = () => {}, arg = null) {
  const page = await browser.newPage();
  await page.route("https://chatgpt.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: fixture }),
  );
  await page.goto(`https://chatgpt.com${path}`);
  await page.evaluate(before, arg);
  // The #754 document rule, kept by the fixture apart from content.js
  // (`anomaly754`): a move from one conversation to another leaves the
  // document vouching for nothing until it is loaded again, and so does an
  // offline event.
  await page.evaluate(() => {
    const id = () => /\/c\/([^/?#]+)/.exec(location.pathname)?.[1] ?? null;
    let moved = false;
    let lost = false;
    const update = () => (window.anomaly754 = moved || lost);
    update();
    for (const name of ["pushState", "replaceState"]) {
      const move = history[name].bind(history);
      history[name] = (...args) => {
        const from = id();
        const result = move(...args);
        if (from && from !== id()) moved = true;
        update();
        return result;
      };
    }
    const dispatch = window.dispatchEvent.bind(window);
    window.dispatchEvent = (event) => {
      if (event.type === "offline") {
        lost = true;
        update();
      }
      return dispatch(event);
    };
  });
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
  if (LOG) await audit(page);
  for (const path of scripts) await page.addScriptTag({ path });
  return page;
}
const command = (page, message) =>
  page.evaluate(
    (message) =>
      new Promise((resolve) => window.listener(message, {}, resolve)),
    message,
  );

const reread = (page, command = {}) =>
  page.evaluate(
    (command) =>
      new Promise((resolve) =>
        window.listener({ op: "reread", ...command }, {}, resolve),
      ),
    command,
  );

/** What a freshly loaded document of the conversation `page` shows reads
 * (#754 rule: a document that lost its connection, slept with an answer on
 * its way, or moved on from one conversation to another vouches for
 * nothing; PostPane loads it again). Its history is drawn as `page` shows
 * it now: use this only where those words are ChatGPT's final answer. Read
 * through the strict receipt check (`verify` words), an ordinary reread and
 * a same-turn copy for `promptId` and answer `id`, each in a document of
 * its own loaded for it, side by side (a read waits 600 ms for the page to
 * stay still; one document per path keeps one read from marking what the
 * next is told). Each is asked as PostPane asks after loading a page again,
 * once the page reported itself: the strict check and the copy once, the
 * reread again only while it says the page is not drawn yet (`loaded:
 * false`, `REREAD_TRIES` times `REREAD_PAUSE` apart). Each counts only for
 * this prompt and answer (PP754-P1-44): `[strict, told, words]`, where
 * `told` is an uncut completion of `promptId` and `id`, and `words` the
 * copy's reply, given only when the reread told the same. */
async function freshRead(page, { verify, promptId, id, chars = 1 }) {
  const [path, html] = await page.evaluate(() => [
    location.pathname,
    document.querySelector("main").innerHTML,
  ]);
  const conversation = path.split("/").pop();
  const open = () =>
    at(path, (html) => (document.querySelector("main").innerHTML = html), html);
  freshening = true;
  const pages = await Promise.allSettled([open(), open(), open()]).finally(
    () => (freshening = false),
  );
  try {
    const opened = pages.find((p) => p.status === "rejected");
    if (opened) throw opened.reason;
    const [strictPage, copyPage, readPage] = pages.map((p) => p.value);
    const reported = (fresh) =>
      fresh.waitForFunction(() => window.told.some((m) => m.type === "page"));
    const [strict, copy, [read, said]] = await Promise.all([
      reported(strictPage).then(() =>
        command(strictPage, { op: "submit", verify, conversation, until: 0 }),
      ),
      reported(copyPage).then(() =>
        reread(copyPage, {
          op: "rereadSame",
          verifyOnly: true,
          conversation,
          promptId,
          progress: { id, chars },
        }),
      ),
      reported(readPage).then(async () => {
        let read = await reread(readPage, { conversation });
        for (let n = 0; read?.loaded === false && n < 5; n++) {
          await readPage.waitForTimeout(2000);
          read = await reread(readPage, { conversation });
        }
        const said = await readPage.evaluate(() =>
          window.told.filter(
            (m) => m.type === "turn" && m.phase === "complete" && m.reread,
          ),
        );
        return [read, said];
      }),
    ]);
    const whole = said.find(
      (m) =>
        !m.cut &&
        m.conversation === conversation &&
        m.promptId === promptId &&
        m.messageId === id,
    );
    const told = read?.told === true && said.length === 1 && !!whole;
    const verified = copy?.verified;
    const same =
      verified &&
      !verified.cut &&
      verified.conversation === conversation &&
      verified.promptId === promptId &&
      verified.messageId === id &&
      (!told || verified.reply === whole.reply);
    return [
      strict?.ok === true && strict.promptId === promptId,
      told,
      same ? verified.reply : undefined,
    ];
  } finally {
    await Promise.all(
      pages.map((p) => (p.status === "fulfilled" ? p.value.close() : null)),
    );
  }
}

export {
  freshRead,
  browser,
  fixture,
  OPENED,
  at,
  command,
  reread,
  scripts,
  turns,
  turnsWhen,
};
