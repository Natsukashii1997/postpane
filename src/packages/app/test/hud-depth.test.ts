import { test } from "node:test";
import assert from "node:assert/strict";
import { DepthFollower } from "../src/lib/depth-follower.ts";
import {
  follows,
  inCanvas,
  moving,
  paintsItself,
  reachFromEdge,
  relevantChange,
  wantedDepth,
  watchMotion,
} from "../src/lib/hud-depth.ts";

const box = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
  left: x,
  top: y,
  right: x + width,
  bottom: y + height,
});
// A right-edge sidebar's canvas, 940 wide, seen through a window 384 wide:
// the canvas starts 556 points left of the window's own left edge.
const scene = box(-556, 0, 940, 956);

test("the reach is measured from the sidebar's own edge", () => {
  const strip = box(333, 105, 51, 449);
  assert.equal(reachFromEdge("right", scene, [strip]), 51);
  // A reply tag out beside the strip reaches further than the strip.
  assert.equal(
    reachFromEdge("right", scene, [strip, box(116, 300, 268, 30)]),
    268,
  );
  const top = box(0, 0, 940, 956);
  assert.equal(reachFromEdge("top", top, [box(300, 0, 340, 40)]), 40);
  assert.equal(reachFromEdge("bottom", top, [box(300, 916, 340, 40)]), 40);
  assert.equal(reachFromEdge("left", top, [box(0, 0, 60, 300)]), 60);
  // Nothing drawn (a folded card) reaches nothing.
  assert.equal(reachFromEdge("right", scene, [box(0, 0, 0, 500)]), 0);
});

test("an opening or open panel takes the whole canvas; at rest, whole steps with room", () => {
  assert.equal(wantedDepth(true, 51), null);
  assert.equal(wantedDepth(false, 51), 192);
  assert.equal(wantedDepth(false, 0), 96);
  assert.equal(wantedDepth(false, 268), 384);
});

test("regions go to the host in the canvas's points, wherever the window starts", () => {
  assert.deepEqual(inCanvas(box(333, 105, 51, 449), scene), {
    x: 889,
    y: 105,
    width: 51,
    height: 449,
  });
  // A window as wide as the canvas: the same numbers as before (#720).
  assert.deepEqual(inCanvas(box(889, 105, 51, 449), box(0, 0, 940, 956)), {
    x: 889,
    y: 105,
    width: 51,
    height: 449,
  });
});

test("something sliding in holds the whole canvas; a pulse that never ends does not", () => {
  const inside = {} as object;
  const outside = {} as object;
  const contains = (target: object | null) => target === inside;
  const animation = (
    iterations: number,
    playState: string,
    target: object | null,
  ) => ({ effect: { target, getTiming: () => ({ iterations }) }, playState });
  assert.equal(moving([animation(1, "running", inside)], contains), true);
  assert.equal(moving([animation(1, "finished", inside)], contains), false);
  assert.equal(
    moving([animation(Infinity, "running", inside)], contains),
    false,
  );
  assert.equal(moving([animation(1, "running", outside)], contains), false);
  assert.equal(moving([], contains), false);
});

test("only what draws something of its own counts, never an empty wrapper", () => {
  const bare = {
    visibility: "visible",
    backgroundColor: "rgba(0, 0, 0, 0)",
    backgroundImage: "none",
    boxShadow: "none",
    borderTopWidth: "0px",
    borderRightWidth: "0px",
    borderBottomWidth: "0px",
    borderLeftWidth: "0px",
  };
  // The flight layer at rest: absolute, inset 0, nothing in it.
  assert.equal(paintsItself("DIV", "", bare), false);
  assert.equal(paintsItself("CANVAS", "", bare), true);
  assert.equal(paintsItself("svg", "", bare), true);
  assert.equal(paintsItself("SPAN", "REPLY", bare), true);
  assert.equal(paintsItself("SPAN", "  \n", bare), false);
  const paper = { ...bare, backgroundColor: "rgb(250, 247, 240)" };
  assert.equal(paintsItself("DIV", "", paper), true);
  assert.equal(
    paintsItself("DIV", "", { ...bare, boxShadow: "0 1px 2px" }),
    true,
  );
  assert.equal(
    paintsItself("DIV", "", { ...bare, borderLeftWidth: "1px" }),
    true,
  );
  assert.equal(
    paintsItself("DIV", "", {
      ...bare,
      backgroundImage: "linear-gradient(red, blue)",
    }),
    true,
  );
  assert.equal(
    paintsItself("DIV", "", { ...paper, visibility: "hidden" }),
    false,
  );
});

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
  };
}

type Reply = {
  ticket: number;
  depth: number | null;
  known: boolean;
  accepted: boolean;
};

/** A host as the real one keeps it: tickets, the newest accepted one, and
 * the depth the window was placed at. Each request waits until the test
 * answers it: placed, refused, or placed somewhere it could not confirm. */
