import { test } from "node:test";
import assert from "node:assert/strict";
import { DepthFollower, type DepthReply } from "../src/lib/depth-follower.ts";

/** Timers the test runs by hand. */
function clock() {
  let next = 1;
  const due = new Map<number, { at: number; run: () => void }>();
  let now = 0;
  return {
    set: (run: () => void, ms: number) => {
      const id = next++;
      due.set(id, { at: now + ms, run });
      return id;
    },
    clear: (id: unknown) => void due.delete(id as number),
    advance(ms: number) {
      now += ms;
      for (const [id, timer] of [...due].sort((a, b) => a[1].at - b[1].at))
        if (timer.at <= now && due.delete(id)) timer.run();
    },
    pending: () => due.size,
  };
}

/** A host as the real one keeps it: the page instance that claimed the
 * window last, the depth the window was read back at, and a revision that
 * moves at every change of what is known. Each request waits until the test
 * answers it: placed; "fail", the placement failed half way (unknown) and
 * the request with it; "unplaced", the same, answered with what the host
 * knows, as the real one does (#726);
 * "refuse", refused before anything moved; "unsure", placed somewhere it
 * could not confirm. A request for where the window already is answers at
 * once, the revision unmoved, as the real host's same-depth shortcut does. */
function host(depth: number | null, known = true) {
  const state = { epoch: 0, revision: 1, depth, known };
  const calls: {
    depth: number | null;
    epoch: number | null;
    answer: (how?: "fail" | "unplaced" | "refuse" | "unsure") => void;
  }[] = [];
  const reply = (epoch: number, accepted: boolean): DepthReply => ({
    epoch,
    accepted,
    depth: state.depth,
    known: state.known,
    revision: state.revision,
  });
  return {
    state,
    calls,
    request: (depth: number | null, epoch: number | null) =>
      new Promise<DepthReply>((resolve, reject) =>
        calls.push({
          depth,
          epoch,
          answer: (how) => {
            if (how === "refuse") return reject(new Error("refused"));
            if (how === "fail") {
              state.known = false;
              state.revision++;
              return reject(new Error("failed"));
            }
            if (how === "unplaced") {
              state.known = false;
              state.revision++;
              return resolve(reply(epoch!, true));
            }
            if (epoch === null) return resolve(reply(++state.epoch, true));
            if (epoch !== state.epoch) return resolve(reply(epoch, false));
            if (state.known && state.depth === depth)
              return resolve(reply(epoch, true));
            state.revision++;
            state.depth = depth;
            state.known = how !== "unsure";
            resolve(reply(epoch, true));
          },
        }),
      ),
  };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function follower(native: ReturnType<typeof host>, timers = clock()) {
  const measured = { depth: 192 as number | null };
  const it: DepthFollower = new DepthFollower({
    request: native.request,
    timers,
    remeasure: () => it.follow(measured.depth, true),
    settleMs: 900,
    retryMs: 500,
    retryMaxMs: 5000,
    retryLimit: 6,
  });
  it.start();
  return { it, timers, measured };
}

/** Answers the claim the follower starts with. */
async function claimed(native: ReturnType<typeof host>) {
  native.calls.shift()!.answer();
  await tick();
}

test("a page another page took the window from is refused and never takes it back (#725 P1-01)", async () => {
  const native = host(null);
  const old = follower(native);
  await claimed(native);
  // The old page asks to narrow; its request has not reached the host yet.
  old.it.follow(192, true);
  const late = native.calls.shift()!;
  // A new page claims the window, finds it whole and needs it whole.
  const fresh = follower(native);
  await claimed(native);
  fresh.it.follow(null, false);
  assert.equal(native.calls.length, 0, "already whole: nothing to send");
  late.answer();
  await tick();
  assert.equal(
    native.state.depth,
    null,
    "the old page's narrowing did nothing",
  );
  // Refused, the old page neither claims again nor resends.
  old.it.follow(192, true);
  old.timers.advance(10000);
  assert.equal(native.calls.length, 0);
  assert.equal(old.it.superseded, true);
});

test("a whole window from the host, with no request of the page, narrows once still (#725 P2-08)", async () => {
  const native = host(192);
  const { it, timers } = follower(native);
  await claimed(native);
  it.follow(192, false);
  assert.equal(native.calls.length, 0);
  // A reconfiguration failed, and its retry placed the window whole.
  it.hostSaid({ depth: null, known: true, revision: 9 });
  // An older report arriving late changes nothing.
  it.hostSaid({ depth: 192, known: true, revision: 3 });
  assert.equal(it.actual, null);
  timers.advance(900);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [192],
  );
});

