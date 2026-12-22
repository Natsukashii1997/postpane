// #754 document rule: round-5 review counterexamples (PP754-P1-37/38/39)
// in real Chromium. A document that lost its connection or moved between
// conversations vouches for nothing in place; a fresh document reads it.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OPENED,
  at,
  command,
  freshRead,
  scripts,
  turns,
} from "./content-fixture.mjs";

const tagged = "【驿窗送审 h754~once】\nreview";
const B = OPENED.slice(0, -1) + "2";
const received = (ms) =>
  ms
    .filter((m) => m.phase === "complete")
    .map((m) => [m.conversation, m.promptId, m.messageId, m.cut ?? null]);

// `path`: where the page is; "/" is a new chat's, shown empty.
async function open(path = "/c/" + OPENED) {
  const page = await at(path, () => {
    const q = document.querySelector(
      '[data-chatgpt-search-unit-key$=":2:user"]',
    );
    const a = document.querySelector(
      '[data-chatgpt-search-unit-key$=":3:assistant"]',
    );
    q.dataset.chatgptSearchMessageIds = "q1";
    a.dataset.chatgptSearchMessageIds = "a1";
    a.innerHTML = '<p data-d-component="text">old</p>';
    if (location.pathname === "/")
      document.querySelector("main").innerHTML = "";
    window.control = (on) => {
      const slot = document.getElementById("slot");
      slot.type = on ? "button" : "submit";
      slot.setAttribute("aria-label", on ? "停止" : "发送");
    };
  });
  const now = Date.now();
  await page.clock.install({ time: new Date(now) });
  await page.clock.pauseAt(new Date(now + 2000));
  const tick = (ms) => page.clock.runFor(ms);
  const network = (name) =>
    page.evaluate((name) => {
      Object.defineProperty(navigator, "onLine", {
        value: name === "online",
        configurable: true,
      });
      window.dispatchEvent(new Event(name));
    }, name);
  const control = (on) => page.evaluate((on) => window.control(on), on);
  const route = (id) =>
    page.evaluate((id) => history.pushState({}, "", "/c/" + id), id);
  // The four observation paths, each from the same state.
  const paths = async (conversation, promptId, id, chars = 4) => {
    const strict = await command(page, {
      op: "submit",
      verify: tagged,
      conversation,
      until: 0,
    });
    await page.evaluate(
      ({ conversation, promptId, id, chars }) => {
        window.listener(
          {
            op: "rereadSame",
            verifyOnly: true,
            conversation,
            promptId,
            progress: { id, chars },
          },
          {},
          (x) => (window.copy = x),
        );
        window.listener({ op: "reread", conversation }, {}, (x) => {
          window.read = x;
        });
      },
      { conversation, promptId, id, chars },
    );
    await tick(700);
    const [read, copy] = await page.evaluate(() => [window.read, window.copy]);
    return {
      strict: strict.ok,
      reread: read?.told,
      copy: copy?.verified?.reply,
    };
  };
  // The machine asleep for `ms`: the clock jumps, no timer runs meanwhile.
  const asleep = async (ms) => {
    const now = await page.evaluate(() => Date.now());
    await page.clock.setSystemTime(new Date(now + ms));
  };
  return { page, tick, network, control, route, paths, asleep };
}

const paint = (t, text) =>
  t.page.evaluate((text) => {
    document.querySelector("main").lastChild.firstChild.textContent = text;
  }, text);

