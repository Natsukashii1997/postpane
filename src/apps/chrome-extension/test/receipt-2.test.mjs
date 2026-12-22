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
