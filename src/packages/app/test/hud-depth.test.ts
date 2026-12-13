import { test } from "node:test";
import assert from "node:assert/strict";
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
  const report = (follows: boolean) => ({
    depth: { follows, depth: null, known: true, revision: 1 },
  });
  assert.equal(follows(null), false);
  assert.equal(follows(report(false)), false);
  assert.equal(follows({}), false);
  assert.equal(follows(report(true)), true);
});