// A: q2 answered "part done". `interrupted`: the reviewer's prelude, q2/temp
// cut off, renumbered a2 and grown, which no longer vouches in place.
async function completedA(t, interrupted = false) {
  if (!interrupted) {
    await t.page.evaluate((text) => {
      const main = document.querySelector("main");
      main.innerHTML =
        '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div><div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text">part</p></div>';
      main.firstChild.firstChild.textContent = text;
      window.control(true);
    }, tagged);
    await t.tick(450);
    await paint(t, "part done");
    await t.tick(50);
    await t.control(false);
    await t.tick(1300);
    assert.deepEqual(received(await turns(t.page)), [
      [OPENED, "q2", "a2", null],
    ]);
    assert.deepEqual(await t.paths(OPENED, "q2", "a2"), {
      strict: true,
      reread: true,
      copy: "part done",
    });
    return;
  }
  await t.page.evaluate((text) => {
    const main = document.querySelector("main");
    main.innerHTML =
      '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div><div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="temp"><p data-d-component="text"></p></div>';
    main.firstChild.firstChild.textContent = text;
    window.control(true);
  }, tagged);
  await t.tick(50);
  await t.network("offline");
  await t.tick(50);
  await t.control(false);
  await t.tick(100);
  await t.network("online");
  await t.tick(50);
  await t.page.evaluate(() => {
    const a = document.querySelector("main").lastChild;
    a.dataset.chatgptSearchMessageIds = "a2";
    a.firstChild.textContent = "part";
    window.control(true);
  });
  await t.tick(450);
  await t.page.evaluate(
    () =>
      (document.querySelector("main").lastChild.firstChild.textContent +=
        " done"),
  );
  await t.tick(50);
  await t.control(false);
  await t.tick(1300);
  // Cut off once: told as cut, read again from a fresh document.
  assert.deepEqual(received(await turns(t.page)), [[OPENED, "q2", "a2", true]]);
  assert.deepEqual(await t.paths(OPENED, "q2", "a2"), refused);
  assert.deepEqual(await fresh(t), [true, true, "part done"]);
}
const fresh = (t, promptId = "q2", id = "a2") =>
  freshRead(t.page, { verify: tagged, promptId, id });
const refused = { strict: false, reread: false, copy: undefined };
const told = (ms) => received(ms).filter((x) => x[3] !== true);

for (const prelude of ["clean", "interrupted"]) {
  for (const edge of ["shorter", "shorter takeover", "unchanged"]) {
    test(`P1-38 754: idle outage then a redraw - ${prelude} ${edge}`, async () => {
      const t = await open();
      try {
        await completedA(t, prelude === "interrupted");
        const before = told(await turns(t.page));
        await t.network("offline");
        await t.tick(50);
        if (edge !== "unchanged") await paint(t, "part d");
        await t.network("online");
        if (edge.endsWith("takeover"))
          await t.page.addScriptTag({ path: scripts[1] });
        await t.tick(1300);
        // Nothing more is told from this document, by any path.
        assert.deepEqual(told(await turns(t.page)), before);
        assert.deepEqual(await t.paths(OPENED, "q2", "a2"), refused);
        // Unchanged words are still recovered, from a fresh document.
        if (edge === "unchanged")
          assert.deepEqual(await fresh(t), [true, true, "part done"]);
      } finally {
        await t.page.close();
      }
    });
  }
}

test("P1-38 754: offline growth after completion", async () => {
  const t = await open();
  try {
    await completedA(t, true);
    const before = told(await turns(t.page));
    await t.network("offline");
    await t.tick(40);
    await t.control(true);
    await t.tick(40);
    await paint(t, "part done later");
    await t.tick(40);
    await t.network("online");
    await t.tick(400);
    await t.control(false);
    await t.tick(1300);
    // Writing that began offline vouches for nothing: no more is told.
    assert.deepEqual(told(await turns(t.page)), before);
    assert.deepEqual(await t.paths(OPENED, "q2", "a2"), refused);
  } finally {
    await t.page.close();
  }
});

