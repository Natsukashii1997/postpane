import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const source = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

// #687: how the bots move is checked in a browser (motion-runtime.test.ts);
// these hold the one way the side bar decides it, so a new moving part does
// not ask the system on its own again.
test("less motion is decided in one place, useStill (#687)", () => {
  const scene = source("HUDScene.tsx");
  assert.match(
    scene,
    /<HUDGroundProvider look=\{config\} still=\{reduceMotion\}>/,
  );
  assert.match(scene, /useStill\(\) \|\| !config\.animations/);
  assert.match(
    source("ground.tsx"),
    /<MotionConfig reducedMotion=\{still \? "always" : "never"\}>/,
  );
  // motion's useReducedMotion and its "user" read the system once, at mount.
  const files = readdirSync(new URL("../src", import.meta.url), {
    recursive: true,
  })
    .map(String)
    .filter((path) => /\.tsx?$/.test(path) && path !== "still.ts");
  for (const path of files) {
    const text = source(path);
    assert.doesNotMatch(text, /useReducedMotion(Config)?\(/, path);
    assert.doesNotMatch(text, /reducedMotion=\{[^}]*"user"/, path);
    assert.doesNotMatch(text, /prefers-reduced-motion/, path);
  }
  for (const path of [
    "BotMark.tsx",
    "HUDGlow.tsx",
    "HoverPanel.tsx",
    "panel/QuotaRingCard.tsx",
    "panel/HermesBoard.tsx",
    "panel/TokenChartSection.tsx",
    "panel/RunningMark.tsx",
    "panel/BacklogMark.tsx",
  ])
    assert.match(source(path), /useStill\(\)/, path);
});

// #687: each step of a moving bot set its canvas's transform, and without a
// layer of its own that repainted the strip under it 24 times a second.
test("a moving bot's canvas is its own layer, a still one is not (#687)", () => {
  const mark = source("BotMark.tsx");
  assert.match(
    mark,
    /const resting = useStill\(\);\s*const moves = enabled && !resting;/,
  );
  const canvas = mark.slice(mark.indexOf("<canvas"));
  assert.match(canvas, /willChange: moves \? "transform" : undefined,/);
});

// PP687-P1-01: `enabled && !useStill()` skipped the hook whenever the bot
// picture was off, so turning it on or off changed how many hooks BotMark
// ran. A narrow guard, not the rules of hooks: it sees a hook right after
// &&, ||, ?? or ?, and misses `if`, `switch`, loops and the else side of a
// `?:`. The real lint is #689. It reads the other packages' sources by path
// to scan them, which only a lint should do; it goes with #689.
test("no hook is called right after &&, ||, ?? or ? (#687, #689 for the rest)", () => {
  for (const pack of ["hud", "app", "ui"]) {
    const root = new URL(`../../${pack}/src/`, import.meta.url);
    for (const path of readdirSync(root, { recursive: true }).map(String)) {
      if (!/\.tsx?$/.test(path)) continue;
      const text = readFileSync(new URL(path, root), "utf8");
      assert.doesNotMatch(
        text,
        /(&&|\|\||\?\?|\?)\s*!?\s*use[A-Z]\w*\(/,
        `${pack}/src/${path}`,
      );
    }
  }
});

// PP687-P2-03: the running dots and the backlog ring are CSS loops that the
// side bar's reduce rule stops only inside .hud-scene; on a panel outside it
// (a settings sample, a picture) each carries data-still and stops itself.
// RunningMark is run in motion-runtime.test.ts; no scene draws BacklogMark on
// a panel of its own, so both are held here too.
test("the running dots and the backlog ring stop themselves when still (#687)", () => {
  const css = readFileSync(
    new URL(import.meta.resolve("@agent-hud/ui/global.css")),
    "utf8",
  );
  for (const [path, mark, rule] of [
    [
      "panel/RunningMark.tsx",
      "hud-running-grid",
      /\.hud-running-grid\[data-still\] > span \{\s*animation: none;\s*opacity: 0\.55;\s*\}/,
    ],
    [
      "panel/BacklogMark.tsx",
      "hud-backlog-stall",
      /\.hud-backlog-stall\[data-still\] \* \{\s*animation: none;\s*\}/,
    ],
  ] as const) {
    const text = source(path);
    assert.match(text, /const still = useStill\(\);/, path);
    assert.match(
      text,
      new RegExp(
        `className="${mark}"\\s*data-still=\\{still \\|\\| undefined\\}`,
      ),
      path,
    );
    assert.match(css, rule, mark);
  }
});
