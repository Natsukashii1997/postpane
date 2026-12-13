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
 * moves at every read-back. Each request waits until the test answers it:
 * placed, refused, or placed somewhere it could not confirm. */
function host(depth: number | null, known = true) {
  const state = { epoch: 0, revision: 1, depth, known };
  const calls: {
    depth: number | null;
    epoch: number | null;
    answer: (how?: "fail" | "unsure") => void;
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
            if (how === "fail") {
              state.known = false;
              return reject(new Error("refused"));
            }
            if (epoch === null) return resolve(reply(++state.epoch, true));
            if (epoch !== state.epoch) return resolve(reply(epoch, false));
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
  const { it, timers } = follower(native);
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
      it.follow(384, false);
    }
    waits.push(waited);
  }
  assert.deepEqual(waits, [500, 1000, 2000, 4000, 5000]);
});
