import { ghSceneStyle } from "./desk-scene.js";
// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

export const BASE_STYLE = `
  :host { display: block; }
  :host { --gh-accent: #8957e5; --gh-blue: #18bcf2; --gh-ok: var(--success-color, #43a047); --gh-warn: var(--warning-color, #ffa600);
          --gh-crit: var(--error-color, #db4437); --gh-focus: var(--primary-color, #03a9f4);
          --gh-star: #e3a008; --gh-green: #2da44e; --gh-purple: #8957e5; }
  ha-card { overflow: hidden; position: relative; }
  .icon { width: 18px; height: 18px; fill: currentColor; flex: none; }
  .muted { color: var(--secondary-text-color); --c: var(--secondary-text-color); }
  .clickable { cursor: pointer; }
  [role="button"]:focus-visible, a:focus-visible { outline: 2px solid var(--gh-focus); outline-offset: -2px; }
  .good { --c: var(--gh-ok); } .open { --c: var(--gh-blue); }
  .star { --c: var(--gh-star); } .fork, .watch, .disc, .dl, .user { --c: var(--gh-blue); }
  .issue, .pr { --c: var(--gh-green); } .merged { --c: var(--gh-purple); }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--c, var(--gh-ok)); flex: none; display: inline-block; }
  .chip { display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: 12px; font-size: 11px; font-weight: 500;
          background: color-mix(in srgb, var(--c, var(--gh-ok)) 15%, transparent); color: color-mix(in srgb, var(--c, var(--gh-ok)) 45%, var(--primary-text-color)); }
  .header { display: flex; align-items: center; gap: 10px; padding: 12px 12px 8px; container: gh-header / inline-size; }
  .titles { flex: 1 1 0; min-width: 6.5ch; font-size: 16px; }
  :host([hide-title]) .titles .name, :host([hide-subtitle]) .titles > .sub { display: none; }
  .title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; row-gap: 2px; }
  .title-row > .name { flex: 1 1 0; min-width: min(6.5ch, 100%); }
  .name { font-size: 16px; font-weight: 500; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { font-size: 12px; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* Round tinted icon, 40 px, in the project's accent. */
  .logo { flex: none; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; align-self: flex-start;
          background: color-mix(in srgb, var(--gh-accent) 16%, transparent); color: var(--gh-accent); }
  .logo .icon { width: 24px; height: 24px; }
  .title-row > .chip { flex: 0 1 auto; min-width: 0; white-space: nowrap; }
  .title-row > .chip > .chip-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  @container gh-header (max-width: 180px) {
    .title-row > .chip { padding: 4px; }
    .title-row > .chip > .chip-text { display: none; }
  }
  @container gh-header (max-width: 131px) { .header .logo { display: none; } }
  .warning { padding: 16px; color: color-mix(in srgb, var(--gh-warn) 45%, var(--primary-text-color)); }
  :is(.zoom, .open-panel) { all: unset; flex: none; cursor: pointer; width: 24px; height: 24px; margin: -4px -4px -4px 0; border-radius: 50%;
          display: grid; place-items: center; color: var(--secondary-text-color); align-self: flex-start; margin-top: 0; }
  :is(.zoom, .open-panel) .icon { width: 16px; height: 16px; }
  :is(.zoom, .open-panel):hover { background: color-mix(in srgb, var(--secondary-text-color) 16%, transparent); color: var(--primary-text-color); }
  :is(.zoom, .open-panel):focus-visible { outline: 2px solid var(--gh-focus); outline-offset: 1px; }
  .content { padding: 0 12px 12px; display: flex; flex-direction: column; gap: 8px; container: gh-content / inline-size; }
  /* Counter tiles: icon in its colour, label, value. */
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(124px, 1fr)); gap: 6px; }
  .tile { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 10px; min-width: 0;
          background: var(--secondary-background-color, rgba(127,127,127,.08)); }
  .tile .icon { color: var(--c, var(--gh-blue)); width: 16px; height: 16px; }
  .tile > div { min-width: 0; }
  .tile .k { font-size: 11px; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tile .v { font-size: 14px; font-weight: 500; }
  /* Links to GitHub: an icon button, never a filled one. */
  .link { flex: none; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; color: var(--secondary-text-color); }
  .link .icon { width: 14px; height: 14px; }
  .link:hover { background: color-mix(in srgb, var(--secondary-text-color) 16%, transparent); color: var(--primary-text-color); }
  /* No repository shown: what to do, and an outlined button to the GitHub integration (never a filled one). */
  .empty { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 10px;
           background: var(--secondary-background-color, rgba(127,127,127,.08)); }
  .empty > .icon { color: var(--gh-accent); margin-top: 1px; }
  .empty .t { font-size: 14px; font-weight: 500; }
  .empty .h { font-size: 12px; color: var(--secondary-text-color); margin-top: 2px; }
  /* The main action of the empty card: an accent outline on a see-through face (ha-* charter). */
  .empty .action { all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; padding: 5px 12px;
                   border-radius: 18px; font-size: 13px; font-weight: 500; background: transparent;
                   color: color-mix(in srgb, var(--gh-accent) 40%, var(--primary-text-color, #212121));
                   border: 1px solid color-mix(in srgb, var(--gh-accent) 60%, transparent); }
  .empty .action .icon { color: var(--gh-accent); }
  .empty .action .icon { width: 14px; height: 14px; }
  .empty .action:hover { background: color-mix(in srgb, var(--gh-accent) 8%, transparent); }
  .empty .action:focus-visible { outline: 2px solid var(--gh-focus); outline-offset: 1px; }
`;

