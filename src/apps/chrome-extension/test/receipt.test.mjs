import assert from "node:assert/strict";
import { test } from "node:test";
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
      const now754 = [(await verify754(page)).ok, (await reread(page)).told];
      if (await anomaly754(page)) {
        assert.deepEqual(now754, [false, false]);
        assert.deepEqual((await recovered754(page)).slice(0, 2), [true, true]);
      } else assert.deepEqual(now754, [true, true]);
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
      await expect754(
        page,
        [received754(all)],
        [
          [
            ["q1", "a1", true],
            ["q1", "a1", undefined],
          ],
        ],
      );
      assert.equal((await verify754(page)).ok, !(await anomaly754(page)));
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
      await expect754(
        page,
        [received754(all)],
        [
          [
            ["q1", replacement, true],
            ["q1", "a1", undefined],
          ],
        ],
      );
      const in754 = !(await anomaly754(page));
      assert.equal((await verify754(page)).ok, in754);
      assert.equal((await reread(page)).told, in754);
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
        // The route edge moved this document to another conversation: it
        // vouches for nothing in place, and a fresh one reads the answer.
        const moved = await anomaly754(page);
        const fresh = moved && (await recovered754(page));
        if (!home) {
          await page.evaluate(() => {
            window.answer754.dataset.chatgptSearchMessageIds = "a1";
          });
          assert.deepEqual(await check("a1"), [false, false, undefined]);
        }
        assert.equal(moved, route);
        if (moved) {
          assert.deepEqual(
            [natural, arrived],
            [[["q2", "a2", true]], [false, false, undefined]],
          );
          assert.deepEqual(fresh, [true, true, "new"]);
        } else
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
for (const edge of [
  "verify",
  "reread",
  "stop",
  "history",
  "history reused",
  "history shifted",
  "history shifted known",
  "history shifted anonymous",
  "history shifted temp",
  "history shifted temp takeover",
  "history shifted temp late",
  "history shifted temp clone",
  "history shifted temp reuse",
]) {
  test(
    "receipt 754: a cut keeps only this turn's latest read - " + edge,
    async () => {
      const page = await redraw754(false);
      const history = edge.startsWith("history");
      const shifted = edge.startsWith("history shifted");
      const oldId = edge.endsWith("known") ? "a1" : "m1";
      try {
        if (shifted)
          await page.evaluate((id) => {
            window.earlier754 = document.querySelector(
              '[data-chatgpt-search-message-ids~="' + id + '"]',
            );
            window.earlier754.innerHTML =
              '<p data-d-component="text">' + "0".repeat(18) + "</p>";
          }, oldId);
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
        const visible = await page.evaluate(
          ({ history, shifted, edge }) => {
            const main = document.querySelector("main");
            window.recent754 = Array.from(main.children);
            if (shifted) {
              if (edge.endsWith("anonymous"))
                delete window.earlier754.dataset.chatgptSearchMessageIds;
              const past = window.earlier754;
              if (edge.endsWith("clone") || edge.endsWith("reuse"))
                past.remove();
              const current = document.getElementById("a754");
              if (edge.includes("temp")) {
                past.dataset.chatgptSearchMessageIds = "aTemp";
                if (!edge.endsWith("late"))
                  past.dataset.chatgptSearchUnitKey = "x:5:assistant";
              }
              if (edge.endsWith("reuse")) {
                window.recent754[window.recent754.indexOf(current)] =
                  current.cloneNode(true);
                current.dataset.chatgptSearchMessageIds = "aTemp";
                current.innerHTML = past.innerHTML;
              } else
                current.replaceWith(
                  edge.endsWith("clone") ? past.cloneNode(true) : past,
                );
            } else if (history) {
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
          },
          { history, shifted, edge },
        );
        assert.deepEqual(
          visible,
          shifted
            ? [
                true,
                "q2",
                edge.endsWith("anonymous")
                  ? null
                  : edge.includes("temp")
                    ? "aTemp"
                    : oldId,
              ]
            : history
              ? [true, "q0", "a0"]
              : [true, "q2", "a1"],
        );
        if (edge.endsWith("takeover"))
          await page.addScriptTag({ path: scripts[1] });
        if (edge.endsWith("late")) {
          await page.clock.runFor(10);
          await page.evaluate(() => {
            window.earlier754.dataset.chatgptSearchUnitKey = "x:5:assistant";
          });
          await page.clock.runFor(10);
          await page.evaluate(() => {
            window.earlier754.dataset.chatgptSearchMessageIds = "aTemp2";
          });
          await page.clock.runFor(180);
        } else await page.clock.runFor(200);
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
        await expect754(
          page,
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
        await expect754(
          page,
          [received754(await turns(page))],
          [edge === "continued writing" ? [["q0", "a0", undefined]] : []],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "after outage",
  "before outage",
  "online",
  "handover",
  "drawn history",
  "longer stop",
  "different key",
]) {
  test(
    "receipt 754: history cannot displace a waiting question - " + edge,
    async () => {
      const page = await redraw754(false);
      try {
        const tick = (ms) => page.clock.runFor(ms);
        await page.evaluate(() => {
          window.pair754 = (n, key, words) => {
            document.querySelector("main").innerHTML =
              `<div data-chatgpt-search-unit-key="x:${key}:user" data-chatgpt-search-message-ids="q${n}"><div data-user-message-bubble>prior</div></div>` +
              `<div data-chatgpt-search-unit-key="x:${key + 1}:assistant" data-chatgpt-search-message-ids="a${n}"><p data-d-component="text">${words}</p></div>`;
          };
          window.pair754(0, 0, "history");
        });
        if (edge !== "drawn history") await tick(400);
        await page.evaluate(() => {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "beforeend",
              '<div data-chatgpt-search-unit-key="x:2:user" data-chatgpt-search-message-ids="q1"><div data-user-message-bubble>earlier</div></div>' +
                '<div data-chatgpt-search-unit-key="x:3:assistant" data-chatgpt-search-message-ids="a1"><p data-d-component="text">old</p></div>',
            );
        });
        await tick(400);
        await page.evaluate((text) => {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "beforeend",
              '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
                '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text">part</p></div>',
            );
          document.querySelector(
            '[data-chatgpt-search-message-ids="q2"] div',
          ).textContent = text;
          window.toggle754(true);
        }, tagged754);
        await tick(400);
        await page.evaluate((edge) => {
          window.latest754 = [...document.querySelector("main").children].slice(
            -2,
          );
          if (edge === "before outage") window.pair754(0, 4, "history");
          if (edge !== "online") window.dispatchEvent(new Event("offline"));
          window.toggle754(false);
        }, edge);
        await tick(200);
        await page.evaluate((edge) => {
          window.pair754(0, edge === "different key" ? 0 : 4, "history");
          window.dispatchEvent(new Event("online"));
          window.toggle754(true);
        }, edge);
        if (edge === "handover") await page.addScriptTag({ path: scripts[1] });
        await tick(50);
        if (edge === "longer stop") {
          await page.evaluate(() => window.toggle754(false));
          await tick(900);
          await page.evaluate(() => window.toggle754(true));
          await tick(50);
        }
        await page.evaluate(() => {
          document.querySelector("main").replaceChildren(...window.latest754);
          window.latest754[1].firstChild.textContent = "part done";
          window.toggle754(false);
        });
        await tick(1200);
        const seen = await turns(page);
        await page.clock.resume();
        const [verified, read, copy] = await Promise.all([
          verify754(page),
          reread(page),
          reread(page, {
            op: "rereadSame",
            verifyOnly: true,
            conversation: OPENED,
            promptId: "q2",
            progress: { id: "a2", chars: 8 },
          }),
        ]);
        await expect754(
          page,
          [
            seen.some((m) => m.phase === "start" && m.promptId === "q0"),
            received754(seen),
            verified.ok,
            read.told,
            copy.verified?.messageId,
          ],
          [false, [["q2", "a2", undefined]], true, true, "a2"],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of ["reread", "rereadSame", "empty", "handover", "no read"]) {
  test(
    "receipt 754: an old read must not bind the destination - " + edge,
    async () => {
      const from = OPENED.slice(0, -1) + "2";
      const page = await at("/c/" + from, () => {
        window.draw754 = (n, text, reply) => {
          document.querySelector("main").innerHTML =
            `<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q${n}"><div id="q754" data-user-message-bubble></div></div>` +
            `<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a${n}"><p id="a754" data-d-component="text">${reply}</p></div>`;
          document.getElementById("q754").textContent = text;
        };
        window.draw754(1, "first", "old");
      });
      try {
        const now = Date.now();
        await page.clock.install({ time: new Date(now) });
        await page.clock.pauseAt(new Date(now + 2000));
        const same = edge === "rereadSame";
        if (edge !== "no read") {
          await page.evaluate(
            ({ from, same }) => {
              window.listener(
                {
                  conversation: from,
                  ...(same
                    ? {
                        op: "rereadSame",
                        verifyOnly: true,
                        promptId: "q1",
                        progress: { id: "a1", chars: 3 },
                      }
                    : { op: "reread" }),
                },
                {},
                (answer) => {
                  window.old754 = answer;
                },
              );
            },
            { from, same },
          );
        }
        await page.clock.runFor(450);
        assert.equal(await page.evaluate(() => window.old754), undefined);
        await page.evaluate(
          ({ to, text, empty }) => {
            history.pushState({}, "", "/c/" + to);
            window.draw754(2, text, empty ? "" : "part");
          },
          { to: OPENED, text: tagged754, empty: edge === "empty" },
        );
        await page.clock.runFor(150);
        if (edge !== "no read") {
          const old = await page.evaluate(() => window.old754);
          assert.equal(same ? old.ok : old.told, false);
          assert.equal(old.verified, undefined);
        }
        if (edge === "handover") await page.addScriptTag({ path: scripts[1] });
        await page.clock.runFor(50);
        await page.evaluate(() => {
          const slot = document.getElementById("slot");
          slot.type = "button";
          slot.setAttribute("aria-label", "停止");
        });
        await page.clock.runFor(500);
        await page.evaluate(() => {
          document.getElementById("a754").textContent = "part done";
          const slot = document.getElementById("slot");
          slot.type = "submit";
          slot.setAttribute("aria-label", "发送");
        });
        await page.clock.runFor(1600);
        const natural = received754(await turns(page));
        await page.clock.resume();
        const [verified, read, copy] = await Promise.all([
          verify754(page),
          reread(page),
          reread(page, {
            op: "rereadSame",
            verifyOnly: true,
            conversation: OPENED,
            promptId: "q2",
            progress: { id: "a2", chars: 4 },
          }),
        ]);
        await expect754(
          page,
          [natural, verified.ok, read.told, copy.verified?.reply],
          [[["q2", "a2", undefined]], true, true, "part done"],
        );
      } finally {
        await page.close();
      }
    },
  );
}
for (const edge of [
  "same id",
  "takeover",
  "id lost",
  "id changed",
  "continued",
  "question lost",
  "question lost takeover",
  "question lost with answer id",
  "question lost same answer id",
  "question lost new node",
  "question lost new unit",
  "question lost continued",
  "question detached",
  "question detached takeover",
  "question detached new node",
  "question detached new unit",
  "question detached continued",
  "question absent",
  "question absent with answer id",
  "question absent takeover",
  "question absent continued",
]) {
  test(
    "receipt 754: the first fragment was drawn offscreen at disconnect - " +
      edge,
    async () => {
      const page = await redraw754(false);
      try {
        await page.evaluate((text) => {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "beforeend",
              '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>',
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
        const missing = edge.startsWith("question ");
        const detached = edge.startsWith("question detached");
        const absent = edge.startsWith("question absent");
        const partial = await page.evaluate(
          ({ missing, detached, absent }) => {
            if (detached || absent) {
              window.removed754 = document.getElementById("q754");
              window.removed754.remove();
              if (absent) document.querySelector("main").replaceChildren();
            } else if (missing)
              delete document.getElementById("q754").dataset
                .chatgptSearchMessageIds;
            const main = document.querySelector("main");
            main.style.cssText = "height:200px;overflow-y:auto";
            main.insertAdjacentHTML(
              "beforeend",
              '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text">part</p></div><div id="room754" style="height:3000px"></div>',
            );
            window.dispatchEvent(new Event("offline"));
            window.toggle754(false);
            const p = window.PostPanePage;
            return [
              p.behind(document),
              p.lastPromptId(document),
              p.lastReply(document).messageId,
            ];
          },
          { missing, detached, absent },
        );
        assert.deepEqual(partial, [
          true,
          detached ? "q1" : missing ? null : "q2",
          "a2",
        ]);
        await page.clock.runFor(200);
        await page.evaluate(() => {
          window.dispatchEvent(new Event("online"));
          window.toggle754(true);
        });
        if (edge.endsWith("takeover"))
          await page.addScriptTag({ path: scripts[1] });
        await page.clock.runFor(50);
        const id =
          edge === "id lost" || edge.endsWith("with answer id")
            ? null
            : edge === "id changed" ||
                (missing && !edge.endsWith("same answer id"))
              ? "a3"
              : "a2";
        const continued = edge.endsWith("continued");
        await page.evaluate(
          ({ id, continued, edge }) => {
            if (window.removed754)
              document.getElementById("a754").before(window.removed754);
            document.getElementById("q754").dataset.chatgptSearchMessageIds =
              "q2";
            const old = document.getElementById("a754");
            if (edge.endsWith("new node")) old.replaceWith(old.cloneNode(true));
            if (edge.endsWith("new unit"))
              old.dataset.chatgptSearchUnitKey = "x:7:assistant";
            document.querySelector("main").style.cssText = "";
            document.getElementById("room754").remove();
            const answer = document.getElementById("a754");
            if (id) answer.dataset.chatgptSearchMessageIds = id;
            else delete answer.dataset.chatgptSearchMessageIds;
            if (continued) answer.firstChild.textContent += " done";
            window.toggle754(false);
          },
          { id, continued, edge },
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
          progress: { id: id ?? "a2", chars: 4 },
        });
        const read = await reread(page);
        await expect754(
          page,
          [natural, verified.ok, copy.verified?.reply, read.told],
          [
            [["q2", id, continued ? undefined : true]],
            continued,
            continued ? "part done" : undefined,
            continued,
          ],
          ["q2", id],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "delayed",
  "handover",
  "same batch",
  "new answer",
  "unnamed",
  "unnamed handover",
  "unnamed same batch",
]) {
  test(
    "receipt 754: history survives a reused question slot - " + edge,
    async () => {
      const page = await redraw754(false);
      try {
        const unnamed = edge.startsWith("unnamed");
        const batch = edge.endsWith("same batch");
        const fresh = edge === "new answer";
        const tick = (ms) => page.clock.runFor(ms);
        // The first pair is in the history but never sampled as the latest.
        await page.evaluate(
          ({ text, unnamed }) => {
            const main = document.querySelector("main");
            const pair = (n, key, words) => {
              main.insertAdjacentHTML(
                "beforeend",
                `<div data-chatgpt-search-unit-key="x:${key}:user" data-chatgpt-search-message-ids="q${n}"><div data-user-message-bubble>prior</div></div>` +
                  `<div data-chatgpt-search-unit-key="x:${key + 1}:assistant" data-chatgpt-search-message-ids="a${n}"><p data-d-component="text">${words}</p></div>`,
              );
              return [...main.children].slice(-2);
            };
            main.replaceChildren();
            window.historyPair754 = pair(0, 0, "history");
            if (unnamed)
              window.historyPair754[0].removeAttribute(
                "data-chatgpt-search-message-ids",
              );
            pair(1, 2, "prior");
            window.current754 = pair(2, 4, "part");
            window.current754[0].firstChild.textContent = text;
            window.toggle754(true);
          },
          { text: tagged754, unnamed },
        );
        await tick(400);
        assert.ok(
          (await turns(page)).some(
            (m) => m.phase === "start" && m.promptId === "q2",
          ),
        );
        await page.evaluate(() => window.toggle754(false));
        await tick(200);
        await page.evaluate(
          ({ unnamed, batch, fresh }) => {
            const main = document.querySelector("main");
            const [old, historyAnswer] = window.historyPair754;
            const question = unnamed
              ? old
              : window.current754[0].cloneNode(true);
            question.dataset.chatgptSearchUnitKey = "x:4:user";
            question.dataset.chatgptSearchMessageIds = unnamed ? "q0" : "q3";
            main.replaceChildren(question);
            window.restore754 = () => {
              const answer = fresh
                ? historyAnswer.cloneNode(true)
                : historyAnswer;
              answer.dataset.chatgptSearchUnitKey = "x:5:assistant";
              if (fresh) {
                answer.dataset.chatgptSearchMessageIds = "a3";
                answer.firstChild.textContent = "new";
              }
              main.append(answer);
            };
            if (batch) window.restore754();
            window.toggle754(true);
          },
          { unnamed, batch, fresh },
        );
        if (edge.endsWith("handover"))
          await page.addScriptTag({ path: scripts[1] });
        await tick(50);
        if (!batch) await page.evaluate(() => window.restore754());
        const { progress } = await reread(page);
        await page.evaluate((unnamed) => {
          if (unnamed) {
            document
              .querySelector("main")
              .replaceChildren(...window.current754);
            window.current754[1].firstChild.textContent = "part done";
          }
          window.toggle754(false);
        }, unnamed);
        await tick(1500);
        const seen = await turns(page);
        await page.clock.resume();
        const [verified, read, copy] = await Promise.all([
          verify754(page),
          reread(page),
          reread(page, {
            op: "rereadSame",
            verifyOnly: true,
            conversation: OPENED,
            promptId: unnamed ? "q2" : "q3",
            progress: { id: unnamed ? "a2" : fresh ? "a3" : "a0", chars: 3 },
          }),
        ]);
        const expected = unnamed ? "a2" : fresh ? "a3" : undefined;
        assert.deepEqual(
          [
            seen.some((m) => m.phase === "start" && m.promptId === "q0"),
            progress?.id === "a0",
            received754(seen),
            verified.ok,
            read.told,
            copy.verified?.messageId,
          ],
          [
            false,
            false,
            expected ? [[unnamed ? "q2" : "q3", expected, undefined]] : [],
            !!expected,
            !!expected,
            expected,
          ],
        );
      } finally {
        await page.close();
      }
    },
  );
}
for (const edge of ["before sample", "after sample", "takeover", "continued"]) {
  test(
    "receipt 754: a disconnect on returning to a known conversation - " + edge,
    async () => {
      const page = await redraw754(false);
      try {
        await page.evaluate((text) => {
          const main = document.querySelector("main");
          main.insertAdjacentHTML(
            "beforeend",
            '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
              '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text"></p></div>',
          );
          document.getElementById("q754").firstChild.textContent = text;
          window.destination754 = location.pathname;
        }, tagged754);
        await page.clock.runFor(400);
        await page.evaluate(
          (other) => {
            history.pushState({}, "", "/c/" + other);
            const main = document.querySelector("main");
            window.lastPair754 = Array.from(main.children);
            main.innerHTML =
              '<div data-chatgpt-search-unit-key="y:0:user" data-chatgpt-search-message-ids="q3"><div data-user-message-bubble>other</div></div>' +
              '<div data-chatgpt-search-unit-key="y:1:assistant" data-chatgpt-search-message-ids="a3"><p data-d-component="text">history</p></div>';
          },
          OPENED.slice(0, -1) + "2",
        );
        await page.clock.runFor(400);
        await page.evaluate(() => {
          history.pushState({}, "", window.destination754);
          document.querySelector("main").replaceChildren(...window.lastPair754);
          document.querySelector("#a754 p").textContent = "part";
          window.toggle754(true);
        });
        const late = edge === "after sample";
        await page.clock.runFor(late ? 450 : 50);
        assert.equal(
          (await turns(page)).some(
            (m) => m.phase === "start" && m.conversation === OPENED,
          ),
          late,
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
        if (edge === "takeover") await page.addScriptTag({ path: scripts[1] });
        await page.clock.runFor(400);
        const continued = edge === "continued";
        await page.evaluate((continued) => {
          if (continued)
            document.querySelector("#a754 p").textContent += " done";
          window.toggle754(false);
        }, continued);
        await page.clock.runFor(600);
        const natural = received754(await turns(page));
        await page.clock.resume();
        const [verified, read, copy] = await Promise.all([
          verify754(page),
          reread(page),
          reread(page, {
            op: "rereadSame",
            verifyOnly: true,
            conversation: OPENED,
            promptId: "q2",
            progress: { id: "a2", chars: 4 },
          }),
        ]);
        await expect754(
          page,
          [natural, verified.ok, read.told, copy.verified?.reply],
          [
            [["q2", "a2", continued ? undefined : true]],
            continued,
            continued,
            continued ? "part done" : undefined,
          ],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of ["no answer", "handover", "empty placeholder"]) {
  test("receipt 754: stop a blank replacement - " + edge, async () => {
    const page = await redraw754(false);
    try {
      const tick = (ms) => page.clock.runFor(ms);
      await page.evaluate(() => {
        document
          .querySelector("main")
          .insertAdjacentHTML(
            "beforeend",
            '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble>first</div></div>' +
              '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text">part</p></div>',
          );
        window.toggle754(true);
      });
      await tick(400);
      assert.ok(
        (await turns(page)).some(
          (m) => m.phase === "start" && m.promptId === "q2",
        ),
      );
      await page.evaluate(() => window.toggle754(false));
      await tick(200);
      await page.evaluate((text) => {
        const q = document.getElementById("q754");
        q.dataset.chatgptSearchMessageIds = "q3";
        q.firstChild.textContent = text;
        document.getElementById("a754").remove();
        window.toggle754(true);
      }, tagged754);
      if (edge === "handover") await page.addScriptTag({ path: scripts[1] });
      await tick(50);
      if (edge === "empty placeholder")
        await page.evaluate(() => {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "beforeend",
              '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a3"><p data-d-component="text"></p></div>',
            );
        });
      await tick(500);
      await page.evaluate(() => window.toggle754(false));
      const stops = async () =>
        (await turns(page))
          .filter((m) => m.phase === "stopped")
          .map((m) => m.newest);
      await tick(2500);
      assert.deepEqual(await stops(), []);
      await tick(5300);
      assert.deepEqual(await stops(), ["q3"]);
      assert.deepEqual(received754(await turns(page)), []);
    } finally {
      await page.close();
    }
  });
}

for (const edge of [
  "history bare",
  "history numbered",
  "history handover",
  "history 8s",
  "history pause",
  "history pause takeover",
  "history same id",
  "history cloned",
  "history same id pause cloned",
  "history same id pause cloned takeover",
  "history pause cloned",
  "early button",
  "early button takeover",
  "early button long",
  "early answer",
  "early stream",
  "instant",
  "stream",
  "takeover",
  "empty placeholder",
]) {
  test("transition 754: a placeholder between turns - " + edge, async () => {
    const page = await redraw754(false);
    try {
      const history = edge.startsWith("history");
      const tick = (ms) => page.clock.runFor(ms);
      await page.evaluate(
        (text) => {
          const main = document.querySelector("main");
          window.pair754 = (n, key, question, reply) => {
            main.insertAdjacentHTML(
              "beforeend",
              `<div data-chatgpt-search-unit-key="x:${key}:user" data-chatgpt-search-message-ids="q${n}"><div data-user-message-bubble></div></div>` +
                `<div data-chatgpt-search-unit-key="x:${key + 1}:assistant" data-chatgpt-search-message-ids="a${n}"><p data-d-component="text">${reply}</p></div>`,
            );
            const pair = [...main.children].slice(-2);
            pair[0].firstChild.textContent = question;
            return pair;
          };
          main.replaceChildren();
          window.earlier754 = window.pair754(0, 0, "history", "old");
          window.earlier754[0].removeAttribute(
            "data-chatgpt-search-message-ids",
          );
          window.pair754(1, 2, "prior", "earlier");
          window.latest754 = window.pair754(2, 4, text, "part");
          window.toggle754(true);
        },
        history ? tagged754 : "second",
      );
      await tick(400);
      assert.ok(
        (await turns(page)).some(
          (m) => m.phase === "start" && m.promptId === "q2",
        ),
      );
      await page.evaluate(() => window.toggle754(false));
      await tick(200);
      await page.evaluate(
        ({ history, edge }) => {
          const main = document.querySelector("main");
          const q = history
            ? edge.includes("cloned")
              ? window.earlier754[0].cloneNode(true)
              : window.earlier754[0]
            : window.latest754[0];
          q.dataset.chatgptSearchUnitKey = "x:4:user";
          q.dataset.chatgptSearchMessageIds = history ? "q0" : "q3";
          if (!history) q.firstChild.textContent = "third";
          main.replaceChildren(q);
          if (history || edge === "empty placeholder") {
            main.insertAdjacentHTML(
              "beforeend",
              '<div id="shell754" data-chatgpt-search-unit-key="x:5:assistant"><p data-d-component="text"></p></div>',
            );
            if (edge !== "history bare")
              document.getElementById(
                "shell754",
              ).dataset.chatgptSearchMessageIds = history
                ? edge.startsWith("history same id")
                  ? "a0"
                  : "placeholder"
                : "a3";
          }
          window.toggle754(true);
        },
        { history, edge },
      );
      if (edge === "history handover")
        await page.addScriptTag({ path: scripts[1] });
      if (history) {
        await tick(edge === "history 8s" ? 8000 : 50);
        if (edge.includes("pause")) {
          await page.evaluate(() => window.toggle754(false));
          if (edge.endsWith("takeover"))
            await page.addScriptTag({ path: scripts[1] });
          await tick(8000);
        }
        await page.evaluate(() => {
          const old = window.earlier754[1];
          old.dataset.chatgptSearchUnitKey = "x:5:assistant";
          document.getElementById("shell754").replaceWith(old);
        });
        const progress = edge.includes("pause")
          ? null
          : (await reread(page)).progress;
        assert.notEqual(progress?.id, "a0");
        await page.evaluate(() => {
          document.querySelector("main").replaceChildren(...window.latest754);
          window.latest754[1].firstChild.textContent = "part done";
          window.toggle754(false);
        });
      } else {
        await tick(550);
        await page.evaluate(() => window.toggle754(false));
        const early = edge.startsWith("early");
        await tick(early ? 2550 : 3000);
        assert.deepEqual(
          (await turns(page))
            .filter((m) => m.phase === "stopped")
            .map((m) => m.newest),
          early ? [] : ["q3"],
        );
        if (edge.startsWith("early button")) {
          await page.evaluate(() => window.toggle754(true));
          if (edge.endsWith("takeover"))
            await page.addScriptTag({ path: scripts[1] });
          await tick(edge.endsWith("long") ? 500 : 100);
        }
        if (edge === "takeover") await page.addScriptTag({ path: scripts[1] });
        await page.evaluate(
          ({ text, writing }) => {
            window.pair754(4, 6, text, "part done");
            if (writing) window.toggle754(true);
          },
          { text: tagged754, writing: edge.endsWith("stream") },
        );
        await tick(500);
        if (edge.endsWith("stream") || edge.startsWith("early button"))
          await page.evaluate(() => window.toggle754(false));
      }
      await tick(1600);
      const seen = await turns(page);
      const n = history ? 2 : 4;
      const verified = await verify754(page);
      await page.evaluate(
        ({ n, conversation }) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q" + n,
              progress: { id: "a" + n, chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread" }, {}, (x) => {
            window.read754 = x;
          });
        },
        { n, conversation: OPENED },
      );
      await tick(600);
      const [copy, read] = await page.evaluate(() => [
        window.copy754,
        window.read754,
      ]);
      assert.deepEqual(
        [
          seen.some(
            (m) =>
              ["start", "stopped"].includes(m.phase) && m.promptId === "q0",
          ),
          received754(seen),
          verified.ok,
          read?.told,
          copy?.verified?.messageId,
        ],
        [false, [["q" + n, "a" + n, undefined]], true, true, "a" + n],
      );
    } finally {
      await page.close();
    }
  });
}

for (const edge of [
  "replace all",
  "replace all takeover",
  "replace all continued",
  "changed shell",
  "changed shell takeover",
  "changed shell continued",
  "new node and unit",
  "new node and unit takeover",
  "new node and unit continued",
  "empty shell",
  "empty shell takeover",
  "empty shell continued",
  "id bridge",
  "unit bridge",
]) {
  test(
    "trace 754: an interrupted fragment survives a redraw - " + edge,
    async () => {
      const page = await redraw754(false);
      const shell = edge.includes("shell");
      try {
        await page.evaluate(
          ({ text, shell, edge }) => {
            const main = document.querySelector("main");
            main.insertAdjacentHTML(
              "beforeend",
              '<div id="q754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>',
            );
            document.getElementById("q754").firstChild.textContent = text;
            window.addAnswer754 = () =>
              main.insertAdjacentHTML(
                "beforeend",
                '<div id="a754" data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text"></p></div>',
              );
            if (shell) window.addAnswer754();
            if (edge.startsWith("changed shell"))
              document.querySelector("#a754 p").textContent = "x";
            window.toggle754(true);
          },
          { text: tagged754, shell, edge },
        );
        await page.clock.runFor(400);
        assert.ok(
          (await turns(page)).some(
            (m) => m.phase === "start" && m.promptId === "q2",
          ),
        );
        await page.clock.runFor(50);
        const partial = await page.evaluate((shell) => {
          if (!shell) {
            delete document.getElementById("q754").dataset
              .chatgptSearchMessageIds;
            window.addAnswer754();
          }
          const answer = document.getElementById("a754");
          if (shell) answer.dataset.chatgptSearchMessageIds = "aTemp";
          answer.firstChild.textContent = "part";
          const main = document.querySelector("main");
          main.style.cssText = "height:200px;overflow-y:auto";
          main.insertAdjacentHTML(
            "beforeend",
            '<div id="gap754" style="height:3000px"></div>',
          );
          window.dispatchEvent(new Event("offline"));
          window.toggle754(false);
          const p = window.PostPanePage;
          return [
            p.behind(document),
            p.lastPromptId(document),
            p.lastReply(document).messageId,
          ];
        }, shell);
        assert.deepEqual(partial, [
          true,
          shell ? "q2" : null,
          shell ? "aTemp" : "a2",
        ]);
        await page.clock.runFor(200);
        await page.evaluate(() => {
          window.dispatchEvent(new Event("online"));
          window.toggle754(true);
        });
        await page.clock.runFor(15);
        await page.evaluate((edge) => {
          const a = document.getElementById("a754");
          if (edge.startsWith("new node")) {
            const copy = a.cloneNode(true);
            copy.dataset.chatgptSearchUnitKey = "x:7:assistant";
            a.replaceWith(copy);
          } else if (edge === "id bridge")
            a.dataset.chatgptSearchMessageIds = "a3";
          else if (edge === "unit bridge")
            a.dataset.chatgptSearchUnitKey = "x:7:assistant";
        }, edge);
        if (edge.endsWith("takeover"))
          await page.addScriptTag({ path: scripts[1] });
        await page.clock.runFor(35);
        const id = shell ? "a2" : "a3";
        const continued = edge.endsWith("continued");
        await page.evaluate(
          ({ edge, id, continued }) => {
            document.querySelector("main").style.cssText = "";
            document.getElementById("gap754").remove();
            document.getElementById("q754").dataset.chatgptSearchMessageIds =
              "q2";
            const a = document.getElementById("a754");
            const current =
              edge.endsWith("bridge") || edge.startsWith("replace all")
                ? a.cloneNode(true)
                : a;
            if (edge === "id bridge" || edge.startsWith("replace all"))
              current.dataset.chatgptSearchUnitKey = "x:7:assistant";
            current.dataset.chatgptSearchMessageIds = id;
            if (continued) current.firstChild.textContent += " done";
            if (a !== current) a.replaceWith(current);
            window.toggle754(false);
          },
          { edge, id, continued },
        );
        await page.clock.runFor(600);
        const natural = received754(await turns(page));
        await page.clock.resume();
        const [verified, read, copy] = await Promise.all([
          verify754(page),
          reread(page),
          reread(page, {
            op: "rereadSame",
            verifyOnly: true,
            conversation: OPENED,
            promptId: "q2",
            progress: { id, chars: 4 },
          }),
        ]);
        await expect754(
          page,
          [natural, verified.ok, read.told, copy.verified?.reply],
          [
            [["q2", id, continued ? undefined : true]],
            continued,
            continued,
            continued ? "part done" : undefined,
          ],
          ["q2", id],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "before route",
  "between",
  "between takeover",
  "between delayed",
  "between delayed takeover",
  "between button delayed",
  "between button takeover",
  "between button delayed takeover",
  "after redraw",
  "after redraw takeover",
]) {
  test("navigation 754: offline between route and DOM - " + edge, async () => {
    const page = await redraw754(false);
    const other = OPENED.slice(0, -1) + "2";
    const tick = (ms) => page.clock.runFor(ms);
    try {
      if (edge.includes("button")) {
        await page.evaluate(() => window.toggle754(true));
        await tick(30);
      }
      await page.evaluate((text) => {
        const main = document.querySelector("main");
        main.insertAdjacentHTML(
          "beforeend",
          '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
            '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p id="a754" data-d-component="text">part</p></div>',
        );
        document.getElementById(
          "a754",
        ).parentNode.previousElementSibling.firstChild.textContent = text;
        window.toB754 = () => {
          window.nodes754 = [...main.children];
          main.innerHTML =
            '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q3"><div data-user-message-bubble>third</div></div>' +
            '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a3"><p data-d-component="text">other</p></div>';
          window.toggle754(false);
        };
        if (!window.PostPanePage.streaming(document)) window.toggle754(true);
      }, tagged754);
      await tick(230);
      const offline = () =>
        page.evaluate(() => window.dispatchEvent(new Event("offline")));
      if (edge === "before route") await offline();
      await tick(20);
      assert.equal(
        (await turns(page)).some((m) => m.phase === "start"),
        false,
      );
      await page.evaluate((id) => history.pushState({}, "", "/c/" + id), other);
      await tick(20);
      const after = edge.startsWith("after");
      if (after) await page.evaluate(() => window.toB754());
      if (edge !== "before route") await offline();
      if (edge.endsWith("takeover"))
        await page.addScriptTag({ path: scripts[1] });
      await tick(edge.includes("delayed") ? 850 : 30);
      if (!after) await page.evaluate(() => window.toB754());
      await tick(1200);
      const wrong = (await turns(page)).some(
        (m) => m.conversation === other && m.promptId === "q2",
      );
      await page.evaluate((id) => {
        window.dispatchEvent(new Event("online"));
        history.pushState({}, "", "/c/" + id);
        document.querySelector("main").replaceChildren(...window.nodes754);
        window.toggle754(true);
      }, OPENED);
      await tick(500);
      await page.evaluate(() => {
        document.getElementById("a754").textContent += " done";
        window.toggle754(false);
      });
      await tick(1300);
      const natural = received754(await turns(page));
      await page.clock.resume();
      const [verified, read, copy] = await Promise.all([
        verify754(page),
        reread(page),
        reread(page, {
          op: "rereadSame",
          verifyOnly: true,
          conversation: OPENED,
          promptId: "q2",
          progress: { id: "a2", chars: 4 },
        }),
      ]);
      await expect754(
        page,
        [wrong, natural, verified.ok, read.told, copy.verified?.reply],
        [false, [["q2", "a2", undefined]], true, true, "part done"],
      );
    } finally {
      await page.close();
    }
  });
}

for (const edge of [
  "url",
  "dom",
  "dom takeover",
  "dom offline",
  "dom offline takeover",
  "button dom",
  "button dom takeover",
  "button url",
  "button url offline",
]) {
  test("navigation 754: the destination grows - " + edge, async () => {
    const page = await redraw754(false);
    const other = OPENED.slice(0, -1) + "2",
      tick = (ms) => page.clock.runFor(ms);
    const route = () =>
      page.evaluate((id) => history.pushState({}, "", "/c/" + id), other);
    try {
      if (edge.includes("button"))
        await page.evaluate(() => window.toggle754(true));
      await tick(40);
      if (edge.includes("url")) await route();
      await tick(25);
      await page.evaluate((text) => {
        document.querySelector("main").innerHTML =
          '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div><div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p id="a754" data-d-component="text">part</p></div>';
        document.querySelector("[data-user-message-bubble]").textContent = text;
        if (!window.PostPanePage.streaming(document)) window.toggle754(true);
      }, tagged754);
      await tick(20);
      if (edge.includes("offline"))
        await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      if (edge.includes("dom")) await route();
      await tick(10);
      if (edge.endsWith("takeover"))
        await page.addScriptTag({ path: scripts[1] });
      if (edge.includes("offline"))
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await tick(550);
      await page.evaluate(() => {
        document.getElementById("a754").textContent += " done";
        window.toggle754(false);
      });
      await tick(1300);
      const every = await turns(page);
      const natural = received754(
        every.filter((m) => m.conversation === other),
      );
      await page.clock.resume();
      const [verified, read, copy] = await Promise.all([
        command(page, {
          op: "submit",
          verify: tagged754,
          conversation: other,
          until: 0,
        }),
        reread(page, { conversation: other }),
        reread(page, {
          op: "rereadSame",
          verifyOnly: true,
          conversation: other,
          promptId: "q2",
          progress: { id: "a2", chars: 4 },
        }),
      ]);
      await expect754(
        page,
        [natural, verified.ok, read.told, copy.verified?.reply],
        [[["q2", "a2", undefined]], true, true, "part done"],
      );
    } finally {
      await page.close();
    }
  });
}

for (const edge of [
  "empty",
  "empty takeover",
  "empty late",
  "empty same",
  "empty detached",
  "empty late paint",
  "empty late paint continued",
  "empty late paint takeover",
  "empty same continued",
  "empty before resume takeover",
  "empty continued",
  "empty early continued",
  "empty continued takeover",
  "already writing",
  "already writing continued",
  "empty without node",
]) {
  test("recovery 754: an interrupted shell - " + edge, async () => {
    const page = await redraw754(false);
    const tick = (ms) => page.clock.runFor(ms);
    const continued = edge.includes("continued");
    const same = edge.includes("same");
    const address = same ? OPENED : OPENED.slice(0, -1) + "2";
    try {
      await page.evaluate(
        ({ address, same, text, edge }) => {
          if (!same) history.pushState({}, "", "/c/" + address);
          const main = document.querySelector("main");
          main.innerHTML =
            '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>';
          main.firstChild.firstChild.textContent = text;
          window.paint754 = () => {
            main.insertAdjacentHTML(
              "beforeend",
              '<div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text" id="part754"></p></div>',
            );
          };
          if (!edge.endsWith("without node")) window.paint754();
          if (edge.startsWith("already"))
            document.getElementById("part754").textContent = "part";
          window.toggle754(true);
        },
        { address, same, text: tagged754, edge },
      );
      await tick(edge.endsWith("late") ? 450 : 50);
      await page.evaluate(() => {
        window.dispatchEvent(new Event("offline"));
        window.toggle754(false);
      });
      if (edge.includes("late paint"))
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await tick(100);
      if (edge.includes("before resume"))
        await page.addScriptTag({ path: scripts[1] });
      await page.evaluate((edge) => {
        if (edge.endsWith("detached"))
          document.getElementById("part754").parentNode.remove();
        if (!document.getElementById("part754")) window.paint754();
        document.getElementById("part754").textContent = "part";
      }, edge);
      await tick(100);
      await page.evaluate((edge) => {
        if (!edge.includes("late paint"))
          window.dispatchEvent(new Event("online"));
        window.toggle754(true);
      }, edge);
      if (edge.endsWith("takeover") && !edge.includes("before resume"))
        await page.addScriptTag({ path: scripts[1] });
      const grow = () =>
        page.evaluate(() => {
          document.getElementById("part754").textContent += " done";
        });
      await tick(50);
      if (edge.includes("early")) await grow();
      await tick(400);
      if (continued && !edge.includes("early")) await grow();
      await page.evaluate(() => window.toggle754(false));
      await tick(1300);
      const natural = received754(await turns(page));
      const checked = await command(page, {
        op: "submit",
        verify: tagged754,
        conversation: address,
        until: 0,
      });
      await page.evaluate((conversation) => {
        window.listener(
          { op: "reread", conversation },
          {},
          (reply) => (window.ordinary754 = reply),
        );
        window.listener(
          {
            op: "rereadSame",
            verifyOnly: true,
            conversation,
            promptId: "q2",
            progress: { id: "a2", chars: 4 },
          },
          {},
          (reply) => (window.copy754 = reply),
        );
      }, address);
      await tick(600);
      const read = await page.evaluate(() => [
        window.ordinary754?.told,
        window.copy754?.verified?.reply,
      ]);
      await expect754(
        page,
        [natural, checked.ok, ...read],
        [
          [["q2", "a2", continued ? undefined : true]],
          continued,
          continued,
          continued ? "part done" : undefined,
        ],
      );
    } finally {
      await page.close();
    }
  });
}

for (const edge of [
  "borrowed",
  "borrowed clone",
  "borrowed takeover",
  "borrowed numbered",
  "borrowed brief",
  "prefix",
  "prefix takeover",
  "prefix clone",
  "prefix visible",
  "prefix visible clone",
  "prefix visible takeover",
  "prefix sampled",
  "one letter",
  "long prefix",
  "long prefix clone",
  "long equal",
  "empty",
  "empty takeover",
  "real fragment",
]) {
  test(
    "ownership 754: history cannot claim the current answer - " + edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const borrowed = edge.startsWith("borrowed");
      const cut = edge === "real fragment";
      const result = edge.startsWith("long")
        ? "x".repeat(129) + "test"
        : "part done";
      try {
        await page.evaluate(
          ({ text, edge }) => {
            const main = document.querySelector("main");
            const first = main.firstElementChild;
            window.past754 = first.querySelector(
              "[data-user-message-bubble]",
            ).parentElement;
            if (edge.endsWith("numbered"))
              window.past754.dataset.chatgptSearchMessageIds = "q0";
            window.oldReply754 = first.querySelector(
              '[data-chatgpt-search-unit-key$=":assistant"]',
            );
            const start = edge.startsWith("empty")
              ? ""
              : edge === "one letter"
                ? "p"
                : edge.startsWith("long")
                  ? "x".repeat(129)
                  : "part";
            window.oldReply754.innerHTML =
              '<p data-d-component="text">' +
              start.padEnd(
                edge === "long equal"
                  ? 133
                  : edge.startsWith("long")
                    ? 180
                    : 18,
                "0",
              ) +
              "</p>";
            main.insertAdjacentHTML(
              "beforeend",
              '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
                '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text"></p></div>',
            );
            window.now754 = [...main.children].slice(-2);
            window.now754[0].firstChild.textContent = text;
            window.now754[1].firstChild.textContent = start;
            window.toggle754(true);
          },
          { text: tagged754, edge },
        );
        await tick(400);
        assert.ok(
          (await turns(page)).some(
            (m) => m.phase === "start" && m.promptId === "q2",
          ),
        );
        if (borrowed) {
          await page.evaluate(() => window.toggle754(false));
          await tick(200);
          await page.evaluate((clone) => {
            const q = clone ? window.past754.cloneNode(true) : window.past754;
            q.dataset.chatgptSearchUnitKey = "x:4:user";
            q.dataset.chatgptSearchMessageIds = "q0";
            const shell = window.now754[1].cloneNode(true);
            shell.dataset.chatgptSearchMessageIds = "shell";
            shell.firstChild.textContent = "";
            document.querySelector("main").replaceChildren(q, shell);
            window.toggle754(true);
          }, edge.endsWith("clone"));
          await tick(50);
          await page.evaluate(() =>
            document
              .querySelector("main")
              .lastElementChild.replaceWith(window.now754[1]),
          );
          if (edge.endsWith("takeover"))
            await page.addScriptTag({ path: scripts[1] });
          await tick(edge.endsWith("brief") ? 50 : 500);
        } else {
          await tick(50);
          const seen = await page.evaluate((edge) => {
            const main = document.querySelector("main");
            const old = window.oldReply754;
            old.remove();
            old.dataset.chatgptSearchUnitKey = "x:5:assistant";
            old.dataset.chatgptSearchMessageIds = "aTemp";
            if (edge === "real fragment") {
              const answer = window.now754[1];
              answer.firstChild.textContent = "part done";
              answer.dataset.chatgptSearchMessageIds = "aTemp";
            } else
              window.now754[1].replaceWith(
                edge.endsWith("clone") ? old.cloneNode(true) : old,
              );
            if (!edge.includes("visible"))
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
          }, edge);
          assert.deepEqual(seen, [!edge.includes("visible"), "q2", "aTemp"]);
          if (edge.endsWith("takeover"))
            await page.addScriptTag({ path: scripts[1] });
          await tick(edge.endsWith("sampled") ? 500 : 200);
          await page.evaluate(() => {
            window.dispatchEvent(new Event("online"));
            window.toggle754(true);
          });
          await tick(50);
        }
        await page.evaluate((result) => {
          const main = document.querySelector("main");
          main.style.cssText = "";
          main.replaceChildren(...window.now754);
          window.now754[1].dataset.chatgptSearchMessageIds = "a2";
          window.now754[1].firstChild.textContent = result;
          window.toggle754(false);
        }, result);
        await tick(1200);
        const events = await turns(page);
        const verified = await verify754(page);
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (v) => {
              window.copy754 = v;
            },
          );
          window.listener({ op: "reread" }, {}, (v) => {
            window.read754 = v;
          });
        }, OPENED);
        await tick(600);
        const [copy, read] = await page.evaluate(() => [
          window.copy754,
          window.read754,
        ]);
        await expect754(
          page,
          [
            events.some((m) => m.phase === "start" && m.promptId === "q0"),
            received754(events),
            verified.ok,
            read?.told,
            copy?.verified?.reply,
          ],
          [
            false,
            [["q2", "a2", cut ? true : undefined]],
            !cut,
            !cut,
            cut ? undefined : result,
          ],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "leaving",
  "leaving takeover",
  "leaving after sample",
  "leaving quick redraw",
  "arriving",
  "arriving known",
  "arriving takeover",
  "arriving after growth",
  "arriving url first",
  "arriving late growth",
  "arriving static",
  "arriving static takeover",
  "arriving brief",
  "arriving brief static",
  "arriving brief takeover",
  "arriving brief after growth",
  "arriving brief after stop",
  "arriving brief static after stop",
]) {
  test(
    "routing 754: growth and ownership around the first sample - " + edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const other = OPENED.slice(0, -1) + "2";
      const route = (id) =>
        page.evaluate((id) => history.pushState({}, "", "/c/" + id), id);
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const leaving = edge.startsWith("leaving");
      const still = edge.includes("static");
      const conversation = leaving ? OPENED : other;
      const grow = () =>
        page.evaluate(() => {
          document.getElementById("part754").textContent += " done";
        });
      try {
        await page.evaluate((text) => {
          window.draw754 = (n, content) => {
            document.querySelector("main").innerHTML =
              `<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q${n}"><div data-user-message-bubble></div></div>` +
              `<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a${n}"><p id="part754" data-d-component="text">${content}</p></div>`;
            document.querySelector("[data-user-message-bubble]").textContent =
              n === 2 ? text : "history";
          };
        }, tagged754);
        if (edge.endsWith("known")) {
          await route(other);
          await page.evaluate(() => window.draw754(2, ""));
          await tick(500);
          await route(OPENED);
          await page.evaluate(() => window.draw754(1, "older"));
          await tick(500);
        }
        if (!leaving) {
          await tick(40);
          if (edge.endsWith("url first")) await route(other);
          await tick(25);
        }
        await page.evaluate(() => {
          window.draw754(2, "part");
          window.toggle754(true);
        });
        if (leaving) {
          // The old stop disappears before the 400ms sample, but its DOM lingers.
          await tick(250);
          await route(other);
          await tick(20);
          await page.evaluate(() => {
            window.dispatchEvent(new Event("offline"));
            window.toggle754(false);
          });
          if (edge.endsWith("takeover")) await inject();
          await tick(edge.endsWith("quick redraw") ? 30 : 830);
          if (edge.endsWith("after sample")) await inject();
          await page.evaluate(() => window.draw754(3, "other"));
          await tick(1100);
          await route(OPENED);
          await page.evaluate(() => {
            window.dispatchEvent(new Event("online"));
            window.draw754(2, "part");
            window.toggle754(true);
          });
          await tick(500);
          await grow();
        } else {
          // A real update can occur before the first sample or after it.
          await tick(20);
          if (!edge.endsWith("url first")) await route(other);
          if (edge.endsWith("takeover")) await inject();
          await tick(100);
          const late = edge.endsWith("late growth");
          if (!still && !late) await grow();
          if (edge.endsWith("after growth")) await inject();
          await tick(edge.includes("brief") ? 0 : 400);
          if (late) await grow();
          await tick(100);
        }
        await page.evaluate(() => window.toggle754(false));
        if (edge.endsWith("after stop")) await inject();
        await tick(1300);
        const events = await turns(page);
        const wrong = events.some(
          (m) => m.promptId === "q2" && m.conversation !== conversation,
        );
        const natural = received754(events);
        const verified = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread", conversation }, {}, (x) => {
            window.read754 = x;
          });
        }, conversation);
        await tick(600);
        const [copy, read] = await page.evaluate(() => [
          window.copy754,
          window.read754,
        ]);
        await expect754(
          page,
          [wrong, natural, verified.ok, read.told, copy.verified?.reply],
          still
            ? [false, [], false, false, undefined]
            : [false, [["q2", "a2", undefined]], true, true, "part done"],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "retained",
  "retained after sample",
  "idle prior",
  "retained takeover",
]) {
  test(
    "adjacent 754: continued outgoing stream while old question remains - " +
      edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const other = OPENED.slice(0, -1) + "2";
      try {
        await page.evaluate((text) => {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "beforeend",
              '<div id="newQ754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>',
            );
          document.getElementById("newQ754").firstChild.textContent = text;
        }, tagged754);
        if (edge === "idle prior") await tick(500);
        await page.evaluate(() => {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "beforeend",
              '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p id="part754" data-d-component="text">part</p></div>',
            );
          window.toggle754(true);
        });
        await tick(250);
        await page.evaluate(
          (id) => history.pushState({}, "", "/c/" + id),
          other,
        );
        if (edge.endsWith("takeover"))
          await page.addScriptTag({ path: scripts[1] });
        await tick(edge.endsWith("sample") ? 300 : 50);
        await page.evaluate(() => {
          document.getElementById("part754").textContent += " done";
        });
        await tick(edge.endsWith("sample") ? 135 : 385);
        await page.evaluate(() => {
          if (!window.question754.isConnected) throw Error("old view vanished");
          window.toggle754(false);
        });
        await tick(1300);
        const conversation = other;
        const events = await turns(page);
        const natural = received754(events);
        const verified = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread", conversation }, {}, (x) => {
            window.read754 = x;
          });
        }, conversation);
        await tick(600);
        const [copy, read] = await page.evaluate(() => [
          window.copy754,
          window.read754,
        ]);
        const actual = [natural, verified.ok, read.told, copy.verified?.reply];
        assert.deepEqual(actual, [[], false, false, undefined]);
      } finally {
        await page.close();
      }
    },
  );
}
for (const edge of [
  "old control",
  "old control previous",
  "old control takeover",
  "old control takeover continued",
  "old control continued",
  "old control early continued",
  "old control same",
  "old control detached",
  "old control absent",
  "old control missing id",
  "old control renumber",
  "old control renumber continued",
  "old control renumber takeover continued",
  "old control interrupted twice",
  "old control interrupted twice continued",
  "old control interrupted twice takeover continued",
  "idle",
  "idle old control",
  "idle takeover",
  "idle observed",
  "idle copy first",
  "idle old control same",
  "resumed before paint",
  "resumed before paint continued",
]) {
  test("reconnect 754: initial interruption survives " + edge, async () => {
    const page = await redraw754(false);
    const tick = (ms) => page.clock.runFor(ms);
    const continued = edge.includes("continued");
    const same = edge.endsWith("same");
    const idle = edge.startsWith("idle");
    const address = same ? OPENED : OPENED.slice(0, -1) + "2";
    const inject = () => page.addScriptTag({ path: scripts[1] });
    const signal = (name) =>
      page.evaluate((name) => window.dispatchEvent(new Event(name)), name);
    const button = (on) => page.evaluate((on) => window.toggle754(on), on);
    const paint = (text) =>
      page.evaluate((text) => {
        if (!document.getElementById("part754")) window.paint754();
        document.getElementById("part754").textContent = text;
      }, text);
    try {
      await page.evaluate(
        ({ address, same, text, edge }) => {
          if (!same) history.pushState({}, "", "/c/" + address);
          const main = document.querySelector("main");
          main.innerHTML =
            '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>';
          main.firstChild.firstChild.textContent = text;
          window.paint754 = () => {
            main.insertAdjacentHTML(
              "beforeend",
              '<div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text" id="part754"></p></div>',
            );
          };
          if (!edge.endsWith("absent")) window.paint754();
          if (edge.includes("renumber"))
            main.lastChild.dataset.chatgptSearchMessageIds = "temp";
          if (edge.endsWith("missing id"))
            main.lastChild.removeAttribute("data-chatgpt-search-message-ids");
          window.toggle754(true);
        },
        { address, same, text: tagged754, edge },
      );
      await tick(50);
      await signal("offline");
      await tick(30);
      if (edge.includes("old control")) await signal("online");
      if (edge.endsWith("previous")) await inject();
      await tick(20);
      await button(false);
      if (edge.includes("takeover")) await inject();
      if (edge.endsWith("detached"))
        await page.evaluate(() =>
          document.getElementById("part754").parentNode.remove(),
        );
      if (edge.includes("interrupted twice")) {
        await page.evaluate(() => {
          const main = document.querySelector("main");
          window.first754 = [...main.children];
          main.innerHTML = main.innerHTML
            .replace('"q2"', '"q3"')
            .replace('"a2"', '"a3"');
          window.toggle754(true);
        });
        await tick(10);
        await signal("offline");
        await button(false);
        await tick(10);
        await page.evaluate(() =>
          document.querySelector("main").replaceChildren(...window.first754),
        );
        await signal("online");
      }
      if (edge.endsWith("missing id") || edge.includes("renumber"))
        await page.evaluate(() => {
          document.querySelector(
            "main",
          ).lastChild.dataset.chatgptSearchMessageIds = "a2";
        });
      await tick(50);
      const delayed = edge.startsWith("resumed before paint");
      if (!delayed) await paint("part");
      await tick(100);
      if (!edge.includes("old control")) await signal("online");
      if (!idle) await button(true);
      await tick(50);
      if (delayed) await paint("part");
      if (edge.includes("early")) await paint("part done");
      if (edge.endsWith("observed")) await inject();
      await tick(400);
      if (continued && !edge.includes("early")) await paint("part done");
      if (!idle) await button(false);
      await tick(1300);
      const natural = received754(await turns(page));
      const checked = await command(page, {
        op: "submit",
        verify: tagged754,
        conversation: address,
        until: 0,
      });
      if (edge.endsWith("copy first"))
        await page.evaluate(() => {
          window.copyFirst754 = true;
        });
      await page.evaluate((conversation) => {
        const ordinary = () =>
          window.listener(
            { op: "reread", conversation },
            {},
            (reply) => (window.ordinary754 = reply),
          );
        if (!window.copyFirst754) ordinary();
        window.listener(
          {
            op: "rereadSame",
            verifyOnly: true,
            conversation,
            promptId: "q2",
            progress: { id: "a2", chars: 4 },
          },
          {},
          (reply) => (window.copy754 = reply),
        );
        if (window.copyFirst754) ordinary();
      }, address);
      await tick(600);
      const read = await page.evaluate(() => [
        window.ordinary754?.told,
        window.copy754?.verified?.reply,
      ]);
      await expect754(
        page,
        [natural, checked.ok, ...read],
        [
          idle ? [] : [["q2", "a2", continued ? undefined : true]],
          continued,
          continued,
          continued ? "part done" : undefined,
        ],
      );
    } finally {
      await page.close();
    }
  });
}

for (const edge of [
  "temp",
  "temp read",
  "temp takeover",
  "temp offline takeover",
  "temp clone",
  "temp final",
  "temp final clone",
  "temp final grew",
  "temp grew",
  "temp grew takeover",
  "stable",
  "next",
  "next takeover",
  "next clone",
  "next late answer",
  "next late answer takeover",
  "borrowed",
  "borrowed takeover",
]) {
  test("identity 754: changed message identity - " + edge, async () => {
    const page = await redraw754(false);
    const tick = (ms) => page.clock.runFor(ms);
    const next = edge.startsWith("next");
    const borrowed = edge.startsWith("borrowed");
    const temp = edge.startsWith("temp");
    const cut = !next && !borrowed && !edge.includes("grew");
    const promptId = next ? "q3" : "q2";
    const id = next || edge.startsWith("temp final") ? "a3" : "a2";
    const result = cut ? "part" : "part done";
    const inject = () => page.addScriptTag({ path: scripts[1] });
    try {
      await page.evaluate(
        ({ text, temp }) => {
          const main = document.querySelector("main");
          window.past754 = main.querySelector(
            "[data-user-message-bubble]",
          ).parentElement;
          if (window.past754.dataset.chatgptSearchMessageIds)
            throw Error("expected anonymous history");
          main.insertAdjacentHTML(
            "beforeend",
            '<div data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
              '<div data-chatgpt-search-unit-key="x:5:assistant"><p data-d-component="text"></p></div>',
          );
          window.now754 = [...main.children].slice(-2);
          const [q, a] = window.now754;
          q.firstChild.textContent = text;
          a.dataset.chatgptSearchMessageIds = temp ? "temp" : "a2";
          a.firstChild.textContent = temp ? "" : "part";
          window.toggle754(true);
        },
        { text: next ? "pending" : tagged754, temp },
      );
      await tick(400);
      assert.ok(
        (await turns(page)).some(
          (m) => m.phase === "start" && m.promptId === "q2",
        ),
      );
      if (next || borrowed) {
        await page.evaluate(() => window.toggle754(false));
        await tick(200);
        const follows = await page.evaluate(
          ({ edge, text, borrowed }) => {
            const main = document.querySelector("main");
            const q = edge.endsWith("clone")
              ? window.past754.cloneNode(true)
              : window.past754;
            q.dataset.chatgptSearchUnitKey = borrowed ? "x:4:user" : "x:6:user";
            q.dataset.chatgptSearchMessageIds = borrowed ? "q0" : "q3";
            if (borrowed) main.replaceChildren(q, window.now754[1]);
            else {
              q.querySelector("[data-user-message-bubble]").textContent = text;
              const answer = window.now754[1].cloneNode(true);
              answer.dataset.chatgptSearchUnitKey = "x:7:assistant";
              answer.dataset.chatgptSearchMessageIds = "a3";
              answer.firstChild.textContent = edge.includes("late")
                ? ""
                : "part";
              main.append(q, answer);
            }
            window.toggle754(true);
            return window.PostPanePage.followsPrompt(document, "q2");
          },
          { edge, text: tagged754, borrowed },
        );
        assert.equal(follows, next);
        if (edge.endsWith("takeover")) await inject();
        await tick(450);
      } else {
        await tick(50);
        await page.evaluate(() => {
          const a = window.now754[1];
          a.dataset.chatgptSearchMessageIds = "a2";
          a.firstChild.textContent = "part";
        });
        await tick(450);
        if (edge === "temp read") await reread(page);
        if (edge === "temp takeover" || edge === "temp grew takeover")
          await inject();
        await page.evaluate(() => {
          window.now754[1].remove();
          window.dispatchEvent(new Event("offline"));
          window.toggle754(false);
        });
        if (edge === "temp offline takeover") await inject();
        await tick(200);
        await page.evaluate(() => {
          window.dispatchEvent(new Event("online"));
          window.toggle754(true);
        });
        await tick(50);
      }
      await page.evaluate(
        ({ result, edge, next }) => {
          const main = document.querySelector("main");
          if (!next) {
            const [q, a] = window.now754;
            main.replaceChildren(
              q,
              edge.endsWith("clone") ? a.cloneNode(true) : a,
            );
          }
          if (edge.startsWith("temp final"))
            main.lastElementChild.dataset.chatgptSearchMessageIds = "a3";
          main.lastElementChild.firstChild.textContent = result;
          window.toggle754(false);
        },
        { result, edge, next },
      );
      await tick(1200);
      const events = await turns(page);
      const verified = await verify754(page);
      await page.evaluate(
        ({ conversation, promptId, id }) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId,
              progress: { id, chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread" }, {}, (x) => {
            window.read754 = x;
          });
        },
        { conversation: OPENED, promptId, id },
      );
      await tick(600);
      const [read, copy] = await page.evaluate(() => [
        window.read754,
        window.copy754,
      ]);
      await expect754(
        page,
        [
          events.some((m) => m.phase === "start" && m.promptId === "q0"),
          received754(events),
          verified.ok,
          read?.told,
          copy?.verified?.reply,
        ],
        [
          false,
          [[promptId, id, cut ? true : undefined]],
          !cut,
          !cut,
          cut ? undefined : result,
        ],
        [promptId, id],
      );
    } finally {
      await page.close();
    }
  });
}

for (const edge of [
  "restored",
  "restored takeover in gap",
  "restored takeover after sample",
  "restored takeover after stop",
  "detached",
  "detached takeover in gap",
  "restored before final",
  "button first",
  "button first late growth",
  "detached late growth",
  "destination",
  "destination takeover in gap",
  "destination late growth",
  "destination static",
]) {
  test(
    "virtualized 754: the old turn leaves view across the route sample - " +
      edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const conversation = OPENED.slice(0, -1) + "2";
      const fresh = edge.startsWith("destination");
      const late = edge.endsWith("late growth");
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const grow = () =>
        page.evaluate(() => {
          document.getElementById("part754").textContent += " done";
        });
      const restore = () =>
        page.evaluate(() => {
          document.getElementById("newQ754").before(window.oldTurn754);
        });
      try {
        if (edge.startsWith("button"))
          await page.evaluate(() => window.toggle754(true));
        await page.evaluate(
          ({ text, fresh }) => {
            const main = document.querySelector("main");
            window.oldTurn754 = window.question754.parentElement;
            // A genuine replacement has no overlap with the outgoing history.
            if (fresh) main.replaceChildren();
            main.insertAdjacentHTML(
              "beforeend",
              '<div id="newQ754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
                '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p id="part754" data-d-component="text">part</p></div>',
            );
            document.getElementById("newQ754").firstChild.textContent = text;
            window.toggle754(true);
          },
          { text: tagged754, fresh },
        );
        await tick(150);
        if (!fresh && !late) await grow();
        await tick(100);
        await page.evaluate(
          (id) => history.pushState({}, "", "/c/" + id),
          conversation,
        );
        await tick(50);
        if (fresh && !late && !edge.endsWith("static")) await grow();
        await tick(50);
        if (!fresh) await page.evaluate(() => window.oldTurn754.remove());
        if (edge.endsWith("in gap")) await inject();
        await tick(100); // q1/a1 are absent at the 400ms sample.
        if (edge.endsWith("after sample")) await inject();
        if (
          !fresh &&
          !edge.startsWith("detached") &&
          !edge.endsWith("before final")
        )
          await restore();
        if (late) await grow();
        await tick(235);
        await page.evaluate(() => window.toggle754(false));
        if (edge.endsWith("after stop")) await inject();
        await tick(450);
        if (edge.endsWith("before final")) await restore();
        await tick(850);
        const natural = received754(await turns(page));
        const verified = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread", conversation }, {}, (x) => {
            window.read754 = x;
          });
        }, conversation);
        await tick(600);
        const [copy, read] = await page.evaluate(() => [
          window.copy754,
          window.read754,
        ]);
        const actual = [natural, verified.ok, read.told, copy.verified?.reply];
        await expect754(
          page,
          actual,
          fresh && !edge.endsWith("static")
            ? [[["q2", "a2", undefined]], true, true, "part done"]
            : [[], false, false, undefined],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "progress",
  "progress early",
  "progress takeover",
  "progress takeover before read",
  "progress same",
  "progress clone",
  "progress blank",
  "progress promoted",
  "progress missing",
  "progress longer",
  "progress grew",
  "progress takeover grew",
  "progress promoted grew",
  "progress missing grew",
  "observed",
  "observed grew",
  "observed late",
  "observed late grew",
]) {
  test(
    "repaint 754: a shorter restart cannot erase the longest interrupted answer - " +
      edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const same = edge.endsWith("same"),
        grew = edge.endsWith("grew");
      const conversation = same ? OPENED : OPENED.slice(0, -1) + "2";
      const toggle = (on) => page.evaluate((on) => window.toggle754(on), on);
      const paint = (text) =>
        page.evaluate((text) => {
          document.getElementById("fragment754").textContent = text;
        }, text);
      try {
        await page.evaluate(
          ({ text, conversation }) => {
            history.pushState({}, "", "/c/" + conversation);
            const main = document.querySelector("main");
            main.innerHTML =
              '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div><div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text" id="fragment754"></p></div>';
            main.firstChild.firstChild.textContent = text;
            window.toggle754(true);
          },
          { text: tagged754, conversation },
        );
        await tick(50);
        await page.evaluate(() => window.dispatchEvent(new Event("offline")));
        await tick(20);
        if (!edge.includes("late")) await paint("part");
        await tick(5);
        if (edge.endsWith("before read")) await inject();
        if (edge.startsWith("progress")) {
          const reading = await command(page, { op: "reread", conversation });
          assert.deepEqual(reading.progress, { id: "a2", chars: 4 });
        }
        await tick(5);
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        if (edge.includes("takeover") && !edge.endsWith("before read"))
          await inject();
        await tick(20);
        await toggle(false);
        if (edge.includes("late")) await paint("part");
        if (edge.endsWith("longer")) await paint("part done");
        await tick(150);
        await page.evaluate((edge) => {
          let a = document.getElementById("fragment754").parentNode;
          if (edge.endsWith("clone")) {
            const clone = a.cloneNode(true);
            a.replaceWith(clone);
            a = clone;
          }
          if (edge.includes("promoted"))
            a.dataset.chatgptSearchMessageIds = "a3";
          if (edge.includes("missing"))
            a.removeAttribute("data-chatgpt-search-message-ids");
          a.firstChild.textContent = edge.endsWith("blank") ? "" : "p";
          window.toggle754(true);
        }, edge);
        if (edge.endsWith("early")) await inject();
        await tick(50);
        await page.evaluate(() => {
          document.getElementById(
            "fragment754",
          ).parentNode.dataset.chatgptSearchMessageIds = "a2";
        });
        const result = grew ? "part done" : "part";
        await paint(result);
        await tick(400);
        await toggle(false);
        await tick(1300);
        const natural = received754(await turns(page));
        const checked = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (m) => (window.verify754 = m),
          );
          window.listener(
            { op: "reread", conversation },
            {},
            (m) => (window.reread754 = m),
          );
        }, conversation);
        await tick(600);
        const reads = await page.evaluate(() => [
          window.reread754?.told,
          window.verify754?.verified?.reply,
        ]);
        await expect754(
          page,
          [natural, checked.ok, ...reads],
          [
            [["q2", "a2", grew ? undefined : true]],
            grew,
            grew,
            grew ? result : undefined,
          ],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "short",
  "short takeover",
  "short early takeover",
  "short reuse",
  "short redraw",
  "short before part",
  "short grew",
  "long",
  "long takeover",
  "long reuse",
  "long redraw",
  "long before part",
  "long unchanged",
  "unknown short",
  "current long",

  "unknown short before part",
  "unknown long before part",
  "unknown long",
  "prior short before part",
  "prior long before part",
  "prior long",
  "short cross lose before part",
  "short cross before part",
  "short lose before part",
  "long lose",
  "long lose before part",
  "short cross lose",
  "long twice",
  "long reuse twice",
  "long delayed",
  "long delayed before part",
]) {
  test("outage 754: restart over a borrowed answer - " + edge, async () => {
    const page = await redraw754(false);
    const tick = (ms) => page.clock.runFor(ms);
    const inject = () => page.addScriptTag({ path: scripts[1] });
    const cross = edge.includes("long") || edge.includes("cross");
    const address = cross ? OPENED.slice(0, -1) + "2" : OPENED;
    const grow = edge.includes("long")
      ? !edge.endsWith("unchanged")
      : edge.endsWith("grew");
    const pass = grow && edge !== "current long";
    const old = edge.includes("long") ? "old1234567890" : "old";
    const borrowed = edge.startsWith("unknown")
      ? "aTemp"
      : edge.startsWith("prior")
        ? "m1"
        : edge === "current long"
          ? "a2"
          : "a1";
    try {
      if (cross) {
        await page.evaluate((old) => {
          document.getElementById("old754").firstChild.textContent = old;
        }, old);
        await tick(500);
      }
      if (edge.startsWith("prior"))
        await page.evaluate((old) => {
          document.querySelector("main [data-d-component=text]").textContent =
            old;
        }, old);
      const before = await page.evaluate(
        ({ address, text }) => {
          const p = window.PostPanePage;
          const before = [
            p.lastPromptId(document),
            p.lastReply(document).messageId,
            p.lastReply(document).markdown,
          ];
          if (!location.pathname.endsWith(address))
            history.pushState({}, "", "/c/" + address);
          const main = document.querySelector("main");
          main.innerHTML =
            '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
            '<div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text"></p></div>';
          main.firstChild.firstChild.textContent = text;
          window.pair754 = [...main.children];
          window.toggle754(true);
          return before;
        },
        { address, text: tagged754 },
      );
      assert.deepEqual(before, ["q1", "a1", old]);
      await tick(50);
      await page.evaluate(() => {
        window.dispatchEvent(new Event("offline"));
        window.toggle754(false);
      });
      await tick(100);
      if (edge.includes("early")) await inject();
      if (!edge.includes("before part"))
        await page.evaluate(() => {
          window.pair754[1].firstChild.textContent = "part";
        });
      await tick(100);
      const shown = await page.evaluate(
        ({ old, borrowed, edge }) => {
          const a = window.pair754[1];
          const temp = edge.includes("reuse") ? a : a.cloneNode(true);
          temp.dataset.chatgptSearchMessageIds = borrowed;
          temp.firstChild.textContent = old;
          if (temp !== a) a.replaceWith(temp);
          window.dispatchEvent(new Event("online"));
          window.toggle754(true);
          const p = window.PostPanePage;
          return [
            p.lastPromptId(document),
            p.lastReply(document).messageId,
            p.lastReply(document).markdown,
          ];
        },
        { old, borrowed, edge },
      );
      assert.deepEqual(shown, ["q2", borrowed, old]);
      if (edge.endsWith("takeover") && !edge.includes("early")) await inject();
      if (edge.includes("lose"))
        await page.evaluate(() => {
          delete document.querySelector("main").lastChild.dataset
            .chatgptSearchMessageIds;
        });
      if (edge.includes("twice"))
        await page.evaluate(() => {
          window.dispatchEvent(new Event("offline"));
          window.toggle754(false);
        });
      if (edge.includes("twice"))
        await page.evaluate(() => {
          window.dispatchEvent(new Event("online"));
          window.toggle754(true);
        });
      await tick(edge.includes("delayed") ? 550 : 50);
      await page.evaluate((edge) => {
        const main = document.querySelector("main");
        const [q, a] = window.pair754;
        a.dataset.chatgptSearchMessageIds = "a2";
        a.firstChild.textContent = "part";
        if (edge.includes("redraw"))
          main.replaceChildren(q.cloneNode(true), a.cloneNode(true));
        else if (!a.isConnected) main.lastChild.replaceWith(a);
      }, edge);
      await tick(400);
      if (grow) {
        await page.evaluate(() => {
          document.querySelector("main").lastChild.firstChild.textContent +=
            " done";
        });
        await tick(50);
      }
      await page.evaluate(() => window.toggle754(false));
      await tick(1300);
      const natural = received754(await turns(page));
      const verified = await command(page, {
        op: "submit",
        verify: tagged754,
        conversation: address,
        until: 0,
      });
      await page.evaluate((conversation) => {
        window.listener(
          {
            op: "rereadSame",
            verifyOnly: true,
            conversation,
            promptId: "q2",
            progress: { id: "a2", chars: 4 },
          },
          {},
          (x) => {
            window.copy754 = x;
          },
        );
        window.listener({ op: "reread", conversation }, {}, (x) => {
          window.read754 = x;
        });
      }, address);
      await tick(600);
      const [read, copy] = await page.evaluate(() => [
        window.read754,
        window.copy754,
      ]);
      await expect754(
        page,
        [natural, verified.ok, read?.told, copy?.verified?.reply],
        [
          [["q2", "a2", pass ? undefined : true]],
          pass,
          pass,
          pass ? "part done" : undefined,
        ],
      );
    } finally {
      await page.close();
    }
  });
}

for (const edge of [
  "sampled",
  "brief",
  "brief verify",
  "takeover with question",
  "takeover after removal",
  "takeover after route",
  "active read",
  "previous generation",
  "brief previous generation",
  "growth on new URL",
  "destination",
  "destination takeover after route",
  "destination growth on new URL",
  "destination static",
]) {
  test(
    "presend 754: question precedes its answer and control - " + edge,
    async () => {
      const previous = edge.endsWith("previous generation");
      const page = await redraw754(previous);
      const tick = (ms) => page.clock.runFor(ms);
      const conversation = OPENED.slice(0, -1) + "2";
      const fresh = edge.startsWith("destination");
      const late = edge.endsWith("growth on new URL");
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const grow = () =>
        page.evaluate(() => {
          document.getElementById("part754").textContent += " done";
        });
      try {
        if (previous) {
          await tick(450);
          await page.evaluate(() => window.toggle754(false));
          await tick(1200);
          assert.deepEqual(received754(await turns(page)), [
            ["q1", "a1", undefined],
          ]);
        }
        // In A, q2 is present alongside q1 before any streaming UI exists.
        // Only an actual replacement lacks that evidence.
        await page.evaluate(
          ({ text, fresh }) => {
            const main = document.querySelector("main");
            if (fresh) main.replaceChildren();
            main.insertAdjacentHTML(
              "beforeend",
              '<div id="newQ754" data-chatgpt-search-unit-key="x:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>',
            );
            document.getElementById("newQ754").firstChild.textContent = text;
          },
          { text: tagged754, fresh },
        );
        await tick(50);
        if (edge.endsWith("verify"))
          assert.equal((await verify754(page)).ok, false);
        if (edge.endsWith("with question")) await inject();
        if (!edge.startsWith("brief")) await tick(450); // One idle sample at 400ms.
        if (!fresh)
          await page.evaluate(() => window.question754.parentElement.remove());
        if (edge.endsWith("after removal")) await inject();
        await tick(50);
        await page.evaluate(() => {
          document
            .querySelector("main")
            .insertAdjacentHTML(
              "beforeend",
              '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="a2"><p id="part754" data-d-component="text">part</p></div>',
            );
          window.toggle754(true);
        });
        await tick(50);
        if (!late && !edge.endsWith("static")) await grow();
        await tick(50);
        await page.evaluate(
          (id) => history.pushState({}, "", "/c/" + id),
          conversation,
        );
        if (edge.endsWith("after route")) await inject();
        if (edge.endsWith("active read")) await command(page, { op: "state" });
        await tick(100);
        if (late) await grow();
        await tick(300);
        await page.evaluate(() => window.toggle754(false));
        await tick(1300);
        const natural = received754(
          (await turns(page)).filter((m) => m.promptId !== "q1"),
        );
        const verified = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread", conversation }, {}, (x) => {
            window.read754 = x;
          });
        }, conversation);
        await tick(600);
        const [copy, read] = await page.evaluate(() => [
          window.copy754,
          window.read754,
        ]);
        const actual = [natural, verified.ok, read.told, copy.verified?.reply];
        await expect754(
          page,
          actual,
          fresh && !edge.endsWith("static")
            ? [[["q2", "a2", undefined]], true, true, "part done"]
            : [[], false, false, undefined],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "extra",
  "extra takeover",
  "chain",
  "answer first",
  "takeover",
]) {
  test("multiturn 754: " + edge, async () => {
    const page = await redraw754(false);
    const tick = (ms) => page.clock.runFor(ms);
    const conversation = OPENED.slice(0, -1) + "2";
    const inject = () => page.addScriptTag({ path: scripts[1] });
    try {
      await page.evaluate((text) => {
        const main = document.querySelector("main");
        window.addQ754 = (n, id, s) =>
          main.insertAdjacentHTML(
            "beforeend",
            '<div id="' +
              id +
              '" data-chatgpt-search-unit-key="x:' +
              n +
              ':user" data-chatgpt-search-message-ids="' +
              id +
              '"><div data-user-message-bubble>' +
              s +
              "</div></div>",
          );
        window.addNew754 = () => window.addQ754(6, "q2", text);
        window.addA754 = () =>
          main.insertAdjacentHTML(
            "beforeend",
            '<div data-chatgpt-search-unit-key="x:7:assistant" data-chatgpt-search-message-ids="a2"><p id="part754" data-d-component="text">part</p></div>',
          );
      }, tagged754);
      await page.evaluate((edge) => {
        if (edge === "chain") window.addQ754(4, "mid", "middle");
        else window.addNew754();
        if (edge.startsWith("extra")) window.addQ754(8, "extra", "another");
        if (edge === "answer first") window.addA754();
      }, edge);
      await tick(50);
      if (edge.endsWith("takeover")) await inject();
      await page.evaluate((edge) => {
        window.question754.parentElement.remove();
        if (edge === "chain") window.addNew754();
      }, edge);
      await tick(50);
      await page.evaluate(() => {
        document.getElementById("extra")?.remove();
        document.getElementById("mid")?.remove();
      });
      await tick(50);
      await page.evaluate(() => {
        if (!document.getElementById("part754")) window.addA754();
        window.toggle754(true);
      });
      await tick(50);
      await page.evaluate(() => {
        document.getElementById("part754").textContent += " done";
      });
      await tick(50);
      await page.evaluate(
        (id) => history.pushState({}, "", "/c/" + id),
        conversation,
      );
      await tick(400);
      await page.evaluate(() => window.toggle754(false));
      await tick(1300);
      const natural = received754(await turns(page));
      const verified = await command(page, {
        op: "submit",
        verify: tagged754,
        conversation,
        until: 0,
      });
      await page.evaluate((conversation) => {
        window.listener(
          {
            op: "rereadSame",
            verifyOnly: true,
            conversation,
            promptId: "q2",
            progress: { id: "a2", chars: 4 },
          },
          {},
          (x) => {
            window.copy754 = x;
          },
        );
        window.listener({ op: "reread", conversation }, {}, (x) => {
          window.read754 = x;
        });
      }, conversation);
      await tick(600);
      const [copy, read] = await page.evaluate(() => [
        window.copy754,
        window.read754,
      ]);
      const actual = [natural, verified.ok, read.told, copy.verified?.reply];
      assert.deepEqual(actual, [[], false, false, undefined]);
    } finally {
      await page.close();
    }
  });
}

