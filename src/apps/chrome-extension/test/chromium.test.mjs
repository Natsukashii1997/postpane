// Runs the extension itself in Chromium (#507 review): the worker, the
// content scripts and Chrome's own tabs. What the stubbed tests cannot show:
// what Chrome does to a tab it discards, and to messages for a page too busy
// to take them. PostPane is not there (no native host): the worker's own
// functions are called.
//
// chatgpt.com is a server here, answering every address with the fixture:
// Chromium is told to find the name at it. Not by Playwright's routes: a
// tab the extension makes loads before they are set, from the real site.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { fileURLToPath } from "node:url";

// A 500ms extension timer took 10.5s on a hosted Intel Mac (#746).
// Sample the target's real clock only during an outstanding Playwright
// command or while reading the proof of a page response. No foreground
// switch, synthetic clock, extra send, or change to the original deadline.
const hostedIntel =
  process.env.GITHUB_ACTIONS === "true" &&
  process.env.RUNNER_OS === "macOS" &&
  process.env.RUNNER_ARCH === "X64";
async function observeClock(target, task) {
  if (!hostedIntel) return task();
  let pending = false;
  const timer = setInterval(async () => {
    if (pending) return;
    pending = true;
    try {
      await target.evaluate(() => performance.now());
    } catch {
      // Only the original command determines the outcome.
    } finally {
      pending = false;
    }
  }, 200);
  try {
    return await task();
  } finally {
    clearInterval(timer);
  }
}

function observedWorker(target) {
  if (!hostedIntel) return target;
  return {
    evaluate: (...args) => observeClock(target, () => target.evaluate(...args)),
  };
}
const extension = fileURLToPath(new URL("..", import.meta.url));
// The fixture, with what chatgpt.com does and its stand-in composer leaves
// out: a paste goes into the box, and words sent show as a new prompt. A
// tab in the background runs its timers once a second, so each wait the
// page would sit out in full takes ten times as long.
const fixture = readFileSync(
  new URL("fixtures/conversation.html", import.meta.url),
  "utf8",
).replace(
  "</body>",
  `<script>
    box.addEventListener("paste", (event) => {
      event.preventDefault();
      box.append(event.clipboardData.getData("text/plain"));
    });
    slot.addEventListener("click", () => {
      const turn = document.createElement("div");
      turn.dataset.chatgptSearchUnitKey = "x:9:user";
      turn.dataset.chatgptSearchMessageIds = "p9";
      turn.innerHTML = "<div data-user-message-bubble></div>";
      turn.firstChild.textContent = window.sent;
      document.querySelector("main").append(turn);
      // #542 round 5: a project's new chat gets its address a moment after
      // the words go (ok); or Changhao moves the tab on to a conversation of
      // his own as they go, before they show (his).
      const at = (id) => history.pushState({}, "", "/c/" + id);
      if (location.pathname === "/g/g-p-ok/project")
        setTimeout(() => {
          at("6af7ec47-c0f4-83ee-9b9e-0000000000a1");
          document.querySelector("main").append(document.createElement("i"));
        }, 300);
      // #544: the address comes before the words' prompt shows.
      if (location.pathname === "/g/g-p-early/project") {
        // A new chat's page holds no other prompt.
        for (const node of document.querySelectorAll(
          '[data-chatgpt-search-unit-key$=":user"]',
        ))
          node.remove();
        at("6af7ec47-c0f4-83ee-9b9e-0000000000a3");
        setTimeout(() => document.querySelector("main").append(turn), 300);
      }
      if (location.pathname === "/g/g-p-his/project") {
        at("6af7ec47-c0f4-83ee-9b9e-0000000000a2");
        for (const node of document.querySelectorAll(
          '[data-chatgpt-search-unit-key$=":user"]',
        ))
          node.remove();
        const his = document.createElement("div");
        his.dataset.chatgptSearchUnitKey = "h:0:user";
        his.dataset.chatgptSearchMessageIds = "pHis";
        // His only prompt is the very words the opening's are, no request
        // named (#542 round 6).
        his.innerHTML = "<div data-user-message-bubble>第 1 轮</div>";
        document.querySelector("main").append(his);
      }
    });
  </script></body>`,
);
const conversation = (n) =>
  `6af7ec47-c0f4-83ee-9b9e-${String(n).padStart(12, "0")}`;
const address = (id) => `https://chatgpt.com/c/${id}`;

let context;
let worker;
let server;
let scratch;
let initialTabs;
// How often each address was loaded: a tab loaded again loads its own.
const loads = new Map();
// Words ChatGPT has as an address's newest prompt, which a page loaded
// before they went in does not show: a load from then on draws them.
const asked = new Map();
// An address's page whole, in place of the fixture (#669).
const served = new Map();
// ChatGPT cannot be reached: every connection is dropped (#669).
let offline = false;
/** The fixture with `words` as its newest prompt, or each of a list as a
 * prompt of its own, in order (ids p8, p9, ...): `null` a turn not drawn
 * yet, with no bubble; "" one with an empty bubble. */
const withPrompt = (words) =>
  fixture.replace(
    "</main>",
    `${[words]
      .flat()
      .map(
        (one, n) =>
          `<div data-chatgpt-search-unit-key="x:${8 + n}:user" data-chatgpt-search-message-ids="p${8 + n}">${
            one === null
              ? ""
              : `<div data-user-message-bubble="true">${one}</div>`
          }</div>`,
      )
      .join("")}</main>`,
  );