test("a request that fails after the target changed holds up nothing: the new target goes at once (#725 P2-07)", async () => {
  const native = host(null);
  const { it } = follower(native);
  await claimed(native);
  it.follow(384, true);
  const narrowing = native.calls.shift()!;
  // The pointer comes back: whole, but one request is already on its way.
  it.follow(null, false);
  narrowing.answer("fail");
  await tick();
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [null],
  );
});

test("a target that keeps failing stops being retried until something changes (#725 P2-07)", async () => {
  const native = host(192);
  const { it, timers } = follower(native);
  await claimed(native);
  it.follow(384, false);
  let sent = 0;
  for (let round = 0; round < 12; round++) {
    const call = native.calls.shift();
    if (!call) break;
    sent++;
    call.answer("unsure");
    await tick();
    timers.advance(5000);
  }
  assert.equal(sent, 6, "the first try and five more, then it pauses");
  timers.advance(60000);
  assert.equal(native.calls.length, 0);
  // The host reports a new read-back: it tries again.
  it.hostSaid({ depth: 192, known: true, revision: 99 });
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [384],
  );
});

test("not knowing where the window is, a page never narrows at once: whole first, narrower once still (#725 P2-05)", async () => {
  const native = host(null, false);
  const { it, timers } = follower(native);
  await claimed(native);
  assert.equal(it.actual, undefined);
  it.follow(192, false);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [null],
  );
  native.calls.shift()!.answer();
  await tick();
  timers.advance(899);
  assert.equal(native.calls.length, 0);
  timers.advance(1);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [192],
  );
});

test("a claim that failed is tried again, and nothing is sent before the window is claimed (#725 P2-05)", async () => {
  const native = host(null);
  const { it, timers } = follower(native);
  native.calls.shift()!.answer("fail");
  await tick();
  it.follow(192, false);
  assert.equal(native.calls.length, 0);
  timers.advance(500);
  const claim = native.calls.shift()!;
  assert.equal(claim.epoch, null);
});

test("from 192 a wider 384 goes at once; from whole a narrower one waits (#725 P2-02)", async () => {
  const native = host(192);
  const { it } = follower(native);
  await claimed(native);
  it.follow(384, false);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [384],
  );
  const whole = host(null);
  const other = follower(whole);
  await claimed(whole);
  other.it.follow(192, false);
  other.timers.advance(899);
  assert.equal(whole.calls.length, 0);
});

test("same target refused again and again waits 0.5, 1, 2, 4 then 5 s (#725 P2-07)", async () => {
  const native = host(192);
  const { it, timers, measured } = follower(native);
  measured.depth = 384;
  await claimed(native);
  it.follow(384, false);
  const waits: number[] = [];
  for (let round = 0; round < 5; round++) {
    native.calls.shift()!.answer("fail");
    await tick();
    let waited = 0;
    while (native.calls.length === 0 && waited < 10000) {
      timers.advance(100);
      waited += 100;
      // The same target measured again does not cut the wait short.
      it.follow(384, false);
    }
    waits.push(waited);
  }
  assert.deepEqual(waits, [500, 1000, 2000, 4000, 5000]);
});

test("a claim of a page instance already gone, arriving after the live one's, does not leave the window to nobody (#725 P1-01)", async () => {
  const native = host(null);
  const gone = follower(native);
  const lateClaim = native.calls.shift()!;
  gone.it.stop();
  const live = follower(native);
  // The live instance's claim reaches the host first, the gone one's after.
  native.calls.shift()!.answer();
  await tick();
  lateClaim.answer();
  await tick();
  live.it.follow(192, true);
  native.calls.shift()!.answer();
  await tick();
  // Refused, the live instance claims again; the gone one never does.
  const again = native.calls.shift()!;
  assert.equal(again.epoch, null);
  again.answer();
  await tick();
  // Claimed anew, it decides afresh: narrower, so once still.
  live.timers.advance(900);
  const write = native.calls.shift()!;
  assert.equal(write.depth, 192);
  write.answer();
  await tick();
  assert.equal(native.state.depth, 192);
  assert.equal(live.it.superseded, false);
});