for (const edge of [
  "renumber",
  "renumber clone",
  "renumber late",
  "renumber twice",
  "renumber takeover",
  "renumber late takeover",
  "renumber idle",
  "renumber cross",
  "renumber cross idle",
  "renumber return",
  "renumber return grew",
  "renumber before",
  "renumber before idle",
  "renumber before takeover",
  "renumber early",
  "renumber second idle",
  "renumber second current",
  "renumber second old",
  "renumber second return",
  "renumber second new",
  "renumber second new takeover",
  "renumber second old takeover",
  "renumber second new idle",
  "renumber second resumed",
  "renumber second resumed return",
  "renumber second resumed clone",
  "renumber second resumed takeover",
  "unchanged",
  "unchanged idle",
]) {
  test(
    "newnumber 754: real answer after interrupted placeholder - " + edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const conversation = edge.includes("cross")
        ? OPENED.slice(0, -1) + "2"
        : OPENED;
      const old = edge.startsWith("renumber") ? "temp" : "a2";
      const returning = edge.includes("return");
      const second = edge.includes("second");
      const growing = second
        ? edge.includes("resumed")
        : !edge.endsWith("idle") && !edge.endsWith("return");
      const id = returning ? old : "a2";
      const result = !growing
        ? "part"
        : edge.endsWith("twice")
          ? "part done now"
          : "part done";
      const control = (on) => page.evaluate((on) => window.toggle754(on), on);
      const paint = (id, words, clone = false) =>
        page.evaluate(
          ({ id, words, clone }) => {
            const a = document.querySelector("main").lastChild;
            const n = clone ? a.cloneNode(true) : a;
            n.dataset.chatgptSearchMessageIds = id;
            n.firstChild.textContent = words;
            if (clone) a.replaceWith(n);
          },
          { id, words, clone },
        );
      try {
        await page.evaluate(
          ({ conversation, old, text }) => {
            if (!location.pathname.endsWith(conversation))
              history.pushState({}, "", "/c/" + conversation);
            const main = document.querySelector("main");
            main.innerHTML =
              '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div><div data-chatgpt-search-unit-key="b:5:assistant"><p data-d-component="text"></p></div>';
            main.firstChild.firstChild.textContent = text;
            main.lastChild.dataset.chatgptSearchMessageIds = old;
            window.toggle754(true);
          },
          { conversation, old, text: tagged754 },
        );
        await tick(50);
        await page.evaluate(() => window.dispatchEvent(new Event("offline")));
        await tick(50);
        await control(false);
        await tick(100);
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        if (edge.includes("before")) await paint("a2", "part");
        await tick(50);
        await paint("a2", "part", edge.endsWith("clone"));
        await control(true);
        await tick(50);
        const read = await command(page, { op: "reread", conversation });
        assert.deepEqual(read.progress, { id: "a2", chars: 4 });
        if (edge === "renumber takeover" || edge === "renumber before takeover")
          await inject();
        if (second) {
          await page.evaluate(() => window.dispatchEvent(new Event("offline")));
          if (growing) await control(false);
          await tick(20);
          await page.evaluate(() => window.dispatchEvent(new Event("online")));
          if (growing) await control(true);
          if (edge.includes("new")) await paint("a3", "part");
          if (edge.includes("old")) await paint("temp", "part");
          await tick(20);
          if (edge.endsWith("takeover")) await inject();
        }
        if (returning || second) await paint(id, "part");
        if (edge.endsWith("early")) await paint(id, result);
        await tick(350);
        if (edge === "renumber late takeover") await inject();
        if (growing || (second && !edge.endsWith("idle")))
          await paint(id, "part done");
        await tick(50);
        if (edge.endsWith("twice")) {
          await paint(id, result);
          await tick(50);
        }
        await control(false);
        await tick(edge.endsWith("late") ? 10000 : 1300);
        const natural = received754(await turns(page));
        const verified = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate(
          ({ conversation, id }) => {
            window.listener(
              {
                op: "rereadSame",
                verifyOnly: true,
                conversation,
                promptId: "q2",
                progress: { id, chars: 4 },
              },
              {},
              (x) => (window.copy754 = x),
            );
            window.listener(
              { op: "reread", conversation },
              {},
              (x) => (window.read754 = x),
            );
          },
          { conversation, id },
        );
        await tick(600);
        const [ordinary, copy] = await page.evaluate(() => [
          window.read754,
          window.copy754,
        ]);
        await expect754(
          page,
          [natural, verified.ok, ordinary?.told, copy?.verified?.reply],
          [
            [["q2", id, growing ? undefined : true]],
            growing,
            growing,
            growing ? result : undefined,
          ],
          ["q2", id],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "continued",
  "continued twice",
  "continued clone",
  "continued old takeover",
  "continued takeover",
  "continued read",
  "continued no outage",
  "continued idle",
  "continued unnamed",
  "unchanged",
  "unchanged takeover",
  "unchanged no outage",
]) {
  test(
    "previouswait 754: a different page kept writing - " + edge,
    async () => {
      const page = await redraw754(edge.endsWith("unnamed"));
      const tick = (ms) => page.clock.runFor(ms);
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const conversation = OPENED.slice(0, -1) + "2";
      const grew = edge.startsWith("continued");
      const wait = !edge.endsWith("idle") && !edge.endsWith("unnamed");
      try {
        if (wait) {
          await page.evaluate(() => {
            document.querySelector("main").innerHTML =
              '<div data-chatgpt-search-unit-key="a:4:user" data-chatgpt-search-message-ids="qOld"><div data-user-message-bubble>old pending</div></div>' +
              '<div data-chatgpt-search-unit-key="a:5:assistant" data-chatgpt-search-message-ids="aOld"><p data-d-component="text">old pending answer</p></div>';
            window.toggle754(true);
          });
          await tick(450);
        }
        // tellStart sets pendingPrompt before posting the named start.
        assert.equal(
          (await turns(page)).some(
            (m) =>
              m.phase === "start" &&
              m.conversation === OPENED &&
              m.promptId === "qOld",
          ),
          wait,
        );
        if (edge.endsWith("old takeover")) {
          await page.evaluate(() => {
            const stop = window.PostPaneContentStop;
            window.PostPaneContentStop = () => {
              const state = stop();
              window.wait754 = state.pendingPrompt;
              return state;
            };
          });
          await inject();
          assert.equal(await page.evaluate(() => window.wait754), "qOld");
        }
        await page.evaluate(
          ({ text, conversation }) => {
            history.pushState({}, "", "/c/" + conversation);
            const main = document.querySelector("main");
            main.innerHTML =
              '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
              '<div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="a2"><p id="part754" data-d-component="text">part</p></div>';
            main.firstChild.firstChild.textContent = text;
            window.toggle754(true);
          },
          { text: tagged754, conversation },
        );
        await tick(50);
        const atLoss = await page.evaluate((offline) => {
          const p = window.PostPanePage;
          const reply = p.lastReply(document);
          if (offline) window.dispatchEvent(new Event("offline"));
          return [
            p.streaming(document),
            p.lastPromptId(document),
            reply.messageId,
            reply.markdown,
          ];
        }, !edge.endsWith("no outage"));
        assert.deepEqual(atLoss, [true, "q2", "a2", "part"]);
        await tick(100);
        if (!edge.endsWith("no outage"))
          await page.evaluate(() => window.dispatchEvent(new Event("online")));
        await tick(300);
        if (edge.endsWith(" takeover") && !edge.includes("old")) await inject();
        if (edge.endsWith("read")) {
          const status = await command(page, { op: "reread", conversation });
          assert.deepEqual(
            [status.promptId, status.streaming, status.told],
            ["q2", true, false],
          );
        }
        if (grew) {
          if (edge.endsWith("twice")) {
            await page.evaluate(() => {
              document.getElementById("part754").textContent = "part do";
            });
            await tick(450);
          }
          await page.evaluate((clone) => {
            const a = document.querySelector("main").lastChild;
            if (clone) a.replaceWith(a.cloneNode(true));
            document.getElementById("part754").textContent = "part done";
          }, edge.endsWith("clone"));
          await tick(75);
        }
        await page.evaluate(() => window.toggle754(false));
        await tick(1300);
        const events = await turns(page);
        const verified = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread", conversation }, {}, (x) => {
            window.read754 = x;
          });
        }, conversation);
        await tick(600);
        const [read, copy] = await page.evaluate(() => [
          window.read754,
          window.copy754,
        ]);
        const natural = events
          .filter((m) => m.phase === "complete")
          .map((m) => [
            m.conversation,
            m.promptId,
            m.messageId,
            m.reply,
            m.cut,
          ]);
        await expect754(
          page,
          [natural, verified.ok, read?.told, copy?.verified?.reply],
          [
            grew ? [[conversation, "q2", "a2", "part done", undefined]] : [],
            grew,
            grew,
            grew ? "part done" : undefined,
          ],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "q0 first",
  "q1 first",
  "q0 first takeover",
  "q1 first takeover",
  "q0 first late takeover",
  "same slot",
  "same slot takeover",
  "old unanswered",
  "history",
  "history early sample",
  "history takeover",
  "history settled takeover",
  "history early sample takeover",
  "history A leaves first",
  "history known old",
]) {
  test(
    "slotorder 754: earlier copies and destination history - " + edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const conversation = OPENED.slice(0, -1) + "2";
      const route = () =>
        page.evaluate(
          (id) => history.pushState({}, "", "/c/" + id),
          conversation,
        );
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const grow = () =>
        page.evaluate(() => {
          document.getElementById("part754").textContent += " done";
        });
      const same = edge.startsWith("same slot");
      const history = edge.startsWith("history");
      const old = edge.endsWith("known old");
      try {
        await page.evaluate((text) => {
          const main = document.querySelector("main");
          window.questionSlot754 = (n, id, words) =>
            '<div data-chatgpt-search-unit-key="x:' +
            n +
            ':user" data-chatgpt-search-message-ids="' +
            id +
            '"><div data-user-message-bubble>' +
            words +
            "</div></div>";
          window.start754 = (same = false) => {
            main.insertAdjacentHTML(
              "beforeend",
              window.questionSlot754(same ? 2 : 6, "q2", text) +
                '<div data-chatgpt-search-unit-key="x:7:assistant" data-chatgpt-search-message-ids="a2"><p id="part754" data-d-component="text">part</p></div>',
            );
            window.toggle754(true);
          };
        }, tagged754);
        if (history) {
          // A's last turn may still be drawn as the first B history arrives.
          if (old)
            await page.evaluate(() =>
              document
                .querySelector("main")
                .insertAdjacentHTML(
                  "beforeend",
                  window.questionSlot754(6, "q2", "old") +
                    '<div data-chatgpt-search-unit-key="x:7:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text">part</p></div>',
                ),
            );
          if (old) await tick(500);
          await route();
          if (edge.includes("early sample"))
            await command(page, { op: "state" });
          const removeOld = () =>
            page.evaluate(() => window.question754.parentElement.remove());
          if (edge.endsWith("leaves first")) await removeOld();
          await page.evaluate((old) => {
            const main = document.querySelector("main");
            if (old) main.replaceChildren();
            main.insertAdjacentHTML(
              "beforeend",
              window.questionSlot754(4, "qb", "history") +
                '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="ab"><p data-d-component="text">earlier</p></div>',
            );
          }, old);
          if (edge.endsWith("takeover") && !edge.includes("settled"))
            await inject();
          await tick(50);
          await removeOld();
          await tick(5000);
          if (edge.includes("settled")) await inject();
          await page.evaluate(() => window.start754());
          await tick(500);
          await grow();
          await tick(185);
        } else {
          const follows = await page.evaluate(
            ({ edge, same }) => {
              const first = window.questionSlot754(2, "q1", "previous");
              const other =
                same || edge === "old unanswered"
                  ? ""
                  : window.questionSlot754(2, "q0", "copy");
              document.querySelector("main").innerHTML =
                '<section id="former754">' +
                (edge.startsWith("q1") ? first + other : other + first) +
                "</section>";
              window.start754(same);
              return window.PostPanePage.followsPrompt(document, "q1");
            },
            { edge, same },
          );
          assert.equal(follows, !same);
          await tick(150);
          await grow();
          await tick(100);
          await route();
          if (edge.endsWith("takeover") && !edge.includes("late"))
            await inject();
          await tick(100);
          await page.evaluate(() =>
            document.getElementById("former754").remove(),
          );
          if (edge.includes("late")) await inject();
          await tick(335);
        }
        await page.evaluate(() => window.toggle754(false));
        await tick(1300);
        const natural = received754(await turns(page));
        const verified = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread", conversation }, {}, (x) => {
            window.read754 = x;
          });
        }, conversation);
        await tick(600);
        const [copy, read] = await page.evaluate(() => [
          window.copy754,
          window.read754,
        ]);
        const actual = [natural, verified.ok, read.told, copy.verified?.reply];
        await expect754(
          page,
          actual,
          same || (history && !old)
            ? [[["q2", "a2", undefined]], true, true, "part done"]
            : [[], false, false, undefined],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "late",
  "late takeover",
  "late control",
  "late sampled",
  "late history",
  "old same slot",
  "old known",
]) {
  test(
    "neworder 754: earlier copies and destination history - " + edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const conversation = OPENED.slice(0, -1) + "2";
      const route = () =>
        page.evaluate(
          (id) => history.pushState({}, "", "/c/" + id),
          conversation,
        );
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const grow = () =>
        page.evaluate(() => {
          document.getElementById("part754").textContent += " done";
        });

      try {
        await page.evaluate((text) => {
          const main = document.querySelector("main");
          window.questionSlot754 = (n, id, words) =>
            '<div data-chatgpt-search-unit-key="x:' +
            n +
            ':user" data-chatgpt-search-message-ids="' +
            id +
            '"><div data-user-message-bubble>' +
            words +
            "</div></div>";
          window.start754 = (same = false) => {
            main.insertAdjacentHTML(
              "beforeend",
              window.questionSlot754(same ? 2 : 6, "q2", text) +
                '<div data-chatgpt-search-unit-key="x:7:assistant" data-chatgpt-search-message-ids="a2"><p id="part754" data-d-component="text">part</p></div>',
            );
            window.toggle754(true);
          };
        }, tagged754);

        if (edge === "late control")
          await page.evaluate(() => window.toggle754(true));
        if (edge === "old known") {
          await page.evaluate(() => {
            window.start754();
          });
          await tick(420);
        }
        await route();
        if (edge === "late sampled") await command(page, { op: "state" });
        if (edge === "late takeover") await inject();
        await tick(50);
        if (edge === "late history") {
          await page.evaluate(() =>
            document
              .querySelector("main")
              .insertAdjacentHTML(
                "beforeend",
                window.questionSlot754(4, "qb", "history") +
                  '<div data-chatgpt-search-unit-key="x:5:assistant" data-chatgpt-search-message-ids="ab"><p data-d-component="text">earlier</p></div>',
              ),
          );
          await tick(50);
          await page.evaluate(() => window.question754.parentElement.remove());
          await tick(5000);
        }
        if (edge !== "old known")
          await page.evaluate((edge) => {
            if (edge === "old same slot")
              document
                .querySelector("main")
                .insertAdjacentHTML(
                  "beforeend",
                  window.questionSlot754(6, "qa", "copy"),
                );
            window.start754();
          }, edge);
        await tick(480);
        await grow();
        await tick(180);
        await page.evaluate(() => window.toggle754(false));
        await tick(1300);
        const natural = received754(await turns(page));
        const verified = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread", conversation }, {}, (x) => {
            window.read754 = x;
          });
        }, conversation);
        await tick(600);
        const [copy, read] = await page.evaluate(() => [
          window.copy754,
          window.read754,
        ]);
        const actual = [natural, verified.ok, read.told, copy.verified?.reply];
        await expect754(
          page,
          actual,
          edge === "late history"
            ? [[["q2", "a2", undefined]], true, true, "part done"]
            : [[], false, false, undefined],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "idle",
  "idle same",
  "idle later",
  "idle takeover",
  "idle between",
  "idle twice",
  "idle verify after",
  "idle old",
  "idle no change",
  "idle repaint",
  "idle brief",
  "idle another turn",
  "idle clone",
  "idle another turn takeover",
]) {
  test(
    "idlecut 754: an unrelated outage after a complete recovery - " + edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const conversation = edge.endsWith("same")
        ? OPENED
        : OPENED.slice(0, -1) + "2";
      const verify = () =>
        command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
      const network = (name) =>
        page.evaluate((name) => window.dispatchEvent(new Event(name)), name);
      const control = (on) => page.evaluate((on) => window.toggle754(on), on);
      try {
        await page.evaluate(
          ({ conversation, text }) => {
            if (!location.pathname.endsWith(conversation))
              history.pushState({}, "", "/c/" + conversation);
            const main = document.querySelector("main");
            main.innerHTML =
              '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div><div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="temp"><p data-d-component="text"></p></div>';
            main.firstChild.firstChild.textContent = text;
            window.toggle754(true);
          },
          { conversation, text: tagged754 },
        );
        await tick(50);
        await network("offline");
        await tick(50);
        await control(false);
        await tick(100);
        await network("online");
        await tick(50);
        await page.evaluate(() => {
          const a = document.querySelector("main").lastChild;
          a.dataset.chatgptSearchMessageIds = "a2";
          a.firstChild.textContent = "part";
          window.toggle754(true);
        });
        await tick(450);
        await page.evaluate(
          () =>
            (document.querySelector("main").lastChild.firstChild.textContent +=
              " done"),
        );
        await tick(50);
        await control(false);
        await tick(1300);
        const only = [["q2", "a2", undefined]];
        await expect754(page, [received754(await turns(page))], [only]);
        const before = received754(await turns(page));
        if (!edge.endsWith("after"))
          assert.equal((await verify()).ok, !(await anomaly754(page)));
        const another = edge.includes("another turn");
        if (another) {
          await page.evaluate((other) => {
            history.pushState({}, "", "/c/" + other);
            const m = document.querySelector("main");
            window.original754 = [...m.children];
            m.innerHTML = m.innerHTML
              .replace('"q2"', '"q3"')
              .replace('"a2"', '"a3"');
            window.toggle754(true);
          }, OPENED);
          await tick(470);
        }
        if (!edge.endsWith("no change")) {
          for (let i = 0; i < (edge.endsWith("twice") ? 2 : 1); i++) {
            await network("offline");
            if (edge.endsWith("between")) await inject();
            await tick(edge.endsWith("brief") ? 10 : 250);
            await network("online");
          }
        }
        if (another)
          await page.evaluate((back) => {
            history.pushState({}, "", "/c/" + back);
            window.toggle754(false);
            document
              .querySelector("main")
              .replaceChildren(...window.original754);
          }, conversation);
        if (edge.endsWith("takeover")) await inject();
        if (edge.endsWith("clone"))
          await page.evaluate(() => {
            const m = document.querySelector("main");
            m.innerHTML = m.innerHTML;
          });
        if (edge.endsWith("repaint"))
          await page.evaluate(() => {
            const a = document.querySelector("main").lastChild;
            a.firstChild.textContent = "part done";
          });
        const old = edge.endsWith("old");
        if (old)
          await page.evaluate(() => {
            const a = document.querySelector("main").lastChild;
            a.dataset.chatgptSearchMessageIds = "temp";
            a.firstChild.textContent = "part";
          });
        await tick(edge.endsWith("later") ? 10000 : 650);
        // The later outage tells nothing more.
        assert.deepEqual(received754(await turns(page)), before);
        const checked = await verify();
        await page.evaluate(
          ({ conversation, id }) => {
            window.listener(
              {
                op: "rereadSame",
                verifyOnly: true,
                conversation,
                promptId: "q2",
                progress: { id, chars: 4 },
              },
              {},
              (x) => (window.copy754 = x),
            );
            window.listener(
              { op: "reread", conversation },
              {},
              (x) => (window.read754 = x),
            );
          },
          { conversation, id: old ? "temp" : "a2" },
        );
        await tick(600);
        const [ordinary, copy] = await page.evaluate(() => [
          window.read754,
          window.copy754,
        ]);
        await expect754(
          page,
          [checked.ok, ordinary?.told, copy?.verified?.reply],
          [!old, !old, old ? undefined : "part done"],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "held id",
  "held id clone",
  "held id takeover",
  "held id late takeover",
  "held question",
  "held pair",
  "held previous",
  "held visible",
  "held id same",
  "restart id",
  "restart id clone",
  "restart id takeover",
  "restart question",
  "restart pair",
  "restart previous",
  "restart visible",
  "restart id unchanged",
]) {
  test(
    "lostid 754: second outage with a temporary prompt gap - " + edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const signal = (event) =>
        page.evaluate((name) => window.dispatchEvent(new Event(name)), event);
      const toggle = (on) => page.evaluate((on) => window.toggle754(on), on);
      const restart = edge.startsWith("restart");
      const grow = restart && !edge.endsWith("unchanged");
      const id = restart || edge.endsWith("same") ? "a2" : "a3";
      const paint = () =>
        page.evaluate(() => {
          document.querySelector("main").lastChild.firstChild.textContent =
            "part done";
        });
      try {
        await page.evaluate((text) => {
          const main = document.querySelector("main");
          window.previous754 = [...main.children];
          main.innerHTML =
            '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div>' +
            '<div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="temp"><p data-d-component="text"></p></div>';
          main.firstChild.firstChild.textContent = text;
          window.pair754 = [...main.children];
          window.toggle754(true);
        }, tagged754);
        await tick(50);
        await signal("offline");
        await tick(50);
        await toggle(false);
        await tick(100);
        await signal("online");
        await tick(50);
        await page.evaluate(() => {
          const a = window.pair754[1];
          a.dataset.chatgptSearchMessageIds = "a2";
          a.firstChild.textContent = "part";
          window.toggle754(true);
        });
        await tick(50);
        const gap = await page.evaluate((edge) => {
          const main = document.querySelector("main");
          const [q] = window.pair754;
          if (edge.endsWith("question")) q.remove();
          else if (edge.endsWith("pair")) main.replaceChildren();
          else if (edge.endsWith("previous"))
            main.replaceChildren(...window.previous754);
          else if (!edge.endsWith("visible"))
            delete q.dataset.chatgptSearchMessageIds;
          const p = window.PostPanePage;
          return [p.streaming(document), p.lastPromptId(document)];
        }, edge);
        assert.deepEqual(gap, [
          true,
          edge.endsWith("previous")
            ? "q1"
            : edge.endsWith("visible")
              ? "q2"
              : null,
        ]);
        // The second loss is before the ordinary 400ms sample. A new
        // answer id may appear, but only a genuine stop ends this cycle.
        await tick(5);
        await signal("offline");
        if (restart) await toggle(false);
        await tick(5);
        await page.evaluate(
          ({ edge, id }) => {
            const [q, a] = window.pair754;
            q.dataset.chatgptSearchMessageIds = "q2";
            const answer = edge.endsWith("clone") ? a.cloneNode(true) : a;
            answer.dataset.chatgptSearchMessageIds = id;
            if (!q.isConnected || answer !== a)
              document.querySelector("main").replaceChildren(q, answer);
          },
          { edge, id },
        );
        await tick(5);
        if (!restart) await paint();
        await tick(25);
        await signal("online");
        if (restart) await toggle(true);
        if (edge.endsWith("id takeover")) await inject();
        await tick(310);
        if (edge.endsWith("late takeover")) await inject();
        if (grow) await paint();
        await tick(50);
        await toggle(false);
        await tick(1300);
        const natural = received754(await turns(page));
        const verified = await verify754(page);
        await page.evaluate(
          ({ conversation, id }) => {
            window.listener(
              {
                op: "rereadSame",
                verifyOnly: true,
                conversation,
                promptId: "q2",
                progress: { id, chars: 4 },
              },
              {},
              (x) => {
                window.copy754 = x;
              },
            );
            window.listener({ op: "reread", conversation }, {}, (x) => {
              window.read754 = x;
            });
          },
          { conversation: OPENED, id },
        );
        await tick(600);
        const [read, copy] = await page.evaluate(() => [
          window.read754,
          window.copy754,
        ]);
        await expect754(
          page,
          [natural, verified.ok, read?.told, copy?.verified?.reply],
          [
            [["q2", id, grow ? undefined : true]],
            grow,
            grow,
            grow ? "part done" : undefined,
          ],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "return",
  "return overlap takeover",
  "return waiting takeover",
  "return next takeover",
  "return later growth",
  "return measured",
  "return stay in A",
  "return answered middle",
  "paint first",
  "paint first sampled",
  "paint first overlap takeover",
  "paint first waiting takeover",
  "paint first measured",
  "paint first sampled takeover",
  "route first",
  "replacement",
]) {
  test(
    "routeagain 754: a prior overlap and the next generation - " + edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const other = OPENED.slice(0, -1) + "2";
      const route = (id) =>
        page.evaluate((id) => history.pushState({}, "", "/c/" + id), id);
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const grow = () =>
        page.evaluate(() => {
          document.getElementById("a2").textContent += " done";
        });
      const back = edge.startsWith("return");
      const stay = edge.endsWith("stay in A");
      const conversation = stay ? OPENED : other;
      try {
        await page.evaluate((text) => {
          const main = document.querySelector("main");
          const prompt = (n, id, words) =>
            '<div data-chatgpt-search-unit-key="x:' +
            n +
            ':user" data-chatgpt-search-message-ids="' +
            id +
            '"><div data-user-message-bubble>' +
            words +
            "</div></div>";
          const answer = (n, id, words) =>
            '<div data-chatgpt-search-unit-key="x:' +
            n +
            ':assistant" data-chatgpt-search-message-ids="' +
            id +
            '"><p id="' +
            id +
            '" data-d-component="text">' +
            words +
            "</p></div>";
          window.first754 = window.question754.parentElement;
          window.middle754 = prompt(4, "qm", "middle");
          window.back754 = (answered) => {
            main.replaceChildren(window.first754);
            main.insertAdjacentHTML(
              "beforeend",
              window.middle754 +
                (answered ? answer(5, "am", "middle answer") : ""),
            );
          };
          window.history754 = () =>
            main.insertAdjacentHTML(
              "beforeend",
              prompt(4, "qb", "history") + answer(5, "ab", "earlier"),
            );
          window.start754 = () => {
            main.insertAdjacentHTML(
              "beforeend",
              prompt(6, "q2", text) + answer(7, "a2", "part"),
            );
            window.toggle754(true);
          };
        }, tagged754);
        if (back) {
          // qm first appears after A's URL has changed, then reappears in A.
          await route(other);
          await page.evaluate(() =>
            document
              .querySelector("main")
              .insertAdjacentHTML("beforeend", window.middle754),
          );
          if (edge.includes("overlap takeover")) await inject();
          await tick(50);
          await page.evaluate(() => {
            document.querySelector("main").replaceChildren();
            window.history754();
          });
          await tick(1500);
          await route(OPENED);
          await page.evaluate(
            (answered) => window.back754(answered),
            edge.endsWith("answered middle"),
          );
        } else {
          // B can paint its own history before or after the location changes.
          if (edge === "route first") await route(other);
          await page.evaluate((replace) => {
            if (replace) document.querySelector("main").replaceChildren();
            window.history754();
          }, edge === "replacement");
          if (edge.includes("overlap takeover")) await inject();
          if (edge.includes("sampled")) {
            await tick(450);
            // A second paint schedules another idle sample before the URL changes.
            await page.evaluate(() => {
              document.getElementById("ab").textContent += " history";
            });
            await tick(450);
          } else await tick(50);
          if (edge.endsWith("sampled takeover")) await inject();
          if (edge !== "route first") await route(other);
          await tick(50);
          await page.evaluate(() => window.first754.remove());
        }
        if (edge.endsWith("measured")) await command(page, { op: "state" });
        await tick(5000);
        if (edge.includes("waiting takeover")) await inject();
        if (back) await page.evaluate(() => window.first754.remove());
        await page.evaluate(() => window.start754());
        const late = edge.endsWith("later growth");
        await tick(back ? 150 : 500);
        if (!late) await grow();
        await tick(100);
        if (back && !stay) await route(other);
        if (edge.endsWith("next takeover")) await inject();
        await tick(250);
        if (late) await grow();
        await tick(185);
        await page.evaluate(() => window.toggle754(false));
        await tick(1300);
        const natural = received754(await turns(page));
        const verified = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread", conversation }, {}, (x) => {
            window.read754 = x;
          });
        }, conversation);
        await tick(600);
        const [copy, read] = await page.evaluate(() => [
          window.copy754,
          window.read754,
        ]);
        const actual = [natural, verified.ok, read.told, copy.verified?.reply];
        await expect754(
          page,
          actual,
          !back || stay
            ? [[["q2", "a2", undefined]], true, true, "part done"]
            : [[], false, false, undefined],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "same",
  "cross",
  "same no swap",
  "same active",
  "same idle first",
  "same remote first",
  "same takeover",
  "same return",
]) {
  test(
    "linkstate 754: outage during a second generation - " + edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const conversation = !edge.includes("cross")
        ? OPENED
        : OPENED.slice(0, -1) + "2";
      const verify = () =>
        command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
      const network = (name) =>
        page.evaluate((name) => {
          Object.defineProperty(navigator, "onLine", {
            value: name === "online",
            configurable: true,
          });
          window.dispatchEvent(new Event(name));
        }, name);
      const control = (on) => page.evaluate((on) => window.toggle754(on), on);
      try {
        await page.evaluate(
          ({ conversation, text }) => {
            if (!location.pathname.endsWith(conversation))
              history.pushState({}, "", "/c/" + conversation);
            const main = document.querySelector("main");
            main.innerHTML =
              '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div><div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="temp"><p data-d-component="text"></p></div>';
            main.firstChild.firstChild.textContent = text;
            window.toggle754(true);
          },
          { conversation, text: tagged754 },
        );
        await tick(50);
        await network("offline");
        await tick(50);
        await control(false);
        await tick(100);
        await network("online");
        await tick(50);
        await page.evaluate(() => {
          const a = document.querySelector("main").lastChild;
          a.dataset.chatgptSearchMessageIds = "a2";
          a.firstChild.textContent = "part";
          window.toggle754(true);
        });
        await tick(450);
        await page.evaluate(
          () =>
            (document.querySelector("main").lastChild.firstChild.textContent +=
              " done"),
        );
        await tick(50);
        await control(false);
        await tick(1300);
        const only = [["q2", "a2", undefined]];
        await expect754(page, [received754(await turns(page))], [only]);
        if (!edge.endsWith("after"))
          assert.equal((await verify()).ok, !(await anomaly754(page)));

        const paint = (id, text) =>
          page.evaluate(
            ({ id, text }) => {
              const a = document.querySelector("main").lastChild;
              a.dataset.chatgptSearchMessageIds = id;
              a.firstChild.textContent = text;
            },
            { id, text },
          );
        if (edge.includes("idle first")) {
          await network("offline");
          await tick(50);
          await network("online");
        }
        if (edge.includes("remote first")) {
          await page.evaluate(
            (id) => {
              history.pushState({}, "", "/c/" + id);
              const main = document.querySelector("main");
              window.prior754 = main.innerHTML;
              main.innerHTML = main.innerHTML
                .replace('"q2"', '"q3"')
                .replace('"a2"', '"aNew"');
            },
            OPENED.slice(0, -1) + "3",
          );
          await tick(500);
          await network("offline");
          await tick(80);
          await network("online");
          await page.evaluate((id) => {
            history.pushState({}, "", "/c/" + id);
            document.querySelector("main").innerHTML = window.prior754;
          }, conversation);
          await tick(500);
        }
        const first = edge.includes("sameid") ? "a2" : "a3";
        const id =
          edge.includes("return") || edge.includes("no swap")
            ? first
            : edge.includes("previous")
              ? "a2"
              : "a4";
        await paint(first, "part");
        await control(true);
        await tick(edge.includes("active") ? 450 : 50);
        await network("offline");
        await tick(20);
        if (edge.includes("earlier")) await network("online");
        if (!edge.includes("no swap")) await paint("a4", "part");
        await tick(15);
        if (edge.includes("takeover")) await inject();
        if (edge.includes("return")) await paint(id, "part");
        await paint(id, "part done later");
        await tick(20);
        if (!edge.includes("earlier")) await network("online");
        await tick(450);
        await control(false);
        await tick(1300);
        const extra = received754(await turns(page)).slice(1);
        const checked = await verify();
        await page.evaluate(
          ({ conversation, id }) => {
            window.listener(
              {
                op: "rereadSame",
                verifyOnly: true,
                conversation,
                promptId: "q2",
                progress: { id, chars: 4 },
              },
              {},
              (x) => (window.copy754 = x),
            );
            window.listener(
              { op: "reread", conversation },
              {},
              (x) => (window.read754 = x),
            );
          },
          { conversation, id },
        );
        await tick(600);
        const [ordinary, copy] = await page.evaluate(() => [
          window.read754,
          window.copy754,
        ]);
        assert.deepEqual(
          [
            extra.some((x) => !x[2]),
            checked.ok,
            ordinary?.told,
            copy?.verified?.reply,
          ],
          [false, false, false, undefined],
        );
      } finally {
        await page.close();
      }
    },
  );
}

for (const edge of [
  "generated",
  "generated takeover",
  "generated delayed",
  "generated early menu",
  "generated known",
  "history",
  "history sampled",
  "history sampled takeover",
]) {
  test(
    "anchor 754: a prior overlap and the next generation - " + edge,
    async () => {
      const page = await redraw754(false);
      const tick = (ms) => page.clock.runFor(ms);
      const other = OPENED.slice(0, -1) + "2";
      const route = (id) =>
        page.evaluate((id) => history.pushState({}, "", "/c/" + id), id);
      const inject = () => page.addScriptTag({ path: scripts[1] });
      const grow = () =>
        page.evaluate(() => {
          document.getElementById("a2").textContent += " done";
        });
      const back = edge.startsWith("generated");
      const stay = edge.endsWith("stay in A");
      const conversation = stay ? OPENED : other;
      try {
        await page.evaluate((text) => {
          const main = document.querySelector("main");
          const prompt = (n, id, words) =>
            '<div data-chatgpt-search-unit-key="x:' +
            n +
            ':user" data-chatgpt-search-message-ids="' +
            id +
            '"><div data-user-message-bubble>' +
            words +
            "</div></div>";
          const answer = (n, id, words) =>
            '<div data-chatgpt-search-unit-key="x:' +
            n +
            ':assistant" data-chatgpt-search-message-ids="' +
            id +
            '"><p id="' +
            id +
            '" data-d-component="text">' +
            words +
            "</p></div>";
          window.first754 = window.question754.parentElement;
          window.middle754 = prompt(4, "qm", "middle");
          window.back754 = (answered) => {
            main.replaceChildren(window.first754);
            main.insertAdjacentHTML(
              "beforeend",
              window.middle754 +
                (answered ? answer(5, "am", "middle answer") : ""),
            );
          };
          window.history754 = () =>
            main.insertAdjacentHTML(
              "beforeend",
              prompt(4, "qb", "history") + answer(5, "ab", "earlier"),
            );
          window.start754 = () => {
            main.insertAdjacentHTML(
              "beforeend",
              prompt(6, "q2", text) + answer(7, "a2", "part"),
            );
            window.toggle754(true);
          };
        }, tagged754);

        if (back) {
          await page.evaluate((known) => {
            window.back754(true);
            if (known) window.first754.remove();
            window.toggle754(true);
          }, edge.endsWith("known"));
          await tick(480);
          await page.evaluate(
            () => (document.getElementById("am").textContent += " done"),
          );
          await tick(200);
          await page.evaluate(() => window.toggle754(false));
          await tick(1300);
          const prior = await turns(page);
          assert.deepEqual(received754(prior), [["qm", "am", undefined]]);
          assert.ok(
            prior.some(
              (m) =>
                m.phase === "start" &&
                m.promptId === "qm" &&
                m.conversation === OPENED,
            ),
          );
          await page.evaluate(() => window.first754.remove());
          await tick(500);
          if (edge.endsWith("early menu"))
            await page.evaluate(() => window.toggle754(true));
          await route(other);
          if (edge.endsWith("takeover")) await inject();
          await tick(edge.endsWith("delayed") ? 5000 : 50);
        } else {
          await page.evaluate(() => window.history754());
          await tick(edge.includes("sampled") ? 500 : 50);
          await route(other);
          if (edge.endsWith("takeover")) await inject();
          await tick(50);
          await page.evaluate(() => window.first754.remove());
          await tick(5000);
        }
        await page.evaluate(() => window.start754());
        await tick(500);
        await grow();
        await tick(185);
        await page.evaluate(() => window.toggle754(false));
        await tick(1300);
        const natural = received754(
          (await turns(page)).filter((m) => m.promptId !== "qm"),
        );
        const verified = await command(page, {
          op: "submit",
          verify: tagged754,
          conversation,
          until: 0,
        });
        await page.evaluate((conversation) => {
          window.listener(
            {
              op: "rereadSame",
              verifyOnly: true,
              conversation,
              promptId: "q2",
              progress: { id: "a2", chars: 4 },
            },
            {},
            (x) => {
              window.copy754 = x;
            },
          );
          window.listener({ op: "reread", conversation }, {}, (x) => {
            window.read754 = x;
          });
        }, conversation);
        await tick(600);
        const [copy, read] = await page.evaluate(() => [
          window.copy754,
          window.read754,
        ]);
        const actual = [natural, verified.ok, read.told, copy.verified?.reply];
        await expect754(
          page,
          actual,
          !back || stay
            ? [[["q2", "a2", undefined]], true, true, "part done"]
            : [[], false, false, undefined],
        );
      } finally {
        await page.close();
      }
    },
  );
}
