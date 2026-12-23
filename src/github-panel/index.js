// Entry point: the modules in their original order. scripts/build-frontend.mjs (scripts/bundle.mjs) concatenates them
// in this order into the single classic script the integration serves.
import "./core.js";
import "./i18n/github-panel-translations.js";
import "./helpers.js";
import "../github-card/desk-scene.js";
import "./tab-scenes.js";
import "./fold-css.js";
import "./fold.js";
import "./phone.js";
import "./panel-style.js";
import "./panel.js";
import "./panel-shared.js";
import "./panel-pages.js";
import "./panel-repos.js";
import "./panel-owned.js";
import "./panel-unreleased.js";
import "./ai-logos.js";
import "./panel-ai.js";
import "./panel-items.js";
import "./panel-mine.js";
import "./panel-merge.js";
import "./panel-dependabot.js";
import "./panel-myissues.js";
import "./panel-branches.js";
import "./panel-create.js";
import "./panel-settings.js";
import "./panel-define.js";