for (const edge of ["dom first", "route first", "no second outage"]) {
  test("P1-37 754: B paints, outage, return to A - " + edge, async () => {
    const t = await open();
    try {
      await completedA(t);
      const tellsBefore = told(await turns(t.page));
      const before = await t.page.evaluate(
        () => document.querySelector("main").innerHTML,
      );
      if (edge === "route first") await t.route(B);
      await t.page.evaluate(() => {
        document.querySelector("main").innerHTML =
          '<div data-chatgpt-search-unit-key="c:4:user" data-chatgpt-search-message-ids="q3"><div data-user-message-bubble>other</div></div><div data-chatgpt-search-unit-key="c:5:assistant" data-chatgpt-search-message-ids="a3"><p data-d-component="text">b</p></div>';
        window.control(true);
      });
      await t.tick(50);
      if (edge !== "no second outage") await t.network("offline");
      await t.tick(40);
      if (edge !== "route first") await t.route(B);
      await t.network("online");
      await t.tick(300);
      await t.control(false);
      await t.tick(1300);
      await t.page.evaluate((html) => {
        document.querySelector("main").innerHTML = html;
      }, before);
      await t.route(OPENED);
      await t.tick(10000);
      // Told once already; this document now vouches for nothing, and a
      // fresh document of A still yields the same complete answer.
      assert.deepEqual(told(await turns(t.page)), tellsBefore);
      assert.deepEqual(await t.paths(OPENED, "q2", "a2"), refused);
      assert.deepEqual(await fresh(t), [true, true, "part done"]);
    } finally {
      await t.page.close();
    }
  });
}
for (const gap of [590, 599, 600, 601, 610]) {
  test(
    "P1-39 754: route to B inside the stability window - " + gap,
    async () => {
      const t = await open();
      try {
        await t.page.evaluate(() => {
          const main = document.querySelector("main");
          main.insertAdjacentHTML(
            "beforeend",
            '<div data-chatgpt-search-unit-key="m:4:user" data-chatgpt-search-message-ids="qm"><div data-user-message-bubble>middle</div></div><div data-chatgpt-search-unit-key="m:5:assistant" data-chatgpt-search-message-ids="am"><p id="am" data-d-component="text"></p></div>',
          );
        });
        await t.tick(500);
        await t.page.evaluate(() => {
          document
            .querySelector('[data-chatgpt-search-message-ids="q1"]')
            .remove();
          document
            .querySelector('[data-chatgpt-search-message-ids="a1"]')
            .remove();
          window.control(true);
          document.getElementById("am").textContent = "middle";
        });
        await t.tick(400);
        await t.page.evaluate(() => {
          window.listener({ op: "reread" }, {}, () => {});
        });
        await t.page.evaluate(
          () => (document.getElementById("am").textContent = "middle answer"),
        );
        await t.tick(400);
        await t.page.evaluate(() => {
          window.listener({ op: "reread" }, {}, () => {});
        });
        await t.control(false);
        await t.tick(gap);
        await t.route(B);
        await t.tick(50);
        await t.page.evaluate((text) => {
          const main = document.querySelector("main");
          main.insertAdjacentHTML(
            "beforeend",
            '<div data-chatgpt-search-unit-key="n:6:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div><div data-chatgpt-search-unit-key="n:7:assistant" data-chatgpt-search-message-ids="a2"><p id="a2" data-d-component="text">part</p></div>',
          );
          main.querySelector(
            '[data-chatgpt-search-message-ids="q2"]',
          ).firstChild.textContent = text;
          window.control(true);
        }, tagged);
        await t.tick(500);
        await t.page.evaluate(
          () => (document.getElementById("a2").textContent += " done"),
        );
        await t.tick(200);
        await t.control(false);
        await t.tick(1300);
        // Nothing is told for B in place. A's own answer is told in place
        // only once its window closed before the route moved; otherwise it
        // is read from a fresh document of A.
        const all = told(await turns(t.page)).filter((x) => x[1] !== null);
        assert.deepEqual(all, gap >= 600 ? [[OPENED, "qm", "am", null]] : []);
        assert.deepEqual(await t.paths(B, "q2", "a2"), refused);
      } finally {
        await t.page.close();
      }
    },
  );
}

// Round 6 review, found while the reply was still being written: a stop
// control drawn offline and only relabelled online, and a move from A to B
// and back between two samples. Neither may vouch for anything in place.
test("P1-38 754: a stop control drawn offline and relabelled online", async () => {
  const t = await open();
  try {
    await completedA(t);
    const before = told(await turns(t.page));
    await t.network("offline");
    await t.tick(40);
    await t.control(true);
    await t.tick(40);
    await t.network("online");
    await t.page.evaluate(() =>
      document.getElementById("slot").setAttribute("aria-label", "停止"),
    );
    await paint(t, "part d");
    await t.tick(400);
    await t.control(false);
    await t.tick(1300);
    assert.deepEqual(told(await turns(t.page)), before);
    assert.deepEqual(await t.paths(OPENED, "q2", "a2"), refused);
  } finally {
    await t.page.close();
  }
});

