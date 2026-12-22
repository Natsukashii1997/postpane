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
