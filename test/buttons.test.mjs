// ha-* charter: no filled button. Every button of the cards (and their popups) is an outline on a see-through face;
// the active or main one shows by an accent outline and text, never a fill. Buttons on an illustration (the
// minis' zoom button) keep their frosted face and are left out. Tiles have a 10 px radius.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

// The built panel and card (npm run build), as the other tests read them.
const built = (f) => readFileSync(new URL(`../custom_components/github_card/frontend/${f}`, import.meta.url), "utf8");
// The panel's own buttons; the card's status chip shares the .chip class and is checked apart.
const source = built("github-panel.js");

// [selector, declarations] of every CSS rule in the bundle, comments removed.
const RULES = [...source.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}`;]*)\{([^{}]*)\}/g)].map(([, sel, body]) => [sel.trim(), body]);
const rule = (sel) => RULES.find(([s]) => s === sel)?.[1] ?? "";

// The panel's buttons (.act, the filter chips, the segmented choices).
const BUTTONS = ["act", "chip", "action"];
const REST = [".chip"];
const ACTIVE = [".act", ".act.bad", ".chip[aria-pressed=\"true\"]"];
const TILES = [".row"];

/** The rules styling a button itself (its class on the last compound of a selector), outside hover and focus. */
const buttonRules = () => {
  const re = new RegExp(`(?:^|\\s)[\\w-]*\\.(?:${BUTTONS.join("|")})(?![\\w-])[^\\s]*$`);
  // State and info chips (a span: a row's status, a branch's date, a typed topic) are tinted, not buttons.
  const info = /\.row \.chip|\.bdate|\.ctopics \.chip|\.rev|\.lbl/;
  return RULES.filter(([sel]) => sel.split(",").some((s) => re.test(s.trim()) && !info.test(s)) && !/:hover|:focus/.test(sel));
};

test("charter: no filled button, at rest or active", () => {
  const found = buttonRules();
  assert.ok(found.length, "no button rule found");
  for (const [sel, body] of found) {
    const bg = body.match(/background(?:-color)?:\s*([^;]+)/);
    if (bg) assert.match(bg[1].trim(), /^(transparent|none)$/, `${sel} is filled: ${bg[1]}`);
  }
});

test("charter: the outline of reference at rest, an accent outline when active", () => {
  for (const sel of REST) {
    const body = rule(sel);
    assert.match(body, /border:\s*1px solid color-mix\(in srgb, var\(--primary-text-color(?:, #212121)?\) 18%, transparent\)/, sel);
  }
  for (const sel of ACTIVE) {
    const body = rule(sel);
    assert.match(body, /border(?:-color)?:\s*(?:1px solid )?color-mix\(in srgb, var\(--[\w-]+(?:, [^)]+)?\) 60%, transparent\)/, sel);
    assert.match(body, /color:\s*color-mix\(in srgb, var\(--[\w-]+(?:, [^)]+)?\) 40%, var\(--primary-text-color/, sel);
  }
});

test("charter: the segmented choices ring the chosen one, never fill it", () => {
  for (const [sel, body] of RULES.filter(([s]) => /\.seg( button)?(\[|$| )/.test(s) && !/:hover|:focus/.test(s))) {
    const bg = body.match(/background(?:-color)?:\s*([^;]+)/);
    if (bg) assert.match(bg[1].trim(), /^(transparent|none)$/, `${sel} is filled: ${bg[1]}`);
  }
});

test("charter: tiles have a 10 px radius", () => {
  for (const sel of TILES) {
    const radii = RULES.filter(([s]) => s === sel).map(([, body]) => body.match(/border-radius:\s*([^;]+)/)?.[1]).filter(Boolean);
    assert.ok(radii.length, `${sel} has a radius`);
    for (const r of radii) assert.equal(r.trim(), "10px", sel);
  }
});

test("charter: the card's empty-state action is an accent outline on a see-through face", () => {
  const card = built("github-card.js").replace(/\/\*[\s\S]*?\*\//g, "");
  const body = card.match(/\.empty \.action \{([^}]*)\}/)?.[1] ?? "";
  assert.match(body, /background: transparent/);
  assert.match(body, /border:\s*1px solid color-mix\(in srgb, var\(--gh-accent\) 60%, transparent\)/);
  assert.match(body, /border-radius: 18px/);
});
