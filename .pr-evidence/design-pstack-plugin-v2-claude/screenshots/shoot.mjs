// Drives the Paseo web UI of the isolated daemon on 127.0.0.1:6852 with a headless Chromium and
// takes the PNGs of the paseo-pstack settings page. run-screenshots.sh starts it; see README.md.
// Usage: node shoot.mjs <playwright-core dir> <chrome-headless-shell> <browser profile dir> <out dir>
// Every request and WebSocket to anywhere other than 127.0.0.1:6852 is aborted and logged.
import { appendFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const [pwDir, executablePath, profileDir, outDir] = process.argv.slice(2);
const { chromium } = createRequire(path.join(pwDir, "/"))("playwright-core");
const ORIGIN = "127.0.0.1:6852";
const REVIEWED = "aa9d1df";
const network = path.join(outDir, "network.txt");
const pageText = path.join(outDir, "page-text.txt");
writeFileSync(network, `# Requests and WebSockets of the browser. Only ${ORIGIN} is allowed; the rest are aborted.\n`);
writeFileSync(pageText, "# The text of each section that a PNG shows, read from the page when it was taken.\n");
const allowedCount = { http: 0, ws: 0 };
const allowed = (url) => {
  try {
    return new URL(url).host === ORIGIN;
  } catch {
    return false;
  }
};
const log = (line) => {
  appendFileSync(network, `${new Date().toISOString()} ${line}\n`);
  console.log(line);
};

const context = await chromium.launchPersistentContext(profileDir, {
  executablePath,
  headless: true,
  viewport: { width: 1280, height: 1000 },
  deviceScaleFactor: 1,
});
await context.route("**/*", (route) => {
  const url = route.request().url();
  if (allowed(url)) {
    allowedCount.http++;
    return route.continue();
  }
  log(`ABORT http ${url}`);
  return route.abort();
});
await context.routeWebSocket(/.*/, (ws) => {
  if (allowed(ws.url())) {
    allowedCount.ws++;
    log(`ALLOW ws ${ws.url()}`);
    ws.connectToServer();
    return;
  }
  log(`ABORT ws ${ws.url()}`);
  ws.close();
});

const page = context.pages()[0] ?? (await context.newPage());
const text = (value) => page.getByText(value, { exact: true });

/** The smallest element that holds the section title and `last`, marked so a locator can find it. */
async function section(title, last, name) {
  await page.evaluate(
    ({ title, last, name }) => {
      document.querySelectorAll(`[data-shot="${name}"]`).forEach((el) => el.removeAttribute("data-shot"));
      const heading = [...document.querySelectorAll("div, span")].find((el) => el.childElementCount === 0 && el.textContent === title);
      if (!heading) throw new Error(`no heading ${title}`);
      let el = heading;
      while (el && !el.innerText.includes(last)) el = el.parentElement;
      if (!el) throw new Error(`no section ${title} with ${last}`);
      el.setAttribute("data-shot", name);
    },
    { title, last, name },
  );
  return page.locator(`[data-shot="${name}"]`);
}

/** Saves the section as a PNG and its text in page-text.txt. */
async function shoot(file, title, last) {
  const element = await section(title, last, file);
  await element.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await element.screenshot({ path: path.join(outDir, file) });
  appendFileSync(pageText, `\n## ${file}: ${title}\n${await element.innerText()}\n`);
  console.log(`saved ${file}`);
}

/** Waits until the section's text matches `pattern`. */
async function until(title, last, pattern, timeout) {
  const element = await section(title, last, "wait");
  await page.waitForFunction(
    ({ re }) => new RegExp(re).test(document.querySelector('[data-shot="wait"]')?.innerText ?? ""),
    { re: pattern.source },
    { timeout },
  );
  return element;
}

try {
  console.log("open the web UI and connect to the daemon directly");
  await page.goto(`http://${ORIGIN}/`);
  await text("Direct connection").click();
  await page.getByPlaceholder("localhost").fill("127.0.0.1");
  await page.getByPlaceholder("6767").fill("6852");
  await text("Connect").click();
  await text("Allow").click({ timeout: 30000 });
  // A daemon with no project opens the welcome guide.
  await text("Skip setup").click({ timeout: 15000 }).catch(() => console.log("no welcome guide"));

  console.log("Settings, Plugins, paseo-pstack");
  await page.getByLabel("Settings", { exact: true }).click();
  await text("Plugins").first().click();
  await text("paseo-pstack").first().click();

  console.log("1. before install");
  await until("pstack skills", "Refresh", new RegExp(`Newest upstream commit\\s+${REVIEWED}`), 120000);
  await until("pstack skills", "Refresh", /Installed commit\s+Not installed/, 30000);
  await shoot("1-before-install.png", "pstack skills", "Install");

  console.log("2. install the reviewed commit from the page");
  const reviewedButton = text("Install reviewed");
  const button = (await reviewedButton.count()) > 0 ? reviewedButton : text("Install");
  const plan = await (await section("pstack skills", "Install", "plan")).innerText();
  if (!plan.includes(`Fetches pstack at ${REVIEWED}`)) throw new Error(`the Install button would not install ${REVIEWED}: ${plan}`);
  await button.click();
  await until("pstack skills", "Refresh", new RegExp(`Installed commit\\s+${REVIEWED}`), 300000);
  await text("Reinstall").first().waitFor({ timeout: 30000 });
  await until("Written by this page", "Agent profile comment-sicko", /Agent profile poteto-agent\s+\S[\s\S]*acceptEdits/, 60000);
  await shoot("2-after-install.png", "pstack skills", "Reinstall");

  console.log("3. the Child agents section, after choosing Full access");
  await text("No wider than the coordinator").first().click();
  await text("Full access").first().click();
  await until("Child agents", "Child agent mode", /Full access/, 30000);
  await until("Written by this page", "Agent profile comment-sicko", /bypassPermissions/, 60000);
  await shoot("3-child-agents.png", "Child agents", "Child agent mode");

  console.log("4. Written by this page, after that save");
  await shoot("4-written-by-this-page.png", "Written by this page", "Agent profile comment-sicko");
} catch (error) {
  await page.screenshot({ path: path.join(outDir, "debug-failure.png") }).catch(() => {});
  appendFileSync(pageText, `\n## failure\n${error.stack}\n\n${await page.evaluate(() => document.body.innerText).catch(() => "")}\n`);
  console.error(error);
  process.exitCode = 1;
} finally {
  log(`allowed to ${ORIGIN}: ${allowedCount.http} requests, ${allowedCount.ws} WebSockets`);
  await context.close();
}
