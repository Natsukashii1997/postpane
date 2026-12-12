import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

// #687: with the side bar's 动画 switch off, the bots on the strip kept
// moving (BotMark only asked the system), and the reduce rule's 0.01ms
// transition then ran on every move: the compositor went from 18% to 70–90%.
test("the side bar's 动画 switch reaches every bot mark through motion's setting (#687)", () => {
  assert.match(
    source("HUDScene.tsx"),
    /<HUDGroundProvider look=\{config\} still=\{reduceMotion\}>/,
  );
  const ground = source("ground.tsx");
  const provider = ground.slice(
    ground.indexOf("export function HUDGroundProvider"),
  );
  assert.match(
    provider.slice(0, provider.indexOf("\n}\n")),
    /return \(\s*<MotionConfig reducedMotion=\{still \? "always" : "user"\}>/,
  );
  const mark = source("BotMark.tsx");
  assert.match(mark, /useReducedMotionConfig\(\)/);
  // Still when the 形象 switch is off, or motion is reduced either way.
  assert.match(mark, /const moves = enabled && !reduced;/);
  assert.match(
    mark,
    /const still = media\.matches \|\| !input\.moves \|\| !form;/,
  );
  assert.doesNotMatch(mark, /!input\.enabled|!props\.current\.enabled/);
});

// #687: each step of a moving bot set its canvas's transform, and without a
// layer of its own that repainted the strip under it 24 times a second.
test("a moving bot's canvas is its own layer, a still one is not (#687)", () => {
  const mark = source("BotMark.tsx");
  const canvas = mark.slice(mark.indexOf("<canvas"));
  assert.match(canvas, /willChange: moves \? "transform" : undefined,/);
});

// #687, the same slip elsewhere: the panel's quota ring and Hermes's replying
// dot asked only the system, so with 动画 off they still moved.
test("the panel's moving parts read motion's setting, not the system alone (#687)", () => {
  const ring = source("panel/QuotaRingCard.tsx");
  assert.match(ring, /reduceMotion = useReducedMotionConfig\(\) \?\? false,/);
  assert.doesNotMatch(ring, /useReducedMotion\(\)/);
  const hermes = source("panel/HermesBoard.tsx");
  assert.doesNotMatch(hermes, /prefers-reduced-motion/);
  assert.match(hermes, /const reduced = useReducedMotionConfig\(\);/);
  assert.match(hermes, /pulse && !reduced/);
});
