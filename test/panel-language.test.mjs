// A panel split from its languages (scripts/i18n-split.mjs) is defined at once, as Home Assistant hands it its values as
// soon as its file has run, and is drawn again once its language file is in.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { splitI18n } from "../scripts/i18n-split.mjs";

const TABLE = `const T = { en: { hi: "Hello" }, fr: { hi: "Bonjour" }, de: { hi: "Hallo" }, es: { hi: "Hola" }, it: { hi: "Ciao" } };`;
const PANEL = `${TABLE}
class Panel extends HTMLElement {
  set hass(hass) { this._hass = hass; this.render(); }
  languageLoaded() { this.render(); }
  render() { this.text = T[this._hass.language].hi; }
}
customElements.define("some-panel", Panel);
`;

const dir = mkdtempSync(`${tmpdir()}/panel-language-`);
after(() => rmSync(dir, { recursive: true, force: true }));

const page = (source, stem, options, elements = []) => {
  const { code } = splitI18n(source, { stem, version: "1.0.0", outDir: dir, ...options });
  const registry = new Map();
  const context = {
    HTMLElement: class {},
    WeakRef,
    URL,
    customElements: { get: (n) => registry.get(n), define: (n, c) => registry.set(n, c) },
    document: { documentElement: { lang: "fr", children: elements }, currentScript: null, querySelectorAll: () => [] },
    performance: { getEntriesByType: () => [{ name: pathToFileURL(`${dir}/${stem}.js`).href }] },
    localStorage: { getItem: () => null },
    setTimeout,
    console,
  };
  vm.createContext(context);
  const ns = vm.runInContext(`${code}\n;__i18n_${stem.replaceAll("-", "_")}`, context, { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });
  return { registry, ns };
};

test("a panel is defined before its language is in, then drawn again in it", async () => {
  const elements = [];
  const { registry, ns } = page(PANEL, "some-panel", { waitDefine: false }, elements);
  const Panel = registry.get("some-panel");
  assert.ok(Panel, "defined at once");
  const panel = Object.assign(new Panel(), { localName: "some-panel", children: [] });
  elements.push(panel);
  panel.hass = { language: "fr" };
  assert.equal(panel.text, "Hello");
  await ns.languageReady("fr");
  assert.equal(panel.text, "Bonjour");
});

test("the texts of another file draw the panel that shows them again", async () => {
  let drawn = 0;
  const elements = [{ localName: "some-panel", children: [], languageLoaded: () => drawn++ }];
  const { ns } = page(TABLE, "some-cards", { panels: ["some-panel"] }, elements);
  await ns.languageReady("fr");
  assert.equal(drawn, 1);
});

test("languageReady takes a regional language, and does not wait for English", async () => {
  const { ns } = page(TABLE, "some-view", {});
  await ns.languageReady("fr-CA");
  await ns.languageReady("en");
  await ns.languageReady(undefined);
});

test("a module finds its language file by its own address, however many files the page has loaded", async () => {
  const { code } = splitI18n(TABLE, { stem: "some-module", version: "1.0.0", outDir: dir, module: true });
  writeFileSync(`${dir}/some-module.mjs`, `${code}\nexport const ns = __i18n_some_module;\nexport const hi = () => T.fr.hi;\n`);
  const { ns, hi } = await import(pathToFileURL(`${dir}/some-module.mjs`).href);
  await ns.languageReady("fr");
  assert.equal(hi(), "Bonjour");
});
