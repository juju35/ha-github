// The CI tab, read again every 30 s, is drawn in place (keep-drawn.js): the spinners keep turning, the button in use
// keeps its focus, and each button acts once. Skipped when Playwright or Chromium is not installed.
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

test("CI tab: a run that goes on stays the same element, and its buttons act once", async (t) => {
  if (skip) return t.skip(skip);
  const page = await browser.newPage();
  await page.route("http://ha.test/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }));
  await page.goto("http://ha.test/");
  await page.addScriptTag({ content: src });
  const out = await page.evaluate(() => {
    const Panel = customElements.get("github-panel");
    const el = new Panel();
    if (!el.shadowRoot) el.attachShadow({ mode: "open" });
    el.shadowRoot.innerHTML = '<div id="runs"></div>';
    const host = el.shadowRoot.getElementById("runs");
    document.body.append(host.getRootNode().host);
    host.isConnected || el.shadowRoot.append(host);
    el._hass = { language: "en", states: {}, callWS: async () => ({ jobs: [] }) };
    el._gh = { authenticated: true };
    el._syncScene = () => {};
    let opened = 0;
    el._loadJobs = async () => opened++;
    const run = (id, minutes, status = "in_progress") => ({ id, repo: "octo/app", workflow: `W${id}`, title: `T${id}`, status, event: "push", branch: "main", url: "https://github.com/x", started: new Date(Date.now() - minutes * 60000).toISOString() });
    el._runs = { runs: [run(1, 9), run(2, 5)] };
    el._runOpen = null;
    el.shadowRoot.contains(host) || el.shadowRoot.append(host);
    el._renderRuns();
    const spin = host.querySelectorAll(".ic.run")[1].firstElementChild;
    const button = host.querySelector('.chev[data-run-open="2"]');
    button.focus();
    el._runs = { runs: [run(3, 20), run(1, 10), run(2, 6), run(4, 1, "queued")] };
    el._renderRuns();
    const shown = host.innerHTML;
    const kept = spin.isConnected && button.isConnected && el.shadowRoot.activeElement === button;
    host.drawnHtml = undefined;
    el._renderRuns();
    const same = shown === host.innerHTML;
    for (let i = 0; i < 3; i++) el._renderRuns();
    host.querySelector('.chev[data-run-open="2"]').click();
    return { kept, same, opened, rows: host.querySelectorAll(".row").length };
  });
  assert.deepEqual(out, { kept: true, same: true, opened: 1, rows: 4 });
  await page.close();
});