test("P1-39 754: A to B and back to A between two samples", async () => {
  const t = await open();
  try {
    await completedA(t);
    const before = told(await turns(t.page));
    await t.page.evaluate((b) => {
      history.pushState({}, "", "/c/" + b);
      document.querySelector("main").innerHTML =
        '<div data-chatgpt-search-unit-key="c:4:user" data-chatgpt-search-message-ids="q3"><div data-user-message-bubble>other</div></div><div data-chatgpt-search-unit-key="c:5:assistant" data-chatgpt-search-message-ids="a3"><p data-d-component="text">b answer</p></div>';
      window.control(true);
    }, B);
    await t.route(OPENED);
    await t.tick(400);
    await t.control(false);
    await t.tick(1300);
    // Nothing of B's is told for A in place.
    assert.deepEqual(told(await turns(t.page)), before);
    assert.deepEqual(await t.paths(OPENED, "q3", "a3"), refused);
  } finally {
    await t.page.close();
  }
});

// Round 6 review (head 01d88b93), PP754-P1-40..43, each with the ordinary
// case beside it, which is still told in place.
const writeQ3 = (t, text = "b answer") =>
  t.page.evaluate((text) => {
    document.querySelector("main").innerHTML =
      '<div data-chatgpt-search-unit-key="c:4:user" data-chatgpt-search-message-ids="q3"><div data-user-message-bubble>other</div></div><div data-chatgpt-search-unit-key="c:5:assistant" data-chatgpt-search-message-ids="a3"><p data-d-component="text"></p></div>';
    document.querySelector("main").lastChild.firstChild.textContent = text;
    window.control(true);
  }, text);

for (const via of ["to B and back", "staying at A"]) {
  test(`P1-40 754: a new chat's first address, then ${via}, before any sample`, async () => {
    const t = await open("/");
    try {
      await t.page.evaluate(
        ({ a, b, away }) => {
          history.replaceState({}, "", "/c/" + a);
          if (away) history.pushState({}, "", "/c/" + b);
        },
        { a: OPENED, b: B, away: via === "to B and back" },
      );
      await writeQ3(t);
      if (via === "to B and back") await t.route(OPENED);
      await t.tick(400);
      await t.control(false);
      await t.tick(1300);
      const all = received(await turns(t.page));
      if (via === "staying at A") {
        // The first address a new chat takes is no move.
        assert.deepEqual(all, [[OPENED, "q3", "a3", null]]);
        return;
      }
      // B's answer is never told for A in place, by any path.
      assert.deepEqual(told(await turns(t.page)), []);
      assert.deepEqual(await t.paths(OPENED, "q3", "a3"), refused);
    } finally {
      await t.page.close();
    }
  });
}

// Writing q2, the machine sleeps; it wakes as the stop control goes.
async function writingQ2(t) {
  await t.page.evaluate((text) => {
    const main = document.querySelector("main");
    main.insertAdjacentHTML(
      "beforeend",
      '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div><div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text">part</p></div>',
    );
    main.querySelector(
      '[data-chatgpt-search-message-ids="q2"]',
    ).firstChild.textContent = text;
    window.control(true);
  }, tagged);
  await t.tick(450);
}
const uncut = (ms) =>
  received(ms).filter((x) => x[2] === "a2" && x[3] !== true);