/** Opens a page of the Home Assistant frontend, as its own links do. */
export const navigate = (path) => {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
};

export const INTEGRATION_PATH = "/config/integrations/integration/github";

export const FULL_STYLE = `
  .section-title { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; text-transform: uppercase;
                   letter-spacing: .04em; color: var(--secondary-text-color); margin: 4px 0 2px; }
  .section-title .icon { width: 16px; height: 16px; }
  .section-title .label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-transform: none; letter-spacing: 0; }
  .content.embed { padding: 0; }
  .repo { border-radius: 12px; border: 1px solid var(--divider-color, rgba(127,127,127,.2)); overflow: hidden; }
  .repo-head { display: flex; align-items: center; gap: 8px; padding: 8px 6px 8px 10px; min-height: 24px; }
  .repo-head.toggle { cursor: pointer; user-select: none; }
  .repo-head .icon { color: var(--secondary-text-color); }
  .repo-head .repo-name { flex: 1 1 0; min-width: 0; font-size: 14px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .repo-head .counts { display: inline-flex; gap: 10px; font-size: 12px; color: var(--secondary-text-color); flex: none; }
  .repo-head .counts > span { display: inline-flex; align-items: center; gap: 3px; }
  .repo-head .counts .icon { width: 14px; height: 14px; color: var(--c); }
  /* Folded: chevron to the right; unfolded: down (as in ha-carburants-france). */
  .repo-head .chevron { transition: transform .15s; }
  .repo-head.closed .chevron { transform: rotate(-90deg); }
  .repo-body { padding: 0 10px 10px; display: flex; flex-direction: column; gap: 8px; }
  .latest { display: flex; flex-direction: column; gap: 2px; }
  .row { display: grid; grid-template-columns: 18px minmax(0, max-content) minmax(0, 1fr) auto; align-items: center; gap: 8px; font-size: 13px; min-height: 26px; }
  .row .icon { color: var(--secondary-text-color); }
  .row .k { color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row .v { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row .v small { color: var(--secondary-text-color); font-size: 11px; margin-left: 4px; }
  /* Narrow card: the label goes under the icon line, the value keeps its width. */
  @container gh-content (max-width: 300px) {
    .row { grid-template-columns: 18px minmax(0, 1fr) auto; }
    .row .k { display: none; }
    .repo-head .counts .c-pr, .repo-head .counts .c-issue { display: none; }
  }
`;

