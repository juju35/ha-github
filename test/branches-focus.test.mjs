// Branches tab: the search keeps its focus and its caret when the data is read again (a reconnection), its old list shown
// meanwhile. Skipped when Playwright or Chromium is not installed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";

const src = readFileSync(new URL("../custom_components/github_card/frontend/github-panel.js", import.meta.url), "utf8");
let browser;
let skip = false;
before(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  } catch (err) {
    if (process.env.REQUIRE_BROWSER === "1") throw err;
    skip = `Chromium not available: ${err.message.split("\n")[0]}`;
  }
});
after(() => browser?.close());

test("Branches tab: what is typed in the search goes on through a new read", async (t) => {
  if (skip) return t.skip(skip);
  const page = await browser.newPage();
  await page.route("http://ha.test/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }));
  await page.goto("http://ha.test/");
  await page.addScriptTag({ content: src });
  await page.evaluate(() => {
    const el = (window.el = new (customElements.get("github-panel"))());
    el._syncScene = () => {};
    el._updateTabBadges = () => {};
    document.body.append(el);
    if (!el.shadowRoot) el.attachShadow({ mode: "open" });
    el.shadowRoot.innerHTML = '<div id="branches"></div>';
    const branches = ["one", "two"].map((branch) => ({ repo: "octo/app", branch, date: "2020-01-01T00:00:00Z", state: "merged" }));
    const answer = { branches, repositories: 1, fetched_at: Date.now() / 1000 };
    el._hass = { language: "en", states: {}, callWS: async (m) => (m.type === "github_card/branches" ? structuredClone(answer) : { settings: {} }) };
    el._branches = answer;
    el._renderBranches();
  });
  await page.locator("input[data-branch-search]").pressSequentially("two");
  await page.keyboard.press("ArrowLeft");
  await page.evaluate(async () => {
    await el._loadSettings();
    await el._loadBranches();
  });
  await page.keyboard.type("x");
  assert.equal(await page.locator("input[data-branch-search]").inputValue(), "twxo");
  await page.close();
});