for (const slept of [91000, 0]) {
  test(`P1-41 754: a reread waiting out its pause as the machine sleeps ${slept} ms`, async () => {
    const t = await open();
    try {
      await writingQ2(t);
      await t.control(false);
      await t.page.evaluate(() =>
        window.listener({ op: "reread", conversation: null }, {}, (x) => {
          window.read = x;
        }),
      );
      await t.asleep(slept);
      await t.tick(1300);
      const read = await t.page.evaluate(() => window.read);
      if (!slept) {
        assert.equal(read.told, true);
        assert.ok(uncut(await turns(t.page)).length >= 1);
        assert.deepEqual(
          received(await turns(t.page)).filter((x) => x[3] === true),
          [],
        );
        return;
      }
      // Nothing is vouched for, and the read is handed to a fresh document.
      assert.deepEqual(uncut(await turns(t.page)), []);
      assert.deepEqual([read.told, read.stale], [false, true]);
      assert.deepEqual(await t.paths(OPENED, "q2", "a2"), refused);
    } finally {
      await t.page.close();
    }
  });

  test(`P1-41 754: put in again on waking, after ${slept} ms asleep`, async () => {
    const t = await open();
    try {
      await writingQ2(t);
      await t.asleep(slept);
      await t.page.addScriptTag({ path: scripts[1] });
      await t.control(false);
      await t.tick(1300);
      assert.equal(uncut(await turns(t.page)).length, slept ? 0 : 1);
      if (slept) assert.deepEqual(await t.paths(OPENED, "q2", "a2"), refused);
    } finally {
      await t.page.close();
    }
  });

  test(`P1-41 754: a new chat takes its address as it wakes from ${slept} ms`, async () => {
    const t = await open("/");
    try {
      await writeQ3(t, "part");
      await t.tick(450);
      await t.page.evaluate(
        (a) => history.replaceState({}, "", "/c/" + a),
        OPENED,
      );
      await t.asleep(slept);
      await t.control(false);
      await t.tick(1300);
      const all = received(await turns(t.page)).filter((x) => x[2] === "a3");
      assert.deepEqual(
        all.map((x) => x[3]),
        [slept ? true : null],
      );
    } finally {
      await t.page.close();
    }
  });
}

test("P1-43 754: lost as a reread waits out its pause, the read goes to a fresh document", async () => {
  const t = await open();
  try {
    await completedA(t);
    const before = told(await turns(t.page));
    await t.page.evaluate(() => {
      window.listener({ op: "reread", conversation: null }, {}, (x) => {
        window.read = x;
      });
      window.listener(
        {
          op: "rereadSame",
          verifyOnly: true,
          conversation: location.pathname.split("/").pop(),
          promptId: "q2",
          progress: { id: "a2", chars: 4 },
        },
        {},
        (x) => (window.copy = x),
      );
    });
    await t.tick(599);
    await t.network("offline");
    await t.network("online");
    await t.tick(1);
    await t.tick(100);
    const [read, copy] = await t.page.evaluate(() => [
      window.read,
      window.copy,
    ]);
    assert.deepEqual(told(await turns(t.page)), before);
    assert.deepEqual([read.told, read.stale], [false, true]);
    assert.deepEqual(
      [copy.verified, copy.stuck, copy.promptId],
      [undefined, true, "q2"],
    );
  } finally {
    await t.page.close();
  }
});

