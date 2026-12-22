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
