// Runs content.js on the fixture with a stubbed extension runtime.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";

const here = new URL(".", import.meta.url);
const fixture = readFileSync(
  new URL("fixtures/conversation.html", here),
  "utf8",
);
const scripts = ["../page.js", "../content.js"].map((file) =>
  fileURLToPath(new URL(file, here)),
);

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const turns = (page) =>
  page.evaluate(() => window.told.filter((m) => m.type === "turn"));

/** The turns `page` told once `ready` holds of them, waited for up to `ms`:
 * on a slow machine the page may take longer to get to the end and tell. */
async function turnsWhen(page, ready, ms = 10000) {
  const until = Date.now() + ms;
  let told = await turns(page);
  while (!ready(told) && Date.now() < until) {
    await page.waitForTimeout(100);
    told = await turns(page);
  }
  return told;
}

const OPENED = "6aed31aa-e880-83ee-9327-cd83363c9021";
/** A page at chatgpt.com `path`, `before` run in it (with `arg`) first. */
async function at(path, before = () => {}, arg = null) {
  const page = await browser.newPage();
  await page.route("https://chatgpt.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: fixture }),
  );
  await page.goto(`https://chatgpt.com${path}`);
  await page.evaluate(before, arg);
  await page.evaluate(() => {
    window.told = [];
    window.chrome = {
      runtime: {
        sendMessage: (message) => (
          window.told.push(message),
          Promise.resolve()
        ),
        onMessage: {
          addListener(listener) {
            window.listener = listener;
          },
        },
      },
    };
  });
  for (const path of scripts) await page.addScriptTag({ path });
  return page;
}
const command = (page, message) =>
  page.evaluate(
    (message) =>
      new Promise((resolve) => window.listener(message, {}, resolve)),
    message,
  );

const reread = (page, command = {}) =>
  page.evaluate(
    (command) =>
      new Promise((resolve) =>
        window.listener({ op: "reread", ...command }, {}, resolve),
      ),
    command,
  );

export {
  browser,
  fixture,
  OPENED,
  at,
  command,
  reread,
  scripts,
  turns,
  turnsWhen,
};