// Words sent after an idle outage are on their way for half a minute: an
// older turn's answer drawn again in that time, told cut, does not end it
// (PP754-P1-42). Real timers, as page.js sends.
for (const [redraw, outage] of [
  ["renumbered", true],
  ["same id", true],
  ["renumbered", false],
  ["same id", false],
]) {
  test(`P1-42 754: an older answer ${redraw} just after the words went keeps them on their way${outage ? "" : " - no outage"}`, async () => {
    const page = await at("/c/" + OPENED, () => {
      const q = document.querySelector(
        '[data-chatgpt-search-unit-key$=":2:user"]',
      );
      const a = document.querySelector(
        '[data-chatgpt-search-unit-key$=":3:assistant"]',
      );
      q.dataset.chatgptSearchMessageIds = "q1";
      a.dataset.chatgptSearchMessageIds = "a1";
      a.innerHTML = '<p data-d-component="text">old</p>';
      const now = Date.now;
      let slept = 0;
      Date.now = () => now() + slept;
      window.asleep = (ms) => (slept += ms);
    });
    try {
      await page.evaluate((outage) => {
        if (outage) {
          window.dispatchEvent(new Event("offline"));
          window.dispatchEvent(new Event("online"));
        }
        window.reach = 0;
        window.fetch = async () => {
          window.reach++;
          throw new TypeError("Failed to fetch");
        };
      }, outage);
      const words = "【驿窗送审 h754~p142】\nreview";
      const sent = await command(page, {
        op: "submit",
        text: words,
        conversation: OPENED,
      });
      assert.equal(sent.ok, true, JSON.stringify(sent));
      // No new prompt id yet, the stop control gone again; the older
      // answer is drawn again.
      await page.evaluate((renumber) => {
        const slot = document.getElementById("slot");
        slot.type = "submit";
        slot.setAttribute("aria-label", "发送");
        const a = document.querySelector(
          '[data-chatgpt-search-message-ids="a1"]',
        );
        if (renumber) a.dataset.chatgptSearchMessageIds = "a1b";
        a.firstChild.textContent = "old, drawn again";
      }, redraw === "renumbered");
      await page.waitForTimeout(1500);
      const reload = () =>
        command(page, { op: "reload", conversation: OPENED, own: words });
      const asks = () => page.evaluate(() => window.reach);
      await reload();
      assert.equal(await asks(), 0, "still on their way");
      await page.evaluate(() => window.asleep(31000));
      await reload();
      assert.equal(await asks(), 1, "half a minute on, it may");
    } finally {
      await page.close();
    }
  });
}

// Same kind, found alongside: a document kept frozen while away (the
// back/forward cache) and shown again vouches for nothing either.
test("754: a document shown again from the back/forward cache", async () => {
  const t = await open();
  try {
    await completedA(t);
    const before = told(await turns(t.page));
    await t.page.evaluate(() => {
      window.dispatchEvent(
        new PageTransitionEvent("pagehide", { persisted: true }),
      );
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
    });
    await paint(t, "part done");
    await t.tick(1300);
    assert.deepEqual(told(await turns(t.page)), before);
    assert.deepEqual(await t.paths(OPENED, "q2", "a2"), refused);
    assert.deepEqual(await fresh(t), [true, true, "part done"]);
  } finally {
    await t.page.close();
  }
});

// Round 7 review (head 440c0e28): what the round-6 fixes rest on, each
// with a case that fails without it (PP754-P2-05/06/07).
const sentNow = (t, ago = 0) =>
  t.page.evaluate((ago) => (globalThis.PostPaneWay.at = Date.now() - ago), ago);

test("P1-41 754: a reread's pause slept through with words just sent, nothing drawn since", async () => {
  const t = await open();
  try {
    await completedA(t);
    const before = told(await turns(t.page));
    // Words just went, their prompt not drawn yet; no change wakes a sample.
    await sentNow(t);
    await t.page.evaluate(() =>
      window.listener({ op: "reread", conversation: null }, {}, (x) => {
        window.read = x;
      }),
    );
    await t.asleep(91000);
    await t.tick(700);
    const read = await t.page.evaluate(() => window.read);
    assert.deepEqual([read.told, read.stale], [false, true]);
    assert.deepEqual(told(await turns(t.page)), before);
  } finally {
    await t.page.close();
  }
});

test("P1-41 754: a strict check right after a sleep with words just sent", async () => {
  const t = await open();
  try {
    await completedA(t);
    await sentNow(t);
    await t.asleep(91000);
    const strict = await command(t.page, {
      op: "submit",
      verify: tagged,
      conversation: OPENED,
      until: 0,
    });
    assert.equal(strict.ok, false);
  } finally {
    await t.page.close();
  }
});