function host(depth: number | null, known = true) {
  const state = { issued: 0, accepted: 0, depth, known };
  const calls: {
    depth: number | null;
    ticket: number | null;
    answer: (how?: "fail" | "unsure") => void;
  }[] = [];
  const reply = (accepted: boolean): Reply => ({
    ticket: ++state.issued,
    depth: state.depth,
    known: state.known,
    accepted,
  });
  return {
    state,
    calls,
    request: (depth: number | null, ticket: number | null) =>
      new Promise<Reply>((resolve, reject) =>
        calls.push({
          depth,
          ticket,
          answer: (how) => {
            if (ticket === null) return resolve(reply(true));
            if (ticket < state.accepted) return resolve(reply(false));
            state.accepted = ticket;
            if (how === "fail") {
              state.known = false;
              return reject(new Error("refused"));
            }
            state.depth = depth;
            state.known = how !== "unsure";
            resolve(reply(true));
          },
        }),
      ),
  };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function follower(native: ReturnType<typeof host>, timers = clock()) {
  const it = new DepthFollower({
    request: native.request,
    timers,
    remeasure: () => {},
    settleMs: 900,
    retryMs: 500,
    retryMaxMs: 5000,
  });
  it.start();
  return { it, timers };
}

/** Answers the state question the follower starts with. */
async function learned(native: ReturnType<typeof host>) {
  native.calls.shift()!.answer();
  await tick();
}

test("a request another page overtook is refused by its ticket and sent again with a fresh one (#725 P1-01)", async () => {
  const native = host(192);
  const { it } = follower(native);
  await learned(native);
  // A sidebar page from before a reload had its widening accepted after
  // this one took its ticket.
  native.state.issued = 99;
  native.state.accepted = 99;
  it.follow(null, false);
  native.calls.shift()!.answer();
  await tick();
  assert.equal(native.state.depth, 192, "the overtaken request did nothing");
  const again = native.calls.shift()!;
  assert.equal(again.depth, null);
  assert.ok(again.ticket! > 99);
  again.answer();
  await tick();
  assert.equal(native.state.depth, null);
  assert.equal(it.actual, null);
});

test("a placement the host could not confirm is placed again, the same depth too (#725 P2-06)", async () => {
  const native = host(192);
  const { it, timers } = follower(native);
  await learned(native);
  it.follow(null, false);
  native.calls.shift()!.answer("unsure");
  await tick();
  assert.equal(it.actual, undefined);
  assert.equal(
    native.calls.length,
    0,
    "not at once: it waits before trying again",
  );
  timers.advance(500);
  const again = native.calls.shift()!;
  assert.equal(again.depth, null);
  again.answer();
  await tick();
  assert.equal(it.actual, null);
});

test("what the host says the window is decides: from 192 a wider 384 goes at once (#725 P2-02)", async () => {
  // A drag cancelled: the host put the window back at 192.
  const native = host(192);
  const { it } = follower(native);
  await learned(native);
  it.follow(384, false);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [384],
  );
});

test("from a whole window, as after a drop, a narrowing waits for the sidebar to be still (#725 P2-02)", async () => {
  const native = host(null);
  const { it, timers } = follower(native);
  await learned(native);
  it.follow(192, false);
  timers.advance(899);
  assert.equal(native.calls.length, 0);
  // The settle measures again and finds the same.
  it.follow(192, true);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [192],
  );
});

test("a target refused again and again waits longer each time, up to 5 s; a new wider one goes at once (#725 P2-07)", async () => {
  const native = host(192);
  const { it, timers } = follower(native);
  await learned(native);
  it.follow(384, false);
  const waits: number[] = [];
  for (let round = 0; round < 6; round++) {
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
  assert.deepEqual(waits, [500, 1000, 2000, 4000, 5000, 5000]);
  native.calls.shift()!.answer("fail");
  await tick();
  // The panel starts to open: the whole canvas goes now, not after the wait.
  it.follow(null, false);
  assert.deepEqual(
    native.calls.map((call) => call.depth),
    [null],
  );
});

test("a CSS transition or animation starting wakes the depth, and its end too (#725 P2-04)", () => {
  const target = new EventTarget();
  const heard: string[] = [];
  const stop = watchMotion(
    target,
    () => heard.push("start"),
    () => heard.push("end"),
  );
  target.dispatchEvent(new Event("transitionrun"));
  target.dispatchEvent(new Event("animationstart"));
  target.dispatchEvent(new Event("transitionend"));
  target.dispatchEvent(new Event("animationcancel"));
  stop();
  target.dispatchEvent(new Event("transitionrun"));
  assert.deepEqual(heard, ["start", "start", "end", "end"]);
});

test("a bot's own pose on its canvas does not set the sidebar measuring (#725 P2-05)", () => {
  const canvas = { tagName: "CANVAS" };
  const tag = { tagName: "SPAN" };
  assert.equal(
    relevantChange({
      type: "attributes",
      attributeName: "style",
      target: canvas,
    }),
    false,
  );
  assert.equal(
    relevantChange({ type: "attributes", attributeName: "style", target: tag }),
    true,
  );
  assert.equal(
    relevantChange({ type: "childList", attributeName: null, target: canvas }),
    true,
  );
});

test("only a host whose windows follow the depth gets the depth asked (#725 P2-05)", () => {
  assert.equal(follows(null), false);
  assert.equal(follows({ followsDepth: false }), false);
  assert.equal(follows({}), false);
  assert.equal(follows({ followsDepth: true }), true);
});
