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

async function open(query: string) {
  const page = await browser.newPage({ viewport: { width: 900, height: 956 } });
  await page.goto(`${base}/?scene=mixed${query}`);
  await page.waitForSelector(".hud-agent-mark canvas");
  await page.waitForTimeout(800);
  return page;
}

/** What the bots did in the next 800ms: how often their canvases changed,
 * how many are layers of their own, and the side bar's motion. */
const watch = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ moved: number; layers: number; motion: string }>((done) => {
        const scene = document.querySelector<HTMLElement>(".hud-scene")!;
        let moved = 0;
        const observer = new MutationObserver((records) => {
          for (const record of records)
            if ((record.target as Element).tagName === "CANVAS") moved++;
        });
        observer.observe(scene, {
          subtree: true,
          attributes: true,
          attributeFilter: ["style"],
        });
        setTimeout(() => {
          observer.disconnect();
          const canvases = [
            ...document.querySelectorAll<HTMLCanvasElement>(
              ".hud-agent-mark canvas",
            ),
          ];
          done({
            moved,
            layers: canvases.filter((c) => c.style.willChange === "transform")
              .length,
            motion: scene.dataset.motion ?? "",
          });
        }, 800);
      }),
  );

const flip = async (page: Page, name: "calm" | "systemStill", on: boolean) => {
  await page.evaluate(
    ([key, value]) =>
      (window as unknown as Record<string, (on: boolean) => void>)[key]!(value),
    [name, on] as const,
  );
  await page.waitForTimeout(300);
};

const moving = (seen: { moved: number; layers: number; motion: string }) =>
  seen.moved > 0 && seen.layers > 0 && seen.motion === "full";
const standing = (seen: { moved: number; layers: number; motion: string }) =>
  seen.moved === 0 && seen.layers === 0 && seen.motion === "reduce";

test("with motion on, the bots move, each on a layer of its own (#687)", async () => {
  const page = await open("");
  const seen = await watch(page);
  assert.ok(moving(seen), JSON.stringify(seen));
  await page.close();
});

test("the side bar's 动画 switch stills the bots and lets them move again (#687)", async () => {
  const page = await open("&calm");
  const off = await watch(page);
  assert.ok(standing(off), JSON.stringify(off));
  await flip(page, "calm", false);
  const on = await watch(page);
  assert.ok(moving(on), JSON.stringify(on));
  await flip(page, "calm", true);
  const again = await watch(page);
  assert.ok(standing(again), JSON.stringify(again));
  await page.close();
});

// PP687-P2-01: motion's own useReducedMotion reads the system once, so a
// side bar started with less motion on stayed still after it was turned off.
test("the system's less motion is followed both ways, on at start too (#687)", async () => {
  const page = await open("&still");
  const start = await watch(page);
  assert.ok(standing(start), JSON.stringify(start));
  await flip(page, "systemStill", false);
  const off = await watch(page);
  assert.ok(moving(off), JSON.stringify(off));
  await flip(page, "systemStill", true);
  const on = await watch(page);
  assert.ok(standing(on), JSON.stringify(on));
  await page.close();
});
