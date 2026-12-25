// The pendants' shadow, run in a browser on the scene preview (#794). When a
// picture turns up inside a drop-shadow filter, the system's WebKit (macOS 27.2)
// redraws only the picture's box and not the shadow cast round it, so the shadow
// was cut to the ball's square until something larger redrew it. The filter goes
// on once the ball's pictures are all there: that redraws all it covers.
// Chromium has no such fault, so what is held here is that order; the drawing
// itself was compared in the system's WebKit (evidence 2026-12-25-794).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  chromium,
  type Browser,
  type Page,
  type Route,
} from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";

// A ball on its own, in the shell the next app will share, with the pictures
// `window.pictures` lists. Nothing around it renders it again, so each way the
// shell hears of a picture is on its own here; the preview's ticks hide one.
const BARE = `
  import { createElement } from "react";
  import { createRoot } from "react-dom/client";
  import { PendantShell } from "${fileURLToPath(new URL("../src/scene/PendantShell.tsx", import.meta.url))}";
  const frame = { x: 0, y: 0, width: 48, height: 67 };
  createRoot(document.body.appendChild(document.createElement("div"))).render(
    createElement(PendantShell, {
      app: "bare", name: "bare", light: true, still: true, open: false,
      layout: { frame, reversed: false, horizontal: false, cord: 19, ball: 48 },
      onPress() {},
    }, ...window.pictures.map((src) => createElement("img", { key: src, src, alt: "" }))),
  );
`;

let server: ViteDevServer;
let browser: Browser;
let base = "";

before(async () => {
  server = await createServer({
    configFile: fileURLToPath(
      new URL("../preview/vite.config.ts", import.meta.url),
    ),
    // A cache of its own: Vite counts the plugins' names towards what its cache
    // is good for, and would empty the one motion-runtime's server is reading.
    cacheDir: "../node_modules/.vite-pendant-shadow",
    server: { port: 0, strictPort: false },
    logLevel: "silent",
    plugins: [
      {
        name: "bare-ball",
        resolveId: (id) => (id === "/bare-ball.js" ? id : undefined),
        load: (id) => (id === "/bare-ball.js" ? BARE : undefined),
      },
    ],
  });
  await server.listen();
  const address = server.httpServer?.address();
  assert.ok(address && typeof address === "object");
  base = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch();
  // The first page has the whole preview built, half a minute on a slow
  // machine: not out of a test's own time.
  const page = await browser.newPage();
  await page.goto(`${base}/?scene=mixed&pendants`, { timeout: 180_000 });
  await page.close();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

/** The look the owner settled on, to the letter. */
const CAST =
  "drop-shadow(rgba(0, 0, 0, 0.22) 0px 1px 1px) drop-shadow(rgba(0, 0, 0, 0.24) 0px 8px 14px)";
const NOTES = "float-notes-ball.png";
const BASE = "disk-slim-base.png";
const BROOM = "disk-slim-broom.png";

/** A page on which these pictures, by file name, wait for the test's word. */
async function holding(...names: string[]) {
  const page = await browser.newPage({ viewport: { width: 900, height: 956 } });
  const held = new Map<string, Route>();
  await page.route(
    (url) => names.some((name) => url.pathname.endsWith(`/${name}`)),
    (route) => {
      // The preview asks for the module that names a picture first; holding
      // that would hold the whole page.
      if (route.request().resourceType() !== "image") return route.continue();
      held.set(
        new URL(route.request().url()).pathname.split("/").pop()!,
        route,
      );
    },
  );
  /** Waits until the page has asked for them all. */
  const asked = async () => {
    for (let tries = 0; tries < 600 && held.size < names.length; tries++)
      await page.waitForTimeout(50);
    assert.deepEqual([...held.keys()].sort(), [...names].sort());
  };
  return { page, asked, picture: (name: string) => held.get(name)! };
}

/** The preview with its pendants hung, their pictures still on the way. */
async function hung() {
  const held = await holding(NOTES, BASE, BROOM);
  await held.page.goto(`${base}/?scene=mixed&pendants`, {
    waitUntil: "domcontentloaded",
  });
  await held.asked();
  return held;
}

/** A ball on its own with these pictures, still on the way. */
async function bare(...names: string[]) {
  const held = await holding(...names);
  await held.page.goto(`${base}/?scene=mixed`, {
    waitUntil: "domcontentloaded",
  });
  await held.page.evaluate(
    ([module, pictures]) => {
      Object.assign(window, { pictures });
      return import(module);
    },
    ["/bare-ball.js", names.map((name) => `/bare/${name}`)] as const,
  );
  await held.asked();
  return held;
}

const filterOf = (app: string) =>
  getComputedStyle(
    document.querySelector(`[data-app="${app}"] .hud-app-pendant-ball`)!,
  ).filter;

const casts = (page: Page, app: string) =>
  page.waitForFunction(
    ([key, want]) =>
      getComputedStyle(
        document.querySelector(`[data-app="${key}"] .hud-app-pendant-ball`)!,
      ).filter === want,
    [app, CAST] as const,
  );

/** Still no shadow, a moment after the page has heard of the picture. */
async function waits(page: Page, app: string, after?: string) {
  if (after)
    await page.waitForFunction(
      (name) =>
        [...document.querySelectorAll<HTMLImageElement>("[data-app] img")]
          .filter((picture) => picture.src.includes(name))
          .every((picture) => picture.complete),
      after,
    );
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(filterOf, app), "none");
}

test("a ball casts its shadow once its own picture is there, not before (#794)", async () => {
  const { page, picture } = await hung();
  await waits(page, "notes");
  await picture(NOTES).continue();
  await casts(page, "notes");
  await waits(page, "disk", NOTES);
  await page.close();
});

for (const [first, last] of [
  [BASE, BROOM],
  [BROOM, BASE],
] as const)
  test(`a ball of several pictures waits for the last, ${last} (#794)`, async () => {
    const { page, picture } = await hung();
    await picture(first).continue();
    await waits(page, "disk", first);
    await picture(last).continue();
    await casts(page, "disk");
    await page.close();
  });

const comes = (route: Route) =>
  route.fulfill({
    contentType: "image/png",
    body: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
const fails = (route: Route) => route.abort();

for (const [first, last] of [
  [comes, fails],
  [fails, comes],
])
  test(`a last picture that ${last.name} puts the shadow on by itself (#794)`, async () => {
    const { page, picture } = await bare("one.png", "two.png");
    await first(picture("one.png"));
    await waits(page, "bare", "one.png");
    await last(picture("two.png"));
    await casts(page, "bare");
    await page.close();
  });

// WebKit puts off decoding a picture over 500 KB, about 357 pixels square, and
// draws it after the shadow, on its own: seen cut again with larger pictures.
test("the pictures are drawn in the same stroke as the shadow (#794)", async () => {
  const { page } = await hung();
  assert.deepEqual(
    await page.$$eval("[data-app] img", (pictures) =>
      pictures.map((picture) => (picture as HTMLImageElement).decoding),
    ),
    ["sync", "sync", "sync"],
  );
  await page.close();
});

test("a ball drawn without pictures has its shadow at once (#794)", async () => {
  const { page } = await bare();
  await casts(page, "bare");
  await page.close();
});
