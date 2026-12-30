// Splits the translations of the integration's frontend files (scripts/i18n-split.mjs): English stays in each
// file, every other language goes to `<file>.i18n.<lang>.js` next to it. The release runs it before building the
// zip, so the repository keeps every language in the sources; with --check it splits a copy and changes nothing.
// The sidebar panel is defined at once: Home Assistant does not wait for a panel as it does for a card, and hands it its
// values as soon as its file has run. It is drawn again by its languageLoaded() once its language is in.
// Usage: node scripts/split-frontend.mjs [--check]
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { splitI18n } from "./i18n-split.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const integration = `${root}custom_components/github_card`;
const { version } = JSON.parse(readFileSync(`${integration}/manifest.json`, "utf8"));
const check = process.argv.includes("--check");
const source = `${integration}/frontend`;
const dir = check ? mkdtempSync(`${tmpdir()}/split-frontend-`) : source;
if (check) cpSync(source, dir, { recursive: true });

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
try {
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".js") && !f.includes(".i18n."))) {
    const stem = file.replace(/\.js$/, "");
    for (const f of readdirSync(dir)) if (f.startsWith(`${stem}.i18n.`)) rmSync(`${dir}/${f}`);
    const code = readFileSync(`${dir}/${file}`, "utf8");
    const r = splitI18n(code, { stem, version, outDir: dir, module: true, waitDefine: !stem.endsWith("-panel") });
    if (!r.tables) {
      console.log(`${file}: no translation table to split`);
      continue;
    }
    writeFileSync(`${dir}/${file}`, r.code);
    console.log(`${file}: ${r.tables} tables split into ${r.langs.length} language files, ${kb(code.length)} → ${kb(r.code.length)}`);
  }
} finally {
  if (check) rmSync(dir, { recursive: true, force: true });
}