before(async () => {
  scratch = mkdtempSync(join(tmpdir(), "postpane-extension-"));
  const [key, cert] = [join(scratch, "key.pem"), join(scratch, "cert.pem")];
  execFileSync(
    "openssl",
    `req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=chatgpt.com -keyout ${key} -out ${cert}`.split(
      " ",
    ),
    { stdio: "ignore" },
  );
  server = createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    (request, response) => {
      if (offline) return request.socket.destroy();
      const url = `https://chatgpt.com${request.url}`;
      loads.set(url, (loads.get(url) ?? 0) + 1);
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      const page = served.get(url) ?? fixture;
      response.end(asked.has(url) ? withPrompt(asked.get(url)) : page);
    },
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context = await chromium.launchPersistentContext(join(scratch, "profile"), {
    channel: "chromium",
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      // Every name is found at the server, past any proxy the machine is
      // set to use, so nothing leaves it.
      `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`,
      "--no-proxy-server",
      "--ignore-certificate-errors",
    ],
  });
  worker = observedWorker(
    context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker")),
  );
  if (!context.pages().length) await context.newPage();
  initialTabs = await worker.evaluate(async () =>
    (await chrome.tabs.query({})).map((tab) => tab.id),
  );
});
// Only the disposable profile above. Include tabs made by the worker and
// discarded tabs that Playwright can no longer see. Keep the initial tab so
// the browser stays alive. All tabs within a scenario still run together.
afterEach(async () => {
  await worker.evaluate(async (keep) => {
    const ids = (await chrome.tabs.query({}))
      .map((tab) => tab.id)
      .filter((id) => !keep.includes(id));
    if (ids.length) await chrome.tabs.remove(ids);
  }, initialTabs);
});
after(async () => {
  await context?.close();
  server?.close();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

/** A tab showing conversation `n`, once the worker lists it: its page, its
 * id, and the conversation. */
async function open(n) {
  const id = conversation(n);
  const page = await context.newPage();
  await page.goto(address(id));
  const tabId = await listed(id);
  await worker.evaluate((id) => watched.add(id), id);
  return { page, tabId, id };
}

/** The id of the tab the worker lists for `id`, waited for. */
async function listed(id) {
  for (let tries = 0; tries < 50; tries++) {
    const tabId = await worker.evaluate((id) => tabFor(id), id);
    if (tabId !== null) return tabId;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no tab listed for ${id}`);
}

/** The tabs at `id`'s address, as Chrome has them. */
const tabsAt = (id) =>
  worker.evaluate(
    async (url) =>
      (await chrome.tabs.query({ url })).map(({ id, discarded }) => ({
        id,
        discarded,
      })),
    address(id),
  );

// The page showing conversation `id`, other than `but`, waited for: Chrome
// saying its tab is loaded does not say Playwright has it listed yet (#667's
// check found none once). Never listed, the pages there are told.
async function pageAt(id, but) {
  for (let tries = 0; tries < 100; tries++) {
    const page = context
      .pages()
      .find((page) => page !== but && page.url() === address(id));
    if (page) return page;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const there = context.pages().map((page) => page.url());
  assert.fail(`no page shows ${address(id)}: ${there.join(", ")}`);
}

/** Puts a tab in front, so the others are in the background. */
async function inFront() {
  const page = await context.newPage();
  await page.goto("about:blank");
  await page.bringToFront();
}

/** Discards `tabId`: the id Chrome gives the discarded tab. */
const discard = (tabId) =>
  worker.evaluate(
    async (tabId) => (await chrome.tabs.discard(tabId)).id,
    tabId,
  );

test("Chrome gives a discarded tab a new id; words for its conversation load it again and go in", async () => {
  const { tabId, id } = await open(1);
  await inFront();
  const renamed = await discard(tabId);
  // The fact the stubbed tests stand on (2026-11-22, Chromium 156).
  assert.notEqual(renamed, tabId, "a discarded tab keeps its id");
  assert.deepEqual(await tabsAt(id), [{ id: renamed, discarded: true }]);
  const before = loads.get(address(id));
  const sent = await worker.evaluate((id) => send(id, "下一轮"), id);
  assert.equal(sent.ok, true, JSON.stringify(sent));
  assert.equal(loads.get(address(id)), before + 1, "loaded again, once");
  assert.deepEqual(
    await tabsAt(id),
    [{ id: renamed, discarded: false }],
    "and no other tab made for it",
  );
  const page = await pageAt(id);
  assert.equal(await page.evaluate(() => window.sent), "下一轮");
});

// #782: the page the site drew at `/c/<id>` stays before the one it shows at
// the project's address, not displayed, with a composer of its own.
test("words for a conversation whose first page is kept hidden go in the one shown, in a tab behind", async () => {
  const id = conversation(782);
  served.set(
    address(id),
    fixture
      .replaceAll(
        'document.querySelector("main")',
        'document.querySelector("main:not([hidden])")',
      )
      .replace(
        "</body>",
        `<script>
          const copy = document.querySelector("main").cloneNode(true);
          copy.hidden = true;
          copy.append(document.querySelector("form").cloneNode(true));
          document.body.prepend(copy);
          history.replaceState({}, "", "/g/g-p-ok/c/${id}");
        </script></body>`,
      ),
  );
  const page = await context.newPage();
  await page.goto(address(id));
  await listed(id);
  await worker.evaluate((id) => watched.add(id), id);
  await inFront();
  const sent = await worker.evaluate((id) => send(id, "下一轮"), id);
  assert.equal(sent.ok, true, JSON.stringify(sent));
  assert.equal(await page.evaluate(() => window.sent), "下一轮");
  assert.equal(
    await page.evaluate(
      () => document.querySelector("[hidden] .ProseMirror").textContent,
    ),
    "",
  );
  served.delete(address(id));
});

// #782, as the real site drew it (2026-12-23): a tab just made shows an empty
// `main` first, the turns and the composer together some 600 ms after, and
// moves to the project's address, a second copy shown, 160 ms after that.
test("words for a conversation with no tab open wait for its turns to be drawn", async () => {
  const id = conversation(7821);
  served.set(
    address(id),
    fixture
      .replaceAll(
        'document.querySelector("main")',
        'document.querySelector("main:not([hidden])")',
      )
      .replace(
        "</body>",
        `<script>{
          const main = document.querySelector("main");
          const form = document.querySelector("form");
          const inner = [...main.childNodes];
          main.replaceChildren();
          form.remove();
          setTimeout(() => {
            main.append(...inner);
            document.body.append(form);
            setTimeout(() => {
              const copy = main.cloneNode(true);
              copy.hidden = true;
              copy.append(form.cloneNode(true));
              document.body.prepend(copy);
              history.replaceState({}, "", "/g/g-p-ok/c/${id}");
              // Whether the page then shown is empty at first is not known
              // of the real site; it may be.
              const again = [...main.childNodes];
              main.replaceChildren();
              setTimeout(() => main.append(...again), 100);
            }, 160);
          }, 700);
        }</script></body>`,
      ),
  );
  await inFront();
  await worker.evaluate((id) => watched.add(id), id);
  const sent = await worker.evaluate((id) => send(id, "下一轮"), id);
  assert.equal(sent.ok, true, JSON.stringify(sent));
  const page = context.pages().find((page) => page.url().includes(id));
  assert.equal(await page.evaluate(() => window.sent), "下一轮");
  served.delete(address(id));
});

test("a completed scenario leaves no ChatGPT tabs competing with the next one", async () => {
  const urls = await worker.evaluate(async () =>
    (await chrome.tabs.query({ url: "https://chatgpt.com/*" })).map(
      (tab) => tab.url,
    ),
  );
  assert.deepEqual(urls, []);
});

test("reading again loads a discarded tab again, and reads it", async () => {
  const { tabId, id } = await open(2);
  await inFront();
  await discard(tabId);
  const before = loads.get(address(id));
  const read = await worker.evaluate((id) => readAgain(id), id);
  assert.equal(read.reloaded, true, JSON.stringify(read));
  assert.notEqual(read.outcome, "unreachable");
  assert.notEqual(read.outcome, "unopened");
  assert.equal(loads.get(address(id)), before + 1);
  assert.equal((await tabsAt(id)).length, 1);
});

// #507 review P1-01: a page that says nothing may be writing an answer.
test("a page too busy to answer is not loaded again: the words go to a tab made for them", async () => {
  const { page, tabId, id } = await open(3);
  await inFront();
  // Its thread held for longer than a sending waits on it: no message is
  // answered and no script goes in meanwhile.
  // A timer scheduled in a background tab can start *after* the worker
  // has already sent its message. Observe entry into the busy task first.
  const entered = page.waitForEvent(
    "console",
    (message) => message.text() === "fixture busy",
  );
  await page.evaluate(() => {
    window.kept = "not loaded again";
    setTimeout(() => {
      const until = Date.now() + 14000;
      console.log("fixture busy");
      while (Date.now() < until);
    }, 0);
  });
  await entered;
  const before = loads.get(address(id));
  const sent = await worker.evaluate((id) => send(id, "下一轮"), id);
  assert.equal(sent.ok, true, JSON.stringify(sent));
  const there = await tabsAt(id);
  assert.equal(there.length, 2, "one made beside it");
  assert.ok(there.some((tab) => tab.id === tabId));
  assert.equal(loads.get(address(id)), before + 1, "only the one made loads");
  // Free again, the page is the one it was, and took no words.
  assert.equal(await page.evaluate(() => window.kept), "not loaded again");
  assert.equal(await page.evaluate(() => window.sent), undefined);
});

// #507 review P1-03: words for a conversation go into no other.
test("a tab moved to another conversation takes none of the words", async () => {
  const { page, tabId, id } = await open(4);
  const other = conversation(5);
  // The page moves on without loading, as chatgpt.com does; nothing tells
  // the worker, which still lists the tab for the conversation it showed.
  await page.evaluate((path) => history.pushState({}, "", path), `/c/${other}`);
  assert.equal(await worker.evaluate((id) => tabFor(id), id), tabId);
  // Asked to send as if it still showed it: refused by the page itself.
  const refused = await worker.evaluate(
    ([tabId, id]) => submit(tabId, "下一轮", Date.now() + 20000, id),
    [tabId, id],
  );
  assert.deepEqual(refused, {
    ok: false,
    reason: "other-conversation",
    pressed: false,
  });
  // A sending finds it shows another, and makes a tab for the words.
  const sent = await worker.evaluate((id) => send(id, "下一轮"), id);
  assert.equal(sent.ok, true, JSON.stringify(sent));
  assert.equal(await page.evaluate(() => window.sent), undefined);
  assert.equal(
    await page.evaluate(
      () => document.querySelector(".ProseMirror").textContent,
    ),
    "",
  );
  const made = await pageAt(id, page);
  assert.equal(await made.evaluate(() => window.sent), "下一轮");
});

// A listed tab that went to another site: Chrome tells the extension no
// address but chatgpt.com's, so it is listed still, and takes no script.
test("a listed tab gone to another site is not loaded again", async () => {
  const { page, tabId, id } = await open(6);
  const elsewhere = "https://example.com/form";
  await page.goto(elsewhere);
  await page.evaluate(() => (window.kept = "not loaded again"));
  assert.equal(
    await worker.evaluate((id) => tabFor(id), id),
    tabId,
    "nothing told the worker it left",
  );
  const before = loads.get(elsewhere);
  const sent = await worker.evaluate((id) => send(id, "下一轮"), id);
  assert.equal(sent.ok, true, JSON.stringify(sent));
  assert.equal(loads.get(elsewhere), before);
  assert.equal(await page.evaluate(() => window.kept), "not loaded again");
  assert.equal(await page.evaluate(() => window.sent), undefined);
});

// Review round 3, P1-01: only a tab Chrome itself says has nothing loaded
// is loaded again. A page that crashed: at its address still, not discarded,
// `status: "unloaded"`, and it takes no script (2026-11-22, Chromium 156).
test("a tab whose page crashed is unloaded as Chrome has it: loaded again, it takes the words", async () => {
  const { page, tabId, id } = await open(11);
  const crash = await context.newCDPSession(page);
  crash.send("Page.crash").catch(() => {});
  let tab;
  for (let tries = 0; tries < 50 && tab?.status !== "unloaded"; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    tab = await worker.evaluate((tabId) => chrome.tabs.get(tabId), tabId);
  }
  assert.deepEqual(
    [tab.status, !!tab.discarded, tab.url],
    ["unloaded", false, address(id)],
  );
  assert.equal(
    await worker.evaluate((tabId) => scripted(tabId, Date.now() + 5000), tabId),
    "refused",
  );
  const before = loads.get(address(id));
  const sent = await worker.evaluate((id) => send(id, "下一轮"), id);
  assert.equal(sent.ok, true, JSON.stringify(sent));
  assert.equal(loads.get(address(id)), before + 1, "loaded again, once");
  const there = await worker.evaluate(
    async (url) => (await chrome.tabs.query({ url })).map((tab) => tab.id),
    address(id),
  );
  assert.deepEqual(there, [tabId], "and no tab made beside it");
});

// #509: words never known to have gone in are looked for where ChatGPT
// keeps them. `find` is the worker's own; the page reads what it shows.
const find = async (id, request, after = "p8") => {
  const found = await worker.evaluate(
    ([id, request, after]) => find(id, request, after),
    [id, request, after],
  );
  return found.outcome === "there" ? found : found.outcome;
};

test("words that went in are found: the tab is loaded again, and shows them", async () => {
  const { page, id } = await open(7);
  const request = "h1a2~send1795233002405";
  // They went in after the page was drawn, and it never heard.
  asked.set(address(id), `【驿窗送审 ${request}】下一轮`);
  await page.evaluate(() => (window.kept = "as drawn"));
  const before = loads.get(address(id));
  assert.deepEqual(await find(id, request), {
    outcome: "there",
    promptId: "p8",
  });
  assert.equal(loads.get(address(id)), before + 1, "loaded again, once");
  assert.equal((await tabsAt(id)).length, 1, "and no tab made for it");
  assert.equal(await page.evaluate(() => window.kept), undefined);
});

test("words that did not go are told absent, of a page loaded again", async () => {
  const { id } = await open(8);
  // The last words known to have gone in, then nothing.
  asked.set(address(id), "【驿窗送审 h1a2~send1795233002400】上一轮");
  const before = loads.get(address(id));
  assert.equal(await find(id, "h1a2~send1795233002406"), "absent");
  assert.equal(loads.get(address(id)), before + 1);
  assert.equal((await tabsAt(id)).length, 1);
});

test("a discarded tab is loaded again once to look, not twice", async () => {
  const { tabId, id } = await open(9);
  const request = "h1a2~send1795233002407";
  asked.set(address(id), `【驿窗送审 ${request}】下一轮`);
  await inFront();
  await discard(tabId);
  const before = loads.get(address(id));
  assert.equal((await find(id, request)).outcome, "there");
  assert.equal(loads.get(address(id)), before + 1);
  assert.equal((await tabsAt(id)).length, 1);
});

// #507 review P1-01: the words often did go in, and their answer is being
// written; loading the page again would end it.
test("a page writing an answer is not loaded again to look: not told", async () => {
  const { page, id } = await open(10);
  await page.evaluate(() => {
    window.kept = "not loaded again";
    const stop = document.createElement("button");
    stop.dataset.testid = "stop-button";
    document.querySelector("main").append(stop);
  });
  const before = loads.get(address(id));
  assert.equal(await find(id, "h1a2~send1795233002408"), "unread");
  assert.equal(loads.get(address(id)), before);
  assert.equal(await page.evaluate(() => window.kept), "not loaded again");
});

// #509 round 1 P1-01: Changhao asked something after the words went in;
// they are not the newest prompt, and are found all the same.
test("words followed by another prompt are found, not told absent", async () => {
  const { id } = await open(15);
  const request = "h1a2~send1795233002415";
  asked.set(address(id), [
    "【驿窗送审 h1a2~send1795233002400】上一轮",
    `【驿窗送审 ${request}】下一轮`,
    "我又问了一句别的",
  ]);
  assert.deepEqual(await find(id, request), {
    outcome: "there",
    promptId: "p9",
  });
  // Absent only past the last words known to have gone in: not on the
  // page, not known.
  assert.equal(await find(id, "h1a2~send1795233002416", "p1"), "unread");
  assert.equal(await find(id, "h1a2~send1795233002416", "p8"), "absent");
});

// #509 round 1 P1-03: words Changhao has in hand are not lost to a look.
test("a page holding a draft is not loaded again to look, and keeps it", async () => {
  const { page, id } = await open(16);
  await page.evaluate(() => {
    document.querySelector(".ProseMirror").textContent = "还没发的问题";
  });
  const before = loads.get(address(id));
  assert.equal(await find(id, "h1a2~send1795233002417"), "unread");
  assert.equal(loads.get(address(id)), before);
  assert.equal(
    await page.evaluate(
      () => document.querySelector(".ProseMirror").textContent,
    ),
    "还没发的问题",
  );
});

// #509 round 2 P1-01: a turn still drawing (no bubble, or an empty one)
// may be the words; with Changhao's later prompt drawn, they are not known.
test("a prompt not drawn yet, before a later one, keeps words from being told absent", async () => {
  for (const [n, drawing] of [
    [17, null],
    [18, ""],
  ]) {
    const { id } = await open(n);
    asked.set(address(id), [
      "【驿窗送审 h1a2~send1795233002400】上一轮",
      drawing,
      "我又问了一句别的",
    ]);
    assert.equal(
      await find(id, `h1a2~send17952330024${n}`, "p8"),
      "unread",
      JSON.stringify(drawing),
    );
  }
});

// #509 round 2 P1-03: a file waiting beside an empty box lights send, as
// `submit` reads it (#429); the page is not loaded again, and keeps it.
test("a page with a file waiting to be sent is not loaded again to look", async () => {
  const { page, id } = await open(19);
  await page.evaluate(() => {
    document.getElementById("slot").disabled = false;
  });
  const before = loads.get(address(id));
  assert.equal(await find(id, "h1a2~send1795233002419"), "unread");
  assert.equal(loads.get(address(id)), before);
  assert.equal(
    await page.evaluate(() => document.getElementById("slot").disabled),
    false,
  );
});

// Found in real Chromium (2026-11-22, `real-chromium-find/probe-reload-
// report-before.log`, 8 times in 10): a tab in front loaded again hides its
// old page as it goes, which says so (`visibilitychange`), and was taken
// for the new one: the newest prompt was asked of a page on its way out.
test("a tab in front loaded again to look is read once its new page is there", async () => {
  for (let n = 12; n < 15; n++) {
    const { page, id } = await open(n);
    const request = `h1a2~send17952330024${n}`;
    asked.set(address(id), `【驿窗送审 ${request}】下一轮`);
    await page.bringToFront();
    await page.waitForFunction(
      () => document.visibilityState === "visible",
      undefined,
      { timeout: 5000 },
    );
    assert.deepEqual(
      await find(id, request),
      { outcome: "there", promptId: "p8" },
      `try ${n}`,
    );
    await page.close();
  }
});

// #542: an ended relay's tabs are closed, in Chrome as it is: the ones the
// extension made, in its group; not Changhao's own, nor one in front, nor
// one holding a draft. A discarded one has a new id and is closed too. A
// conversation taken on again gets a tab again.
test("an ended relay's tabs in the relay group are closed, and only those; taken on again, it gets one", async () => {
  const made = async (n) => {
    const id = conversation(n);
    await worker.evaluate((id) => watched.add(id), id);
    const got = await worker.evaluate((id) => make(id, Date.now() + 15000), id);
    assert.ok(got.tabId, JSON.stringify(got));
    const grouped = await worker.evaluate(
      async (tabId) => (await chrome.tabs.get(tabId)).groupId,
      got.tabId,
    );
    assert.notEqual(grouped, -1, "made in the relay group");
    return { id, tabId: got.tabId };
  };
  const plain = await made(30);
  // Changhao's own tab of the same conversation, outside the group.
  const own = await context.newPage();
  await own.goto(address(plain.id));
  const discarded = await made(31);
  const draft = await made(32);
  const front = await made(33);
  const drafting = await pageAt(draft.id);
  await drafting.evaluate(() => {
    document.querySelector(".ProseMirror").textContent = "还没发的问题";
  });
  await inFront();
  await discard(discarded.tabId);
  await worker.evaluate(
    (tabId) => chrome.tabs.update(tabId, { active: true }),
    front.tabId,
  );
  const ids = [plain.id, discarded.id, draft.id, front.id];
  await worker.evaluate(
    (ids) => onHost({ type: "watch", conversations: ids, ended: ids }),
    ids,
  );
  const count = async (id) => (await tabsAt(id)).length;
  const settled = async (want) => {
    for (let tries = 0; tries < 50; tries++) {
      const now = await Promise.all(ids.map(count));
      if (JSON.stringify(now) === JSON.stringify(want)) return now;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return Promise.all(ids.map(count));
  };
  // His own stays; the discarded one goes; the draft and the one in front
  // stay.
  assert.deepEqual(await settled([1, 0, 1, 1]), [1, 0, 1, 1]);
  assert.equal(own.isClosed(), false);
  assert.equal(
    await drafting.evaluate(
      () => document.querySelector(".ProseMirror").textContent,
    ),
    "还没发的问题",
  );
  // Another tab made active: the one in front is closed now.
  await inFront();
  assert.deepEqual(await settled([1, 0, 1, 0]), [1, 0, 1, 0]);
  // Taken on by a new handoff: no longer ended, and words for it make a
  // tab again.
  await worker.evaluate(
    (ids) => onHost({ type: "watch", conversations: ids }),
    ids,
  );
  const sent = await worker.evaluate((id) => send(id, "下一轮"), discarded.id);
  assert.equal(sent.ok, true, JSON.stringify(sent));
  assert.equal(await count(discarded.id), 1);
});

// #542 review P1-01: an opening that failed left a tab whose conversation
// PostPane never heard of; once its handoff ended, it is closed by the
// handoff: by its conversation, kept in local storage past a restart; a
// blank one, while its page says it is still that blank page.
test("the tabs a failed opening left are closed once its handoff ended", async () => {
  const made = async (url) => {
    const tabId = await worker.evaluate(async (url) => {
      const tab = await chrome.tabs.create({ url, active: false });
      await group(tab.id);
      return tab.id;
    }, url);
    // Its page there, so the tab shows what it does.
    for (let tries = 0; tries < 50; tries++) {
      if (await worker.evaluate((tabId) => pages.has(tabId), tabId)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return tabId;
  };
  const id = conversation(34);
  const shown = await made(address(id));
  const blankTab = await made("https://chatgpt.com/");
  // The words may have gone: the conversation is the handoff's as its page
  // shows them as its only prompt (round 4, P1-06); before, it does not.
  const own1 = () =>
    worker.evaluate(
      (tabId) =>
        own(tabId, "h9a1~1", {
          conversation: null,
          text: "【驿窗送审 h9a1~1】\n第 1 轮",
        }),
      shown,
    );
  await own1();
  assert.equal(
    (await worker.evaluate(() => chrome.storage.local.get("strays"))).strays?.[
      id
    ],
    undefined,
  );
  const page = await pageAt(id);
  await page.evaluate(() => {
    for (const node of document.querySelectorAll(
      '[data-chatgpt-search-unit-key$=":user"]',
    ))
      node.remove();
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="x:8:user"><div data-user-message-bubble="true">【驿窗送审 h9a1~1】\n第 1 轮</div></div>',
      );
  });
  await own1();
  await worker.evaluate((tabId) => own(tabId, "h9a1~2"), blankTab);
  assert.deepEqual(
    await worker.evaluate(
      async () => (await chrome.storage.local.get("strays")).strays,
    ),
    { [id]: "h9a1" },
  );
  assert.equal(
    await worker.evaluate(
      async (tabId) =>
        (await chrome.storage.session.get("blank")).blank[tabId].path,
      blankTab,
    ),
    "/",
  );
  await inFront();
  await worker.evaluate(() =>
    onHost({ type: "watch", conversations: [], endedRelays: ["h9a1"] }),
  );
  const exists = (tabId) =>
    worker.evaluate(
      (tabId) =>
        chrome.tabs.get(tabId).then(
          () => true,
          () => false,
        ),
      tabId,
    );
  for (let tries = 0; tries < 50; tries++) {
    if (!(await exists(shown)) && !(await exists(blankTab))) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.deepEqual(
    [await exists(shown), await exists(blankTab)],
    [false, false],
  );
});

// #542 review round 5, P1-06: an opening in Chrome as it is, its page the
// extension's own scripts. The words' prompt is the one the page that sent
// them showed; moved on to a conversation of Changhao's as they went, the
// opening is not confirmed, and that conversation is not the handoff's.
test("an opening is confirmed by the prompt its words became, not by where the tab went", async () => {
  const opened = (project, request, named = true) =>
    worker.evaluate(
      ([project, request, named]) =>
        open(
          named ? `【驿窗送审 ${request}】\n第 1 轮` : "第 1 轮",
          `https://chatgpt.com${project}`,
          request,
        ),
      [project, request, named],
    );
  const ok = await opened("/g/g-p-ok/project", "h9c1~1");
  assert.deepEqual(
    { ...ok, title: undefined },
    {
      ok: true,
      conversation: "6af7ec47-c0f4-83ee-9b9e-0000000000a1",
      title: undefined,
      promptId: "p9",
    },
  );
  const his = await opened("/g/g-p-his/project", "h9c2~1");
  assert.deepEqual(his, { ok: false, reason: "unconfirmed", pressed: true });
  // Words with no request named (an older PostPane's), his only prompt the
  // very same: no proof either (round 6).
  const bare = await opened("/g/g-p-his/project", "h9c3~1", false);
  assert.deepEqual(bare, { ok: false, reason: "unconfirmed", pressed: true });
  // #544 (2026-12-03, 12-09): the daily self-check's words name no request
  // and its page got its address first: known by its only prompt, just them.
  const check = await worker.evaluate(() =>
    open(
      "自检 2026-12-09，只回 OK",
      "https://chatgpt.com/g/g-p-early/project",
      "check-2026-12-09-1",
    ),
  );
  assert.deepEqual(
    [check.ok, check.conversation, check.promptId, check.reason],
    [true, "6af7ec47-c0f4-83ee-9b9e-0000000000a3", "p9", undefined],
  );
  const kept = await worker.evaluate(() =>
    chrome.storage.local.get(["strays", "watched", "asks"]),
  );
  const HIS = "6af7ec47-c0f4-83ee-9b9e-0000000000a2";
  assert.equal(kept.strays?.[HIS], undefined);
  assert.ok(!kept.watched.includes(HIS));
  assert.equal(kept.asks?.[HIS], undefined);
  assert.deepEqual(kept.asks?.["6af7ec47-c0f4-83ee-9b9e-0000000000a1"], ["p9"]);
});

// #542 review round 6, P2-11: two pages of one conversation, in Chrome as
// it is. Changhao asks in one and stops the answer; PostPane's words go in
// by the other and let his hold go; his stop, told seconds later, does not
// take the conversation back.
test("a stop told late of a prompt PostPane's words let go keeps it let go", async () => {
  const { page: mine, id } = await open(40);
  const his = await context.newPage();
  await his.goto(address(id));
  const listedTwice = () =>
    worker.evaluate(
      (id) => [...pages.values()].filter((p) => p.conversation === id).length,
      id,
    );
  for (let tries = 0; tries < 50 && (await listedTwice()) < 2; tries++)
    await new Promise((resolve) => setTimeout(resolve, 100));
  await worker.evaluate(() => {
    const told = goneOn;
    self.heard = [];
    self.goneOn = (message) => {
      heard.push(message.phase);
      return told(message);
    };
  });
  const kept = (key) =>
    worker.evaluate(
      async ([key, id]) => (await chrome.storage.local.get(key))[key]?.[id],
      [key, id],
    );
  const until = async (check, what) => {
    for (let tries = 0; tries < 100; tries++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(what);
  };
  // He asks; the answer begins.
  await his.evaluate(() => {
    const turn = document.createElement("div");
    turn.dataset.chatgptSearchUnitKey = "h:0:user";
    turn.dataset.chatgptSearchMessageIds = "pHis";
    turn.innerHTML = "<div data-user-message-bubble>我自己的问题</div>";
    document.querySelector("main").append(turn);
    slot.type = "button";
    slot.setAttribute("aria-label", "停止");
  });
  await until(async () => "pHis" in ((await kept("taken")) ?? {}), "his");
  // PostPane's words go in by the other page.
  const sent = await worker.evaluate(
    (id) => send(id, "【驿窗送审 h9d1~send1】\n下一轮"),
    id,
  );
  assert.equal(sent.ok, true);
  assert.equal(sent.promptId, "p9");
  await until(async () => (await kept("taken")) === undefined, "let go");
  assert.deepEqual(await kept("freed"), ["pHis"]);
  // He stops it, nothing written: told after 2.6 s.
  await his.evaluate(() => {
    slot.type = "submit";
    slot.setAttribute("aria-label", "发送");
    document.querySelector("main").append(document.createElement("i"));
  });
  await until(
    () => worker.evaluate(() => heard.includes("stopped")),
    "stopped",
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(await kept("taken"), undefined);
  await mine.close();
  await his.close();
});

// #669: 2026-12-11 the machine slept while ChatGPT wrote. The page was left
// with half the answer, then with none; loaded again, it showed it whole.
const answer = (words) =>
  fixture.replace(
    "</main>",
    '<div data-chatgpt-search-unit-key="x:8:user" data-chatgpt-search-message-ids="p8"><div data-user-message-bubble="true">下一轮</div></div>' +
      `<div data-chatgpt-search-unit-key="x:9:assistant" data-chatgpt-search-message-ids="m9"><p data-d-component="text">${words}</p></div></main>`,
  );
/** Conversation `n` as the page drew it, ChatGPT having it whole by now;
 * what the extension tells PostPane from then on is kept (`heard`). */
async function cutPage(n) {
  const url = address(conversation(n));
  served.set(url, answer("写到一半"));
  const opened = await open(n);
  served.set(url, answer("写到一半，写完了"));
  await worker.evaluate((id) => {
    globalThis.heard ??= [];
    globalThis.posting ??= post;
    post = (message) => heard.push(message);
    reached = true;
    return id;
  }, opened.id);
  return { ...opened, url };
}
const heardOf = (id, type) =>
  worker.evaluate(
    ([id, type]) =>
      heard.filter((m) => m.type === type && m.conversation === id),
    [id, type],
  );
const reading = (id) => worker.evaluate((id) => readAgain(id), id);

test("an answer cut off as the network went is not told; its page is loaded again and the whole one is", async () => {
  const { page, id, url } = await cutPage(40);
  const before = loads.get(url);
  // Writing as the network goes: the stop button is there, then is not.
  await page.evaluate(async () => {
    const button = document.getElementById("slot");
    button.type = "button";
    button.setAttribute("aria-label", "停止");
    document.querySelector(
      '[data-chatgpt-search-message-ids="m9"] p',
    ).textContent += "，还";
    await new Promise((resolve) => setTimeout(resolve, 1000));
    window.dispatchEvent(new Event("offline"));
    button.type = "submit";
    button.setAttribute("aria-label", "发送");
  });
  for (let n = 0; n < 100 && !(await heardOf(id, "reread")).length; n++)
    await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(
    (await heardOf(id, "turn"))
      .filter((m) => m.phase === "complete")
      .map((m) => [m.messageId, m.reply, m.promptId]),
    [["m9", "写到一半，写完了", "p8"]],
  );
  assert.equal(loads.get(url), before + 1, "loaded again, once");
});

test("a page whose answers are gone is loaded again and read, not told as changed", async () => {
  const { page, id, url } = await cutPage(41);
  await page.evaluate(() => {
    for (const node of document.querySelectorAll(
      '[data-chatgpt-search-unit-key$=":assistant"]',
    ))
      node.remove();
  });
  const before = loads.get(url);
  const read = await reading(id);
  assert.deepEqual(
    [read.outcome, read.reloaded, read.missing, read.promptId],
    ["told", true, undefined, "p8"],
  );
  assert.equal(loads.get(url), before + 1);
  // ChatGPT's page changed: without them loaded again as well.
  served.set(url, answer("完").replaceAll(':assistant"', ':reply"'));
  await page.reload();
  const changed = await reading(id);
  assert.deepEqual(
    [changed.outcome, changed.missing],
    ["changed", ["answers"]],
  );
});

test("PostPane's own words left in the box do not keep a page gone bad; Changhao's do, and so does no network", async () => {
  const { page, id, url } = await cutPage(42);
  const tear = () =>
    page.evaluate(() => {
      for (const node of document.querySelectorAll(
        '[data-chatgpt-search-unit-key$=":assistant"]',
      ))
        node.remove();
    });
  const box = (text) =>
    page.evaluate(
      (text) => (document.querySelector(".ProseMirror").textContent = text),
      text,
    );
  const own = "【驿窗送审 h1~format5】只重写末尾四行";
  await worker.evaluate(([id, own]) => keepWords(id, own), [id, own]);
  await tear();
  const before = loads.get(url);
  await box("还没发的问题");
  assert.equal((await reading(id)).outcome, "stale");
  await box(own);
  offline = true;
  assert.equal((await reading(id)).outcome, "stale", "no network");
  offline = false;
  assert.equal(loads.get(url), before);
  assert.equal((await reading(id)).outcome, "told");
  assert.equal(loads.get(url), before + 1);
});

test("the toolbar button, with no PostPane here: grey, saying Chrome finds no bridge; both icons load in Chrome (#712)", async () => {
  // No native host is installed for this browser: the port closes as soon
  // as it opens, and the title says why.
  let title = "";
  for (let tries = 0; tries < 50 && !/有问题/.test(title); tries++) {
    title = await worker.evaluate(() => chrome.action.getTitle({}));
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const { name, version } = JSON.parse(
    readFileSync(join(extension, "manifest.json"), "utf8"),
  );
  assert.equal(
    title,
    `${name} ${version}\n有问题：Chrome 找不到驿窗的转接程序：驿窗没装好，或没在驿窗设置「智能体插件」里登记 ChatGPT 插件。插件会自动重连`,
  );
  // A file Chrome cannot load is refused: each set takes.
  await worker.evaluate(async () => {
    await chrome.action.setIcon({ path: icons("") });
    await chrome.action.setIcon({ path: icons("-gray") });
  });
});

// A stand-in for PostPane's bridge, found by Chromium in the profile as the
// real one is in Chrome's: it says the watch list PostPane tells first, and
// stays till `down` is there; started again while it is, it goes at once.
const HOST_SCRIPT = `
const { existsSync } = require("node:fs");
const down = process.env.POSTPANE_DOWN;
if (existsSync(down)) process.exit(0);
const body = Buffer.from(JSON.stringify({ type: "watch", conversations: ["a", "b"] }));
const size = Buffer.alloc(4);
size.writeUInt32LE(body.length);
process.stdout.write(Buffer.concat([size, body]));
process.stdin.resume();
setInterval(() => existsSync(down) && process.exit(0), 100);
`;

test("the toolbar button with a native host that tells the list: 正常, then grey as it exits (#712)", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "postpane-toolbar-"));
  let context;
  try {
    const profile = join(scratch, "profile");
    const down = join(scratch, "down");
    const script = join(scratch, "host.cjs");
    const launcher = join(scratch, "host.sh");
    writeFileSync(script, HOST_SCRIPT);
    writeFileSync(
      launcher,
      `#!/bin/sh\nPOSTPANE_DOWN='${down}' exec '${process.execPath}' '${script}' "$@"\n`,
    );
    chmodSync(launcher, 0o755);
    mkdirSync(join(profile, "NativeMessagingHosts"), { recursive: true });
    writeFileSync(
      join(profile, "NativeMessagingHosts", "com.postpane.chatgpt.json"),
      JSON.stringify({
        name: "com.postpane.chatgpt",
        description: "PostPane stand-in",
        path: launcher,
        type: "stdio",
        allowed_origins: [
          "chrome-extension://fjjbgamejbdjdaddinacpbmaeokinbjl/",
        ],
      }),
    );
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const { name, version } = JSON.parse(
      readFileSync(join(extension, "manifest.json"), "utf8"),
    );
    const titled = async (pattern) => {
      let title = "";
      for (let tries = 0; tries < 100 && !pattern.test(title); tries++) {
        title = await worker.evaluate(() => chrome.action.getTitle({}));
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return title;
    };
    assert.equal(
      await titled(/正常/),
      `${name} ${version}\n正常：已连上驿窗，名单里 2 个会话`,
    );
    assert.equal(await worker.evaluate(() => listed), true);
    // The bridge going (PostPane quit): what Chrome says of it is told.
    writeFileSync(down, "");
    assert.equal(
      await titled(/有问题/),
      `${name} ${version}\n有问题：驿窗没开，或和驿窗的连接断了。插件会自动重连`,
    );
    assert.equal(await worker.evaluate(() => listed), false);
  } finally {
    await context?.close();
    rmSync(scratch, { recursive: true, force: true });
  }
});

// Two real tabs. The first has a stuck stop button while the second has
// the finished answer. Only a matching prompt and message qualify.
test("relay recovery: a second live tab can confirm the same reply, never a different prompt", async () => {
  const { page, id, tabId } = await open(732);
  const sibling = await context.newPage();
  try {
    await sibling.goto(address(id));
    const show = (target, prompt, streaming) =>
      target.evaluate(
        ({ prompt, streaming }) => {
          document
            .querySelector('[data-chatgpt-search-unit-key$=":2:user"]')
            .setAttribute("data-chatgpt-search-message-ids", prompt);
          if (streaming) {
            const slot = document.querySelector("#slot");
            slot.type = "button";
            slot.setAttribute("aria-label", "停止");
          }
        },
        { prompt, streaming },
      );
    await show(page, "p2", true);
    await show(sibling, "other", false);
    await sibling.bringToFront();
    const read = () => worker.evaluate((id) => readAgain(id), id);
    assert.equal((await read()).outcome, "streaming");
    await show(sibling, "p2", false);
    // A regeneration can leave a previous answer on its sibling.
    const removeId = () => {
      const unit = [
        ...document.querySelectorAll(
          '[data-chatgpt-search-unit-key$=":assistant"]',
        ),
      ].at(-1);
      const id = unit.getAttribute("data-chatgpt-search-message-ids");
      unit.removeAttribute("data-chatgpt-search-message-ids");
      return id;
    };
    const message = await page.evaluate(removeId);
    assert.equal((await read()).outcome, "streaming");
    await page.evaluate((id) => {
      const unit = [
        ...document.querySelectorAll(
          '[data-chatgpt-search-unit-key$=":assistant"]',
        ),
      ].at(-1);
      unit.setAttribute("data-chatgpt-search-message-ids", id);
    }, message);
    // The sibling already observed this answer under "other". Changing
    // only the prompt must not transfer ownership, even with matching ids.
    assert.equal((await read()).outcome, "streaming");
    // Both tabs now show the same fresh answer to p2.
    for (const target of [page, sibling]) {
      await target.evaluate(() => {
        const unit = document.querySelector(
          '[data-chatgpt-search-unit-key$=":3:assistant"]',
        );
        unit.setAttribute("data-chatgpt-search-message-ids", "fresh-p2");
      });
    }
    const answer = await read();
    assert.equal(answer.outcome, "told");
    assert.equal(answer.promptId, "p2");
    assert.equal(
      await worker.evaluate(
        async (tabId) => (await chrome.tabs.get(tabId)).active,
        tabId,
      ),
      false,
    );
  } finally {
    await sibling.close();
    await page.close();
  }
});

// Late proof is a read, including when the first click went unacknowledged.
// Keep a draft in place and verify that no second click or edit occurs.
test("relay recovery: a missing click receipt is resolved by its unique prompt only", async () => {
  const { page, id, tabId } = await open(733);
  const text = "【驿窗送审 h1~send5】\n复审用例";
  const check = (verify, conversation = id) =>
    worker.evaluate(
      ({ tabId, verify, conversation }) =>
        chrome.tabs.sendMessage(tabId, {
          op: "submit",
          until: 0,
          verify,
          conversation,
        }),
      { tabId, verify, conversation },
    );
  try {
    await page.evaluate((text) => {
      const unit = document.querySelector(
        '[data-chatgpt-search-unit-key$=":2:user"]',
      );
      unit.setAttribute("data-chatgpt-search-message-ids", "p2");
      unit.querySelector("[data-user-message-bubble]").textContent = text;
      document.querySelector(".ProseMirror").textContent = "draft";
      window.clicks = 0;
      document.addEventListener("click", () => window.clicks++);
    }, text);
    assert.deepEqual(await check(text), { ok: true, promptId: "p2" });
    assert.equal((await check(text, conversation(734))).ok, false);
    assert.equal((await check(text.replace("send5", "send4"))).ok, false);
    assert.equal((await check(text + " extra")).ok, false);
    await page.evaluate((text) => {
      const first = document.querySelector("[data-user-message-bubble]");
      first.textContent = text;
    }, text);
    assert.equal((await check(text)).ok, false);
    // The prompt alone can be optimistic until ChatGPT starts.
    await page.evaluate(() => {
      document.querySelector("[data-user-message-bubble]").textContent =
        "first";
      document
        .querySelector('[data-chatgpt-search-unit-key$=":3:assistant"]')
        .remove();
    });
    assert.equal((await check(text)).ok, false);
    assert.equal(await page.evaluate(() => window.clicks), 0);
    assert.equal(await page.locator(".ProseMirror").textContent(), "draft");
  } finally {
    await page.close();
  }
});

// First try loses the composer on focus. On the retry the real user clicks
// before ChatGPT exposes its enabled submit control to the content script.
test("relay recovery: a manual send during the second paste never gets a fallback click", async () => {
  const { page, tabId, id } = await open(735);
  const text = "【驿窗送审 h1~send42】\nsecond paste";
  try {
    await page.evaluate(() => {
      document.querySelector(
        '[data-chatgpt-search-unit-key$=":2:user"]',
      ).dataset.chatgptSearchMessageIds = "p2";
      const slot = document.querySelector("#slot");
      slot.type = "button";
      slot.style.cssText = "display:block;width:80px;height:30px";
      const box = document.querySelector(".ProseMirror");
      // #729: when the box is redrawn on focus the first try never presses.
      box.addEventListener(
        "focus",
        () => {
          const next = box.cloneNode(true);
          box.replaceWith(next);
          next.addEventListener("paste", (e) => {
            e.preventDefault();
            next.textContent = e.clipboardData.getData("text/plain");
            slot.disabled = false;
          });
          new MutationObserver(
            () => (slot.disabled = !next.textContent.trim()),
          ).observe(next, {
            childList: true,
            characterData: true,
            subtree: true,
          });
        },
        { once: true },
      );
      window.clicks = [];
      slot.addEventListener(
        "click",
        (e) => {
          e.stopImmediatePropagation();
          const box = document.querySelector(".ProseMirror");
          window.clicks.push([e.isTrusted, box.textContent]);
          box.textContent = "";
          slot.type = "button";
          slot.setAttribute("aria-label", "停止");
          setTimeout(() => {
            slot.type = "submit";
            slot.setAttribute("aria-label", "发送");
          }, 80);
        },
        true,
      );
    });
    const pending = worker.evaluate(
      ({ tabId, text, id }) => submit(tabId, text, Date.now() + 15000, id),
      { tabId, text, id },
    );
    await page.locator("#slot").click({ timeout: 8000 });
    const result = await pending;
    assert.deepEqual(await page.evaluate(() => window.clicks), [[true, text]]);
    assert.equal(result.ok, false);
    assert.notEqual(result.pressed, false);
    assert.equal(await page.locator(".ProseMirror").textContent(), "");
  } finally {
    await page.close();
  }
});

test("relay recovery: timed-out removal cannot authorize a close or undo newer writes", async () => {
  const { page, tabId, id } = await open(736);
  const old = "【驿窗送审 h1~send5】\nold";
  try {
    await page.locator(".ProseMirror").fill(old);
    const before = await page.locator(".ProseMirror").innerText();
    assert.equal(before, old);
    const result = await worker.evaluate(
      async ({ id, old, tabId }) => {
        const session = chrome.storage.session;
        const write = session.set.bind(session);
        const close = async () =>
          chrome.tabs.sendMessage(tabId, {
            op: "closable",
            conversation: id,
            own: await ownWords(id),
          });
        await keepWords(id, old, "p1");
        const prior = await close();
        let release;
        const gate = new Promise((resolve) => (release = resolve));
        let held = false;
        session.set = async (value) => {
          if ("words" in value && !held) {
            held = true;
            await gate;
          }
          return write(value);
        };
        try {
          await dropWords(id, "p1", true);
          const after = await close();
          const missing = await ownWords(id);
          await keepWords(id, "fresh", "p2");
          const fresh = await ownWords(id);
          release();
          await new Promise((resolve) => setTimeout(resolve, 100));
          const later = await ownWords(id);
          const persisted = (await session.get("words")).words
            .filter((row) => row[0] === id)
            .map((row) => row[1]);
          await dropWords(id, "p2", true);
          return {
            held,
            prior,
            after,
            missing,
            fresh,
            later,
            persisted,
            end: await ownWords(id),
          };
        } finally {
          release();
          session.set = write;
        }
      },
      { id, old, tabId },
    );
    assert.deepEqual(result, {
      held: true,
      prior: false,
      after: false,
      missing: [],
      fresh: ["fresh"],
      later: ["fresh"],
      persisted: ["fresh"],
      end: [],
    });
    assert.equal(await page.locator(".ProseMirror").innerText(), before);
  } finally {
    await page.close();
  }
});

test("relay recovery: a trusted press before the first message owns the composer", async () => {
  const { page, tabId, id } = await open(737);
  const old = "【驿窗送审 h1~send1】\nold";
  try {
    await page.evaluate((old) => {
      document.querySelector(".ProseMirror").textContent = old;
      window.clicks = [];
      document.querySelector("#slot").addEventListener("pointerdown", (e) => {
        window.pressedSend = e.isTrusted;
      });
      document.querySelector("#slot").addEventListener("click", (e) => {
        window.clicks.push([e.isTrusted, window.sent]);
      });
    }, old);
    await page.locator("#slot").hover();
    await worker.evaluate(
      async ({ tabId, id, old }) => {
        const post = chrome.tabs.sendMessage;
        let release, ready;
        const paused = new Promise((r) => (ready = r));
        const gate = new Promise((r) => (release = r));
        chrome.tabs.sendMessage = async (...args) => {
          if (args[1].op === "submit") {
            ready();
            await gate;
          }
          return post.apply(chrome.tabs, args);
        };
        const pending = submit(tabId, "next", Date.now() + 8000, id, [old]);
        globalThis.resumeFirst = () => {
          chrome.tabs.sendMessage = post;
          release();
          return pending;
        };
        await paused;
      },
      { tabId, id, old },
    );
    await page.mouse.down();
    assert.equal(await page.evaluate(() => window.pressedSend), true);
    const result = await worker.evaluate(() => resumeFirst());
    const before = await page.locator(".ProseMirror").textContent();
    await page.mouse.up();
    assert.equal(before, old);
    assert.deepEqual(await page.evaluate(() => window.clicks), [[true, old]]);
    assert.equal(result.ok, false);
    assert.notEqual(result.pressed, false);
  } finally {
    await worker.evaluate(() => {
      globalThis.resumeFirst?.();
      delete globalThis.resumeFirst;
    });
    await page.close();
  }
});

test("recovery 734: a hidden tab still writing can recover the whole answer without touching its draft", async () => {
  const { page, id, url, tabId } = await cutPage(734);
  const before = loads.get(url);
  await page.evaluate(() => {
    document.querySelector(".ProseMirror").textContent = "保留这一段";
    const button = document.getElementById("slot");
    button.type = "button";
    button.setAttribute("aria-label", "停止");
  });
  const front = await context.newPage();
  await front.bringToFront();
  const activeTab = () =>
    worker.evaluate(async () =>
      (await chrome.tabs.query({ active: true })).map((t) => t.id),
    );
  const previous = await activeTab();
  assert.ok(!previous.includes(tabId));
  const verify = (messageId) =>
    worker.evaluate(
      async ([id, mid]) => {
        await checkPage(id, { prompt: "p8" }, mid, () => true);
      },
      [id, messageId],
    );
  try {
    await verify("another-turn");
    assert.equal(loads.get(url), before);
    await verify("m9");
    assert.equal(loads.get(url), before + 1);
    const completed = (await heardOf(id, "turn")).filter(
      (m) => m.phase === "complete",
    );
    assert.deepEqual(
      completed.map((m) => [m.messageId, m.reply, m.promptId]),
      [["m9", "写到一半，写完了", "p8"]],
    );
    assert.equal(
      await page.locator(".ProseMirror").textContent(),
      "保留这一段",
    );
    assert.deepEqual(await activeTab(), previous);
  } finally {
    await Promise.all(
      context
        .pages()
        .filter((p) => p === front || p.url() === url)
        .map((p) => p.close()),
    );
  }
});

test("recovery 734: raw text and rendered inline/fenced code with the same request", async () => {
  const { page, id, tabId } = await open(831);
  const prefix = "【驿窗送审 h1~send5】\n渲染差异\n";
  const results = [];
  try {
    await page.evaluate(() => {
      document
        .querySelector('[data-chatgpt-search-unit-key$=":2:user"]')
        .setAttribute("data-chatgpt-search-message-ids", "p2");
      document.querySelector(".ProseMirror").textContent = "retained";
      window.clicks = 0;
      document.addEventListener("click", () => window.clicks++);
    });
    for (const [kind, original] of [
      ["inline", "`a + b`"],
      ["fence", "\x60\x60\x60js\na + b\n\x60\x60\x60"],
    ]) {
      const verify = prefix + original;
      for (const mode of [
        "literal",
        "rendered",
        "different",
        "no-code",
        "extra",
      ]) {
        await page.evaluate(
          ({ kind, mode, prefix, verify }) => {
            const bubble = document.querySelector(
              '[data-chatgpt-search-unit-key$=":2:user"] [data-user-message-bubble]',
            );
            bubble.textContent = mode === "literal" ? verify : prefix;
            if (mode !== "literal") {
              const code = document.createElement("code");
              code.textContent = mode === "different" ? "a - b" : "a + b";
              if (mode === "no-code") bubble.append(code.textContent);
              else if (kind === "inline") bubble.append(code);
              else {
                const pre = document.createElement("pre");
                pre.append(code);
                bubble.append(pre);
              }
              if (mode === "extra") bubble.append("more");
            }
          },
          { kind, mode, prefix, verify },
        );
        const result = await worker.evaluate(
          ({ tabId, verify, id }) =>
            chrome.tabs.sendMessage(tabId, {
              op: "submit",
              until: 0,
              verify,
              conversation: id,
            }),
          { tabId, verify, id },
        );
        results.push([kind, mode, result.ok, result.reason ?? ""]);
      }
    }
    const clicks = await page.evaluate(() => window.clicks);
    const retained = await page.locator(".ProseMirror").textContent();

    assert.equal(clicks, 0);
    assert.equal(retained, "retained");
    assert.deepEqual(
      results.map((x) => x[2]),
      [true, true, false, false, false, true, true, false, false, false],
    );
  } finally {
    await page.close();
  }
});

test("recovery 734: a composer redrawn after paste submits the current opening exactly once", async () => {
  const page = await context.newPage();
  const url = "https://chatgpt.com/g/g-p-ok/project";
  try {
    await page.goto(url);
    const tabId = await worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url, active: true });
      return (await ready(tab.id, 4000)) && tab.id;
    }, url);
    assert.ok(tabId);
    await page.evaluate(() => {
      // A project landing page has no conversation history.
      document.querySelector("main").replaceChildren();
      window.presses = [];
      const box = document.querySelector(".ProseMirror");
      const slot = document.querySelector("#slot");
      slot.addEventListener(
        "click",
        () =>
          window.presses.push(
            document.querySelector(".ProseMirror").textContent,
          ),
        true,
      );
      box.addEventListener(
        "paste",
        () => {
          const next = box.cloneNode(true);
          box.replaceWith(next);
          next.addEventListener("paste", (e) => {
            e.preventDefault();
            next.textContent = e.clipboardData.getData("text/plain");
          });
          new MutationObserver(
            () => (slot.disabled = !next.textContent.trim()),
          ).observe(next, {
            subtree: true,
            characterData: true,
            childList: true,
          });
          slot.disabled = false;
        },
        { once: true },
      );
    });
    const result = await worker.evaluate(
      async (tabId) => submit(tabId, "new check", Date.now() + 14000, null),
      tabId,
    );
    assert.equal(result.ok, true);
    assert.deepEqual(await page.evaluate(() => window.presses), ["new check"]);
  } finally {
    await page.close();
  }
});

// A saved opening is not by itself evidence of delivery. Use a fresh
// home document, a real extension click and a reply to the opening.
for (const project of [undefined, "https://chatgpt.com/g/g-p-check/project"]) {
  test(
    "recovery 734: a home restore needs the exact answered opening, with no interaction " +
      (project ? "from a project" : "from home"),
    async () => {
      const home = "https://chatgpt.com/";
      const text = project
        ? "【驿窗送审 h99~0】\nopening check"
        : "opening check 74";
      const digest = createHash("sha256").update(text).digest("hex");
      const base = fixture.replace(
        /<main[^>]*>[\s\S]*?<\/main>/,
        "<main></main>",
      );
      const opened = conversation(740);
      const tabs = [];
      try {
        served.set(
          project || home,
          base.replace(
            "</body>",
            `<script>
      slot.addEventListener("click", () => {
        const bubble=document.querySelector("[data-user-message-bubble]");
        if (window.sent.includes("\\n")) {
          bubble.replaceChildren(...window.sent.split("\\n").map(line=>Object.assign(document.createElement("p"),{textContent:line})));
        } else {
          bubble.innerHTML="<div><div><div data-search-result-target><div><div></div></div></div></div></div>";
          bubble.querySelector("div div div div div").textContent=window.sent;
        }
        history.pushState({}, "", "/c/${opened}");
      });
    </script></body>`,
          ),
        );
        const ack = await worker.evaluate(
          ([text, project]) => open(text, project, "check-example"),
          [text, project],
        );
        assert.equal(ack.ok, true);
        assert.equal(ack.promptId, "p9");
        const sent = await pageAt(opened);
        tabs.push(sent);
        const proof = async () =>
          (
            await worker.evaluate(
              async () =>
                (await chrome.storage.local.get("answeredHomes"))
                  .answeredHomes ?? [],
            )
          ).filter((v) => v.hash === digest);
        const restore = async (words, extra = "") => {
          const page = await context.newPage();
          tabs.push(page);
          served.set(
            home,
            base.replace(
              "</body>",
              `<script>
        box.textContent = ${JSON.stringify(words)};
        ${extra}
        window.clicks = 0;
        slot.addEventListener("click", () => window.clicks++);
      </script></body>`,
            ),
          );
          await page.goto(home);
          return page;
        };
        // A verified reread can still be a provisional half answer. A
        // sibling, even with the right IDs, does not own the opening tab.
        await worker.evaluate(
          ({ opened, text }) => {
            const tab = tabFor(opened);
            if (!tab || !homes.has(tab))
              throw new Error("missing original opening");
            const msg = {
              type: "turn",
              phase: "complete",
              conversation: opened,
              promptId: "p9",
              messageId: "m10",
              prompt: text,
              reply: "provisional",
            };
            onPage({ ...msg, reread: true }, { tab: { id: tab } });
            onPage(msg, { tab: { id: tab + 1000000 } });
          },
          { opened, text },
        );
        const pending = await restore(text);
        await new Promise((r) => setTimeout(r, 1000));
        assert.equal(await pending.locator(".ProseMirror").textContent(), text);
        assert.deepEqual(await proof(), []);
        await sent.evaluate(() => {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "beforeend",
              '<div data-chatgpt-search-unit-key="x:10:assistant" data-chatgpt-search-message-ids="m10"><p data-d-component="text">received</p></div>',
            );
          document.getElementById("slot").type = "submit";
          document.getElementById("slot").setAttribute("aria-label", "发送");
        });
        await observeClock(sent, async () => {
          for (let n = 0; n < 35 && !(await proof()).length; n++)
            await new Promise((r) => setTimeout(r, 100));
        });
        const kept = await proof();
        assert.equal(kept.length, 1);
        assert.ok(!JSON.stringify(kept).includes(text));
        const exact = await restore(
          text,
          project
            ? 'const p=document.createElement("p");p.textContent=box.textContent;box.replaceChildren(p);'
            : 'const p=document.createElement("p");const s=document.createElement("span");s.setAttribute("data-prompt-literal-paste","");s.textContent=box.textContent;p.append(s);box.replaceChildren(p);',
        );
        await exact.waitForFunction(
          () => document.querySelector(".ProseMirror").textContent === "",
          null,
          { timeout: 4000 },
        );
        assert.equal(await exact.evaluate(() => window.clicks), 0);
        const reload = await restore(text);
        await reload.keyboard.press("ArrowLeft");
        await reload.reload();
        const rich = await restore(
          text,
          'box.innerHTML="<p><b>"+box.textContent+"</b></p>";',
        );
        const touched = await restore(text);
        await touched.keyboard.press("ArrowLeft");
        const other = await restore(text + " ");
        const file = await restore(
          text,
          'box.before(Object.assign(document.createElement("div"),{innerHTML:"<div data-composer-attachments><div></div></div>"}));',
        );
        const edited = await restore(
          text,
          'setTimeout(()=>box.textContent+="!",100);',
        );
        const lateFile = await restore(
          text,
          'setTimeout(()=>box.insertAdjacentHTML("beforebegin","<div data-composer-attachments><div></div></div>"),100);',
        );
        await worker.evaluate(
          (kept) =>
            chrome.storage.local.set({
              answeredHomes: [{ ...kept[0], at: Date.now() - 86400001 }],
            }),
          kept,
        );
        const expired = await restore(text);
        await new Promise((r) => setTimeout(r, 1200));
        for (const [p, w] of [
          [expired, text],
          [rich, text],
          [reload, text],
          [lateFile, text],
          [pending, text],
          [touched, text],
          [other, text + " "],
          [file, text],
          [edited, text + "!"],
        ]) {
          assert.equal(await p.locator(".ProseMirror").textContent(), w);
          assert.equal(await p.evaluate(() => window.clicks), 0);
        }
      } finally {
        served.delete(home);
        if (project) served.delete(project);
        for (const p of tabs) await p.close();
      }
    },
  );
}

// The remote changes are not local trusted input. Hold the reply from
// the real content script across the gap, without faking its first result.
for (const [i, change] of [
  "waiting",
  "prompt",
  "answer",
  "pulse",
  "unknown",
  "unchanged",
].entries()) {
  test(
    "recovery 734: preserve the first turn across retries - " + change,
    async () => {
      const { page, tabId, id } = await open(810 + i);
      try {
        await page.evaluate((change) => {
          const prompt = document.querySelector(
            '[data-chatgpt-search-unit-key$=":2:user"]',
          );
          if (change !== "unknown")
            prompt.dataset.chatgptSearchMessageIds = "p2";
          const box = document.querySelector(".ProseMirror");
          window.clicks = 0;
          document
            .querySelector("#slot")
            .addEventListener("click", () => window.clicks++, true);
          if (change === "waiting") {
            box.remove();
            window.restore = () => {
              prompt.dataset.chatgptSearchMessageIds = "remote";
              document.querySelector("form").prepend(box);
            };
          } else {
            box.addEventListener(
              "focus",
              () => {
                const next = box.cloneNode(true);
                box.replaceWith(next);
                next.addEventListener("paste", (e) => {
                  e.preventDefault();
                  next.textContent = e.clipboardData.getData("text/plain");
                  document.getElementById("slot").disabled = false;
                });
              },
              { once: true },
            );
          }
        }, change);
        if (change === "waiting") {
          await worker.evaluate(
            async ({ tabId, id }) => {
              globalThis.pending734 = submit(
                tabId,
                "pending",
                Date.now() + 9000,
                id,
              );
              // A second message to this document lands after the first handler
              // has started and before the composer exists.
              await chrome.tabs.sendMessage(tabId, { op: "alive" });
            },
            { tabId, id },
          );
          await page.evaluate(() => window.restore());
        } else {
          await worker.evaluate(
            async ({ tabId, id }) => {
              const post = chrome.tabs.sendMessage;
              let release, ready;
              const seen = new Promise((r) => (ready = r)),
                gate = new Promise((r) => (release = r));
              const calls = [];
              chrome.tabs.sendMessage = async (...args) => {
                const res = await post.apply(chrome.tabs, args);
                if (args[1].op === "submit") {
                  calls.push({
                    pressed: res.pressed,
                    base: res.retryTurn,
                    received: args[1].retryTurn,
                  });
                  if (calls.length === 1) {
                    ready();
                    await gate;
                  }
                }
                return res;
              };
              const pending = submit(tabId, "pending", Date.now() + 9000, id);
              globalThis.finish734 = async () => {
                release();
                try {
                  return { result: await pending, calls };
                } finally {
                  chrome.tabs.sendMessage = post;
                }
              };
              await seen;
            },
            { tabId, id },
          );
          await page.evaluate((change) => {
            if (change === "prompt")
              document.querySelector(
                '[data-chatgpt-search-unit-key$=":2:user"]',
              ).dataset.chatgptSearchMessageIds = "remote";
            if (change === "answer")
              document.querySelector(
                '[data-chatgpt-search-unit-key$=":3:assistant"]',
              ).dataset.chatgptSearchMessageIds = "other";
            if (change === "pulse") {
              const button = document.getElementById("slot");
              button.type = "button";
              button.setAttribute("aria-label", "停止");
              button.setAttribute("aria-label", "发送");
              button.type = "submit";
            }
          }, change);
        }
        const { result, calls } = await worker.evaluate(
          async (wait) => (wait ? { result: await pending734 } : finish734()),
          change === "waiting",
        );
        const sent = change === "unchanged";
        assert.equal(await page.evaluate(() => window.clicks), sent ? 1 : 0);
        assert.equal(result.ok, sent);
        if (!sent)
          assert.equal(await page.locator(".ProseMirror").textContent(), "");
        if (change === "unknown") assert.equal(calls.length, 1);
        if (sent) {
          assert.equal(calls.length, 2);
          assert.equal(calls[0].pressed, false);
          assert.equal(calls[0].base.prompt, "p2");
          assert.equal(calls[0].base.answer, "m2");
          assert.deepEqual(calls[1].received, calls[0].base);
        }
      } finally {
        await worker.evaluate(() => {
          delete globalThis.pending734;
          delete globalThis.finish734;
        });
        await page.close();
      }
    },
  );
}

for (const [n, state] of [
  "unloaded",
  "undrawn",
  "blank",
  "another prompt",
  "another answer",
  "unbound answer",
  "recent interaction",
  "active tab",
].entries()) {
  test(
    "missing view 734: verify a finished turn on a fresh page - " + state,
    async () => {
      const { page, id, url } = await cutPage(7340 + n);
      const before = loads.get(url);
      const recover = n < 3;
      await page.evaluate((state) => {
        const question = document.querySelector(
          '[data-chatgpt-search-message-ids="p8"]',
        );
        const reply = document.querySelector(
          '[data-chatgpt-search-message-ids="m9"]',
        );
        document.querySelector(".ProseMirror").textContent = "保留草稿";
        if (state === "blank") document.querySelector("main").replaceChildren();
        if (state === "unbound answer")
          document.querySelector("main").replaceChildren(reply);
        if (["recent interaction", "active tab", "unloaded"].includes(state))
          reply.remove();
        if (state === "undrawn") reply.querySelector("p").textContent = "";
        if (state === "another prompt") {
          question.dataset.chatgptSearchMessageIds = "p10";
          reply.remove();
        }
        if (state === "another answer") {
          reply.dataset.chatgptSearchMessageIds = "m10";
          reply.querySelector("p").textContent = "";
        }
      }, state);
      if (state === "recent interaction")
        await page.locator(".ProseMirror").click();
      const front = await context.newPage();
      const foreground = state === "active tab" ? page : front;
      await foreground.bringToFront();
      try {
        const result = await worker.evaluate(
          async ([id, state]) => {
            const wait = {
              prompt: "p8",
              cue: { id: "m9", current: () => true },
              attempts: 0,
            };
            if (state === "undrawn") {
              // This fixture has no native host. A 5 s reconnect during
              // the foreground redraw would cancel the simulated wait.
              const native = chrome.runtime.connectNative;
              chrome.runtime.connectNative = () => {
                throw new Error("offline fixture");
              };
              try {
                // A reconnect started before the stub can still clear
                // awaiting. Finish that disconnect before acting as the host.
                if (port) {
                  await by(
                    Date.now() + 5000,
                    () =>
                      new Promise((done) =>
                        port.onDisconnect.addListener(() => done()),
                      ),
                  );
                  if (port) throw Error("fixture port did not disconnect");
                }
                awaiting.set(id, wait);
                await reread(id, false, true);
              } finally {
                chrome.runtime.connectNative = native;
                awaiting.delete(id);
              }
            } else await followSignal(id, wait);
            return { done: !wait.cue, made: !!wait.made };
          },
          [id, state],
        );
        assert.deepEqual(result, { done: recover, made: recover });
        assert.equal(loads.get(url), before + Number(recover));
        const completed = (await heardOf(id, "turn")).filter(
          (m) => m.phase === "complete",
        );
        assert.deepEqual(
          completed.map((m) => [m.messageId, m.promptId, m.reply]),
          recover ? [["m9", "p8", "写到一半，写完了"]] : [],
        );
        assert.equal(
          await page.locator(".ProseMirror").textContent(),
          "保留草稿",
        );
        assert.equal(
          await foreground.evaluate(() => document.visibilityState),
          "visible",
        );
      } finally {
        await Promise.all(
          context
            .pages()
            .filter((p) => p === front || p.url() === url)
            .map((p) => p.close()),
        );
      }
    },
  );
}

for (const [n, mode] of [
  "early",
  "scheduled",
  "another reply",
  "unrelated",
  "withdrawn",
  "paused",
  "used",
  "behind prior",
  "behind current",
  "behind unrelated",
  "behind wrong answer",
  "behind used",
].entries()) {
  test(
    "previous turn 734: short answer while the original shows a long prior answer - " +
      mode,
    async () => {
      const n2 = 7400 + n;
      const url = address(conversation(n2));
      const key = (x) =>
        `0b1c2d3e-0000-4000-8000-${String(x).padStart(12, "0")}`;
      const [p1, m1, p2, m2, other] = [1, 2, 3, 4, 5].map(key);
      const html = (p, m, words) =>
        answer(words)
          .replace('ids="p8"', 'ids="' + p + '"')
          .replace('ids="m9"', 'ids="' + m + '"');
      served.set(
        url,
        html(
          mode.endsWith("unrelated")
            ? other
            : mode === "behind current"
              ? p2
              : p1,
          mode === "another reply" || mode === "behind wrong answer"
            ? other
            : mode === "behind current"
              ? m2
              : m1,
          "旧".repeat(3652),
        ),
      );
      const { page, id } = await open(n2);
      served.set(url, html(p2, m2, "新".repeat(77)));
      const before = loads.get(url);
      if (mode.startsWith("behind")) {
        await page.evaluate(() => {
          const box = document.querySelector("main");
          box.style.cssText = "height:120px;overflow-y:auto";
          box.insertAdjacentHTML(
            "beforeend",
            '<div style="height:1400px"></div><button class="scroll-to-bottom">down</button>',
          );
          box.scrollTop = 0;
        });
      }
      if (mode.endsWith("used")) await page.locator(".ProseMirror").click();
      const front = await context.newPage();
      await front.bringToFront();
      try {
        const result = await worker.evaluate(
          async ({ id, p1, m1, p2, m2, mode }) => {
            // Exercise a pending disconnect deterministically (#746).
            if (mode === "early" && !port) connect();
            const original = chrome.runtime.connectNative;
            const send = post;
            const events = [];
            chrome.runtime.connectNative = () => {
              throw new Error("offline fixture");
            };
            post = (m) => {
              if (m.conversation === id) events.push(m);
            };
            try {
              // A reconnect started before the stub can still clear
              // awaiting. Finish that disconnect before acting as the host.
              if (port) {
                await by(
                  Date.now() + 5000,
                  () =>
                    new Promise((done) =>
                      port.onDisconnect.addListener(() => done()),
                    ),
                );
                if (port) throw Error("fixture port did not disconnect");
              }
              live.add(id);
              const pairs = [[id, p2]];
              updateAwaiting(pairs, [[id, p2, p1, m1]]);
              const wait = awaiting.get(id);
              wait.cue = { id: m2, current: () => awaiting.get(id) === wait };
              wait.attempts = 0;
              wait.checked = true;
              if (mode === "withdrawn") updateAwaiting(pairs, []);
              if (mode === "paused") updateAwaiting([]);
              if (mode === "scheduled") await reread(id, false, true);
              else await followSignal(id, wait);
              return {
                made: !!wait.made,
                turns: events
                  .filter(
                    (m) =>
                      m.type === "turn" &&
                      m.phase === "complete" &&
                      m.promptId === p2,
                  )
                  .map((m) => [m.messageId, m.reply.length, m.reread]),
              };
            } finally {
              awaiting.delete(id);
              live.delete(id);
              post = send;
              chrome.runtime.connectNative = original;
            }
          },
          { id, p1, m1, p2, m2, mode },
        );
        const recover = [
          "early",
          "scheduled",
          "behind prior",
          "behind current",
        ].includes(mode);
        assert.deepEqual(result, {
          made: recover,
          turns: recover ? [[m2, 77, true]] : [],
        });
        assert.equal(loads.get(url), before + Number(recover));
        assert.equal(
          await front.evaluate(() => document.visibilityState),
          "visible",
        );
        assert.equal(await page.locator(".ProseMirror").textContent(), "");
      } finally {
        await Promise.all(
          context
            .pages()
            .filter((p) => p === front || p.url() === url)
            .map((p) => p.close()),
        );
      }
    },
  );
}

test("reload 748: state alone after worker restart, with a live old document reporting late", async () => {
  const { tabId, id } = await open(7480);
  const request = "h748~send1795233002405";
  asked.set(address(id), "【驿窗送审 " + request + "】下一轮");
  const result = await worker.evaluate(
    async ({ tabId, id, request }) => {
      reports.clear();
      pages.clear();
      await resync();
      if (pages.get(tabId)?.conversation !== id || reports.has(tabId))
        throw Error("expected state only");
      const send = chrome.tabs.sendMessage;
      const order = [];
      chrome.tabs.sendMessage = async (...args) => {
        if (args[0] === tabId && args[1].op === "reload") {
          const [before] = await chrome.scripting.executeScript({
            target: { tabId },
            func: () => document.dispatchEvent(new Event("visibilitychange")),
          });
          if (!before.documentId || before.documentId !== args[2]?.documentId)
            throw Error("reload was not bound to the old document");
          for (let n = 0; n < 50 && !reports.get(tabId); n++)
            await new Promise((r) => setTimeout(r, 20));
          if (reports.get(tabId)?.documentId !== before.documentId)
            throw Error("missing late report");
          order.push(before.documentId);
        }
        if (args[0] === tabId && args[1].op === "asked")
          order.push(reports.get(tabId)?.documentId);
        return send.apply(chrome.tabs, args);
      };
      try {
        return { found: await find(id, request, "p8"), order };
      } finally {
        chrome.tabs.sendMessage = send;
      }
    },
    { tabId, id, request },
  );
  assert.deepEqual(result.found, { outcome: "there", promptId: "p8" });
  assert.equal(result.order.length, 2);
  assert.ok(result.order[1]);
  assert.notEqual(result.order[0], result.order[1]);
});

test("restore 752: the first permitted read after 429 verifies an unloaded page in an inactive copy", async () => {
  const n = 7520;
  const url = address(conversation(n));
  const prompt = "0b1c2d3e-0000-4000-8000-000000007521";
  const final = "0b1c2d3e-0000-4000-9000-000000007522";
  const html = answer("网页正文".repeat(321))
    .replace('ids="p8"', 'ids="' + prompt + '"')
    .replace('ids="m9"', 'ids="' + final + '"');
  served.set(url, html);
  const { page, id } = await open(n);
  const before = loads.get(url);
  await page.evaluate((final) => {
    document
      .querySelector('[data-chatgpt-search-message-ids="' + final + '"]')
      .remove();
    document.querySelector(".ProseMirror").textContent = "保留草稿";
  }, final);
  const front = await context.newPage();
  await front.bringToFront();
  try {
    const result = await worker.evaluate(
      async ({ id, prompt, final }) => {
        // Stand in for the native watch and the HTTP proof only. The reply
        // must come from a real page after rereadSame's stability check.
        const original = chrome.runtime.connectNative;
        const execute = chrome.scripting.executeScript;
        const trust = trustedPage;
        const send = post;
        const was = { pause, shadow, stopsGeneration };
        const events = [];
        let reads = 0;
        chrome.runtime.connectNative = () => {
          throw Error("offline fixture");
        };
        try {
          if (port) {
            await by(
              Date.now() + 5000,
              () =>
                new Promise((done) =>
                  port.onDisconnect.addListener(() => done()),
                ),
            );
            if (port) throw Error("fixture port did not disconnect");
          }
          port = { postMessage() {} };
          post = (m) => events.push(m);
          shadow = true;
          stopsGeneration = generation;
          live.add(id);
          updateAwaiting([[id, prompt]]);
          pause = {
            status: 429,
            at: Date.now() - PAUSE - 1,
            until: Date.now() - 1,
          };
          trustedPage = async () => true;
          chrome.scripting.executeScript = async (s) => {
            if (s.func !== readInPage) return execute(s);
            reads++;
            return [
              {
                documentId: "test-page",
                result: {
                  outcome: "read",
                  status: 200,
                  asked: prompt,
                  prompt,
                  askFound: true,
                  exchange: true,
                  written: true,
                  more: true,
                  final: {
                    id: final,
                    status: "finished_successfully",
                    complete: true,
                    finish: "stop",
                    endTurn: true,
                    chars: 1284,
                  },
                },
              },
            ];
          };
          await shadowRead(id, "reread", { pageOutcome: "unloaded" }, prompt);
          return {
            reads,
            resumed: !pause,
            turns: events
              .filter((m) => m.type === "turn" && m.phase === "complete")
              .map((m) => [m.promptId, m.messageId, m.reply, m.reread]),
          };
        } finally {
          awaiting.delete(id);
          live.delete(id);
          post = send;
          port = null;
          ({ pause, shadow, stopsGeneration } = was);
          trustedPage = trust;
          chrome.scripting.executeScript = execute;
          chrome.runtime.connectNative = original;
        }
      },
      { id, prompt, final },
    );
    assert.deepEqual(result, {
      reads: 1,
      resumed: true,
      turns: [[prompt, final, "网页正文".repeat(321), true]],
    });
    assert.equal(loads.get(url), before + 1);
    assert.equal(await page.locator(".ProseMirror").textContent(), "保留草稿");
    assert.equal(
      await front.evaluate(() => document.visibilityState),
      "visible",
    );
  } finally {
    await Promise.all(
      context
        .pages()
        .filter((p) => p === front || p.url() === url)
        .map((p) => p.close()),
    );
  }
});

// The worker's first result goes back to the real content script. Navigation
// in the page is programmatic, with no trusted user event to invalidate it.
for (const change of [
  "before arrival",
  "home to project",
  "another project",
  "another and back",
  "reload",
  "same project",
]) {
  test(
    "send 754: bind a fresh send to the original target - " + change,
    async () => {
      const page = await context.newPage();
      const home = "https://chatgpt.com/";
      const project = home + "g/g-p-0123456789abcdef0123456789abcdef";
      const target =
        change === "home to project" ? home : project + "-first/project";
      const other =
        home + "g/g-p-0123456789abcdef0123456789abcdee-other/project";
      const actual = change === "before arrival" ? other : target;
      await page.goto(actual);
      const tabId = await worker.evaluate(async (url) => {
        const [tab] = await chrome.tabs.query({ url, active: true });
        return (await ready(tab.id, 4000)) && tab.id;
      }, actual);
      assert.ok(tabId);
      await page.evaluate((redraw) => {
        document.querySelector("main").replaceChildren();
        if (!redraw) return;
        const box = document.querySelector(".ProseMirror");
        box.addEventListener(
          "focus",
          () => {
            const next = box.cloneNode(true);
            box.replaceWith(next);
            next.addEventListener("paste", (e) => {
              e.preventDefault();
              next.textContent = e.clipboardData.getData("text/plain");
              document.getElementById("slot").disabled = false;
            });
          },
          { once: true },
        );
      }, change !== "before arrival");
      const retrySince = await worker.evaluate(() => Date.now());
      const send = (retryTurn) =>
        worker.evaluate(
          ({ tabId, request }) => chrome.tabs.sendMessage(tabId, request),
          {
            tabId,
            request: {
              op: "submit",
              conversation: null,
              text: "pending",
              target,
              retrySince,
              until: retrySince + 15000,
              retryTurn,
            },
          },
        );
      let retry;
      if (change !== "before arrival") {
        const first = await send();
        assert.equal(first.pressed, false);
        assert.ok(first.retryTurn?.key);
        if (change === "reload") await page.reload();
        else
          await page.evaluate(
            ({ target, project, change, other }) => {
              if (change === "same project") {
                history.replaceState(
                  {},
                  "",
                  project + "-renamed/project/?tab=chats#latest",
                );
              } else {
                history.pushState({}, "", other);
                if (change === "another and back")
                  history.replaceState({}, "", target);
              }
            },
            { target, project, change, other },
          );
        retry = first.retryTurn;
      }
      await page.evaluate(() => {
        window.clicks754 = 0;
        document
          .getElementById("slot")
          .addEventListener("click", () => window.clicks754++);
      });
      const result = await send(retry);
      const sent = change === "same project";
      assert.equal(await page.evaluate(() => window.clicks754), sent ? 1 : 0);
      assert.equal(result.ok, sent);
      assert.equal(
        await page.locator(".ProseMirror").textContent(),
        sent ? "pending" : "",
      );
      await page.close();
    },
  );
}

test("send 754: replacing the content script while waiting retires the old sender", async () => {
  const { page, tabId, id } = await open(754);
  await page.evaluate(() => {
    window.editor754 = document.querySelector(".ProseMirror");
    window.editor754.remove();
  });
  await worker.evaluate(
    async ({ tabId, id }) => {
      globalThis.pending754 = chrome.tabs.sendMessage(tabId, {
        op: "submit",
        text: "expired",
        trace: "attempt754",
        conversation: id,
        until: Date.now() + 15000,
      });
      await chrome.tabs.sendMessage(tabId, { op: "alive" });
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["content.js"],
      });
    },
    { tabId, id },
  );
  await page.evaluate(() =>
    document.querySelector("form").prepend(window.editor754),
  );
  const result = await worker.evaluate(async () => {
    const result = await pending754;
    delete globalThis.pending754;
    return result;
  });
  assert.equal(await page.evaluate(() => window.sent), undefined);
  assert.equal(await page.locator(".ProseMirror").textContent(), "");
  assert.equal(result.ok, false);
  await page.close();
});

test("send 754: an arriving write with its request already visible can only verify it", async () => {
  const { page, tabId, id } = await open(7541);
  const text = "【驿窗送审 h754~send1】\nverify once";
  await page.evaluate(() => {
    window.actions754 = [];
    for (const name of ["click", "paste"])
      document.addEventListener(name, () => window.actions754.push(name));
  });
  for (const mode of ["whole", "truncated", "twice", "older", "no answer"]) {
    await page.evaluate(
      ({ mode, text }) => {
        const unit = document.querySelector(
          '[data-chatgpt-search-unit-key$=":2:user"]',
        );
        unit.dataset.chatgptSearchMessageIds = "p2";
        unit.querySelector("[data-user-message-bubble]").textContent =
          mode === "truncated"
            ? text.slice(0, -2)
            : mode === "older"
              ? "another"
              : text;
        document.querySelector("[data-user-message-bubble]").textContent = [
          "twice",
          "older",
        ].includes(mode)
          ? text
          : "first";
        if (mode === "no answer")
          document
            .querySelector('[data-chatgpt-search-unit-key$=":3:assistant"]')
            .remove();
      },
      { mode, text },
    );
    const result = await worker.evaluate(
      ({ tabId, id, text, mode }) =>
        chrome.tabs.sendMessage(tabId, {
          op: "submit",
          text,
          trace: mode,
          conversation: id,
          retrySince: Date.now(),
          until: Date.now() + 15000,
        }),
      { tabId, id, text, mode },
    );
    assert.deepEqual(await page.evaluate(() => window.actions754), [], mode);
    assert.equal(result.ok, mode === "whole", mode);
    if (result.ok) assert.equal(result.promptId, "p2");
    else {
      assert.equal(result.pressed, undefined);
      assert.equal(result.retryTurn, undefined);
    }
  }
  await page.close();
});

// The previous question already has an id and answer. Its bubble is drawn
// later, without changing the turn watched by the pending sender.
for (const mode of [
  "verified",
  "no probe",
  "during paste",
  "another request",
]) {
  test(
    "repair 754: the same request appears while submitting - " + mode,
    async () => {
      const { page, tabId, id } = await open(7542);
      const text = "【驿窗送审 h754~send2】\nalready there";
      await page.evaluate(
        ({ text, mode }) => {
          const unit = document.querySelector(
            '[data-chatgpt-search-unit-key$=":2:user"]',
          );
          unit.dataset.chatgptSearchMessageIds = "p2";
          window.lateBubble = unit.querySelector("[data-user-message-bubble]");
          window.lateBubble.textContent = "";
          window.lateEditor = document.querySelector(".ProseMirror");
          window.lateEditor.remove();
          window.actions754 = [];
          for (const name of ["click", "paste", "input"])
            document.addEventListener(name, () => window.actions754.push(name));
          if (mode === "during paste")
            document.addEventListener(
              "paste",
              () => (window.lateBubble.textContent = text),
            );
        },
        { text, mode },
      );
      await worker.evaluate(
        async ({ id, tabId, text }) => {
          globalThis.wait754 = chrome.tabs.sendMessage(tabId, {
            op: "submit",
            conversation: id,
            text,
            trace: "waiting754",
            until: Date.now() + 15000,
          });
          await chrome.tabs.sendMessage(tabId, { op: "alive" });
        },
        { id, tabId, text },
      );
      const other = mode === "another request";
      const verify = other ? text.replace("send2", "send7") : text;
      if (mode !== "during paste")
        await page.evaluate(
          (text) => (window.lateBubble.textContent = text),
          verify,
        );
      if (mode === "verified" || other) {
        const proof = await worker.evaluate(
          ({ id, tabId, verify }) =>
            chrome.tabs.sendMessage(tabId, {
              op: "submit",
              conversation: id,
              verify,
              until: 0,
              cancelTrace: "waiting754",
            }),
          { id, tabId, verify },
        );
        assert.deepEqual(proof, { ok: true, promptId: "p2" });
        // The verified bubble scrolls out before the box appears. The old
        // command must remain retired even when no duplicate is now visible.
        await page.evaluate(() => (window.lateBubble.textContent = ""));
      }
      await page.evaluate(() =>
        document.querySelector("form").prepend(window.lateEditor),
      );
      const result = await worker.evaluate(async () => {
        const result = await wait754;
        delete globalThis.wait754;
        return result;
      });
      assert.deepEqual(
        await page.evaluate(() => window.actions754),
        other ? ["paste", "click"] : mode === "during paste" ? ["paste"] : [],
      );
      assert.equal(result.ok, other);
      assert.equal(result.pressed, undefined);
      assert.equal(result.retryTurn, undefined);
      await page.close();
    },
  );
}

test("repair 754: an independent receipt query leaves the home guard alone", async () => {
  const { page, tabId, id } = await open(7543);
  const aborted = await worker.evaluate(
    async ({ tabId, id }) => {
      const target = { tabId };
      await chrome.scripting.executeScript({
        target,
        func: () => {
          globalThis.PostPaneHome = new AbortController();
        },
      });
      await chrome.tabs.sendMessage(tabId, {
        op: "submit",
        conversation: id,
        verify: "【驿窗送审 h754~send3】\nmissing",
        until: 0,
      });
      const [state] = await chrome.scripting.executeScript({
        target,
        func: () => globalThis.PostPaneHome.signal.aborted,
      });
      return state.result;
    },
    { tabId, id },
  );
  assert.equal(aborted, false);
  await page.close();
});

for (const change of [
  "expired",
  "during selection",
  "replaced",
  "project",
  "attachment",
  "draft",
]) {
  test(
    "repair 754: a moved tab cannot authorize draft deletion - " + change,
    async () => {
      const { page, tabId, id } = await open(7544);
      const text = "【驿窗送审 h754~send4】\nmy words";
      const next = "/c/" + conversation(7545);
      await page.evaluate(
        ({ next, change }) => {
          const box = document.querySelector(".ProseMirror");
          document.addEventListener("paste", () => {
            if (change === "replaced") box.replaceWith(box.cloneNode(true));
            if (change === "draft")
              box.textContent = box.textContent.replace(
                "my words",
                "my  words",
              );
            if (change === "attachment")
              box.before(
                Object.assign(document.createElement("div"), {
                  innerHTML: "<div data-composer-attachments><i></i></div>",
                }),
              );
            history.pushState(
              {},
              "",
              change === "project" ? "/g/g-p-other/project" : next,
            );
          });
        },
        { next, change },
      );
      const result = await worker.evaluate(
        async ({ tabId, id, text, change }) => {
          const until = Date.now() + 15000;
          if (change === "expired" || change === "during selection")
            await chrome.scripting.executeScript({
              target: { tabId },
              args: [until, change],
              func: (until, change) => {
                document.addEventListener(
                  "paste",
                  () => {
                    const expire = () => (Date.now = () => until);
                    if (change === "expired") return expire();
                    const selection = document.getSelection();
                    const select = selection.selectAllChildren.bind(selection);
                    selection.selectAllChildren = (node) => {
                      select(node);
                      expire();
                    };
                  },
                  { once: true },
                );
              },
            });
          return chrome.tabs.sendMessage(tabId, {
            op: "submit",
            conversation: id,
            text,
            trace: "moved754",
            until,
          });
        },
        { tabId, id, text, change },
      );
      assert.equal(await page.evaluate(() => window.sent), undefined);
      assert.equal(
        await page.locator(".ProseMirror").textContent(),
        change === "draft" ? text.replace("my words", "my  words") : text,
      );
      assert.equal(result.left, true);
      assert.equal(result.pressed, false);
      assert.equal(
        result.reason,
        change === "expired" ? "timeout" : "other-conversation",
      );
      await page.close();
    },
  );
}

const limitedChat = `<main><div><span role="alert">由于受到临时限制，此聊天暂时无法加载。请稍后重试。</span><button type="button">再试一次</button></div></main>`;
/** Reads conversation `id` again while the answer to `prompt` is awaited. */
const readingFor = (id, prompt) =>
  worker.evaluate(
    async ([id, prompt]) => {
      awaiting.set(id, { prompt });
      try {
        return await readAgain(id);
      } finally {
        awaiting.delete(id);
      }
    },
    [id, prompt],
  );
/** Conversation `n` limited in a tab behind another that shows `words`,
 * the answer to p8. */
async function limitedBehind(n, words) {
  const opened = await cutPage(n);
  served.set(opened.url, answer(words));
  const other = await context.newPage();
  await other.goto(opened.url);
  await other.bringToFront();
  served.set(opened.url, limitedChat);
  await opened.page.reload();
  // Both tabs are listed, and the other can tell its answer: on a slow
  // machine it could be asked before, and the limited one loaded again.
  for (let tries = 0; ; tries++) {
    const said = await worker.evaluate(async (id) => {
      const tabs = [...pages].filter(([, p]) => p.conversation === id);
      return Promise.all(
        tabs.map(([tab]) =>
          chrome.tabs
            .sendMessage(tab, { op: "reread", conversation: id })
            .then((read) => (read?.limited ? "limited" : !!read?.told))
            .catch(() => null),
        ),
      );
    }, opened.id);
    if (said.length === 2 && said.includes("limited") && said.includes(true))
      break;
    assert.ok(tries < 100, `the two tabs never stood as set: ${said}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const close = async () => {
    await other.close();
    await opened.page.close();
  };
  return { ...opened, close };
}

test("a limited tab does not hide the answer another tab of the same chat shows (#770 review P2-01)", async () => {
  const { id, url, close } = await limitedBehind(73702, "另一页的完整回信");
  try {
    const before = loads.get(url);
    const read = await readingFor(id, "p8");
    assert.deepEqual([read.outcome, read.heldBy], ["told", undefined]);
    assert.equal(loads.get(url), before, "asked, not loaded again");
    // Not known which prompt is awaited: loaded again first, then asked.
    const unknown = await reading(id);
    assert.deepEqual([unknown.outcome, unknown.reloaded], ["told", true]);
    assert.equal(loads.get(url), before + 1);
  } finally {
    await close();
  }
});

test("another tab left at an older turn does not keep the limited one from loading again (#770 review P2-03)", async () => {
  const { id, url, close } = await limitedBehind(73703, "上一轮的回信");
  try {
    // The limit is over, and nobody has touched the limited tab.
    served.set(
      url,
      answer("本轮的回信").replace('"p8"', '"p10"').replace('"m9"', '"m11"'),
    );
    const before = loads.get(url);
    const read = await readingFor(id, "p10");
    assert.deepEqual([read.outcome, read.promptId], ["told", "p10"]);
    assert.equal(loads.get(url), before + 1);
  } finally {
    await close();
  }
});

test("a check of an answer cut short does not take what another tab still shows (#770 review P2-04)", async () => {
  const { id, url, close } = await limitedBehind(73705, "写到一半");
  try {
    const before = loads.get(url);
    // Asked for what ChatGPT has now (#669): the other tab was not loaded
    // again, so what it shows proves nothing.
    const read = await worker.evaluate((id) => readAgain(id, true), id);
    assert.deepEqual(
      [read.outcome, read.heldBy, read.reloaded],
      ["unloaded", "limited", true],
    );
    assert.equal(loads.get(url), before + 1);
  } finally {
    await close();
  }
});

test("a limited tab behind others is not brought in front (#770 review P3-05)", async () => {
  const { page, id, url } = await cutPage(73704);
  served.set(url, limitedChat);
  await page.reload();
  await listed(id);
  const front = await context.newPage();
  try {
    await front.bringToFront();
    const read = await reading(id);
    assert.deepEqual(
      [read.outcome, read.heldBy, read.reloaded, read.fronted],
      ["unloaded", "limited", true, false],
    );
  } finally {
    await front.close();
    await page.close();
  }
});

test("a temporary chat limit is unloaded, even in front or on a fresh read, until the same chat returns", async () => {
  const { page, id, url } = await cutPage(73701);
  served.set(url, limitedChat);
  await page.reload();
  await listed(id);
  await page.evaluate(
    () =>
      (document.querySelector("button").onclick = () =>
        (window.retried = true)),
  );
  // Loaded again once a read, as any page gone bad is: the notice stays on
  // the page however long the limit is over (#770 review P1-01).
  for (const read of [
    () => reading(id),
    () => worker.evaluate((id) => readAgain(id, true), id),
  ]) {
    const before = loads.get(url);
    const found = await read();
    assert.deepEqual(
      [
        found.outcome,
        found.heldBy,
        found.missing,
        found.reloaded,
        found.fronted,
      ],
      ["unloaded", "limited", undefined, true, false],
    );
    assert.equal(loads.get(url), before + 1);
  }
  assert.equal(await page.evaluate(() => !!window.retried), false);
  assert.deepEqual(await heardOf(id, "turn"), []);
  // The limit is over. Nobody touches the tab: the next read has it.
  served.set(url, answer("原来的完整回信"));
  assert.equal((await reading(id)).outcome, "told");
  assert.deepEqual(
    (await heardOf(id, "turn"))
      .filter((m) => m.phase === "complete")
      .map((m) => [m.promptId, m.messageId, m.reply]),
    [["p8", "m9", "原来的完整回信"]],
  );
  await page.close();
});