test("the host confirming a depth already there, revision unmoved, ends the requests (#725 P1-03)", async () => {
  const native = host(null);
  const { it, timers } = follower(native);
  await claimed(native);
  it.follow(192, true);
  native.calls.shift()!.answer("refuse");
  await tick();
  assert.equal(it.actual, undefined);
  // The pointer comes back: whole, which the window still is.
  it.follow(null, false);
  native.calls.shift()!.answer();
  await tick();
  assert.equal(it.actual, null);
  timers.advance(60000);
  await tick();
  assert.equal(native.calls.length, 0, "nothing more to send");
});

test("after a failed placement a new narrower measure is not taken as wider: whole first (#725 P2-05)", async () => {
  const native = host(null);
  const { it, timers, measured } = follower(native);
  await claimed(native);
  it.follow(192, true);
  native.calls.shift()!.answer("fail");
  await tick();
  measured.depth = 288;
  it.follow(288, false);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [null],
  );
  native.calls.shift()!.answer();
  await tick();
  timers.advance(899);
  assert.equal(native.calls.length, 0);
  timers.advance(1);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [288],
  );
});

test("a host report re-decides from scratch: a narrower depth waits 0.9 s again (#725 P2-05)", async () => {
  const native = host(null);
  const { it, timers } = follower(native);
  await claimed(native);
  it.follow(192, true);
  native.calls.shift()!.answer();
  await tick();
  assert.equal(it.actual, 192);
  it.hostSaid({ depth: null, known: true, revision: 50 });
  assert.equal(native.calls.length, 0, "not at once");
  timers.advance(900);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [192],
  );
});

/** Measures `depth` anew every second for a minute, as a sidebar whose DOM
 * keeps changing does, `answer` saying how the host takes each request. */
async function minute(
  native: ReturnType<typeof host>,
  { it, timers }: ReturnType<typeof follower>,
  depth: number | null,
  answer: (asked: number | null) => "fail" | "unplaced" | "unsure" | undefined,
) {
  const sent: (number | null)[] = [];
  for (let ms = 0; ms < 60000; ms += 100) {
    if (ms % 1000 === 0) it.follow(depth, false);
    while (native.calls.length > 0) {
      const call = native.calls.shift()!;
      sent.push(call.depth);
      call.answer(answer(call.depth));
      await tick();
    }
    timers.advance(100);
  }
  return sent;
}

for (const how of ["fail", "unplaced", "unsure"] as const)
  test(`a host that keeps failing (${how}) is asked 6 times in a minute, however often the same depth is measured (#726)`, async () => {
    const native = host(192);
    const page = follower(native);
    page.measured.depth = 384;
    await claimed(native);
    const sent = await minute(native, page, 384, () => how);
    assert.equal(sent.length, 6);
  });

test("the whole canvas placed in between gives a failing depth no new tries, and giving up leaves the window whole (#726)", async () => {
  const native = host(192);
  const page = follower(native);
  page.measured.depth = 384;
  await claimed(native);
  const sent = await minute(native, page, 384, (asked) =>
    asked === null ? undefined : "unplaced",
  );
  assert.deepEqual(sent, [
    384,
    null,
    384,
    null,
    384,
    null,
    384,
    null,
    384,
    null,
  ]);
  assert.equal(page.it.actual, null);
  // Another depth measured is another matter: it goes once still.
  page.measured.depth = 288;
  page.it.follow(288, false);
  page.timers.advance(900);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [288],
  );
});

test("a host report starts the 0.9 s anew when a shrink was already waiting (#726)", async () => {
  const native = host(null);
  const { it, timers } = follower(native);
  await claimed(native);
  it.follow(192, false);
  timers.advance(800);
  it.hostSaid({ depth: null, known: true, revision: 50 });
  timers.advance(899);
  assert.equal(native.calls.length, 0);
  timers.advance(1);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [192],
  );
});

