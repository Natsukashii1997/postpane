import { test } from "node:test";
import assert from "node:assert/strict";
import { pickedUp } from "../src/scene/drag-threshold.ts";
import { pendantAnchor } from "../src/scene/pendant-anchor.ts";

test("a press is a drag only when the pointer moved on the screen, not when the window grew (#725 P2-01)", () => {
  const press = { screenX: 1398, screenY: 300 };
  // The window widened from 192 to 940 points under the pointer: its own
  // coordinates jumped 748 points, the screen's moved 1.
  assert.equal(pickedUp(press, { screenX: 1399, screenY: 300 }), false);
  assert.equal(pickedUp(press, { screenX: 1398, screenY: 306 }), true);
  assert.equal(pickedUp(press, { screenX: 1402, screenY: 304 }), false);
});

test("a pendant's anchor is in the canvas's points, wherever the window starts (#725 P2-03)", () => {
  const ball = { x: 150, y: 400, width: 22, height: 22 };
  // The canvas starts 748 points left of a window 192 points wide.
  assert.deepEqual(pendantAnchor(ball, { left: -748, top: 0 }), {
    x: 898,
    y: 400,
    width: 22,
    height: 22,
  });
  assert.deepEqual(pendantAnchor(ball, undefined), ball);
});