test("P1-42 754: words sent in the very millisecond of the loss are on their way", async () => {
  const t = await open();
  try {
    const same = await t.page.evaluate(() => {
      window.reach = 0;
      window.fetch = async () => {
        window.reach++;
        throw new TypeError("Failed to fetch");
      };
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
      globalThis.PostPaneWay.at = Date.now();
      return globalThis.PostPaneWay.at === globalThis.PostPaneWay.lostAt;
    });
    assert.equal(same, true);
    const reload = await command(t.page, {
      op: "reload",
      conversation: OPENED,
      own: "x",
    });
    assert.deepEqual(reload, { reload: false, why: "sending" });
    assert.equal(await t.page.evaluate(() => window.reach), 0);
  } finally {
    await t.page.close();
  }
});

for (const ago of [60000, 10000]) {
  test(`P2-07 754: an idle sleep with words last sent ${ago} ms before the last beat`, async () => {
    const t = await open();
    try {
      await completedA(t);
      await sentNow(t, ago);
      await t.tick(20000);
      await t.asleep(91000);
      await t.tick(20000);
      // Long gone, they were not on their way as it slept: it still vouches.
      assert.deepEqual(
        await t.paths(OPENED, "q2", "a2"),
        ago > 30000
          ? { strict: true, reread: true, copy: "part done" }
          : refused,
      );
    } finally {
      await t.page.close();
    }
  });
}

// An answer to words sent after an idle outage, done within half a minute:
// told cut, its page not loaded again while they are on their way, it asks
// to be read again once they are not (PP754-P2-05).
test("P2-05 754: refused as words are on their way, the page asks again once they are not", async () => {
  const page = await at("/c/" + OPENED, () => {
    const q = document.querySelector(
      '[data-chatgpt-search-unit-key$=":2:user"]',
    );
    const a = document.querySelector(
      '[data-chatgpt-search-unit-key$=":3:assistant"]',
    );
    q.dataset.chatgptSearchMessageIds = "q1";
    a.dataset.chatgptSearchMessageIds = "a1";
    a.innerHTML = '<p data-d-component="text">old</p>';
    const now = Date.now;
    let slept = 0;
    Date.now = () => now() + slept;
    window.asleep = (ms) => (slept += ms);
  });
  try {
    await page.evaluate(() => {
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
      window.reach = 0;
      window.fetch = async () => {
        window.reach++;
        throw new TypeError("Failed to fetch");
      };
    });
    const words = "【驿窗送审 h754~p205】\nreview";
    const sent = await command(page, {
      op: "submit",
      text: words,
      conversation: OPENED,
    });
    assert.equal(sent.ok, true, JSON.stringify(sent));
    await page.evaluate((words) => {
      const main = document.querySelector("main");
      main.insertAdjacentHTML(
        "beforeend",
        '<div data-chatgpt-search-unit-key="b:4:user" data-chatgpt-search-message-ids="q2"><div data-user-message-bubble></div></div><div data-chatgpt-search-unit-key="b:5:assistant" data-chatgpt-search-message-ids="a2"><p data-d-component="text">answer</p></div>',
      );
      main.querySelector(
        '[data-chatgpt-search-message-ids="q2"]',
      ).firstChild.textContent = words;
    }, words);
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const slot = document.getElementById("slot");
      slot.type = "submit";
      slot.setAttribute("aria-label", "发送");
      document.querySelector(
        '[data-chatgpt-search-message-ids="a2"]',
      ).firstChild.textContent = "answer, whole";
    });
    await page.waitForTimeout(1500);
    assert.deepEqual(received(await turns(page)), [[OPENED, "q2", "a2", true]]);
    const stales = () =>
      page.evaluate(() => window.told.filter((m) => m.type === "stale").length);
    const reload = () =>
      command(page, { op: "reload", conversation: OPENED, own: words });
    assert.deepEqual(await reload(), { reload: false, why: "sending" });
    const asked = await stales();
    await page.waitForTimeout(1500);
    assert.equal(await stales(), asked, "not while on their way");
    await page.evaluate(() => window.asleep(31000));
    await page.waitForTimeout(1500);
    assert.equal(await stales(), asked + 1, "asked again once they are not");
    await reload();
    assert.equal(await page.evaluate(() => window.reach), 1);
  } finally {
    await page.close();
  }
});
