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
import {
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
} from "./receipt-fixture.mjs";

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
