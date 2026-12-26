// The side bar's motion switches, run in a browser on the scene preview
// (#687): the bots stand still and move again as the side bar's 动画 switch
// and the system's less-motion setting change, either way, while it runs.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";

let server: ViteDevServer;
let browser: Browser;
let base = "";

before(async () => {
  server = await createServer({
    configFile: fileURLToPath(
      new URL("../preview/vite.config.ts", import.meta.url),
    ),
    server: { port: 0, strictPort: false },
    logLevel: "silent",
  });
  await server.listen();
  const address = server.httpServer?.address();
  assert.ok(address && typeof address === "object");
  base = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

interface Seen {
  motion: string;
  /** Per bot canvas: paints plus transform changes in the window. */
  updates: number[];
  /** Per bot canvas: whether it is a layer of its own. */
  layers: boolean[];
  /** Animations still running on the side bar that last longer than the
   * 0.01ms less motion cuts them to. */
  running: number;
}

async function open(query: string, motion: "full" | "reduce") {
  const page = await browser.newPage({ viewport: { width: 900, height: 956 } });
  // Each canvas counts what it paints, so a bot drawn from sprites, whose
  // transform stays put, is seen moving too.
  await page.addInitScript(() => {
    const context = CanvasRenderingContext2D.prototype;
    for (const name of ["clearRect", "drawImage"] as const) {
      const real = context[name] as (...args: unknown[]) => void;
      Object.defineProperty(context, name, {
        value(this: CanvasRenderingContext2D, ...args: unknown[]) {
          const canvas = this.canvas as HTMLCanvasElement & { paints?: number };
          canvas.paints = (canvas.paints ?? 0) + 1;
          return real.apply(this, args);
        },
      });
    }
  });
  await page.goto(`${base}/?scene=mixed${query}`);
  await settle(page, motion);
  return page;
}

/** Waits for the side bar to say it, and for every bot to be drawn. */
async function settle(page: Page, motion: "full" | "reduce") {
  await page.waitForFunction(
    (want) => {
      const scene = document.querySelector<HTMLElement>(".hud-scene");
      const canvases = [
        ...document.querySelectorAll<HTMLCanvasElement>(
          ".hud-agent-mark canvas",
        ),
      ];
      return (
        scene?.dataset.motion === want &&
        canvases.length > 0 &&
        canvases.every((canvas) => canvas.style.visibility !== "hidden")
      );
    },
    motion,
    { timeout: 15_000 },
  );
  // A bot stills or wakes in the effect after the render that says so.
  await page.waitForTimeout(300);
}

/** What the bots did in the next 1.5 seconds. */
const watch = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Seen>((done) => {
        const scene = document.querySelector<HTMLElement>(".hud-scene")!;
        const canvases = [
          ...document.querySelectorAll<HTMLCanvasElement & { paints?: number }>(
            ".hud-agent-mark canvas",
          ),
        ];
        const paints = canvases.map((canvas) => canvas.paints ?? 0);
        const placed = canvases.map((canvas) => canvas.style.transform);
        const moved = canvases.map(() => 0);
        const observer = new MutationObserver(() => {
          canvases.forEach((canvas, index) => {
            if (canvas.style.transform === placed[index]) return;
            placed[index] = canvas.style.transform;
            moved[index]!++;
          });
        });
        observer.observe(scene, {
          subtree: true,
          attributes: true,
          attributeFilter: ["style"],
        });
        setTimeout(() => {
          observer.disconnect();
          done({
            motion: scene.dataset.motion ?? "",
            updates: canvases.map(
              (canvas, index) =>
                (canvas.paints ?? 0) - paints[index]! + moved[index]!,
            ),
            layers: canvases.map(
              (canvas) => canvas.style.willChange === "transform",
            ),
            running: document.getAnimations().filter(
              (animation) =>
                animation.playState === "running" &&
                // Less motion cuts every CSS animation and transition to
                // 0.01ms (global.css), so a change on a still side bar,
                // such as its tags folding 5 s after they come (#716),
                // starts transitions that are over by the next frame:
                // a sample can land in that frame. Only one that lasts
                // is motion; one whose length cannot be read counts too.
                !(
                  Number(
                    animation.effect?.getComputedTiming().activeDuration,
                  ) <= 1
                ) &&
                scene.contains(
                  (animation.effect as KeyframeEffect | null)
                    ?.target as Node | null,
                ),
            ).length,
          });
        }, 1500);
      }),
  );

const flip = async (page: Page, name: "calm" | "systemStill", on: boolean) => {
  await page.evaluate(
    ([key, value]) =>
      (window as unknown as Record<string, (on: boolean) => void>)[key]!(value),
    [name, on] as const,
  );
  await settle(page, on ? "reduce" : "full");
};

const look = (t: { diagnostic: (message: string) => void }, seen: Seen) =>
  t.diagnostic(JSON.stringify(seen));

// Moving: every bot is a layer and is drawn anew in the window, most of
// them many times (a lively bot steps 24 times a second, a calm one 6).
const moving = (seen: Seen) =>
  seen.motion === "full" &&
  seen.layers.every(Boolean) &&
  seen.updates.every((count) => count > 0) &&
  seen.updates.filter((count) => count >= 5).length * 2 >= seen.updates.length;
// Standing: no bot draws or moves, none is a layer, nothing on the side
// bar keeps animating.
const standing = (seen: Seen) =>
  seen.motion === "reduce" &&
  seen.layers.every((layer) => !layer) &&
  seen.updates.every((count) => count === 0) &&
  seen.running === 0;

test("with motion on, the bots move, each on a layer of its own (#687)", async (t) => {
  const page = await open("", "full");
  const seen = await watch(page);
  look(t, seen);
  assert.ok(moving(seen), JSON.stringify(seen));
  await page.close();
});

test("the side bar's 动画 switch stills the bots and lets them move again (#687)", async (t) => {
  const page = await open("&calm", "reduce");
  const off = await watch(page);
  look(t, off);
  assert.ok(standing(off), JSON.stringify(off));
  await flip(page, "calm", false);
  const on = await watch(page);
  look(t, on);
  assert.ok(moving(on), JSON.stringify(on));
  await flip(page, "calm", true);
  const again = await watch(page);
  look(t, again);
  assert.ok(standing(again), JSON.stringify(again));
  await page.close();
});

// PP687-P2-01: motion's own useReducedMotion reads the system once, so a
// side bar started with less motion on stayed still after it was turned off.
test("the system's less motion is followed both ways, on at start too (#687)", async (t) => {
  const page = await open("&still", "reduce");
  const start = await watch(page);
  look(t, start);
  assert.ok(standing(start), JSON.stringify(start));
  await flip(page, "systemStill", false);
  const off = await watch(page);
  look(t, off);
  assert.ok(moving(off), JSON.stringify(off));
  await flip(page, "systemStill", true);
  const on = await watch(page);
  look(t, on);
  assert.ok(standing(on), JSON.stringify(on));
  await page.close();
});

/** Animations running on the hover panel drawn on its own, outside the side
 * bar (as a settings sample or a picture draws it). */
const panelRunning = (page: Page) =>
  page.evaluate(() => {
    const panel = document.querySelector(".hud-source-hover-panel");
    const scene = document.querySelector(".hud-scene");
    return document.getAnimations().filter((animation) => {
      const target = (animation.effect as KeyframeEffect | null)
        ?.target as Node | null;
      return (
        animation.playState === "running" &&
        // As on the side bar: a transition cut to 0.01ms is not motion.
        !(Number(animation.effect?.getComputedTiming().activeDuration) <= 1) &&
        !!panel?.contains(target) &&
        !scene?.contains(target)
      );
    }).length;
  });

// PP687-P2-03: the hover panel sets its own motion, and its running dots
// rested only inside the side bar's reduce rule; on their own they swept on.
// BacklogMark has the same fix; no scene draws it on a panel of its own, so
// bot-motion-setting.test.ts holds it.
const scene = "all-running";
test(`the hover panel on its own follows both switches too, ${scene} (#687)`, async (t) => {
  const page = await browser.newPage({
    viewport: { width: 900, height: 956 },
  });
  await page.goto(`${base}/?scene=${scene}&panel`);
  await settle(page, "full");
  const counts: Record<string, number> = {};
  const count = async (name: string, want: "full" | "reduce") => {
    await settle(page, want);
    counts[name] = await panelRunning(page);
  };
  await count("on", "full");
  await flip(page, "calm", true);
  await count("calm", "reduce");
  await flip(page, "calm", false);
  await count("calm off", "full");
  await flip(page, "systemStill", true);
  await count("system still", "reduce");
  await flip(page, "systemStill", false);
  await count("system off", "full");
  t.diagnostic(JSON.stringify(counts));
  const seen = JSON.stringify(counts);
  assert.ok(counts.on! > 0, seen);
  assert.equal(counts.calm, 0, seen);
  assert.ok(counts["calm off"]! > 0, seen);
  assert.equal(counts["system still"], 0, seen);
  assert.ok(counts["system off"]! > 0, seen);
  await page.close();
});

// Not motion: here for the browser and the server this file has up. A snapshot
// does not change on the preview, so a stub that counted anew only with the
// next one would stand still.
test("a chat opened from the card goes off the stub at once, in every window (#805)", async () => {
  const windows = await browser.newContext({
    viewport: { width: 900, height: 956 },
  });
  const address = `${base}/?scene=chatgpt-answered&still`;
  const [page, other] = [await windows.newPage(), await windows.newPage()];
  await Promise.all([page.goto(address), other.goto(address)]);
  const stub = (on: Page, count: string) =>
    on.getByRole("button", { name: `ChatGPT, ${count}` });
  await Promise.all(
    [page, other].map((on) => stub(on, "5 对话").waitFor({ timeout: 15_000 })),
  );
  await stub(page, "5 对话").click();
  await page.getByRole("button", { name: /改写活动文案/ }).click();
  await Promise.all(
    [page, other].map((on) => stub(on, "4 对话").waitFor({ timeout: 15_000 })),
  );
  await windows.close();
});