export const MINI_STYLE = `
  .tiles { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .tiles .tile { justify-content: center; padding: 6px 4px; gap: 4px; }
  .tiles .tile .k { display: none; }
  @container gh-content (max-width: 220px) { .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .list { display: grid; grid-template-columns: minmax(0, 1fr) repeat(3, max-content); column-gap: 10px; row-gap: 2px; }
  .item { display: grid; grid-template-columns: subgrid; grid-column: 1 / -1; align-items: center; font-size: 13px; padding: 3px 0; }
  .item .n { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .item > span:not(.n) { display: inline-flex; align-items: center; gap: 3px; justify-content: flex-end; font-size: 12px; color: var(--secondary-text-color); }
  .item .icon { width: 14px; height: 14px; color: var(--c); }
  .item.more { color: var(--secondary-text-color); font-size: 12px; }
  .foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 8px; font-size: 12px; color: var(--secondary-text-color); }
  .foot span { display: inline-flex; align-items: center; gap: 4px; }
  .foot .icon { width: 14px; height: 14px; }
`;

// ---------------------------------------------------------------------------
// Illustrated header: a developer's workstation at the right of the banner (see desk-scene.js), on a wooden floor strip
// under the whole banner. The left of the banner is open wall: the title sits there.
// The state of the repositories shown changes the picture: nothing open (commits flowing), open issues and pull
// requests (an amber count by the laptop), a pull request just merged (the branch joins main), unknown or unavailable.
// ---------------------------------------------------------------------------

// A merge is shown for ten minutes after the merged pull requests' count went up.
export const GH_MERGE_MS = 10 * 60 * 1000;

// Colour of the header icon by state: green (nothing open), amber (open issues/PRs), purple (merged), grey, red.
export const GH_STATE_COLOR = {
  ok: "var(--gh-ok)",
  issues: "var(--gh-warn)",
  merge: "var(--gh-purple)",
  unknown: "var(--gh-idle)",
  error: "var(--gh-crit)",
};

/** Night picture: forced by `illustration_theme`, else Home Assistant's dark theme alone (a light theme keeps the day picture after sunset). */
export const ghIsNight = (hass, config) => {
  const theme = config?.illustration_theme;
  if (theme === "night") return true;
  if (theme === "day") return false;
  return !!hass?.themes?.darkMode;
};