test("another depth measured while a placement fails: whole at once, then that depth once still (#726)", async () => {
  const native = host(null);
  const { it, timers, measured } = follower(native);
  await claimed(native);
  it.follow(192, true);
  const narrowing = native.calls.shift()!;
  measured.depth = 288;
  it.follow(288, false);
  narrowing.answer("fail");
  await tick();
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [null],
  );
  native.calls.shift()!.answer();
  await tick();
  timers.advance(899);
  assert.equal(native.calls.length, 0);
  timers.advance(1);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [288],
  );
});

test("a failed placement with nothing measured since is retried whole first, then narrow once still (#726)", async () => {
  const native = host(null);
  const { it, timers } = follower(native);
  await claimed(native);
  it.follow(192, true);
  native.calls.shift()!.answer("fail");
  await tick();
  timers.advance(500);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [null],
  );
  native.calls.shift()!.answer();
  await tick();
  timers.advance(899);
  assert.equal(native.calls.length, 0);
  timers.advance(1);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [192],
  );
});

for (const how of ["fail", "unplaced"] as const)
  test(`a failure (${how}) arriving after a newer host report leaves what the report said (#726)`, async () => {
    const native = host(null);
    const { it, timers } = follower(native);
    await claimed(native);
    it.follow(192, true);
    const narrowing = native.calls.shift()!;
    // The host placed the window at 192 on its own after that failure.
    it.hostSaid({ depth: 192, known: true, revision: 50 });
    narrowing.answer(how);
    await tick();
    assert.equal(it.actual, 192);
    timers.advance(60000);
    assert.equal(native.calls.length, 0, "already there: nothing to retry");
  });

test("a host that recovers during the last wait is asked again (#766 review P2-01)", async () => {
  const native = host(192);
  const { it, timers } = follower(native);
  await claimed(native);
  it.follow(384, true);
  for (const wait of [500, 1000, 2000, 4000]) {
    native.calls.splice(0).at(-1)!.answer("unplaced");
    await tick();
    timers.advance(wait);
  }
  native.calls.splice(0).at(-1)!.answer("unplaced");
  await tick();
  // The fifth wait: the host places the window on its own and says so.
  native.state.depth = 192;
  native.state.known = true;
  native.state.revision++;
  it.hostSaid({ depth: 192, known: true, revision: native.state.revision });
  timers.advance(5000);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [384],
  );
  native.calls.shift()!.answer();
  await tick();
  assert.equal(it.actual, 384);
});

test("the last try for the whole canvas is made though the depth was measured again meanwhile (#766 review P2-02)", async () => {
  const native = host(192);
  const { it, timers } = follower(native);
  await claimed(native);
  it.follow(384, true);
  for (const wait of [500, 1000, 2000, 4000]) {
    native.calls.splice(0).at(-1)!.answer("unplaced");
    await tick();
    timers.advance(wait);
  }
  native.calls.splice(0).at(-1)!.answer("unplaced");
  await tick();
  it.follow(384, true);
  timers.advance(5000);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [null],
    "the tries for 384 are used up: the whole canvas cuts nothing off",
  );
  native.calls.shift()!.answer();
  await tick();
  assert.equal(it.actual, null);
});

test("the whole canvas goes at once though the host reported during the last wait (#766 review P2-03)", async () => {
  const native = host(192);
  const { it, timers } = follower(native);
  await claimed(native);
  it.follow(384, true);
  for (const wait of [500, 1000, 2000, 4000]) {
    native.calls.splice(0).at(-1)!.answer("unplaced");
    await tick();
    timers.advance(wait);
  }
  native.calls.splice(0).at(-1)!.answer("unplaced");
  await tick();
  native.state.depth = 192;
  native.state.known = true;
  native.state.revision++;
  it.hostSaid({ depth: 192, known: true, revision: native.state.revision });
  assert.equal(native.calls.length, 0, "the same depth waits its wait out");
  // The pointer opens the panel before that wait is over.
  it.follow(null, false);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [null],
  );
});