export const BANNER_STYLE = `${ghSceneStyle()}
  :host { --gh-idle: #8a94a0; }
  .banner { position: relative; overflow: hidden; height: 90px; container: gh-banner / inline-size; color: #0d2a45; background: linear-gradient(#fff, #fff) 0 calc(100% - 10px) / 100% 6px no-repeat, linear-gradient(#edf1f7, #d3dbe8); }
  .banner.night { color: #fff; background: linear-gradient(#3a4152, #3a4152) 0 calc(100% - 10px) / 100% 6px no-repeat, linear-gradient(#1b2230, #273142); }
  .banner + .content { padding-top: 10px; }
  /* The width the text leaves the picture, which fades in after it: the title row keeps at least 250 px, so the pill stays beside the title; with the detail button in the
     corner, the picture stands a little left of the edge. */
  .banner { --gh-scene-w: min(200px, 54%, max(40%, 100% - 250px)); }
  .banner:has(> :is(.zoom, .open-panel)) { --gh-scene-w: min(135px, 40%); }
  .gh-scene { position: absolute; right: 0; bottom: 10px; width: 230px; height: 80px; }
  .banner:has(> :is(.zoom, .open-panel)) .gh-scene { right: 8px; --sf2: 6px; }
  /* The floor: a 10 px strip under the whole banner, edge to edge. */
  .gh-ground { position: absolute; left: 0; right: 0; bottom: 0; height: 10px; background: linear-gradient(#b98a5c, #b98a5c) 0 0 / 100% 1px no-repeat, repeating-linear-gradient(90deg, #dcb077 0 40px, #c79a5f 40px 41px); }
  .night .gh-ground { background: linear-gradient(#6b5335, #6b5335) 0 0 / 100% 1px no-repeat, repeating-linear-gradient(90deg, #5b4630 0 40px, #4a3825 40px 41px); }
  .htext { position: absolute; left: 14px; top: 0; bottom: 10px; right: calc(var(--gh-scene-w) + 4px); display: flex; align-items: center;
           gap: 10px; min-width: 0; }
  .htext .titles { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); container: gh-titles / inline-size; }
  /* The status pill on the title's row, in the icon's colour: the title ellipsises first (4 characters kept). */
  .banner .title-row { flex-wrap: nowrap; min-width: 0; }
  .banner .title-row > .name { flex: 0 1 auto; min-width: 4.6ch; }
  .banner .title-row > .chip { flex: none; max-width: none; overflow: hidden; box-sizing: border-box; }
  .banner .logo { position: relative; align-self: center; color: var(--ic); background: rgba(255,255,255,.62);
                  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ic) 22%, transparent); }
  .banner.night .logo { color: color-mix(in srgb, var(--ic) 80%, #fff); background: rgba(255,255,255,.12); box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); }
  /* The GitHub mark in a badge on the header icon, on a white tile readable on any theme. */
  .banner .badge { position: absolute; right: -4px; bottom: -4px; width: 18px; height: 18px; border-radius: 5px; padding: 2px; box-sizing: border-box;
                   display: grid; place-items: center; background: #fff; color: #1f2328; box-shadow: 0 0 0 1px rgba(13,42,69,.16), 0 1px 3px rgba(13,42,69,.18); }
  .banner .badge .icon { width: 14px; height: 14px; }
  .banner .sub { color: #3b5b78; font-size: 13px; }
  .banner.night .sub { color: rgba(255,255,255,.78); }
  .banner .chip { --c: var(--ic); background: color-mix(in srgb, var(--c) 18%, rgba(255,255,255,.78)); color: color-mix(in srgb, var(--c) 45%, #0d2a45); }
  .banner.night .chip { background: color-mix(in srgb, var(--c) 30%, rgba(8,18,38,.55)); color: color-mix(in srgb, var(--c) 35%, #ffffff); }
  .banner .chip .dot { width: 7px; height: 7px; }
  .banner :is(.zoom, .open-panel) { position: absolute; z-index: 2; top: 5px; right: 5px; margin: 0; color: #33506b; background: rgba(255,255,255,.55);
                  box-shadow: inset 0 0 0 1px rgba(255,255,255,.7); backdrop-filter: blur(4px); }
  .banner .open-panel:has(+ .zoom) { right: 33px; }
  .banner.night :is(.zoom, .open-panel) { color: #fff; background: rgba(255,255,255,.12); box-shadow: inset 0 0 0 1px rgba(255,255,255,.2); }
  .banner :is(.zoom, .open-panel):hover { color: #33506b; background: rgba(255,255,255,.75); }
  .banner.night :is(.zoom, .open-panel):hover { color: #fff; background: rgba(255,255,255,.22); }
  /* The whole title and the pill's whole label do not fit on one row (measured, see _fitPill): the pill on a line of
     its own under the subtitle, which keeps one line; when that does not fit above the desk, its dot alone; on a very
     narrow card, its dot alone too. */
  .banner .titles.below .title-row { display: contents; }
  .banner .titles.below .title-row > .chip { grid-row: 3; justify-self: start; max-width: 100%; margin-top: 3px; }
  .banner .titles.below .sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .banner .titles.dot-only .title-row > .chip { padding: 4px; } .banner .titles.dot-only .title-row > .chip > .chip-text { display: none; }
  @container gh-banner (max-width: 200px) { .banner .title-row > .chip { padding: 4px; } .banner .title-row > .chip > .chip-text { display: none; } }
  @container gh-banner (max-width: 340px) { .gh-scene { width: 172px; height: 60px; } }
  /* Narrow card: no room for the desk beside the text, the wall and the strip stay. */
  @container gh-banner (max-width: 300px) { .gh-scene { display: none; } .htext { right: 36px; } }
`;
