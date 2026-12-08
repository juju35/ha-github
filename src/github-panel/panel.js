// ── End of the folded top bar ──
import { GITHUB_PANEL_MAX_BRANCH_AGE, GITHUB_PANEL_MAX_REFRESH, GITHUB_PANEL_MAX_TOPICS, GITHUB_PANEL_MIN_REFRESH, GITHUB_PANEL_OWNED_SORTS, GITHUB_PANEL_OWNED_TODO, GITHUB_PANEL_PROTECTION_DEFAULTS, GITHUB_PANEL_PROTECTIONS, GITHUB_PANEL_SORTS, GITHUB_PANEL_TABS } from "./core.js";
import { GITHUB_PANEL_ICONS, GITHUB_PANEL_LATEST, GITHUB_PANEL_REPO_STATS, GITHUB_PANEL_SCENE, GITHUB_PANEL_STRINGS, GITHUB_PANEL_USER_STATS, githubPanelEsc, githubPanelHideMode, githubPanelIcon, githubPanelKeepView, githubPanelSetHtml } from "./helpers.js";
import { githubPanelFold } from "./fold.js";

// Contrast (ha-* charter: soft-shadowed cards): the cards stand out from the page and their rows from the cards, in a
// light theme (deeper soft shadow, rows tinted from the text colour) as in a dark one (cards raised a step with a thin
// edge). An adopted stylesheet, so it survives every render and comes after the panel's own styles.
const HA_PANEL_CONTRAST_CSS = `:host { --ha-card-box-shadow:0 1px 3px rgba(31,35,40,.10), 0 12px 30px rgba(47,111,222,.16); --secondary-background-color:color-mix(in srgb, var(--primary-text-color, #1f2328) 7%, var(--card-background-color, #fff)); --gh-sec:var(--secondary-background-color); }
:host(.contrast-dark) { --card-background-color:color-mix(in srgb, #fff 12%, var(--primary-background-color, #111)); --ha-card-background:var(--card-background-color); --secondary-background-color:color-mix(in srgb, #fff 19%, var(--primary-background-color, #111)); --ha-card-box-shadow:inset 0 0 0 1px rgba(255,255,255,.08), 0 10px 26px rgba(0,0,0,.45); }
.box, .card { box-shadow:var(--ha-card-box-shadow); }`;

/** Applies the contrast stylesheet once the shadow root exists, and follows Home Assistant's dark mode. */
function haPanelContrast(el, hass) {
  el.classList?.toggle("contrast-dark", Boolean(hass?.themes?.darkMode));
  const root = el.shadowRoot;
  if (el._contrastSheet) return;
  if (!root) {
    // The shadow root comes with the first render: try again right after it
    setTimeout(() => el.shadowRoot && !el._contrastSheet && haPanelContrast(el, hass), 0);
    return;
  }
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HA_PANEL_CONTRAST_CSS);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    el._contrastSheet = sheet;
  } catch (_err) {
    // No constructable stylesheet (tests): the panel keeps its own styles
  }
}

export class GitHubPanel extends HTMLElement {
  static STYLE = `
    :host { display:block; min-height:100%; background:var(--primary-background-color); color:var(--primary-text-color);
            --gh-accent:#8957e5; --tone-good:var(--success-color, #43a047); --tone-warn:var(--warning-color, #ffa600); --tone-bad:var(--error-color, #db4437); }
    .i { width:18px; height:18px; fill:currentColor; flex:none; }
    /* The top bar: the desk banner across the page (title, status, Refresh / GitHub / settings in its corner), as
       on the ENT ONE panel; the tabs under it, on the page background, sticky */
    .topbar .banner { height:90px; }
    .topbar .bhead { padding:0 8px; right:calc(min(360px, 44%) + 150px); }
    .topbar .bname { font-size:20px; }
    .topbar .hmenu { flex:none; color:inherit; }
    .topbar .scene { right:150px; }
    .hacts { position:absolute; z-index:2; top:calc((100% - 10px) / 2 - 17px); right:12px; display:flex; gap:6px; }
    .hacts > * { all:unset; cursor:pointer; box-sizing:border-box; width:34px; height:34px; border-radius:50%; display:grid; place-items:center;
                 color:#33506b; background:rgba(255,255,255,.55); box-shadow:inset 0 0 0 1px rgba(255,255,255,.7); }
    .hacts > *:hover { background:rgba(255,255,255,.82); }
    .hacts > *:focus-visible { outline:2px solid var(--gh-accent); outline-offset:1px; }
    .hacts > *[disabled] { opacity:.6; cursor:default; }
    .night .hacts > * { color:#fff; background:rgba(255,255,255,.12); box-shadow:inset 0 0 0 1px rgba(255,255,255,.2); }
    .hacts .i { width:20px; height:20px; }
    .hacts .spin .i { animation:gh-spin 1s linear infinite; }
    @keyframes gh-spin { to { transform:rotate(360deg); } }
    @media (max-width: 600px) { .topbar .scene { display:none; } .topbar .bhead { right:150px; } }
    .tabs { display:flex; align-items:center; gap:4px; padding:0 12px; overflow-x:auto; background:var(--primary-background-color);
            border-bottom:1px solid var(--divider-color, rgba(0,0,0,.12)); position:sticky; top:0; z-index:2; }
    .tab { background:none; border:none; border-bottom:2px solid transparent; color:var(--secondary-text-color); padding:12px 12px 10px; font:inherit;
           font-size:14px; font-weight:500; cursor:pointer; white-space:nowrap; }
    .tab:hover { color:var(--primary-text-color); }
    .tab:focus-visible { outline:2px solid var(--primary-color); outline-offset:-2px; }
    .tab.active { color:var(--primary-text-color); border-bottom-color:var(--gh-accent); }
    /* Top bar hidden (Settings): the tabs alone at the top; the menu button stays where Home Assistant shows it
       (narrow screen or sidebar hidden), at the start of the tabs */
    :host([bare]) .topbar { display:none; }
    .tabmenu { display:none; color:var(--primary-text-color); align-self:center; margin-inline-end:4px; }
    :host([bare][menu]) .tabmenu { display:flex; }
    /* Count badge on the Issues and Pull requests tabs */
    .tab .badge { display:inline-block; margin-inline-start:6px; min-width:18px; padding:0 5px; border-radius:9px; font-size:11px; box-sizing:border-box;
                  line-height:18px; text-align:center; font-weight:500; vertical-align:middle;
                  color:color-mix(in srgb, var(--gh-accent) 60%, var(--primary-text-color)); background:color-mix(in srgb, var(--gh-accent) 16%, transparent); }
    /* A tab's header in its first card (the illustration is in the top bar now) */
    .thead { display:flex; align-items:center; gap:12px; padding:12px 16px 0; min-width:0; }
    .thead .badge-ic { background:color-mix(in srgb, var(--tone, var(--gh-accent)) 14%, transparent); box-shadow:none; }
    .thead .bsub { color:var(--secondary-text-color); }
    /* Settings: the tab's header inside the first card, over its first group */
    .sethead { padding-bottom:10px; margin-bottom:2px; border-bottom:1px solid var(--divider-color, rgba(127,127,127,.2)); }
    .sethead .thead { padding:0; }
    .thead .stpill { background:color-mix(in srgb, var(--c) 15%, transparent); color:color-mix(in srgb, var(--c) 55%, var(--primary-text-color)); }
    /* Repository filter: the repositories with open items only, the busiest first; the rest behind "+ N more" */
    .more { position:relative; }
    .more > summary { list-style:none; } .more > summary::-webkit-details-marker { display:none; }
    .more > summary.chip { border-style:dashed; border-color:var(--divider-color, rgba(127,127,127,.4)); }
    .more .pop { position:absolute; z-index:3; top:calc(100% + 6px); left:0; width:300px; max-height:320px; overflow:auto; padding:8px; box-sizing:border-box;
                 background:var(--card-background-color, #fff); border:1px solid var(--divider-color, rgba(127,127,127,.3)); border-radius:12px;
                 box-shadow:0 8px 24px rgba(0,0,0,.14); display:flex; flex-direction:column; gap:2px; }
    .more .pop .search { margin-bottom:4px; }
    .more .pop .chip { justify-content:space-between; border-radius:8px; min-height:32px; }
    .more .pop .chip[hidden] { display:none; }
    main { max-width:1040px; margin:0 auto; padding:16px; box-sizing:border-box; }
    section[hidden] { display:none; }
    .box { background:var(--card-background-color, #fff); border-radius:var(--ha-card-border-radius, 12px);
           border:1px solid var(--divider-color, rgba(127,127,127,.2)); padding:14px 16px; display:flex; flex-direction:column; gap:12px; }
    .note { font-size:14px; color:var(--secondary-text-color); }
    .note.warn { color:color-mix(in srgb, var(--tone-warn) 50%, var(--primary-text-color)); }
    .note.bad { color:color-mix(in srgb, var(--tone-bad) 50%, var(--primary-text-color)); }
    .note.good { color:color-mix(in srgb, var(--tone-good) 50%, var(--primary-text-color)); }
    .head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .head .sum { flex:1 1 160px; font-size:14px; color:var(--secondary-text-color); }
    .search { flex:1 1 160px; display:flex; align-items:center; border-radius:8px; border:1px solid var(--divider-color, rgba(127,127,127,.3));
              background:var(--secondary-background-color, rgba(127,127,127,.08)); }
    .search:focus-within, .field:focus-within { border-color:var(--gh-accent); }
    .search input, .field input { flex:1; min-width:0; border:0; outline:0; background:none; color:inherit; font:inherit; font-size:14px; padding:8px 10px; }
    /* Buttons: outlined or tinted, never filled */
    .act { display:inline-flex; align-items:center; gap:6px; cursor:pointer; font:inherit; font-size:13px; font-weight:500; padding:6px 12px;
           border-radius:16px; color:var(--gh-accent); background:none; border:1px solid color-mix(in srgb, var(--gh-accent) 50%, transparent); white-space:nowrap; }
    .act .i { width:16px; height:16px; }
    .act:hover:not([disabled]) { background:color-mix(in srgb, var(--gh-accent) 12%, transparent); }
    .act.quiet { color:var(--secondary-text-color); border-color:var(--divider-color, rgba(127,127,127,.3)); }
    .act.bad { color:color-mix(in srgb, var(--tone-bad) 50%, var(--primary-text-color)); border-color:color-mix(in srgb, var(--tone-bad) 45%, transparent); }
    .act[disabled] { opacity:.5; cursor:default; }
    .act:focus-visible, .tab:focus-visible, a:focus-visible, input:focus-visible { outline:2px solid var(--gh-accent); outline-offset:1px; }
    .list { display:flex; flex-direction:column; }
    .row { display:flex; align-items:center; gap:10px; padding:8px 0; border-top:1px solid var(--divider-color, rgba(127,127,127,.15)); min-height:36px; }
    .row:first-child { border-top:0; }
    .row > .i { color:var(--secondary-text-color); }
    .row .n { flex:1; min-width:0; font-size:14px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .row .chip { font-size:11px; font-weight:500; padding:2px 8px; border-radius:12px; flex:none;
                 color:color-mix(in srgb, var(--tone-good) 50%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-good) 15%, transparent); }
    .row .chip { display:inline-flex; align-items:center; gap:3px; }
    /* Same width for Follow and Stop following, so the links line up */
    .row > .act { min-width:9.5em; justify-content:center; }
    .row .chip .i { width:12px; height:12px; }
    .row .pick-repo { appearance:none; width:18px; height:18px; margin:0; flex:none; cursor:pointer; border-radius:4px; display:grid; place-items:center;
           border:2px solid var(--secondary-text-color); background:none; }
    .row .pick-repo:checked { border-color:var(--gh-accent); background:var(--gh-accent); }
    .row .pick-repo:checked::after { content:""; width:5px; height:9px; margin-top:-2px; border:solid var(--card-background-color, #fff); border-width:0 2px 2px 0; transform:rotate(45deg); }
    .row .pick-repo[disabled] { opacity:.5; cursor:default; }
    .row .link { display:grid; place-items:center; width:28px; height:28px; border-radius:50%; color:var(--secondary-text-color); flex:none; }
    .row .link:hover { background:color-mix(in srgb, var(--secondary-text-color) 15%, transparent); }
    .row .link .i { width:16px; height:16px; }
    /* A followed repository: its name folds and unfolds the card's details (chevron right folded, down unfolded) */
    .fold { all:unset; flex:1; min-width:0; display:flex; align-items:center; gap:8px; cursor:pointer; border-radius:6px; }
    .fold:focus-visible { outline:2px solid var(--gh-accent); outline-offset:2px; }
    .fold > .i { color:var(--secondary-text-color); transition:transform .15s; }
    .row.open .fold > .i { transform:rotate(90deg); }
    .totals { display:flex; align-items:center; gap:12px; margin-top:2px; }
    .totals:empty { display:none; }
    .totals > span { display:inline-flex; align-items:center; gap:3px; }
    .totals .i { width:14px; height:14px; color:#e3a008; }
    .account-slot.on { border-top:1px solid var(--divider-color, rgba(127,127,127,.15)); padding-top:8px; }
    .info { display:inline-flex; align-items:center; gap:10px; font-size:12px; color:var(--secondary-text-color); flex:none; }
    .info > span { display:inline-flex; align-items:center; gap:3px; }
    .info .i { width:14px; height:14px; }
    .info .star .i { color:#e3a008; } .info .ok .i { color:var(--tone-good); } .info .tag .i { color:var(--gh-accent); } .info .dl .i { color:#3b82f6; }
    /* Total downloads of the followed repositories, at the foot of the Repositories tab */
    .dl-total { display:flex; align-items:center; gap:6px; font-size:13px; color:var(--secondary-text-color); }
    .dl-total:empty { display:none; }
    .dl-total:not(:empty) { border-top:1px solid var(--divider-color, rgba(127,127,127,.15)); padding-top:10px; margin-top:2px; }
    .dl-total .i { width:16px; height:16px; color:#3b82f6; }
    .detail { padding:4px 0 12px 26px; }
    /* The unfolded repository and the account, drawn by the panel as the GitHub Card draws them: counter tiles,
       latest activity rows (each opens its more-info), links to GitHub as round icon buttons (never filled) */
    .dt { display:flex; flex-direction:column; gap:8px; container:gh-dt / inline-size;
          --dt-blue:#18bcf2; --dt-star:#e3a008; --dt-green:#2da44e; --dt-purple:#8957e5; }
    .dt .c-star { --c:var(--dt-star); } .dt .c-blue { --c:var(--dt-blue); } .dt .c-green { --c:var(--dt-green); } .dt .c-purple { --c:var(--dt-purple); }
    .dt [role="button"] { cursor:pointer; }
    .dt [role="button"]:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:-2px; }
    .dt-tiles { display:grid; grid-template-columns:repeat(auto-fill, minmax(124px, 1fr)); gap:6px; }
    .dt-tile { display:flex; align-items:center; gap:8px; padding:6px 10px; border-radius:10px; min-width:0;
               background:var(--secondary-background-color, rgba(127,127,127,.08)); }
    .dt-tile > .i { color:var(--c, var(--dt-blue)); width:16px; height:16px; }
    .dt-tile > div { min-width:0; }
    .dt-tile .k { font-size:11px; color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .dt-tile .v { font-size:14px; font-weight:500; }
    .dt-link { flex:none; display:grid; place-items:center; width:24px; height:24px; border-radius:50%; color:var(--secondary-text-color); }
    .dt-link .i { width:14px; height:14px; }
    .dt-link:hover { background:color-mix(in srgb, var(--secondary-text-color) 16%, transparent); color:var(--primary-text-color); }
    .dt-latest { display:flex; flex-direction:column; gap:2px; }
    .dt-row { display:grid; grid-template-columns:18px minmax(0, max-content) minmax(0, 1fr) auto; align-items:center; gap:8px; font-size:13px; min-height:26px; }
    .dt-row > .i { color:var(--secondary-text-color); }
    .dt-row .k { color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .dt-row .v { min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .dt-row .v small { color:var(--secondary-text-color); font-size:11px; margin-left:4px; }
    .dt-sec { display:flex; align-items:center; gap:6px; font-size:12px; font-weight:500; color:var(--secondary-text-color); margin:4px 0 2px; }
    .dt-sec > .i { width:16px; height:16px; }
    .dt-sec .label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    @container gh-dt (max-width: 300px) { .dt-row { grid-template-columns:18px minmax(0, 1fr) auto; } .dt-row .k { display:none; } }
    @media (max-width: 600px) { .info .tag, .info .ok:nth-child(3) { display:none; } .detail { padding-left:0; } }
    /* Confirmation in place of the row, like the card popups (at the top of what they act on) */
    .confirm { flex-direction:column; align-items:stretch; gap:8px; padding:10px 12px; margin:4px 0; border-radius:10px;
               border:1px solid color-mix(in srgb, var(--tone-bad) 45%, transparent); background:color-mix(in srgb, var(--tone-bad) 8%, transparent); }
    .confirm .b { display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap; }
    /* Narrow (phone): the name keeps the line, the chip goes */
    @media (max-width: 420px) { .row .chip { display:none; } }
    /* Narrow list (phone): the name takes the whole first line; counters, link and button wrap to a second line */
    .list { container-type:inline-size; }
    @container (max-width: 560px) {
      .row:not(.confirm) { flex-wrap:wrap; row-gap:6px; }
      .row .fold { flex:1 1 calc(100% - 38px); }
      .row > .n { flex:1 1 calc(100% - 94px); }
      .row .link { order:1; }
      .row .info { order:2; flex:1 1 0; min-width:0; overflow:hidden; padding-left:26px; }
      .row .info .tag { display:none; }
      .row > .act { order:3; min-width:0; padding:5px 12px; margin-left:auto; }
    }
    .form { display:flex; flex-direction:column; gap:14px; }
    .ctl { display:flex; flex-direction:column; gap:4px; }
    .ctl > span { font-size:12px; color:var(--secondary-text-color); }
    .ctl small, .toggle small { font-size:11px; color:var(--secondary-text-color); }
    .field { display:flex; border-radius:8px; border:1px solid var(--divider-color, rgba(127,127,127,.3)); background:var(--secondary-background-color, rgba(127,127,127,.08)); }
    .toggle { display:flex; align-items:center; gap:12px; cursor:pointer; }
    .toggle > div { flex:1; display:flex; flex-direction:column; gap:2px; font-size:14px; }
    .toggle input { width:18px; height:18px; accent-color:var(--gh-accent); }
    .bar { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    /* Issues and pull requests: one line per item, its repository, number, author and age under the title */
    .head .pick[data-sort] { flex:0 0 auto; }
    .pick { flex:0 1 240px; min-width:0; border-radius:8px; border:1px solid var(--divider-color, rgba(127,127,127,.3)); padding:7px 8px;
            background:var(--secondary-background-color, rgba(127,127,127,.08)); color:inherit; font:inherit; font-size:14px; }
    .item { display:flex; gap:10px; align-items:flex-start; padding:10px 0; border-top:1px solid var(--divider-color, rgba(127,127,127,.15));
            color:inherit; text-decoration:none; }
    .item:first-child { border-top:0; }
    .item:hover .t { color:var(--gh-accent); }
    .item > .i { margin-top:2px; color:var(--tone-good); }
    .item.draft > .i { color:var(--secondary-text-color); }
    .item .body { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
    .item .t { font-size:14px; font-weight:500; overflow-wrap:anywhere; }
    .item .m { font-size:12px; color:var(--secondary-text-color); display:flex; flex-wrap:wrap; gap:4px 10px; align-items:center; }
    .item .m .i { width:14px; height:14px; }
    .item .m span { display:inline-flex; align-items:center; gap:3px; }
    .lbl { font-size:11px; font-weight:500; padding:1px 8px; border-radius:10px; border:1px solid color-mix(in srgb, var(--c) 60%, transparent);
           color:color-mix(in srgb, var(--c) 55%, var(--primary-text-color)); background:color-mix(in srgb, var(--c) 14%, transparent); }
    .rev { font-size:11px; font-weight:500; padding:1px 8px; border-radius:10px; }
    /* Repositories: a repository of another account added by its name or address */
    .addrepo { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .addrepo .ctl-l { font-size:13px; flex-basis:100%; color:var(--secondary-text-color); }
    .addrepo .field { flex:1 1 260px; display:flex; align-items:center; gap:6px; }
    .addrepo .field .i { width:16px; height:16px; color:var(--secondary-text-color); flex:none; }
    .addrepo .note { flex-basis:100%; }
    /* My repositories: a row's flags (followed, private, fork, archived), an archived repository dimmed */
    .row .flag { flex:none; white-space:nowrap; }
    .row.dim .who { opacity:.7; }
    .row[hidden], .detail[hidden], .note[hidden] { display:none; }
    /* An unfolded repository of My repositories: its open pull requests and issues under its details */
    .ritems { display:flex; flex-direction:column; gap:10px; margin-top:10px; }
    .rsec { display:flex; flex-direction:column; gap:6px; }
    .rhead { display:flex; align-items:center; gap:6px; margin:0; font-size:12px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:var(--secondary-text-color); }
    .rhead .i { width:16px; height:16px; }
    .more-gh { align-self:flex-start; font-size:12.5px; color:var(--gh-accent); text-decoration:none; }
    .more-gh:hover { text-decoration:underline; }
    @media (max-width: 600px) { .row .flag.muted { display:none; } }
    .rev.good { color:color-mix(in srgb, var(--tone-good) 50%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-good) 15%, transparent); }
    .rev.warn { color:color-mix(in srgb, var(--tone-warn) 50%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-warn) 15%, transparent); }
    .rev.bad { color:color-mix(in srgb, var(--tone-bad) 50%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-bad) 15%, transparent); }
    .rev.muted { color:var(--secondary-text-color); background:var(--secondary-background-color, rgba(127,127,127,.12)); }
    /* ── The cards' charter (as the ha-* cards and the System Hub / Cameras panels): a header card per tab with its
       illustrated banner, then lists under an uppercase title, their rows filled and rounded with a round tinted icon,
       counters as small pills, pill buttons, the project's purple as accent ── */
    :host { --gh-sec:color-mix(in srgb, var(--primary-text-color) 6%, var(--card-background-color, #fff)); --gh-ink:color-mix(in srgb, var(--gh-accent) 70%, var(--primary-text-color)); }
    main { max-width:1180px; }
    section > div { display:flex; flex-direction:column; gap:12px; }
    .card { background:var(--ha-card-background, var(--card-background-color, #fff)); border-radius:var(--ha-card-border-radius, 12px); overflow:hidden;
            border:var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, rgba(127,127,127,.2))); box-shadow:var(--ha-card-box-shadow, none); }
    .card[hidden] { display:none; }
    .card.list { padding:12px 16px 14px; display:flex; flex-direction:column; gap:8px; }
    .cbody { padding:12px 16px 16px; display:flex; flex-direction:column; gap:10px; }
    .cbody:empty { display:none; }
    .lhead { display:flex; align-items:center; gap:8px; flex-wrap:wrap; min-height:36px; }
    .pick-acts { display:contents; }
    .lname { flex:1 1 140px; margin:0; font-size:12px; font-weight:500; letter-spacing:.05em; text-transform:uppercase; color:var(--secondary-text-color); }
    .rows { display:flex; flex-direction:column; gap:6px; container-type:inline-size; }
    .grow { flex:1; }
    /* Banner */
    .banner { position:relative; height:90px; overflow:hidden; background:#f2efe9; color:#1f2328; --gh-muted:#5d6670; container-type:inline-size; }
    .banner.night { background:#2a2b33; color:#fff; --gh-muted:rgba(255,255,255,.78); }
    .scene { position:absolute; right:20px; bottom:10px; width:min(360px, 44%); height:80px; }
    .ground { position:absolute; left:0; right:0; bottom:0; height:10px; background:repeating-linear-gradient(90deg, #c99a6b 0 38px, #b98a5c 38px 40px); box-shadow:inset 0 2px 0 #a97c50; }
    .night .ground { background:repeating-linear-gradient(90deg, #4a3a2c 0 38px, #3e3024 38px 40px); box-shadow:inset 0 2px 0 #5a4634; }
    .s-mon { fill:#2d3440; } .night .s-mon { fill:#0f141b; }
    .s-scr { fill:#f8f9fb; } .night .s-scr { fill:#1e2733; }
    .s-desk { fill:#a97c50; } .night .s-desk { fill:#5a4634; }
    .s-deskd { fill:#8f6743; } .night .s-deskd { fill:#46362a; }
    .s-mug { fill:#fff; stroke:#c9ced4; } .night .s-mug { fill:#d8dce2; stroke:#aab1bb; }
    .s-handle { stroke:#c9ced4; } .night .s-handle { stroke:#aab1bb; }
    .s-pot { fill:#d08a5a; } .night .s-pot { fill:#7a4f34; }
    .s-leaf { fill:#6aa56a; transform-box:fill-box; transform-origin:50% 100%; animation:gh-sway 4s ease-in-out infinite; } .night .s-leaf { fill:#3f6e46; }
    .s-pulse { animation:gh-pulse 1.6s ease-in-out infinite; }
    @keyframes gh-sway { 0%, 100% { transform:rotate(-4deg); } 50% { transform:rotate(4deg); } }
    @keyframes gh-pulse { 50% { opacity:.25; } }
    @media (prefers-reduced-motion: reduce) { .scene * { animation:none !important; } }
    .bhead { position:absolute; left:0; top:0; bottom:10px; right:calc(min(360px, 44%) + 28px); padding:0 16px; display:flex; align-items:center; gap:12px; min-width:0; }
    .badge-ic { width:40px; height:40px; flex:none; border-radius:50%; display:grid; place-items:center; color:var(--tone, var(--gh-accent));
                background:rgba(255,255,255,.62); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--tone, var(--gh-accent)) 24%, transparent); }
    .badge-ic .i { width:24px; height:24px; }
    .night .badge-ic { background:rgba(255,255,255,.12); color:color-mix(in srgb, var(--tone, var(--gh-accent)) 72%, #fff); box-shadow:inset 0 0 0 1px rgba(255,255,255,.14); }
    .btitles { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
    .brow { display:flex; align-items:center; flex-wrap:wrap; gap:4px 8px; min-width:0; }
    .bname { font-size:16px; font-weight:500; line-height:1.25; white-space:nowrap; }
    .bsub { font-size:13px; line-height:18px; color:var(--gh-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .stpill { display:inline-flex; align-items:center; gap:4px; padding:1px 8px; border-radius:12px; font-size:11px; font-weight:500; line-height:16px; white-space:nowrap;
              --c:var(--gh-accent); background:color-mix(in srgb, var(--c) 18%, rgba(255,255,255,.78)); color:color-mix(in srgb, var(--c) 45%, #0d2a45); }
    .stpill::before { content:""; width:7px; height:7px; border-radius:50%; background:var(--c); }
    .stpill.good { --c:var(--tone-good); } .stpill.warn { --c:var(--tone-warn); } .stpill.bad { --c:var(--tone-bad); } .stpill.muted { --c:#8a96a6; }
    .night .stpill { background:color-mix(in srgb, var(--c) 30%, rgba(8,18,38,.55)); color:color-mix(in srgb, var(--c) 35%, #fff); }
    @container (max-width:420px) { .scene { display:none; } .bhead { right:0; } }
    /* Tiles and rows */
    .kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:8px; }
    .tile { display:flex; align-items:center; gap:10px; min-height:56px; padding:8px 10px 8px 8px; border-radius: 10px; background:var(--gh-sec); box-sizing:border-box; min-width:0; }
    .kv { display:flex; flex-direction:column; min-width:0; }
    .kv b { font-size:17px; font-weight:500; line-height:1.2; }
    .kv span { font-size:12px; color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .ic { width:40px; height:40px; flex:none; border-radius:50%; display:grid; place-items:center; color:var(--primary-text-color);
          background:color-mix(in srgb, var(--secondary-text-color) 14%, transparent); }
    .ic .i { width:20px; height:20px; }
    .ic.acc { color:var(--gh-ink); background:color-mix(in srgb, var(--gh-accent) 16%, transparent); }
    .ic.good { color:color-mix(in srgb, var(--tone-good) 70%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-good) 16%, transparent); }
    .ic.gold { color:#9a6b00; background:rgba(232,168,0,.18); }
    .ic.blue { color:color-mix(in srgb, #3b82f6 75%, var(--primary-text-color)); background:color-mix(in srgb, #3b82f6 16%, transparent); }
    .row { border-top:0; padding:8px 10px 8px 8px; min-height:56px; border-radius:12px; background:var(--gh-sec); box-sizing:border-box; border:1px solid transparent; }
    .row.open { border-color:color-mix(in srgb, var(--gh-accent) 40%, transparent); }
    .row.sel { background:color-mix(in srgb, var(--gh-accent) 9%, var(--gh-sec)); border-color:color-mix(in srgb, var(--gh-accent) 26%, transparent); }
    .row.confirm { border-color:color-mix(in srgb, var(--tone-bad) 45%, transparent); background:color-mix(in srgb, var(--tone-bad) 8%, var(--gh-sec)); margin:0; }
    .who { all:unset; flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; cursor:default; }
    button.who { cursor:pointer; border-radius:6px; }
    button.who:focus-visible { outline:2px solid var(--gh-accent); outline-offset:2px; }
    .who .n { font-size:14px; font-weight:500; flex:none; }
    .who .s { font-size:12px; color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .chev { all:unset; width:28px; height:36px; flex:none; display:grid; place-items:center; cursor:pointer; color:var(--secondary-text-color); border-radius:6px; }
    .chev .i { transition:transform .15s; }
    .row.open .chev .i { transform:rotate(90deg); }
    .chev:focus-visible { outline:2px solid var(--gh-accent); }
    .info { gap:6px; flex-wrap:wrap; justify-content:flex-end; }
    .info > span { height:24px; padding:0 8px; border-radius:12px; font-size:12px; font-weight:500; color:var(--primary-text-color); background:var(--card-background-color, #fff); }
    .info .star { color:#9a6b00; } .info .ok { color:color-mix(in srgb, var(--tone-good) 70%, var(--primary-text-color)); }
    .info .pr, .info .tag { color:var(--gh-ink); } .info .dl { color:color-mix(in srgb, #3b82f6 75%, var(--primary-text-color)); }
    .info .i, .info .star .i, .info .ok .i, .info .tag .i, .info .dl .i { color:inherit; }
    .row .link { width:36px; height:36px; background:var(--card-background-color, #fff); color:var(--primary-text-color); }
    .row .link:hover { color:var(--gh-ink); background:var(--card-background-color, #fff); }
    .detail { padding:0 0 4px 38px; }
    /* Pill buttons, tinted, never filled */
    .act { min-height:36px; box-sizing:border-box; padding:0 14px; border-radius:18px; border:0; color:var(--gh-ink); background:color-mix(in srgb, var(--gh-accent) 14%, transparent); }
    .act:hover:not([disabled]) { background:color-mix(in srgb, var(--gh-accent) 22%, transparent); }
    .act.quiet { color:var(--primary-text-color); background:var(--gh-sec); }
    .act.quiet:hover:not([disabled]) { background:color-mix(in srgb, var(--primary-text-color) 10%, var(--card-background-color, #fff)); }
    .row .act.quiet { background:var(--card-background-color, #fff); }
    .act.bad { color:color-mix(in srgb, var(--tone-bad) 60%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-bad) 14%, transparent); }
    .row > .act { min-width:0; }
    .search { flex:0 1 260px; min-width:160px; height:36px; border:0; border-radius:18px; padding:0 4px 0 12px; gap:6px; color:var(--secondary-text-color); background:var(--gh-sec); }
    .search .i { width:16px; height:16px; }
    .search:focus-within { box-shadow:inset 0 0 0 2px var(--gh-accent); }
    .search input { padding:8px 6px; color:var(--primary-text-color); }
    .seg { display:inline-flex; flex-wrap:wrap; gap:2px; padding:3px; border-radius:18px; background:var(--gh-sec); }
    .seg button { border:0; background:none; cursor:pointer; font:inherit; font-size:12.5px; font-weight:500; padding:6px 12px; border-radius:15px; color:var(--secondary-text-color); }
    .seg button[aria-pressed="true"] { background:var(--card-background-color, #fff); color:var(--gh-ink); box-shadow:0 1px 2px rgba(0,0,0,.14); }
    .seg button:focus-visible, .chip:focus-visible { outline:2px solid var(--gh-accent); outline-offset:1px; }
    .chips { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
    /* Branches: the date and age of the last commit, the select-all box */
    .row .bdate { cursor:default; min-height:24px; font-size:12px; font-variant-numeric:tabular-nums; background:var(--gh-sec); }
    .row a.rev { text-decoration:none; display:inline-flex; align-items:center; gap:3px; }
    .ball { display:inline-flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; }
    /* New repository: the topics typed as chips (not buttons), the result next to the Create button */
    .ctopics:empty { display:none; }
    .ctopics .chip { cursor:default; min-height:26px; font-size:12px; background:var(--gh-sec); }
    .cnote { display:flex; flex-direction:column; gap:2px; min-width:0; }
    .cnote a { color:var(--gh-accent); font-weight:600; }
    .chip { display:inline-flex; align-items:center; gap:6px; min-height:34px; padding:0 12px; border-radius:17px; border:1px solid transparent; cursor:pointer;
            font:inherit; font-size:13px; font-weight:500; color:var(--primary-text-color); background:var(--gh-sec); }
    .chip em { font-style:normal; font-size:11.5px; opacity:.7; }
    .chip[aria-pressed="true"] { color:var(--gh-ink); background:color-mix(in srgb, var(--gh-accent) 14%, transparent); border-color:color-mix(in srgb, var(--gh-accent) 35%, transparent); }
    .row .pick-repo { width:20px; height:20px; border-radius:6px; border-color:#9aa3ae; }
    /* Issues and pull requests: a row per item */
    a.row.item { gap:10px; align-items:center; text-decoration:none; color:inherit; }
    a.row.item:hover { background:color-mix(in srgb, var(--gh-accent) 7%, var(--gh-sec)); }
    a.row.item:hover .n { color:var(--gh-ink); }
    .item .who .n { white-space:normal; overflow-wrap:anywhere; }
    .item .who .s { white-space:normal; }
    .item .cnt { display:flex; flex-wrap:wrap; gap:6px; justify-content:flex-end; max-width:45%; flex:none; }
    .item .cnt .com { display:inline-flex; align-items:center; gap:3px; height:22px; padding:0 8px; border-radius:11px; font-size:12px; background:var(--card-background-color, #fff); color:var(--secondary-text-color); }
    .item .cnt .com .i { width:13px; height:13px; }
    .rev, .lbl { display:inline-flex; align-items:center; gap:4px; font-size:11.5px; line-height:16px; padding:3px 9px; border-radius:12px; white-space:nowrap; }
    .rev::before { content:""; width:7px; height:7px; border-radius:50%; background:currentColor; opacity:.85; }
    .rev.muted { background:var(--card-background-color, #fff); }
    @container (max-width:600px) {
      .row:not(.confirm):not(.item) { flex-wrap:wrap; row-gap:6px; }
      .row .who { flex:1 1 calc(100% - 120px); }
      .row .info { order:2; flex:1 1 100%; justify-content:flex-start; padding-left:38px; }
      .row .info .tag { display:none; }
      .item .cnt { max-width:none; flex:1 1 100%; justify-content:flex-start; order:2; padding-left:50px; }
      a.row.item { flex-wrap:wrap; }
      .detail { padding-left:0; }
    }
    /* Settings: switches, the refresh interval as a segmented choice, the save bar */
    .toggle.row { cursor:pointer; gap:12px; }
    .toggle .who { cursor:pointer; }
    .toggle .who small { font-size:12px; color:var(--secondary-text-color); }
    .toggle.row > .seg { flex:none; flex-direction:row; flex-wrap:nowrap; gap:2px; font-size:inherit; background:color-mix(in srgb, var(--primary-text-color) 7%, transparent); }
    input.sw { appearance:none; -webkit-appearance:none; width:40px; height:24px; margin:0; flex:none; border-radius:12px; position:relative; cursor:pointer;
               background:color-mix(in srgb, var(--secondary-text-color) 45%, transparent); transition:background .15s; }
    input.sw::after { content:""; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%; background:#fff; box-shadow:0 1px 2px rgba(0,0,0,.25); transition:left .15s; }
    input.sw:checked { background:var(--gh-accent); }
    input.sw:checked::after { left:19px; }
    input.sw:focus-visible { outline:2px solid var(--gh-accent); outline-offset:2px; }
    .interval { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
    .interval .field { width:110px; flex:none; }
    .interval .ctl-l { font-size:13px; flex-basis:100%; }
    /* Notifications of My repositories without the background fetch: shown dimmed and locked */
    .rows.off .row.toggle { opacity:.55; }
    .interval small.note { flex:1 1 220px; font-size:12px; }
    .field { border:0; border-radius:10px; background:var(--gh-sec); min-height:44px; align-items:center; }
    .field:focus-within { box-shadow:inset 0 0 0 2px var(--gh-accent); }
    .savebar { padding:10px 12px; display:flex; align-items:center; gap:8px; flex-wrap:wrap; position:sticky; bottom:12px; z-index:1; }
    .savebar .note { flex:1; text-align:right; font-size:12.5px; }
  `;

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    // The counters and latest activity of the unfolded repository and of the account open their more-info dialog
    // (a click, or Enter / Space on the focused row); their GitHub links open as links.
    const moreInfo = (ev) => {
      const el = ev.target?.closest?.(".dt [data-entity]");
      if (!el || ev.target.closest("a")) return;
      if (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: el.dataset.entity }, bubbles: true, composed: true }));
    };
    this.shadowRoot.addEventListener?.("click", moreInfo);
    this.shadowRoot.addEventListener?.("keydown", moreInfo);
    this._tab = "repos";
    this._overview = null;
    this._settings = null;
    this._draft = {};
    this._query = "";
    this._busy = false;
    this._message = null; // { tone, text }
    this._confirm = null; // repository whose unfollowing is being confirmed
    this._selected = new Set(); // repositories not followed yet, ticked to follow them together
    this._items = null; // open issues and pull requests, loaded with the first of their tabs
    this._itemsBusy = false;
    this._itemRepo = ""; // repository filter of the Issues and Pull requests tabs
    this._mine = null; // my open pull requests (any repository), loaded when the My pull requests tab opens
    this._mineBusy = false;
    this._sort = "followed"; // order of the Repositories tab
    this._branches = null; // branches of my repositories, loaded when the Branches tab opens
    this._owned = null; // all my repositories with their counters, loaded when the My repositories tab opens
    this._ownedBusy = false;
    this._ownedQuery = "";
    this._ownedSort = "name";
    this._ownedOpen = null; // the unfolded repository of the My repositories tab
    this._repoItems = new Map(); // open issues and pull requests of the repositories unfolded there: name → answer
    this._branchesBusy = false;
    this._branchBusy = false; // deleting
    this._branchSel = new Set(); // ticked branches, "owner/repo\nbranch"
    this._branchQuery = "";
    this._branchConfirm = false;
    this._branchResult = null; // the last deletion's results
    this._gh = null; // the GitHub CLI on the Home Assistant host: { installed, authenticated, login, error }
    this._form = GitHubPanel.emptyForm(); // New repository
    this._creating = false;
    this._created = null; // the last creation's result, or { ok: false, error }
    try {
      const saved = localStorage.getItem("github_card.repos_sort");
      if (GITHUB_PANEL_SORTS.includes(saved)) this._sort = saved;
      const owned = localStorage.getItem("github_card.owned_sort");
      if (GITHUB_PANEL_OWNED_SORTS.includes(owned)) this._ownedSort = owned;
    } catch (_err) {
      // no storage: the default order
    }
  }

  // /github-config/<tab> opens that tab (Home Assistant sets the route; the base address is Repositories)
  set route(route) {
    const path = (route?.path || "").split("/").filter(Boolean)[0];
    const tab = GITHUB_PANEL_TABS.includes(path) && this._tabShown(path) ? path : "repos";
    if (tab !== this._tab) this._showTab(tab);
  }

  set panel(panel) {
    this._panel = panel;
    this._syncBare();
  }

  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menu) this._menu.narrow = narrow;
    if (this._tabMenu) this._tabMenu.narrow = narrow;
    this._syncBare();
  }

  // The top bar hidden as saved (Settings): for everyone, or for a user who is not an administrator; until the settings
  // arrive, the panel's registration says it, so the bar is never shown then hidden while loading. The tabs stay.
  _bare() {
    const mode = githubPanelHideMode(this._settings?.hide_toolbar ?? this._panel?.config?.hide_toolbar);
    return mode === "all" || (mode === "non_admin" && this._hass?.user?.is_admin === false);
  }

  _syncBare() {
    this.toggleAttribute?.("bare", this._bare());
    // Where Home Assistant shows the menu button: narrow screen, or the sidebar set to always hidden
    this.toggleAttribute?.("menu", Boolean(this._narrow) || this._hass?.dockedSidebar === "always_hidden");
  }

  set hass(hass) {
    haPanelContrast(this, hass);
    const first = !this._hass;
    const before = this._lang();
    // Home Assistant sets hass on every state change of the house: the counters are redrawn only when a GitHub sensor
    // the panel shows changed, the top bar when the theme flips or its "updated … ago" line is 30 s old
    const counters = !first && this._watchedChanged(hass);
    const head = !first && (Boolean(hass?.themes?.darkMode) !== Boolean(this._hass?.themes?.darkMode) || Date.now() - (this._headAt || 0) > 30000);
    this._hass = hass;
    if (this._menu) this._menu.hass = hass;
    if (this._tabMenu) this._tabMenu.hass = hass;
    this._syncBare();
    if (counters) this._updateInfo();
    if (head) this._renderHead();
    if (first) this._start();
    else if (this._lang() !== before) this._render();
  }

  connectedCallback() {
    if (this._hass && !this._unsub) this._subscribe();
    if (!this._fold && this.shadowRoot?.querySelector?.(".topbar")) this._attachFold();
    this._watchConnection(true);
    // Back on the panel after a failed load: try again now.
    if (this._hass && this._failed) this._reload();
  }

  disconnectedCallback() {
    this._fold?.detach();
    this._fold = null;
    this._watchConnection(false);
    clearTimeout(this._retryTimer);
    if (this._unsub) {
      this._unsub.then((off) => off()).catch(() => {});
      this._unsub = null;
    }
    if (this._itemsUnsub) {
      this._itemsUnsub.then((off) => off()).catch(() => {});
      this._itemsUnsub = null;
    }
    if (this._ownedUnsub) {
      this._ownedUnsub.then((off) => off()).catch(() => {});
      this._ownedUnsub = null;
    }
  }


  // The connection back (Home Assistant restarted, the app resumed): load again, the data may have changed meanwhile.
  _watchConnection(on) {
    const connection = this._hass?.connection;
    if (!connection?.addEventListener) return;
    this._onReady ||= () => this._reload();
    connection.removeEventListener("ready", this._onReady);
    if (on) connection.addEventListener("ready", this._onReady);
  }

  // A load that failed (Home Assistant still starting, the connection dropped) is tried again after 2 s, 5 s, 15 s,
  // then every 30 s while the panel is shown, instead of leaving it empty.
  _retry(failed) {
    clearTimeout(this._retryTimer);
    this._failed = failed;
    if (!failed) {
      this._retries = 0;
      return;
    }
    const delay = [2000, 5000, 15000, 30000][Math.min(this._retries || 0, 3)];
    this._retries = (this._retries || 0) + 1;
    this._retryTimer = setTimeout(() => {
      if (this.isConnected) this._reload();
    }, delay);
  }

  async _reload() {
    this._loadFailed = false;
    await Promise.all([this._loadSettings(), this._load(), this._loadGh()]);
    // One retry for the lot, whichever failed
    this._retry(this._loadFailed);
  }
  // Full code when it has a table (sr-Latn), else its base (de-AT → de), else English
  _lang() {
    const code = this._hass?.language || "en";
    if (GITHUB_PANEL_STRINGS[code]) return code;
    const base = code.split("-")[0];
    return GITHUB_PANEL_STRINGS[base] ? base : "en";
  }

  _t(key, vars = {}) {
    let text = GITHUB_PANEL_STRINGS[this._lang()][key] ?? GITHUB_PANEL_STRINGS.en[key] ?? key;
    for (const [k, v] of Object.entries(vars)) text = text.replace(`{${k}}`, v);
    return text;
  }

  // The panel draws everything itself (the unfolded repository and the account too): no card to load.
  async _start() {
    this._render();
    this._subscribe();
    this._watchConnection(this.isConnected);
    await this._reload();
  }

  // Reload the list when the GitHub integration changes (a repository followed elsewhere, a reload)
  _subscribe() {
    if (this._unsub || !this._hass?.connection) return;
    this._unsub = this._hass.connection
      .subscribeMessage(
        (events) => {
          if (!this._busy && [].concat(events || []).some((ev) => ev?.entry?.domain === "github")) this._load();
        },
        { type: "config_entries/subscribe" },
      )
      .catch(() => () => {});
    this._subscribeItems();
    this._subscribeOwned();
  }

  // My repositories: pushed after each background fetch (when an interval is set in Settings)
  _subscribeOwned() {
    if (this._ownedUnsub || !this._hass?.connection) return;
    this._ownedUnsub = this._hass.connection
      .subscribeMessage(
        (owned) => {
          if (!owned || (owned.error && this._owned?.repositories?.length)) return;
          this._owned = owned;
          this._renderOwned();
          // The background fetch refreshed To handle too: read it from the cache
          this._loadOwnedTodo();
        },
        { type: "github_card/subscribe_owned" },
      )
      .catch(() => () => {});
  }

  // The open issues and pull requests: pushed by the background poller (the current snapshot at once, then after
  // each fetch), so the panel shows them without ever querying GitHub when a tab opens.
  _subscribeItems() {
    if (this._itemsUnsub || !this._hass?.connection) return;
    this._itemsUnsub = this._hass.connection
      .subscribeMessage(
        (items) => {
          this._items = items;
          this._itemsBusy = false;
          this._renderItems("issues");
          this._renderItems("pulls");
    this._renderHandle();
          this._updateTabBadges();
        },
        { type: "github_card/subscribe_items" },
      )
      .catch(() => () => {});
  }

  async _load() {
    try {
      this._overview = await this._hass.callWS({ type: "github_card/repositories" });
      // Known: Issues and Pull requests follow the followed repositories from now on
      this._overviewOk = true;
      // The error of a failed load goes once a load succeeds (a retry, the connection back).
      if (this._message && this._message === this._loadError) this._message = null;
    } catch (err) {
      this._message = { tone: "bad", text: this._t("error", { error: err?.message || err }) };
      this._loadError = this._message;
      this._overview = this._overview || { configured: true, followed: [], offered: [], offered_error: true };
      this._loadFailed = true;
    }
    this._syncTabs();
    this._renderRepos();
    // My repositories flags the followed ones
    if (this._owned) this._renderOwned();
  }

  async _loadSettings() {
    try {
      this._settings = (await this._hass.callWS({ type: "github_card/settings" })).settings;
    } catch (_err) {
      this._settings = this._settings || { filter: "", suggest_starred: true, ignore_archived: false, notify_issues: false, notify_pulls: false, notify_releases: false, refresh_minutes: 15 };
      this._loadFailed = true;
    }
    this._syncBare();
    this._renderSettings();
    this._renderCreate();
    this._renderBranches();
    this._renderOwned();
  }

  // ── Tabs ──

  /** Whether a tab may open (an address to it): New repository only when gh is signed in, Issues and Pull requests
   * only with followed repositories — until the status or the repositories arrive, an address to them is kept. */
  _tabShown(tab) {
    if (tab === "create") return !this._gh || Boolean(this._gh.authenticated);
    if (tab === "issues" || tab === "pulls") return !this._overviewOk || this._hasFollowed();
    return true;
  }

  /** The tabs in the row: New repository once gh is known to be signed in, Issues and Pull requests once followed
   * repositories are known (they list only the followed repositories' items). */
  _tabs() {
    return GITHUB_PANEL_TABS.filter((tab) => {
      if (tab === "create") return Boolean(this._gh?.authenticated);
      if (tab === "issues" || tab === "pulls") return Boolean(this._overviewOk) && this._hasFollowed();
      return true;
    });
  }

  _hasFollowed() {
    return Boolean(this._overview?.followed?.length);
  }

  /** The row's tabs shown or hidden as `_tabs()` says; an open tab that is no longer offered goes back to Repositories. */
  _syncTabs() {
    const shown = this._tabs();
    for (const tab of GITHUB_PANEL_TABS) {
      const button = this.shadowRoot?.getElementById?.(`tabbtn-${tab}`);
      if (button) button.hidden = !shown.includes(tab);
    }
    if (!this._tabShown(this._tab)) this._goTab("repos");
  }

  _goTab(tab, focus) {
    if (!GITHUB_PANEL_TABS.includes(tab) || !this._tabShown(tab)) return;
    this._showTab(tab, focus);
    const base = (this._panel?.url_path || "github-config").replace(/^\//, "");
    try {
      history.replaceState(history.state, "", `/${base}${tab === "repos" ? "" : `/${tab}`}`);
    } catch (_err) {
      // no history (a test, a sandboxed page): the tab still shows
    }
  }

  _showTab(tab, focus) {
    this._tab = tab;
    const root = this.shadowRoot;
    for (const button of root.querySelectorAll?.(".tab") || []) {
      const selected = button.dataset.tab === tab;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
      if (selected && focus) button.focus({ preventScroll: true });
    }
    for (const name of GITHUB_PANEL_TABS) {
      const section = root.getElementById?.(`tab-${name}`);
      if (section) section.hidden = name !== tab;
    }
    // The issues and pull requests are not fetched when their tab opens: a background poller fetches them on its
    // interval and pushes them here (see _subscribeItems).
    // My pull requests are not followed repositories, so they load the first time their tab opens (then cached).
    if (tab === "mine" && !this._mine && !this._mineBusy) this._loadMine();
    if (tab === "branches" && !this._branches && !this._branchesBusy) this._loadBranches();
    if (tab === "owned" && !this._owned && !this._ownedBusy) this._loadOwned();
  }

  _render() {
    const root = this.shadowRoot;
    const tabs = GITHUB_PANEL_TABS.map((tab) => {
      const selected = tab === this._tab;
      const count = this._tabCount(tab);
      const badge = count ? `<span class="badge" aria-hidden="true">${count}</span>` : "";
      const hidden = this._tabs().includes(tab) ? "" : " hidden";
      return `<button class="tab${selected ? " active" : ""}" role="tab" id="tabbtn-${tab}" data-tab="${tab}" aria-selected="${selected}" aria-controls="tab-${tab}" tabindex="${selected ? 0 : -1}"${hidden}>${githubPanelEsc(this._t(tab))}${badge}</button>`;
    }).join("");
    root.innerHTML = `
      <style>${GitHubPanel.STYLE}</style>
      <div class="topbar"><div class="banner${this._hass?.themes?.darkMode ? " night" : ""}">${GITHUB_PANEL_SCENE}
        <div class="bhead"><ha-menu-button class="hmenu"></ha-menu-button><div class="hinfo" style="display:contents"></div></div>
        <div class="hacts"></div></div></div>
      <div class="tabs" role="tablist"><ha-menu-button class="tabmenu"></ha-menu-button>${tabs}</div>
      <main>
        <section id="tab-repos" role="tabpanel" aria-labelledby="tabbtn-repos"><div id="repos"></div></section>
        <section id="tab-owned" role="tabpanel" aria-labelledby="tabbtn-owned"><div id="owned"></div></section>
        <section id="tab-issues" role="tabpanel" aria-labelledby="tabbtn-issues"><div id="issues"></div></section>
        <section id="tab-pulls" role="tabpanel" aria-labelledby="tabbtn-pulls"><div id="pulls"></div></section>
        <section id="tab-mine" role="tabpanel" aria-labelledby="tabbtn-mine"><div id="mine"></div></section>
        <section id="tab-branches" role="tabpanel" aria-labelledby="tabbtn-branches"><div id="branches"></div></section>
        <section id="tab-create" role="tabpanel" aria-labelledby="tabbtn-create"><div id="create"></div></section>
        <section id="tab-settings" role="tabpanel" aria-labelledby="tabbtn-settings"><div id="settings"></div></section>
      </main>`;
    this._menu = root.querySelector(".topbar ha-menu-button");
    this._renderHead();
    this._tabMenu = root.querySelector(".tabmenu");
    for (const menu of [this._menu, this._tabMenu]) {
      if (!menu) continue;
      menu.hass = this._hass;
      menu.narrow = this._narrow;
    }
    for (const button of root.querySelectorAll(".tab")) {
      button.addEventListener("click", () => this._goTab(button.dataset.tab));
      // Left and right arrows move between the tabs, as in a native tab bar
      button.addEventListener("keydown", (ev) => {
        const step = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        ev.preventDefault();
        const tabs = this._tabs();
        const i = tabs.indexOf(this._tab);
        this._goTab(tabs[(i + step + tabs.length) % tabs.length], true);
      });
    }
    this._showTab(this._tab);
    this._renderRepos();
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    this._renderMine();
    this._renderOwned();
    this._renderBranches();
    this._renderCreate();
    this._renderSettings();
    this._attachFold();
  }

  /** The top bar folds on scroll into one bar with the tabs as icon pills (see githubPanelFold). */
  _attachFold() {
    this._fold?.detach();
    const I = GITHUB_PANEL_ICONS;
    this._fold = githubPanelFold(this, {
      top: ".topbar",
      tabs: ".tabs",
      tab: ".tab:not([hidden])",
      key: (b) => b.dataset.tab,
      icons: { repos: I.code, owned: I.account, issues: I.issue, pulls: I.pr, mine: I.account, branches: I.branch, create: I.plus, settings: I.cog },
      badge: ".badge",
      name: ".topbar .bname",
      sub: ".topbar .bsub",
      icon: ".topbar .badge-ic",
      status: ".topbar .stpill",
      acts: ".topbar .hacts > *",
      accent: "var(--gh-accent)",
      menu: () => ({ hass: this._hass, narrow: this._narrow, show: this.hasAttribute("menu") }),
    });
  }

  // ── Repositories tab ──

  /** Rows to show: followed and offered repositories matching the search, followed first, then by name. */
  /**
   * Rows to show: followed and offered repositories matching the search, in the chosen order. `followed` (the
   * default): followed first, then by name; `name`: all by name; `stars`, `issues`, `pulls`: the followed ones by
   * that live counter (highest first), then the others by name, which have no counter.
   */
  _rows() {
    const o = this._overview;
    const q = this._query.trim().toLowerCase();
    const rows = [...this._followedOthers().map((name) => ({ name, followed: true })), ...o.offered.map((name) => ({ name, followed: false }))]
      .filter((r) => !q || r.name.toLowerCase().includes(q));
    const byName = (a, b) => a.name.localeCompare(b.name);
    const key = { stars: "stargazers_count", issues: "issues_count", pulls: "pulls_count" }[this._sort];
    if (this._sort === "name") return rows.sort(byName);
    if (key) {
      const n = (r) => (r.followed ? this._number(r.name, key) : null) ?? -1;
      return rows.sort((a, b) => n(b) - n(a) || Number(b.followed) - Number(a.followed) || byName(a, b));
    }
    return rows.sort((a, b) => Number(b.followed) - Number(a.followed) || byName(a, b));
  }

  /** Whether `name` is a repository of the GitHub integration's account (followed from My repositories). */
  _isMine(name) {
    const login = this._overview?.login || this._owned?.login;
    return Boolean(login) && String(name).split("/")[0].toLowerCase() === login.toLowerCase();
  }

  /** The followed repositories of other accounts: the ones the Repositories tab lists (yours are in My repositories). */
  _followedOthers() {
    return (this._overview?.followed || []).filter((name) => !this._isMine(name));
  }

  /** The GitHub sensors the panel shows (followed repositories' rows and details, the account), kept per overview. */
  _watchedIds() {
    const o = this._overview;
    if (this._watched?.overview !== o) {
      const ids = [...Object.values(o?.sensors || {}).flatMap((m) => Object.values(m)), ...Object.values(o?.account || {})];
      this._watched = { overview: o, ids };
    }
    return this._watched.ids;
  }

  /** Whether one of the shown GitHub sensors changed between the current hass and `hass` (state objects are replaced
   * on change, so an identity check is enough). */
  _watchedChanged(hass) {
    const before = this._hass?.states;
    const after = hass?.states;
    if (!before || !after) return true;
    return this._watchedIds().some((id) => before[id] !== after[id]);
  }

  /** A live counter of a followed repository (its GitHub sensor), or null. */
  _number(repo, key) {
    const s = this._hass?.states?.[this._overview?.sensors?.[repo]?.[key]];
    const v = Number(s?.state);
    return s && s.state !== "" && Number.isFinite(v) ? v : null;
  }


  /** A tab's header in its first card: its icon, title, status pill and a line under them (the illustration is the
   * panel's top bar). */
  _banner(icon, title, pill, sub, tone) {
    const esc = githubPanelEsc;
    const pillHtml = pill ? `<span class="stpill ${pill.tone || ""}" role="status">${esc(pill.text)}</span>` : "";
    return `<div class="thead"><span class="badge-ic"${tone ? ` style="--tone:${tone}"` : ""}>${githubPanelIcon(icon)}</span>
        <div class="btitles"><div class="brow"><span class="bname">${esc(title)}</span>${pillHtml}</div>${sub ? `<div class="bsub">${esc(sub)}</div>` : ""}</div></div>`;
  }

  /** The top bar across the page: GitHub, how many repositories are followed, the account and when the items were
   * fetched; Refresh, the account on GitHub and the integration as round buttons. Its menu button is kept. */
  _renderHead() {
    this._headAt = Date.now();
    const root = this.shadowRoot;
    const info = root?.querySelector?.(".topbar .hinfo");
    if (!info) return;
    const esc = githubPanelEsc;
    const o = this._overview;
    root.querySelector(".topbar .banner")?.classList.toggle("night", Boolean(this._hass?.themes?.darkMode));
    const pill = o?.configured ? `<span class="stpill" role="status">${esc(this._t("summary", { followed: o.followed.length, offered: o.offered.length }))}</span>` : "";
    const sub = [o?.login ? `github.com/${o.login}` : "", this._fetchedLine(this._items)].filter(Boolean).join(" · ");
    githubPanelSetHtml(info, `<span class="badge-ic">${githubPanelIcon("code")}</span>
      <div class="btitles"><div class="brow"><span class="bname">${esc(this._t("title"))}</span>${pill}</div>${sub ? `<div class="bsub">${esc(sub)}</div>` : ""}</div>`);
    const acts = root.querySelector(".topbar .hacts");
    const refresh = esc(this._t("refresh"));
    const cog = esc(this._t("open_integration"));
    const gh = esc(this._t("open_github"));
    const html = `<button data-action="head-refresh" class="${this._itemsBusy ? "spin" : ""}" title="${refresh}" aria-label="${refresh}"${this._itemsBusy ? " disabled" : ""}>${githubPanelIcon("refresh")}</button>
      ${o?.login ? `<a href="https://github.com/${esc(o.login)}" target="_blank" rel="noopener noreferrer" title="${gh}" aria-label="${gh}">${githubPanelIcon("open")}</a>` : ""}
      <a href="/config/integrations/integration/github" title="${cog}" aria-label="${cog}">${githubPanelIcon("cog")}</a>`;
    // Rewritten (and its button bound again) only when it changed: a state update leaves the top bar alone
    if (!githubPanelSetHtml(acts, html)) return;
    acts.querySelector("[data-action=head-refresh]")?.addEventListener("click", () => this._refreshItems());
  }

  /** "1.8K" in the panel's language. */
  _compact(n) {
    try {
      return this._nf(true).format(n);
    } catch (_err) {
      return String(n);
    }
  }

  /** The sum of a live counter over the followed repositories, or null when none is known. */
  _sum(key) {
    const values = this._followedOthers().map((r) => this._number(r, key)).filter((v) => v !== null);
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  }

  /** The Repositories header's tiles: stars, open issues, open pull requests and downloads of the followed repositories. */
  _kpisHtml() {
    return this._kpiTilesHtml((key) => this._sum(key));
  }

  /** The header tiles of a list of repositories: `sum(key)` totals a counter over them (null when none is known). */
  _kpiTilesHtml(sum) {
    const esc = githubPanelEsc;
    const tile = (key, icon, tone, label) => {
      const v = sum(key);
      return `<div class="tile"><span class="ic ${tone}">${githubPanelIcon(icon)}</span><div class="kv"><b>${esc(v === null ? "—" : this._compact(v))}</b><span>${esc(this._t(label))}</span></div></div>`;
    };
    return [
      tile("stargazers_count", "star", "gold", "stars"),
      tile("issues_count", "issue", "good", "sort_issues"),
      tile("pulls_count", "pr", "acc", "sort_pulls"),
      tile("latest_release_downloads", "download", "blue", "downloads"),
    ].join("");
  }

  /** owner/name as two lines: the name, then the owner. */
  _repoWho(name) {
    const esc = githubPanelEsc;
    const [owner, repo] = String(name).split("/");
    return `<span class="n" title="${esc(name)}">${esc(repo || name)}</span><span class="s">${esc(owner)}</span>`;
  }

  _renderRepos() {
    const host = this.shadowRoot.getElementById?.("repos");
    if (!host) return;
    githubPanelKeepView(host, () => this._drawRepos(host));
  }

  _drawRepos(host) {
    const esc = githubPanelEsc;
    const o = this._overview;
    const top = (pill, sub, body) =>
      `<div class="card top">${this._banner("code", this._t("repos"), pill, sub)}<div class="cbody">${body}</div></div>`;
    if (!o) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    if (!o.configured) {
      host.innerHTML = top({ tone: "warn", text: this._t("add_github") }, "", `<div class="note">${esc(this._t("no_github"))}</div>
        <div class="bar"><button class="act" data-action="add-github">${githubPanelIcon("plus")}${esc(this._t("add_github"))}</button></div>`);
      this._bindRepos(host);
      return;
    }
    const rows = this._rows();
    const toFollow = rows.filter((r) => !r.followed).map((r) => r.name);
    // The selection keeps only repositories still offered (a follow, other settings, another panel)
    for (const name of this._selected) if (!o.offered.includes(name)) this._selected.delete(name);
    const selected = [...this._selected];
    const notes = [];
    if (o.state && o.state !== "loaded") notes.push(`<div class="note warn">${esc(this._t("not_loaded", { state: o.state }))}</div>`);
    if (o.offered_error && o.state === "loaded") notes.push(`<div class="note warn">${esc(this._t("offered_error"))}</div>`);
    if (this._busy) notes.push(`<div class="note" role="status">${esc(this._t("working"))}</div>`);
    else if (this._message) {
      // A failed load: tried again on its own, or at once with Retry.
      const retry = this._message === this._loadError ? ` <button class="act quiet" data-action="retry">${esc(this._t("retry"))}</button>` : "";
      notes.push(`<div class="note ${this._message.tone}" role="status">${esc(this._message.text)}${retry}</div>`);
    }
    const disabled = this._busy ? " disabled" : "";
    const rowHtml = (r) => {
      const link = `<a class="link" href="https://github.com/${esc(r.name)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("open_github"))}" aria-label="${esc(this._t("open_github"))}">${githubPanelIcon("open")}</a>`;
      if (this._confirm === r.name)
        return `<div class="row confirm"><div class="note">${esc(this._t("confirm_unfollow", { repo: r.name }))}</div>
          <div class="b"><button class="act quiet" data-action="cancel">${esc(this._t("cancel"))}</button>
          <button class="act bad" data-action="unfollow-confirmed" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button></div></div>`;
      if (!r.followed) {
        const label = esc(this._t("select_repo", { repo: r.name }));
        const on = this._selected.has(r.name);
        const box = `<input type="checkbox" class="pick-repo" data-repo="${esc(r.name)}" aria-label="${label}" title="${label}"${on ? " checked" : ""}${disabled}>`;
        return `<div class="row${on ? " sel" : ""}">${box}<span class="ic">${githubPanelIcon("code")}</span><div class="who">${this._repoWho(r.name)}</div>${link}
          <button class="act" data-action="follow" data-repo="${esc(r.name)}"${disabled}>${githubPanelIcon("plus")}${esc(this._t("follow"))}</button></div>`;
      }
      // A followed repository: the chevron or its name unfolds the GitHub Card's counters and latest activity under the row
      const open = this._expanded === r.name;
      return `<div class="row${open ? " open" : ""}">
          <button class="chev" data-action="expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${esc(this._t("details"))}" aria-label="${esc(this._t("details"))}">${githubPanelIcon("chevron")}</button>
          <span class="ic acc">${githubPanelIcon("code")}</span>
          <button class="who fold" data-action="expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${esc(this._t("details"))}">${this._repoWho(r.name)}</button>
          <span class="info" data-repo="${esc(r.name)}">${this._infoHtml(r.name)}</span>${link}
          <button class="act quiet" data-action="unfollow" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button></div>
        ${open ? `<div class="detail" data-repo="${esc(r.name)}">${this._detailHtml(r.name)}</div>` : ""}`;
    };
    const followedRows = rows.filter((r) => r.followed);
    const offeredRows = rows.filter((r) => !r.followed);
    const loadFailed = this._message && this._message === this._loadError;
    const account = this._accountHtml();
    const sorts = GITHUB_PANEL_SORTS.map(
      (v) => `<button data-sort="${v}" aria-pressed="${v === this._sort}">${esc(this._t(`sort_${v}`))}</button>`,
    ).join("");
    host.innerHTML = `
      ${top(null, "", `<div class="kpis">${this._kpisHtml()}</div>${notes.join("")}`)}
      <div id="handle">${this._handleHtml()}</div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("followed_head"))} · ${this._followedOthers().length}</h2>
          <div class="seg" role="group" aria-label="${esc(this._t("sort_label"))}">${sorts}</div></div>
        <div class="rows">${followedRows.length ? followedRows.map(rowHtml).join("") : loadFailed ? "" : `<div class="note">${esc(this._t(this._followedOthers().length ? "empty" : "no_followed"))}</div>`}</div>
      </div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("to_follow"))} · ${o.offered.length}</h2>
          <label class="search">${githubPanelIcon("search")}<input type="search" placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}" value="${esc(this._query)}"></label>
          <span class="pick-acts">${this._pickActsHtml(selected.length, toFollow.length)}</span>
        </div>
        ${this._addRepoHtml()}
        <div class="rows">${offeredRows.length ? offeredRows.map(rowHtml).join("") : `<div class="note">${esc(this._t("empty"))}</div>`}</div>
      </div>
      <div class="card list account-card"${account ? "" : " hidden"}><div class="account-slot">${account}</div></div>`;
    this._bindRepos(host);
    this._renderHead();
  }

  /** Add a repository of another account by its name or address (checked on GitHub, then followed). */
  _addRepoHtml() {
    const esc = githubPanelEsc;
    const r = this._addResult;
    const note = r
      ? `<div class="note ${r.ok ? "good" : r.error === "already" ? "warn" : "bad"}" role="status">${esc(
          r.ok
            ? this._t("add_done", { repo: r.repo })
            : ["invalid", "not_found", "already"].includes(r.error)
              ? this._t(`add_err_${r.error}`, { repo: r.repo || "" })
              : this._t("error", { error: r.error }),
        )}</div>`
      : "";
    const busy = this._busy || this._adding ? " disabled" : "";
    return `<form class="addrepo" data-action="add-repo"><span class="ctl-l">${esc(this._t("add_repo"))}</span>
        <label class="field">${githubPanelIcon("plus")}<input type="text" data-add-repo placeholder="${esc(this._t("add_repo_hint"))}" aria-label="${esc(this._t("add_repo"))}" value="${esc(this._addText || "")}" spellcheck="false" autocomplete="off" autocapitalize="off"></label>
        <button class="act" type="submit"${busy}>${esc(this._t("follow"))}</button>${note}</form>`;
  }

  /** Follows the repository typed in the Add field, then lists again (it moves to Followed). */
  async _addRepo() {
    const text = (this._addText || "").trim();
    if (!text || this._adding || this._busy) return;
    this._adding = true;
    this._addResult = null;
    this._renderRepos();
    try {
      this._addResult = await this._hass.callWS({ type: "github_card/add_repository", repo: text });
    } catch (err) {
      this._addResult = { ok: false, error: err?.message || String(err) };
    }
    this._adding = false;
    if (this._addResult.ok) this._addText = "";
    await this._load();
  }

  /** Follow the selection / Follow all, redrawn alone when a box is ticked. */
  _pickActsHtml(selected, toFollow) {
    const esc = githubPanelEsc;
    const disabled = this._busy ? " disabled" : "";
    return `${selected ? `<button class="act" data-action="follow-selected"${disabled}>${githubPanelIcon("plus")}${esc(this._t("follow_selected", { n: selected }))}</button>` : ""}${
      toFollow > 1 ? `<button class="act quiet" data-action="follow-all"${disabled}>${esc(this._t("follow_all", { n: toFollow }))}</button>` : ""
    }`;
  }

  /** To handle: the latest open pull requests and issues of the followed repositories (the Issues and Pull
   * requests tabs hold the full lists); nothing before the items load or without followed repositories. */
  _handleHtml() {
    const items = this._items;
    if (!items || items.pending || items.error || !this._overview?.followed?.length) return "";
    return this._handleCardHtml(items, 6, "copy-handle", "nothing_to_handle");
  }

  /** The latest open pull requests and issues of `items` (at most `limit`), newest first, with the button that copies
   * their links (`action`). */
  _handleCardHtml(items, limit, action, none) {
    const esc = githubPanelEsc;
    const pending = this._handleItems(items, limit);
    const copy = pending.length
      ? `<button class="act quiet" data-action="${action}">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>`
      : "";
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("to_handle"))}${pending.length ? ` · ${pending.length}` : ""}</h2><span class="grow"></span>${copy}</div>
        <div class="rows">${pending.length ? pending.map(([i, kind]) => this._itemHtml(i, kind)).join("") : `<div class="note">${esc(this._t(none))}</div>`}</div>
      </div>`;
  }

  /** `[item, kind]` of the open pull requests and issues of `items`, most recently updated first, at most `limit`. */
  _handleItems(items, limit) {
    return [...(items?.pulls || []).map((i) => [i, "pulls"]), ...(items?.issues || []).map((i) => [i, "issues"])]
      .sort((a, b) => String(b[0].updated || "").localeCompare(String(a[0].updated || "")))
      .slice(0, limit);
  }

  /** Redraw only the To handle card (the items changed): the Repositories tab's search keeps its focus. */
  _renderHandle() {
    const slot = this.shadowRoot?.getElementById?.("handle");
    if (!githubPanelSetHtml(slot, this._handleHtml())) return;
    slot.querySelector("[data-action=copy-handle]")?.addEventListener("click", (ev) =>
      this._copyLinks(this._handleItems(this._items, 6).map(([i]) => i), ev.currentTarget),
    );
  }

  /** Live counters of a followed repository, from its GitHub sensors: stars, open issues, open pull requests, release. */
  _infoHtml(repo) {
    const ids = this._overview?.sensors?.[repo] || {};
    return this._countsHtml((key) => {
      const s = this._hass?.states?.[ids[key]];
      return s && s.state !== "unavailable" && s.state !== "unknown" ? s.state : null;
    });
  }

  /** A row's counters from `value(key)` (a string or a number, null when unknown): stars, open issues, open pull
   * requests, release, downloads. */
  _countsHtml(value) {
    const count = (key, icon, label, cls) => {
      const raw = value(key);
      if (raw === null || raw === undefined || raw === "") return "";
      const v = String(raw);
      const n = Number(v);
      let text = v;
      try {
        text = Number.isFinite(n) ? this._nf(true).format(n) : v;
      } catch (_err) {
        // unknown locale: the raw value
      }
      return `<span class="${cls}" title="${githubPanelEsc(`${this._t(label)}: ${v}`)}">${githubPanelIcon(icon)}${githubPanelEsc(text)}</span>`;
    };
    return [
      count("stargazers_count", "star", "stars", "star"),
      count("issues_count", "issue", "issues", "ok"),
      count("pulls_count", "pr", "pulls", "pr"),
      count("latest_release", "tag", "release", "tag"),
      count("latest_release_downloads", "download", "downloads", "dl"),
    ].join("");
  }

  /** A GitHub sensor's live state object, or undefined. */
  _state(id) {
    return id ? this._hass?.states?.[id] : undefined;
  }

  /** Counter tiles of the sensors given (a tile opens its sensor's more-info dialog). */
  _tilesHtml(ids, stats) {
    return this._statTilesHtml(
      stats.filter(([key]) => ids[key]),
      (key) => {
        const s = this._state(ids[key]);
        return { v: s && s.state !== "" && Number.isFinite(Number(s.state)) ? Number(s.state) : null, entity: ids[key] };
      },
    );
  }

  /** Counter tiles (icon in its colour, label, compact value, exact value in the tooltip): `get(key)` gives the
   * value (null: unknown) and, for a sensor, its entity. */
  _statTilesHtml(stats, get) {
    const esc = githubPanelEsc;
    const tiles = stats.map(([key, label, icon, cls]) => {
      const { v, entity } = get(key);
      let full = v === null ? "—" : String(v);
      try {
        if (v !== null) full = this._nf(false).format(v);
      } catch (_err) {
        // unknown locale: the plain number
      }
      const title = esc(`${this._t(label)}: ${full}`);
      const attrs = entity ? ` data-entity="${esc(entity)}" role="button" tabindex="0"` : "";
      return `<div class="dt-tile c-${cls}"${attrs} title="${title}" aria-label="${title}">${githubPanelIcon(icon)}<div>
          <div class="k">${esc(this._t(label))}</div><div class="v">${v === null ? "—" : esc(this._compact(v))}</div></div></div>`;
    });
    return tiles.length ? `<div class="dt-tiles">${tiles.join("")}</div>` : "";
  }

  /** A link to a GitHub page (web links only: a state attribute never becomes a javascript: URL). */
  _ghLink(url) {
    const u = /^https?:\/\//i.test(String(url || "")) ? String(url) : "";
    const title = githubPanelEsc(this._t("open_github"));
    return u ? `<a class="dt-link" href="${githubPanelEsc(u)}" target="_blank" rel="noopener noreferrer" title="${title}" aria-label="${title}">${githubPanelIcon("open")}</a>` : "";
  }

  /** The unfolded repository: its counters, then its latest release, tag, commit, pull request, issue and discussion. */
  _detailHtml(repo) {
    const ids = this._overview?.sensors?.[repo] || {};
    const latest = GITHUB_PANEL_LATEST.filter(([key]) => ids[key]).map(([key, icon]) => {
      const s = this._state(ids[key]);
      const unknown = !s || s.state === "unavailable" || s.state === "unknown";
      return [key, icon, unknown ? null : { state: s.state, ...(s.attributes || {}) }, ids[key]];
    });
    return this._detailBodyHtml(this._tilesHtml(ids, GITHUB_PANEL_REPO_STATS), latest);
  }

  /** The details' body: the tiles, then the latest activity — `[key, icon, { state, sha, number, tag, url } | null
   * (unknown), entity?]` (a row with an entity opens its more-info dialog). */
  _detailBodyHtml(tiles, latest) {
    const esc = githubPanelEsc;
    const rows = latest.map(([key, icon, a, entity]) => {
      let value = a ? esc(String(a.state).split("\n")[0]) : "—";
      if (a && key === "latest_commit" && a.sha) value += `<small>${esc(String(a.sha).slice(0, 7))}</small>`;
      if (a && a.number !== undefined && a.number !== null) value += `<small>#${esc(a.number)}</small>`;
      if (a && key === "latest_release" && a.tag && a.tag !== a.state) value += `<small>${esc(a.tag)}</small>`;
      const label = esc(this._t(`d_${key}`));
      const attrs = entity ? ` data-entity="${esc(entity)}" role="button" tabindex="0"` : "";
      return `<div class="dt-row"${attrs} title="${label}">
          ${githubPanelIcon(icon)}<span class="k">${label}</span><span class="v">${value}</span>${a ? this._ghLink(a.url) : ""}</div>`;
    });
    const body = `${tiles}${rows.length ? `<div class="dt-latest">${rows.join("")}</div>` : ""}`;
    return body ? `<div class="dt">${body}</div>` : "";
  }

  /** The GitHub account (followers, following, public repositories and gists) under the lists: empty without its
   * sensors (disabled by default in the GitHub integration), and its card hidden then. */
  _accountHtml() {
    const ids = this._overview?.account || {};
    if (!Object.values(ids).some((id) => this._state(id))) return "";
    const tiles = this._tilesHtml(ids, GITHUB_PANEL_USER_STATS);
    if (!tiles) return "";
    const login = this._overview?.login || "";
    const label = githubPanelEsc(login ? `${this._t("d_account")} · ${login}` : this._t("d_account"));
    const link = login ? this._ghLink(`https://github.com/${login}`) : "";
    return `<div class="dt"><div><div class="dt-sec">${githubPanelIcon("account")}<span class="label" title="${label}">${label}</span>${link}</div>${tiles}</div></div>`;
  }

  /** Totals of the followed repositories for the head: stars, and open issues and pull requests. */
  _totalsHtml() {
    const sum = (key) => this._sum(key);
    const fmt = (n) => this._compact(n);
    const stars = sum("stargazers_count");
    const issues = sum("issues_count");
    const pulls = sum("pulls_count");
    const parts = [];
    if (stars !== null) parts.push(`<span title="${githubPanelEsc(`${this._t("stars")}: ${stars}`)}">${githubPanelIcon("star")}${fmt(stars)}</span>`);
    if (issues !== null || pulls !== null)
      parts.push(`<span>${githubPanelEsc(this._t("open_n", { n: fmt((issues || 0) + (pulls || 0)) }))}</span>`);
    return parts.join("");
  }

  /** Total downloads of the followed repositories, shown at the foot of the Repositories tab. */
  _downloadsTotalHtml() {
    const values = this._followedOthers()
      .map((r) => this._number(r, "latest_release_downloads"))
      .filter((v) => v !== null);
    if (!values.length) return "";
    const total = values.reduce((a, b) => a + b, 0);
    let n = String(total);
    try {
      n = this._nf(false).format(total);
    } catch (_err) {
      // unknown locale: the plain number
    }
    return `${githubPanelIcon("download")}<span>${githubPanelEsc(this._t("total_downloads", { n }))}</span>`;
  }

  /** Counters of the rows follow the sensors without rebuilding the list (the search field keeps its focus). */
  _updateInfo() {
    // Compared with the markup last set, not innerHTML (never equal once parsed): rewritten only when a counter changed
    githubPanelSetHtml(this.shadowRoot.querySelector?.("#repos .kpis"), this._kpisHtml());
    const slot = this.shadowRoot.querySelector?.("#repos .account-slot");
    if (slot) {
      const html = this._accountHtml();
      githubPanelSetHtml(slot, html);
      slot.closest(".account-card").hidden = !html;
    }
    for (const span of this.shadowRoot.querySelectorAll?.("#repos .info") || []) githubPanelSetHtml(span, this._infoHtml(span.dataset.repo));
    for (const detail of this.shadowRoot.querySelectorAll?.("#repos .detail") || []) githubPanelSetHtml(detail, this._detailHtml(detail.dataset.repo));
  }

  _bindRepos(host) {
    host.querySelector("[data-action=copy-handle]")?.addEventListener("click", (ev) =>
      this._copyLinks(this._handleItems(this._items, 6).map(([i]) => i), ev.currentTarget),
    );
    const add = host.querySelector("form[data-action=add-repo]");
    add?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      this._addRepo();
    });
    add?.querySelector("input[data-add-repo]")?.addEventListener("input", (ev) => {
      this._addText = ev.target.value;
    });
    for (const button of host.querySelectorAll("[data-sort]")) button.addEventListener("click", () => {
      this._sort = GITHUB_PANEL_SORTS.includes(button.dataset.sort) ? button.dataset.sort : "followed";
      // Remembered in this browser only, like the panel's other display choices
      try {
        localStorage.setItem("github_card.repos_sort", this._sort);
      } catch (_err) {
        // no storage (private window, blocked site data): the choice lasts until the page is left
      }
      this._renderRepos();
    });
    const input = host.querySelector("input[type=search]");
    input?.addEventListener("input", () => {
      this._query = input.value;
      const at = input.selectionStart;
      this._renderRepos();
      const again = this.shadowRoot.querySelector("#repos input[type=search]");
      again?.focus({ preventScroll: true });
      again?.setSelectionRange(at, at);
    });
    for (const box of host.querySelectorAll("input.pick-repo"))
      box.addEventListener("change", () => {
        if (box.checked) this._selected.add(box.dataset.repo);
        else this._selected.delete(box.dataset.repo);
        // Updated in place, not redrawn: the list stays where it was scrolled (Safari jumped to the top)
        const slot = host.querySelector(".pick-acts");
        if (!slot) return this._renderRepos();
        box.closest(".row")?.classList.toggle("sel", box.checked);
        slot.innerHTML = this._pickActsHtml(this._selected.size, this._rows().filter((r) => !r.followed).length);
        for (const button of slot.querySelectorAll("[data-action]"))
          button.addEventListener("click", () => this._repoAction(button.dataset.action, button.dataset.repo));
      });
    for (const button of host.querySelectorAll("[data-action]"))
      button.addEventListener("click", () => this._repoAction(button.dataset.action, button.dataset.repo));
  }

  _repoAction(action, repo) {
    if (action === "add-github") return this._navigate("/config/integrations/dashboard/add?domain=github");
    if (action === "retry") return this._reload();
    if (action === "follow") return this._follow([repo], []);
    // The ticked repositories, hidden by the search or not, in one command
    if (action === "follow-selected") return this._follow([...this._selected], []);
    if (action === "follow-all")
      return this._follow(
        this._rows()
          .filter((r) => !r.followed)
          .map((r) => r.name),
        [],
      );
    if (action === "unfollow") this._confirm = repo;
    if (action === "cancel") this._confirm = null;
    // One repository unfolded at a time; its name again folds it
    if (action === "expand") return this._toggleExpand(repo);
    if (action === "unfollow-confirmed") {
      this._confirm = null;
      return this._follow([], [repo]);
    }
    this._renderRepos();
  }

  /** Unfolds `repo` (folding the one open) in place, so the list keeps its scroll; redrawn if a row is missing. */
  _toggleExpand(repo) {
    const before = this._expanded;
    this._expanded = before === repo ? null : repo;
    const host = this.shadowRoot.getElementById?.("repos");
    const rows = [before, this._expanded].filter(Boolean).map((name) => [name, this._repoRow(host, name)]);
    if (!host?.querySelector || rows.some(([, row]) => !row)) return this._renderRepos();
    for (const [name, row] of rows) {
      const open = name === this._expanded;
      row.classList.toggle("open", open);
      for (const b of row.querySelectorAll('[data-action="expand"]')) b.setAttribute("aria-expanded", String(open));
      if (row.nextElementSibling?.classList.contains("detail")) row.nextElementSibling.remove();
      if (open) {
        const detail = document.createElement("div");
        detail.className = "detail";
        detail.dataset.repo = name;
        detail.innerHTML = this._detailHtml(name);
        row.after(detail);
      }
    }
  }

  /** The followed row of `repo` in the Repositories tab, or null. */
  _repoRow(host, repo) {
    for (const b of host?.querySelectorAll?.(".chev[data-repo]") || []) if (b.dataset.repo === repo) return b.closest(".row");
    return null;
  }

  /** Follows and unfollows in one command (one reload of the GitHub integration), then lists again. */
  async _follow(add, remove) {
    if (this._busy || (!add.length && !remove.length)) return;
    this._busy = true;
    this._message = null;
    this._renderRepos();
    this._renderOwned();
    try {
      const res = await this._hass.callWS({ type: "github_card/follow", add, remove });
      if (!res.ok) this._message = { tone: "bad", text: this._t("error", { error: res.error }) };
      else {
        this._selected.clear();
        const text = [this._t("done", { added: res.added.length, removed: res.removed.length })];
        if (res.skipped.length) text.push(this._t("skipped", { names: res.skipped.join(", ") }));
        this._message = { tone: res.skipped.length ? "warn" : "good", text: text.join(" · ") };
      }
    } catch (err) {
      this._message = { tone: "bad", text: this._t("error", { error: err?.message || err }) };
    }
    this._busy = false;
    // The followed repositories changed: show the items as loading until the background poller (triggered by the
    // follow on the server) pushes the new ones.
    this._items = null;
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    this._updateTabBadges();
    await this._load();
  }

  _navigate(path) {
    history.pushState(null, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }

  // ── Issues and Pull requests tabs ──

  /** Open issues or pull requests across the followed repositories, for the tab badge; null for other tabs or before loading. */
  _tabCount(tab) {
    if (tab !== "issues" && tab !== "pulls") return null;
    if (!this._items || this._items.error) return null;
    return Object.values(this._items.totals || {}).reduce((n, t) => n + (t[tab] || 0), 0);
  }

  /** Refresh the open-count badge on the Issues and Pull requests tabs, after their items load. */
  _updateTabBadges() {
    const root = this.shadowRoot;
    for (const tab of ["issues", "pulls"]) {
      const button = root.getElementById?.(`tabbtn-${tab}`);
      if (!button) continue;
      const count = this._tabCount(tab);
      let badge = button.querySelector(".badge");
      if (count) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "badge";
          badge.setAttribute("aria-hidden", "true");
          button.appendChild(badge);
        }
        badge.textContent = String(count);
      } else if (badge) {
        badge.remove();
      }
    }
  }

  // The Refresh button: query GitHub now (out of the poller's cycle). The fresh items come back both as the
  // result and, because the server dispatches an update, through the items subscription.
  async _refreshItems() {
    this._itemsBusy = true;
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    try {
      this._items = await this._hass.callWS({ type: "github_card/items", refresh: true });
    } catch (err) {
      this._items = { issues: [], pulls: [], totals: {}, error: err?.message || String(err) };
    }
    this._itemsBusy = false;
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    this._updateTabBadges();
  }

  /** "3 days ago" in the panel's language. */
  _ago(iso) {
    const seconds = (Date.parse(iso) - Date.now()) / 1000;
    if (!Number.isFinite(seconds)) return "";
    const steps = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
    const [unit, size] = steps.find(([, n]) => Math.abs(seconds) >= n) || ["second", 1];
    return this._rtf().format(Math.round(seconds / size), unit);
  }

  /** The number formatter of the panel's language, compact (1,8 k) or full (1 840), made once per language: creating
   * one costs about 100 times formatting with it, and the counters are formatted on every state update. */
  _nf(compact) {
    const key = `${this._lang()}|${compact ? "c" : "f"}`;
    this._formatters ||= new Map();
    let f = this._formatters.get(key);
    if (!f) {
      const options = compact ? { notation: "compact", maximumFractionDigits: 1 } : undefined;
      try {
        f = new Intl.NumberFormat(this._lang(), options);
      } catch (_err) {
        f = new Intl.NumberFormat("en", options);
      }
      this._formatters.set(key, f);
    }
    return f;
  }

  /** The relative time formatter of the panel's language ("3 hours ago"), made once per language. */
  _rtf() {
    const key = `${this._lang()}|rt`;
    this._formatters ||= new Map();
    let f = this._formatters.get(key);
    if (!f) {
      try {
        f = new Intl.RelativeTimeFormat(this._lang(), { numeric: "auto" });
      } catch (_err) {
        f = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
      }
      this._formatters.set(key, f);
    }
    return f;
  }

  // `hideAuthor`: the My pull requests tab, where every pull request is the viewer's own, so "by me" is noise.

  _itemHtml(item, kind, hideAuthor = false, hideRepo = false) {
    const esc = githubPanelEsc;
    const meta = [
      hideRepo ? `#${esc(item.number)}` : `${esc(item.repo)} #${esc(item.number)}`,
      item.author && !hideAuthor ? esc(this._t("by", { author: item.author })) : "",
      item.updated ? esc(this._t("updated", { when: this._ago(item.updated) })) : "",
    ].filter(Boolean);
    const pills = [];
    if (kind === "pulls") {
      const review = item.draft
        ? ["muted", "draft"]
        : { APPROVED: ["good", "approved"], CHANGES_REQUESTED: ["bad", "changes_requested"], REVIEW_REQUIRED: ["warn", "review_required"] }[item.review];
      if (review) pills.push(`<span class="rev ${review[0]}">${esc(this._t(review[1]))}</span>`);
      // The rolled-up state of the pull request's checks (My pull requests tab; absent elsewhere)
      const checks = {
        SUCCESS: ["good", "checks_passing"],
        FAILURE: ["bad", "checks_failing"],
        ERROR: ["bad", "checks_failing"],
        PENDING: ["warn", "checks_pending"],
        EXPECTED: ["warn", "checks_pending"],
      }[item.checks];
      if (checks) pills.push(`<span class="rev ${checks[0]}">${esc(this._t(checks[1]))}</span>`);
    }
    for (const label of item.labels || []) {
      const color = /^[0-9a-f]{6}$/i.test(label.color) ? `#${label.color}` : "var(--secondary-text-color)";
      pills.push(`<span class="lbl" style="--c:${color}">${esc(label.name)}</span>`);
    }
    if (item.comments) pills.push(`<span class="com" title="${esc(this._t("comments", { n: item.comments }))}">${githubPanelIcon("comment")}${esc(item.comments)}</span>`);
    const url = /^https:\/\/github\.com\//.test(item.url) ? item.url : `https://github.com/${item.repo}`;
    const tone = item.draft ? "" : kind === "pulls" ? "acc" : "good";
    return `<a class="row item${item.draft ? " draft" : ""}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
        <span class="ic ${tone}">${githubPanelIcon(kind === "pulls" ? "pr" : "issue")}</span>
        <div class="who"><span class="n t">${esc(item.title)}</span><span class="s">${meta.join(" · ")}</span></div>
        ${pills.length ? `<span class="cnt">${pills.join("")}</span>` : ""}
      </a>`;
  }

  /** When the items were last fetched, for the header's line: "updated 4 minutes ago". */
  _fetchedLine(data) {
    return data?.fetched_at ? this._t("updated", { when: this._ago(new Date(data.fetched_at * 1000).toISOString()) }) : "";
  }


  _renderItems(kind) {
    const host = this.shadowRoot.getElementById?.(kind);
    if (!host) return;
    githubPanelKeepView(host, () => this._drawItems(kind, host));
  }

  _drawItems(kind, host) {
    const esc = githubPanelEsc;
    const followed = this._overview?.followed || [];
    const icon = kind === "pulls" ? "pr" : "issue";
    const tone = kind === "pulls" ? "" : "var(--tone-good)";
    const top = (pill, sub, body) => `<div class="card top">${this._banner(icon, this._t(kind), pill, sub, tone)}<div class="cbody">${body}</div></div>`;
    // Never fetched yet (pending): the background poller has not delivered the first items.
    if (!this._items || this._items.pending) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    if (this._overview && !followed.length) {
      host.innerHTML = top(null, "", `<div class="note">${esc(this._t("no_followed"))}</div>`);
      return;
    }
    const all = this._items[kind] || [];
    const items = this._itemRepo ? all.filter((i) => i.repo === this._itemRepo) : all;
    const totalsAll = this._items.totals || {};
    const totals = Object.entries(totalsAll).filter(([repo]) => !this._itemRepo || repo === this._itemRepo);
    const total = totals.reduce((n, [, t]) => n + (t[kind] || 0), 0);
    const grand = Object.values(totalsAll).reduce((n, t) => n + (t[kind] || 0), 0);
    // Only the repositories with open items get a chip, the busiest first and five at most (there can be dozens of
    // followed repositories); the others are behind "+ N more", with a search that also finds the ones at 0.
    const count = (r) => totalsAll[r]?.[kind] || 0;
    const busy = [...new Set([...followed, ...Object.keys(totalsAll)])]
      .filter((r) => count(r) > 0 || r === this._itemRepo)
      .sort((a, b) => count(b) - count(a) || a.localeCompare(b));
    const quiet = [...new Set([...followed, ...Object.keys(totalsAll)])].filter((r) => !busy.includes(r)).sort((a, b) => a.localeCompare(b));
    const shown = busy.slice(0, 5);
    const rest = busy.slice(5);
    const chip = (repo, label, n, hidden) =>
      `<button class="chip" data-repo="${esc(repo)}" aria-pressed="${repo === (this._itemRepo || "")}"${hidden ? " hidden data-quiet" : ""}>${esc(label)}${n ? ` <em>${esc(this._compact(n))}</em>` : ""}</button>`;
    const more = rest.length || quiet.length
      ? `<details class="more"><summary class="chip">${esc(this._t("more_repos", { n: rest.length }))}${githubPanelIcon("chevron")}</summary><div class="pop">
          <label class="search">${githubPanelIcon("search")}<input type="search" placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}"></label>
          ${rest.map((r) => chip(r, r, count(r))).join("")}${quiet.map((r) => chip(r, r, 0, true)).join("")}</div></details>`
      : "";
    const chips = grand || this._itemRepo
      ? [chip("", this._t("all_repos"), grand)].concat(shown.map((r) => chip(r, r, count(r)))).join("") + (rest.length ? more : "")
      : "";
    const notes = [];
    if (this._items.error) notes.push(`<div class="note bad" role="status">${esc(this._t("items_error", { error: this._items.error }))}</div>`);
    host.innerHTML = `
      ${top({ tone: this._items.error ? "bad" : grand ? (kind === "pulls" ? "" : "good") : "muted", text: this._t("open_n", { n: this._compact(grand) }) }, this._fetchedLine(this._items),
        `<div class="chips">${chips}<span class="grow"></span>${items.length ? `<button class="act quiet" data-action="copy-links">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>` : ""}<button class="act quiet" data-action="refresh"${this._itemsBusy ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes.join("")}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("open_n", { n: this._compact(total) }))}</h2></div>
        <div class="rows">${items.length ? items.map((i) => this._itemHtml(i, kind)).join("") : `<div class="note">${esc(this._t(kind === "pulls" ? "no_pulls" : "no_issues"))}</div>`}</div>
      </div>`;
    // The search of "+ N more": the repositories with open items, and those at 0 once their name is typed
    host.querySelector(".more input")?.addEventListener("input", (ev) => {
      const q = ev.target.value.trim().toLowerCase();
      for (const b of host.querySelectorAll(".more .pop .chip")) {
        const match = !q || b.dataset.repo.toLowerCase().includes(q);
        b.hidden = b.hasAttribute("data-quiet") ? !q || !match : !match;
      }
    });
    this._renderHead();
    for (const button of host.querySelectorAll("button.chip"))
      button.addEventListener("click", () => {
        this._itemRepo = button.dataset.repo;
        this._renderItems("issues");
        this._renderItems("pulls");
    this._renderHandle();
      });
    host.querySelector("[data-action=refresh]")?.addEventListener("click", () => this._refreshItems());
    host.querySelector("[data-action=copy-links]")?.addEventListener("click", (ev) => this._copyLinks(items, ev.currentTarget));
  }

  /**
   * The links of the items listed (the repository filter applied), one per line, to the clipboard; the button says
   * "Links copied" for two seconds. Without the Clipboard API (Home Assistant over plain http), through a hidden
   * text area.
   */
  async _copyLinks(items, button) {
    const text = items.map((i) => (/^https:\/\/github\.com\//.test(i.url) ? i.url : `https://github.com/${i.repo}`)).join("\n");
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (_err) {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      this.shadowRoot.appendChild(area);
      area.select();
      try {
        ok = document.execCommand("copy");
      } catch (_e) {
        ok = false;
      }
      area.remove();
    }
    if (!ok || !button?.isConnected) return;
    const label = githubPanelEsc(this._t("links_copied"));
    button.innerHTML = `${githubPanelIcon("check")}${label}`;
    clearTimeout(this._copyTimer);
    this._copyTimer = setTimeout(() => {
      if (button.isConnected) button.innerHTML = `${githubPanelIcon("copy")}${githubPanelEsc(this._t("copy_links"))}`;
    }, 2000);
  }

  // ── My pull requests tab ──

  // Load my open pull requests (any repository). The server caches them for a few minutes; the first open of the
  // tab fetches them, the Refresh button (refresh=true) asks GitHub again.
  async _loadMine(refresh = false) {
    if (!this._hass) return;
    this._mineBusy = true;
    this._renderMine();
    try {
      this._mine = await this._hass.callWS({ type: "github_card/mine", refresh });
    } catch (err) {
      this._mine = { pulls: [], error: err?.message || String(err) };
    }
    this._mineBusy = false;
    this._renderMine();
  }


  _renderMine() {
    const host = this.shadowRoot.getElementById?.("mine");
    if (!host) return;
    const esc = githubPanelEsc;
    const top = (pill, sub, body) => `<div class="card top">${this._banner("pr", this._t("mine"), pill, sub)}<div class="cbody">${body}</div></div>`;
    // Not opened yet, or the fetch is in flight: show loading.
    if (!this._mine || this._mine.pending || (this._mineBusy && !this._mine.pulls)) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const pulls = this._mine.pulls || [];
    const notes = [];
    if (this._mine.error) notes.push(`<div class="note bad" role="status">${esc(this._t("items_error", { error: this._mine.error }))}</div>`);
    host.innerHTML = `
      ${top({ tone: this._mine.error ? "bad" : pulls.length ? "" : "muted", text: this._t("open_n", { n: pulls.length }) }, this._fetchedLine(this._mine),
        `<div class="chips"><span class="grow"></span><button class="act quiet" data-action="refresh"${this._mineBusy ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes.join("")}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("open_n", { n: pulls.length }))}</h2></div>
        <div class="rows">${pulls.length ? pulls.map((i) => this._itemHtml(i, "pulls", true)).join("") : `<div class="note">${esc(this._t("no_mine"))}</div>`}</div>
      </div>`;
    host.querySelector("[data-action=refresh]")?.addEventListener("click", () => this._loadMine(true));
  }

  // ── My repositories tab ──

  // Every repository I own, followed or not, with the counters and latest activity of the Repositories tab (from the
  // GitHub API, not the GitHub integration's sensors); loaded the first time the tab opens (cached by the integration
  // a few minutes), Refresh asks GitHub again.
  async _loadOwned(refresh = false) {
    if (!this._hass) return;
    if (!refresh && !this._ownedTodo) this._loadOwnedTodo();
    this._ownedBusy = true;
    this._renderOwned();
    try {
      this._owned = await this._hass.callWS({ type: "github_card/owned", refresh });
    } catch (err) {
      this._owned = { repositories: [], error: err?.message || String(err) };
    }
    this._ownedBusy = false;
    this._renderOwned();
  }

  /** To handle in My repositories: the latest open pull requests and issues of all my repositories (followed or
   * not), from one GitHub search; nothing before it loads. */
  _ownedHandleHtml() {
    const t = this._ownedTodo;
    if (!t || t.busy) return "";
    if (t.error) return `<div class="card list"><div class="note bad" role="status">${githubPanelEsc(this._t("items_error", { error: t.error }))}</div></div>`;
    return this._handleCardHtml(t, GITHUB_PANEL_OWNED_TODO, "copy-owned-handle", "nothing_to_handle_owned");
  }

  _bindOwnedHandle(host) {
    host.querySelector("[data-action=copy-owned-handle]")?.addEventListener("click", (ev) =>
      this._copyLinks(this._handleItems(this._ownedTodo, GITHUB_PANEL_OWNED_TODO).map(([i]) => i), ev.currentTarget),
    );
  }

  /** Load To handle of My repositories (cached by the integration a few minutes; `refresh` asks GitHub again). */
  async _loadOwnedTodo(refresh = false) {
    if (!this._hass) return;
    this._ownedTodo = { ...(this._ownedTodo || {}), busy: !this._ownedTodo?.fetched_at };
    try {
      this._ownedTodo = await this._hass.callWS({ type: "github_card/owned_todo", refresh });
    } catch (err) {
      this._ownedTodo = { issues: [], pulls: [], error: err?.message || String(err) };
    }
    const slot = this.shadowRoot?.getElementById?.("owned-handle");
    if (slot && githubPanelSetHtml(slot, this._ownedHandleHtml())) this._bindOwnedHandle(slot);
  }

  /** My repositories, the archived ones left out when Settings say so (the list, its count and its totals). */
  _ownedShown() {
    const all = this._owned?.repositories || [];
    return this._settings?.owned_hide_archived ? all.filter((r) => !r.archived) : all;
  }

  /** My repositories matching the search, in the chosen order (by name, or by a counter, highest first). */
  _ownedRows(search = true) {
    const q = search ? this._ownedQuery.trim().toLowerCase() : "";
    const rows = this._ownedShown().filter((r) => !q || `${r.name} ${r.description || ""}`.toLowerCase().includes(q));
    const byName = (a, b) => a.name.localeCompare(b.name);
    const key = { stars: "stargazers_count", issues: "issues_count", pulls: "pulls_count" }[this._ownedSort];
    if (this._ownedSort === "pushed") return rows.sort((a, b) => String(b.pushed || "").localeCompare(String(a.pushed || "")) || byName(a, b));
    if (key) return rows.sort((a, b) => (b.stats?.[key] ?? -1) - (a.stats?.[key] ?? -1) || byName(a, b));
    return rows.sort(byName);
  }

  /** A counter of one of my repositories, or its latest release's name (for the row). */
  _ownedValue(r, key) {
    return key === "latest_release" ? (r.latest?.latest_release?.state ?? null) : (r.stats?.[key] ?? null);
  }

  _ownedDetailHtml(r) {
    const tiles = this._statTilesHtml(GITHUB_PANEL_REPO_STATS, (key) => ({ v: r.stats?.[key] ?? null }));
    const latest = GITHUB_PANEL_LATEST.map(([key, icon]) => [key, icon, r.latest?.[key] || null]);
    return `${this._detailBodyHtml(tiles, latest)}${this._repoItemsHtml(r.name)}`;
  }

  /** The open pull requests, then the open issues, of a repository unfolded in My repositories (loaded on unfolding). */
  _repoItemsHtml(repo) {
    const esc = githubPanelEsc;
    const data = this._repoItems.get(repo);
    if (!data || data.busy) return `<div class="ritems"><div class="note" role="status">${esc(this._t("loading"))}</div></div>`;
    if (data.error) return `<div class="ritems"><div class="note bad" role="status">${esc(this._t("items_error", { error: data.error }))}</div></div>`;
    const total = data.totals?.[Object.keys(data.totals || {})[0]] || {};
    const section = (kind, list, n, none) => {
      const more = n > list.length ? `<a class="more-gh" href="https://github.com/${esc(repo)}/${kind === "pulls" ? "pulls" : "issues"}" target="_blank" rel="noopener noreferrer">${esc(this._t("o_more", { n: n - list.length }))}</a>` : "";
      return `<div class="rsec"><h3 class="rhead">${githubPanelIcon(kind === "pulls" ? "pr" : "issue")}${esc(this._t(kind))} · ${esc(n)}</h3>
        <div class="rows">${list.length ? list.map((i) => this._itemHtml(i, kind, false, true)).join("") : `<div class="note">${esc(this._t(none))}</div>`}</div>${more}</div>`;
    };
    const pulls = data.pulls || [];
    const issues = data.issues || [];
    return `<div class="ritems">${section("pulls", pulls, total.pulls ?? pulls.length, "no_pulls")}${section("issues", issues, total.issues ?? issues.length, "no_issues")}</div>`;
  }

  /** Load the open items of `repo` (once, unless `refresh`), then redraw its details if still unfolded. */
  async _loadRepoItems(repo, refresh = false) {
    if (!this._hass || (!refresh && this._repoItems.has(repo))) return;
    // Only the latest request of a repository is kept: an older answer arriving last (a Refresh while loading) is dropped
    const seq = (this._repoItemsSeq = (this._repoItemsSeq || 0) + 1);
    this._repoItems.set(repo, { busy: true, seq });
    let data;
    try {
      data = await this._hass.callWS({ type: "github_card/repo_items", repo, refresh });
    } catch (err) {
      data = { error: err?.message || String(err) };
    }
    if (this._repoItems.get(repo)?.seq !== seq) return;
    this._repoItems.set(repo, data);
    if (this._ownedOpen === repo) this._renderOwned();
  }

  _ownedRowHtml(r) {
    const esc = githubPanelEsc;
    const open = this._ownedOpen === r.name;
    const flags = [
      this._overview?.followed?.includes(r.name) ? ["followed", "good"] : null,
      r.private ? ["o_private", "muted"] : null,
      r.fork ? ["o_fork", "muted"] : null,
      r.archived ? ["o_archived", "warn"] : null,
    ]
      .filter(Boolean)
      .map(([key, tone]) => `<span class="rev flag ${tone}">${esc(this._t(key))}</span>`)
      .join("");
    const link = `<a class="link" href="https://github.com/${esc(r.name)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("open_github"))}" aria-label="${esc(this._t("open_github"))}">${githubPanelIcon("open")}</a>`;
    const details = esc(this._t("details"));
    // Your repositories are followed (or no longer) from here; stopping asks first, as in Repositories
    const followed = Boolean(this._overview?.followed?.includes(r.name));
    const disabled = this._busy || !this._overview?.configured ? " disabled" : "";
    if (this._ownedConfirm === r.name)
      return `<div class="row confirm"><div class="note">${esc(this._t("confirm_unfollow", { repo: r.name }))}</div>
          <div class="b"><button class="act quiet" data-action="owned-cancel">${esc(this._t("cancel"))}</button>
          <button class="act bad" data-action="owned-unfollow-confirmed" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button></div></div>`;
    const follow = followed
      ? `<button class="act quiet" data-action="owned-unfollow" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button>`
      : `<button class="act" data-action="owned-follow" data-repo="${esc(r.name)}"${disabled}>${githubPanelIcon("plus")}${esc(this._t("follow"))}</button>`;
    return `<div class="row${open ? " open" : ""}${r.archived ? " dim" : ""}" data-owned="${esc(r.name)}" data-text="${esc(`${r.name} ${r.description || ""}`.toLowerCase())}">
        <button class="chev" data-action="owned-expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${details}" aria-label="${details}">${githubPanelIcon("chevron")}</button>
        <span class="ic${r.archived ? "" : " acc"}">${githubPanelIcon("code")}</span>
        <button class="who fold" data-action="owned-expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${esc(r.description || this._t("details"))}">${this._repoWho(r.name)}</button>
        ${flags}<span class="info">${this._countsHtml((key) => this._ownedValue(r, key))}</span>${link}${follow}</div>
      ${open ? `<div class="detail" data-repo="${esc(r.name)}">${this._ownedDetailHtml(r)}</div>` : ""}`;
  }

  /** The search applied to the rows in place (hidden or shown), without redrawing the tab: typing stays fluid with a
   * hundred repositories, and the field keeps its focus. A redraw (sort, refresh) applies it through `_ownedRows`. */
  _filterOwned(host) {
    const q = this._ownedQuery.trim().toLowerCase();
    let shown = 0;
    for (const row of host.querySelectorAll?.(".row[data-owned]") || []) {
      const show = !q || row.dataset.text.includes(q);
      row.hidden = !show;
      const next = row.nextElementSibling;
      if (next?.classList?.contains("detail")) next.hidden = !show;
      if (show) shown += 1;
    }
    const count = host.querySelector?.(".owned-count");
    if (count) count.textContent = String(shown);
    const empty = host.querySelector?.(".owned-empty");
    if (empty) empty.hidden = shown > 0;
  }

  /** Follow, or stop following after a confirmation, one of my repositories (one reload of the GitHub integration). */
  async _ownedFollowAction(action, repo) {
    if (action === "owned-follow") return this._follow([repo], []);
    if (action === "owned-unfollow") this._ownedConfirm = repo;
    if (action === "owned-cancel") this._ownedConfirm = null;
    if (action === "owned-unfollow-confirmed") {
      this._ownedConfirm = null;
      return this._follow([], [repo]);
    }
    this._renderOwned();
  }

  _renderOwned() {
    const host = this.shadowRoot?.getElementById?.("owned");
    if (!host) return;
    // A redraw that does not come from typing (an unfolded repository's items, a background fetch) keeps the
    // search field's focus and caret: githubPanelKeepView leaves search fields alone
    const search = host.querySelector?.("input[data-owned-search]");
    const typing = search && host.getRootNode?.()?.activeElement === search ? [search.selectionStart, search.selectionEnd] : null;
    githubPanelKeepView(host, () => this._drawOwned(host));
    if (!typing) return;
    const again = host.querySelector?.("input[data-owned-search]");
    again?.focus?.({ preventScroll: true });
    again?.setSelectionRange?.(...typing);
  }

  _drawOwned(host) {
    const esc = githubPanelEsc;
    const top = (pill, sub, body) => `<div class="card top">${this._banner("account", this._t("owned"), pill, sub)}<div class="cbody">${body}</div></div>`;
    if (!this._owned || (this._ownedBusy && !this._owned.repositories)) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const all = this._ownedShown();
    // Every row is drawn, the search hides the others in place (see _filterOwned)
    const rows = this._ownedRows(false);
    const sum = (key) => {
      const values = all.map((r) => r.stats?.[key]).filter((v) => typeof v === "number");
      return values.length ? values.reduce((a, b) => a + b, 0) : null;
    };
    const notes = this._owned.error ? `<div class="note bad" role="status">${esc(this._t("items_error", { error: this._owned.error }))}</div>` : "";
    const sub = [this._owned.login ? `github.com/${this._owned.login}` : "", this._fetchedLine(this._owned)].filter(Boolean).join(" · ");
    const sorts = GITHUB_PANEL_OWNED_SORTS.map(
      (v) => `<button data-owned-sort="${v}" aria-pressed="${v === this._ownedSort}">${esc(this._t(`sort_${v}`))}</button>`,
    ).join("");
    host.innerHTML = `
      ${top({ tone: this._owned.error ? "bad" : "", text: this._t("b_repos", { n: all.length }) }, sub,
        `<div class="kpis">${this._kpiTilesHtml(sum)}</div>
        <div class="chips"><label class="search">${githubPanelIcon("search")}<input type="search" data-owned-search placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}" value="${esc(this._ownedQuery)}"></label>
          <span class="grow"></span><button class="act quiet" data-action="owned-refresh"${this._ownedBusy ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("owned"))} · <span class="owned-count">${rows.length}</span></h2>
          <div class="seg" role="group" aria-label="${esc(this._t("sort_label"))}">${sorts}</div></div>
        <div class="rows">${rows.map((r) => this._ownedRowHtml(r)).join("")}<div class="note owned-empty"${rows.length ? " hidden" : ""}>${esc(this._t("empty"))}</div></div>
      </div>`;
    this._filterOwned(host);
    // To handle, between the head and the list, as in Repositories
    host.querySelector(".card.top")?.insertAdjacentHTML("afterend", `<div id="owned-handle">${this._ownedHandleHtml()}</div>`);
    this._bindOwnedHandle(host);
    host.querySelector("[data-action=owned-refresh]")?.addEventListener("click", () => {
      // The open items of the other repositories are asked again when they are unfolded next
      this._repoItems.clear();
      this._loadOwned(true);
      this._loadOwnedTodo(true);
      if (this._ownedOpen) this._loadRepoItems(this._ownedOpen, true);
    });
    const search = host.querySelector("input[data-owned-search]");
    search?.addEventListener("input", () => {
      this._ownedQuery = search.value;
      this._filterOwned(host);
    });
    for (const button of host.querySelectorAll("[data-owned-sort]"))
      button.addEventListener("click", () => {
        this._ownedSort = GITHUB_PANEL_OWNED_SORTS.includes(button.dataset.ownedSort) ? button.dataset.ownedSort : "name";
        try {
          localStorage.setItem("github_card.owned_sort", this._ownedSort);
        } catch (_err) {
          // no storage: the choice lasts until the page is left
        }
        this._renderOwned();
      });
    for (const button of host.querySelectorAll("[data-action^=owned-]:not([data-action=owned-expand]):not([data-action=owned-refresh])"))
      button.addEventListener("click", () => this._ownedFollowAction(button.dataset.action, button.dataset.repo));
    for (const button of host.querySelectorAll("[data-action=owned-expand]"))
      button.addEventListener("click", () => {
        // One repository unfolded at a time; its name again folds it
        this._ownedOpen = this._ownedOpen === button.dataset.repo ? null : button.dataset.repo;
        if (this._ownedOpen) this._loadRepoItems(this._ownedOpen);
        this._renderOwned();
      });
  }

  // ── Branches tab ──

  // The branches of my own repositories, apart from the default ones; loaded the first time the tab opens (cached by
  // the integration a few minutes), Refresh asks GitHub again.
  async _loadBranches(refresh = false) {
    if (!this._hass) return;
    this._branchesBusy = true;
    this._renderBranches();
    try {
      this._branches = await this._hass.callWS({ type: "github_card/branches", refresh });
    } catch (err) {
      this._branches = { branches: [], error: err?.message || String(err) };
    }
    this._branchesBusy = false;
    // A branch no longer listed is no longer ticked
    const keys = new Set((this._branches.branches || []).map((b) => this._branchKey(b)));
    for (const key of [...this._branchSel]) if (!keys.has(key)) this._branchSel.delete(key);
    this._renderBranches();
  }

  _branchKey(b) {
    return `${b.repo}\n${b.branch}`;
  }

  /** The minimum age of Settings, in days (0: every branch). */
  _branchAge() {
    const n = Number(this._settings?.branch_age_days ?? 1);
    return Number.isFinite(n) && n >= 0 ? n : 1;
  }

  /** The branches older than the age of Settings and matching the search, oldest first. */
  _branchRows() {
    const days = this._branchAge();
    const cutoff = Date.now() - days * 86400000;
    const q = this._branchQuery.trim().toLowerCase();
    return (this._branches?.branches || []).filter((b) => {
      const t = Date.parse(b.date || "");
      if (days > 0 && !(t < cutoff)) return false;
      return !q || `${b.repo}/${b.branch}`.toLowerCase().includes(q);
    });
  }

  _branchHtml(b) {
    const esc = githubPanelEsc;
    const key = this._branchKey(b);
    const on = this._branchSel.has(key);
    const [owner, repo] = String(b.repo).split("/");
    const t = Date.parse(b.date || "");
    const days = Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86400000)) : null;
    const label = esc(`${b.repo}/${b.branch}`);
    const tree = `https://github.com/${b.repo}/tree/${String(b.branch).split("/").map(encodeURIComponent).join("/")}`;
    const prUrl = /^https:\/\/github\.com\//.test(String(b.pr?.url || "")) ? b.pr.url : `https://github.com/${b.repo}/pull/${encodeURIComponent(b.pr?.number ?? "")}`;
    const pr = b.pr
      ? `<a class="rev warn" href="${esc(prUrl)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("b_open_pr", { number: b.pr.number }))}">${githubPanelIcon("pr")}#${esc(b.pr.number)}</a>`
      : "";
    const box = this._gh?.authenticated
      ? `<input type="checkbox" class="pick-repo" data-branch="${esc(key)}" aria-label="${label}" title="${label}"${on ? " checked" : ""}${this._branchBusy ? " disabled" : ""}>`
      : "";
    return `<div class="row${on && box ? " sel" : ""}">${box}
      <span class="ic">${githubPanelIcon("branch")}</span>
      <div class="who"><span class="n" title="${label}">${esc(b.branch)}</span><span class="s">${esc(repo || b.repo)} · ${esc(owner)}</span></div>
      ${pr}<span class="chip bdate" title="${esc(b.date || "")}">${esc((b.date || "").slice(0, 10))}${days === null ? "" : ` · ${esc(this._t("b_days", { n: days }))}`}</span>
      <a class="link" href="${esc(tree)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("open_github"))}" aria-label="${esc(this._t("open_github"))}">${githubPanelIcon("open")}</a></div>`;
  }

  _renderBranches() {
    const host = this.shadowRoot?.getElementById?.("branches");
    if (!host) return;
    const esc = githubPanelEsc;
    const days = this._branchAge();
    const top = (pill, sub, body) => `<div class="card top">${this._banner("branch", this._t("branches"), pill, sub)}<div class="cbody">${body}</div></div>`;
    if (!this._branches || (this._branchesBusy && !this._branches.branches)) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const rows = this._branchRows();
    const shown = new Set(rows.map((b) => this._branchKey(b)));
    const selected = [...this._branchSel].filter((k) => shown.has(k));
    const all = rows.some((b) => !b.pr) && rows.every((b) => b.pr || this._branchSel.has(this._branchKey(b)));
    const notes = [];
    if (this._branches.error) notes.push(`<div class="note bad" role="status">${esc(this._t("items_error", { error: this._branches.error }))}</div>`);
    const r = this._branchResult;
    if (r) {
      const ok = r.results.filter((x) => x.ok).length;
      const failed = r.results.filter((x) => !x.ok);
      if (ok) notes.push(`<div class="note good" role="status">${esc(this._t("b_deleted", { n: ok }))}</div>`);
      if (failed.length) {
        const why = (e) =>
          e === "default_branch" ? this._t("b_default_branch") : e === "invalid" || e === "not_listed" ? this._t("b_invalid") : /^gh_(missing|not_authenticated)$/.test(e) ? this._t(`c_err_${e}`) : e;
        notes.push(`<div class="note bad" role="status">${esc(this._t("b_failed", { n: failed.length }))}</div>`);
        notes.push(...failed.map((x) => `<div class="note bad">${esc(`${x.repo}/${x.branch} — ${why(x.error)}`)}</div>`));
      }
    }
    // Deleting goes through the GitHub CLI (the GitHub integration's token may not delete branches): the boxes and the
    // Delete button show on the same condition as the New repository tab, gh signed in
    const gh = Boolean(this._gh?.authenticated);
    const busy = this._branchBusy || this._branchesBusy;
    const actions = this._branchConfirm
      ? `<div class="row confirm"><div class="note">${esc(this._t("b_confirm", { n: selected.length }))}</div>
          <div class="b"><button class="act quiet" data-action="branch-cancel">${esc(this._t("cancel"))}</button>
          <button class="act bad" data-action="branch-delete-confirmed"${busy ? " disabled" : ""}>${esc(this._t("b_delete", { n: selected.length }))}</button></div></div>`
      : `<div class="bar"><label class="ball"><input type="checkbox" class="pick-repo" data-action="branch-all"${all ? " checked" : ""}${rows.length && !busy ? "" : " disabled"}>${esc(this._t("b_select_all"))}</label>
          <span class="grow"></span><button class="act bad" data-action="branch-delete"${selected.length && !busy ? "" : " disabled"}>${esc(this._t("b_delete", { n: selected.length }))}</button></div>`;
    const sub = [this._fetchedLine(this._branches), this._branches.repositories ? this._t("b_repos", { n: this._branches.repositories }) : ""].filter(Boolean).join(" · ");
    host.innerHTML = `
      ${top({ tone: this._branches.error ? "bad" : rows.length ? "warn" : "good", text: this._t("b_summary", { n: rows.length, days }) }, sub,
        `<div class="chips"><label class="search">${githubPanelIcon("search")}<input type="search" data-branch-search placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}" value="${esc(this._branchQuery)}"></label>
          <span class="grow"></span><button class="act quiet" data-action="refresh"${busy ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes.join("")}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("branches"))} · ${rows.length}</h2></div>
        ${rows.length && gh ? actions : ""}
        <div class="rows">${rows.length ? rows.map((b) => this._branchHtml(b)).join("") : `<div class="note">${esc(this._t("b_none", { days }))}</div>`}</div>
      </div>`;
    host.querySelector("[data-action=refresh]")?.addEventListener("click", () => {
      this._branchResult = null;
      this._loadBranches(true);
    });
    const search = host.querySelector("input[data-branch-search]");
    search?.addEventListener("input", () => {
      this._branchQuery = search.value;
      githubPanelKeepView(host, () => this._renderBranches());
    });
    for (const box of host.querySelectorAll("input[data-branch]"))
      box.addEventListener("change", () => {
        if (box.checked) this._branchSel.add(box.dataset.branch);
        else this._branchSel.delete(box.dataset.branch);
        this._branchConfirm = false;
        githubPanelKeepView(host, () => this._renderBranches());
      });
    host.querySelector("[data-action=branch-all]")?.addEventListener("change", (ev) => {
      // Deleting the branch of an open pull request closes it: those are left for a tick of their own
      for (const b of rows.filter((x) => !x.pr || !ev.target.checked)) {
        if (ev.target.checked) this._branchSel.add(this._branchKey(b));
        else this._branchSel.delete(this._branchKey(b));
      }
      githubPanelKeepView(host, () => this._renderBranches());
    });
    host.querySelector("[data-action=branch-delete]")?.addEventListener("click", () => {
      this._branchConfirm = true;
      this._renderBranches();
    });
    host.querySelector("[data-action=branch-cancel]")?.addEventListener("click", () => {
      this._branchConfirm = false;
      this._renderBranches();
    });
    host.querySelector("[data-action=branch-delete-confirmed]")?.addEventListener("click", () => this._deleteBranches());
  }

  /** Delete the ticked branches that are shown (the search and the age applied), after the confirmation. */
  async _deleteBranches() {
    const shown = this._branchRows().filter((b) => this._branchSel.has(this._branchKey(b)));
    if (!shown.length || this._branchBusy || !this._gh?.authenticated) return;
    this._branchBusy = true;
    this._branchConfirm = false;
    this._branchResult = null;
    this._renderBranches();
    try {
      this._branchResult = await this._hass.callWS({
        type: "github_card/delete_branches",
        branches: shown.map((b) => ({ repo: b.repo, branch: b.branch })),
      });
      if (!this._branchResult?.ok) this._branchResult = { results: shown.map((b) => ({ repo: b.repo, branch: b.branch, ok: false, error: this._branchResult?.error || "error" })) };
    } catch (err) {
      this._branchResult = { results: shown.map((b) => ({ repo: b.repo, branch: b.branch, ok: false, error: err?.message || String(err) })) };
    }
    const gone = new Set(this._branchResult.results.filter((x) => x.ok).map((x) => `${x.repo}\n${x.branch}`));
    if (this._branches?.branches) this._branches = { ...this._branches, branches: this._branches.branches.filter((b) => !gone.has(this._branchKey(b))) };
    for (const key of gone) this._branchSel.delete(key);
    this._branchBusy = false;
    this._renderBranches();
  }

  // ── New repository tab (GitHub CLI) ──

  /** Whether gh is installed and signed in on the Home Assistant host: the New repository tab shows only then. */
  async _loadGh(refresh = false) {
    try {
      this._gh = (await this._hass.callWS({ type: "github_card/gh_status", refresh })) || null;
      if (!this._gh) throw new Error("no status");
    } catch (_err) {
      // An older integration, or the connection gone: no tab (it comes back with the next load)
      this._gh = { installed: false, authenticated: false, login: null, error: null };
    }
    this._syncTabs();
    this._renderCreate();
    this._renderSettings();
    this._renderBranches();
  }

  /** A value of the form: what was typed, else the default of Settings. `homepage`: the website template of
   * Settings with {name} and {owner} replaced, until the field is edited. */
  _formValue(key) {
    const f = this._form;
    const s = this._settings || {};
    if (key === "visibility") return f.visibility ?? s.repo_visibility ?? "public";
    if (key === "topics") return f.topics ?? s.repo_topics ?? "";
    if (key === "homepage") {
      if (f.homepage !== null && f.homepage !== undefined) return f.homepage;
      const template = s.repo_homepage || "";
      const name = f.name.trim();
      if (!template || !name) return "";
      return template.replaceAll("{name}", name).replaceAll("{owner}", f.owner.trim() || this._gh?.login || "");
    }
    if (key === "repo_rulesets_from") return f.protect?.[key] ?? s[key] ?? "";
    if (GITHUB_PANEL_PROTECTIONS.includes(key)) return Boolean(f.protect?.[key] ?? s[key] ?? GITHUB_PANEL_PROTECTION_DEFAULTS[key]);
    return f[key];
  }

  /** The topics typed: split on commas and spaces, lower case, each once. */
  _topics(text = this._formValue("topics")) {
    const seen = [];
    for (const t of String(text || "").toLowerCase().split(/[\s,;]+/)) if (t && !seen.includes(t)) seen.push(t);
    return seen;
  }

  /** The first invalid value's error code (the integration checks again), or null. */
  _formError() {
    const f = this._form;
    const name = f.name.trim();
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/.test(name)) return "invalid_name";
    if (f.owner.trim() && !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(f.owner.trim())) return "invalid_owner";
    if (f.description.trim().length > 350) return "invalid_description";
    const homepage = this._formValue("homepage").trim();
    if (homepage && (homepage.length > 255 || !/^https?:\/\/[^\s/$.?#]\S*$/i.test(homepage))) return "invalid_homepage";
    const topics = this._topics();
    if (topics.length > GITHUB_PANEL_MAX_TOPICS || topics.some((t) => !/^[a-z0-9][a-z0-9-]{0,49}$/.test(t))) return "invalid_topics";
    const from = String(this._formValue("repo_rulesets_from")).trim();
    if (from && !/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(from)) return "invalid_rulesets_from";
    return null;
  }

  /** The protections' switches, from `value(key)`; shared by the tab (this repository) and Settings (defaults). */
  _protectionRows(value, attr) {
    const esc = githubPanelEsc;
    const toggle = (key) => {
      const hint = GITHUB_PANEL_STRINGS.en[`${key.replace("repo_", "p_")}_hint`] ? this._t(`${key.replace("repo_", "p_")}_hint`) : "";
      return `<label class="row toggle"><div class="who"><span class="n">${esc(this._t(key.replace("repo_", "p_")))}</span>${hint ? `<small>${esc(hint)}</small>` : ""}</div>
        <input type="checkbox" class="sw" role="switch" ${attr}="${key}"${value(key) ? " checked" : ""}></label>`;
    };
    return `<div class="rows">${GITHUB_PANEL_PROTECTIONS.map(toggle).join("")}</div>`;
  }

  _createTopicsHtml() {
    const list = this._topics();
    return list.length ? `<div class="chips">${list.map((t) => `<span class="chip">${githubPanelEsc(t)}</span>`).join("")}</div>` : "";
  }

  _createNoteHtml() {
    const esc = githubPanelEsc;
    const r = this._created;
    if (this._creating) return `<span class="note" role="status">${esc(this._t("c_creating"))}</span>`;
    if (r?.ok) {
      const link = `<a class="link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.full_name)}</a>`;
      let note = `<span class="note good" role="status">${this._t("c_created", { repo: link })}</span>`;
      const failed = (r.steps || []).filter((s) => !s.ok);
      if (failed.length) {
        const label = (step) => (step.startsWith("ruleset:") ? `${this._t("step_rulesets")} · ${step.slice(8)}` : this._t(`step_${step}`));
        note += `<span class="note warn" role="status">${esc(this._t("c_steps_failed"))}</span>`;
        note += failed.map((s) => `<span class="note warn">${esc(this._t("c_step_failed", { step: label(s.step), error: s.error || "" }))}</span>`).join("");
      }
      return note;
    }
    if (r && !r.ok) return `<span class="note bad" role="status">${esc(this._t(`c_err_${r.error}`, { error: r.message || r.error }))}</span>`;
    const invalid = this._formError();
    return this._form.name.trim() && invalid ? `<span class="note warn" role="status">${esc(this._t(`c_err_${invalid}`, { error: "" }))}</span>` : "";
  }

  _renderCreate() {
    const host = this.shadowRoot?.getElementById?.("create");
    if (!host) return;
    const esc = githubPanelEsc;
    const login = this._gh?.login || "";
    const top = (pill, sub) => this._banner("plus", this._t("create"), pill, sub);
    if (!this._gh?.authenticated) {
      host.innerHTML = `<div class="card top">${top(null, this._gh ? this._t("c_err_gh_not_authenticated") : this._t("loading"))}</div>`;
      return;
    }
    const field = (key, label, hint, attrs = "") => `<label class="ctl"><span>${esc(this._t(label))}</span>
        <div class="field"><input type="text" data-form="${key}" value="${esc(this._formValue(key))}" spellcheck="false" autocomplete="off"${attrs}></div>
        ${hint ? `<small>${esc(hint)}</small>` : ""}</label>`;
    const vis = ["public", "private"]
      .map((v) => `<button data-visibility="${v}" aria-pressed="${this._formValue("visibility") === v}">${esc(this._t(`c_${v}`))}</button>`)
      .join("");
    const invalid = this._formError();
    const disabled = this._creating || invalid ? " disabled" : "";
    host.innerHTML = `
      <div class="card list">
        <div class="sethead">${top({ tone: "good", text: this._t("c_gh_ready") }, login ? `gh · ${login}` : "gh")}</div>
        ${field("name", "c_name", "", ' required maxlength="100" placeholder="ha-my-card"')}
        ${field("owner", "c_owner", this._t("c_owner_hint", { login: login || "—" }), ` maxlength="39" placeholder="${esc(login)}"`)}
        ${field("description", "c_description", "", ' maxlength="350"')}
        ${field("homepage", "c_homepage", this._t("c_homepage_hint"), ' inputmode="url" maxlength="255" placeholder="https://"')}
        ${field("topics", "c_topics", this._t("c_topics_hint"), ' placeholder="home-assistant, lovelace"')}
        <div class="ctopics">${this._createTopicsHtml()}</div>
        <div class="row toggle"><div class="who"><span class="n">${esc(this._t("c_visibility"))}</span></div>
          <div class="seg" role="group" aria-label="${esc(this._t("c_visibility"))}">${vis}</div></div>
      </div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("c_protections"))}</h2><small class="note">${esc(this._t("c_defaults_hint"))}</small></div>
        ${this._protectionRows((k) => this._formValue(k), "data-protect")}
        <label class="ctl"><span>${esc(this._t("p_rulesets_from"))}</span>
          <div class="field"><input type="text" data-protect-text="repo_rulesets_from" value="${esc(this._formValue("repo_rulesets_from"))}" spellcheck="false" autocomplete="off" maxlength="140" placeholder="${esc(login || "owner")}/ha-template"></div>
          <small>${esc(this._t("p_rulesets_from_hint"))}</small></label>
      </div>
      <div class="card savebar"><button class="act" data-action="create-repo"${disabled}>${githubPanelIcon("plus")}${esc(this._t("c_submit"))}</button>
        <span class="cnote">${this._createNoteHtml()}</span></div>`;
    // Typing refreshes the computed website, the topics, the button and the message only, so the field keeps its focus
    const refresh = () => {
      const homepage = host.querySelector('input[data-form="homepage"]');
      if (homepage && this._form.homepage == null && homepage !== this.shadowRoot.activeElement) homepage.value = this._formValue("homepage");
      const ct = host.querySelector(".ctopics");
      if (ct) ct.innerHTML = this._createTopicsHtml();
      const button = host.querySelector("[data-action=create-repo]");
      if (button) button.disabled = this._creating || Boolean(this._formError());
      if (!this._creating) this._created = null;
      const cnote = host.querySelector(".cnote");
      if (cnote) cnote.innerHTML = this._createNoteHtml();
    };
    for (const input of host.querySelectorAll("input[data-form]"))
      input.addEventListener("input", () => {
        this._form[input.dataset.form] = input.value;
        refresh();
      });
    const protect = (key, value) => {
      this._form.protect = { ...(this._form.protect || {}), [key]: value };
      refresh();
    };
    for (const input of host.querySelectorAll("input[data-protect]")) input.addEventListener("change", () => protect(input.dataset.protect, input.checked));
    for (const input of host.querySelectorAll("input[data-protect-text]")) input.addEventListener("input", () => protect(input.dataset.protectText, input.value));
    for (const button of host.querySelectorAll("[data-visibility]"))
      button.addEventListener("click", () => {
        this._form.visibility = button.dataset.visibility;
        this._renderCreate();
      });
    host.querySelector("[data-action=create-repo]")?.addEventListener("click", () => this._createRepo());
  }

  async _createRepo() {
    if (this._creating || this._formError()) return;
    const f = this._form;
    const protect = {};
    for (const key of GITHUB_PANEL_PROTECTIONS) protect[key] = this._formValue(key);
    protect.repo_rulesets_from = String(this._formValue("repo_rulesets_from")).trim();
    this._creating = true;
    this._created = null;
    this._renderCreate();
    try {
      this._created = await this._hass.callWS({
        type: "github_card/create_repo",
        name: f.name.trim(),
        owner: f.owner.trim(),
        description: f.description.trim(),
        homepage: this._formValue("homepage").trim(),
        topics: this._topics(),
        visibility: this._formValue("visibility"),
        protect,
      });
    } catch (err) {
      this._created = { ok: false, error: "gh_failed", message: err?.message || String(err) };
    }
    this._creating = false;
    // Created: the form starts again from the defaults of Settings (the owner kept)
    if (this._created.ok) this._form = { ...GitHubPanel.emptyForm(), owner: f.owner };
    this._renderCreate();
  }

  static emptyForm() {
    // null: the default of Settings (visibility, website, topics, protections)
    return { name: "", owner: "", description: "", homepage: null, topics: null, visibility: null, protect: null };
  }

  /** Settings: whether the GitHub CLI is found and signed in on the Home Assistant host, and how to set it up. */
  _ghSettingsHtml() {
    const esc = githubPanelEsc;
    const g = this._gh;
    const [tone, text] = !g
      ? ["", this._t("loading")]
      : g.authenticated
        ? ["good", this._t("s_gh_ok", { login: g.login || "gh" })]
        : g.installed
          ? ["warn", this._t("s_gh_signed_out", { error: g.error || "" })]
          : ["warn", this._t("s_gh_missing")];
    const where = [g?.path, g?.config_dir ? `GH_CONFIG_DIR=${g.config_dir}` : ""].filter(Boolean).join(" · ");
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_gh"))}</h2>
          <button class="act quiet" data-action="gh-check"${this._ghChecking ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>
        <div class="note ${tone}" role="status">${esc(text)}</div>
        ${where ? `<small class="note">${esc(where)}</small>` : ""}
        ${g?.authenticated ? "" : `<small class="note">${esc(this._t("s_gh_hint"))}</small>`}
      </div>`;
  }

  /** Settings: the defaults of the New repository tab (shown when gh is signed in). */
  _newRepoSettingsHtml() {
    if (!this._gh?.authenticated) return "";
    const esc = githubPanelEsc;
    const text = (key, label, hint, attrs = "") => `<label class="ctl"><span>${esc(this._t(label))}</span>
        <div class="field"><input type="text" data-key="${key}" value="${esc(this._value(key) ?? "")}" spellcheck="false" autocomplete="off"${attrs}></div>
        <small>${esc(hint)}</small></label>`;
    const vis = ["public", "private"]
      .map((v) => `<button data-repo-visibility="${v}" aria-pressed="${(this._value("repo_visibility") || "public") === v}">${esc(this._t(`c_${v}`))}</button>`)
      .join("");
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_new_repo"))}</h2></div>
        <small class="note">${esc(this._t("s_new_repo_hint"))}</small>
        <div class="row toggle"><div class="who"><span class="n">${esc(this._t("c_visibility"))}</span></div>
          <div class="seg" role="group" aria-label="${esc(this._t("c_visibility"))}">${vis}</div></div>
        ${text("repo_homepage", "c_homepage", this._t("c_homepage_template_hint"), ' inputmode="url" maxlength="255" placeholder="https://example.org/projects/{name}/"')}
        ${text("repo_topics", "c_topics", this._t("c_topics_default_hint"), ' placeholder="home-assistant, lovelace"')}
        <div class="lhead"><h2 class="lname">${esc(this._t("c_protections"))}</h2></div>
        ${this._protectionRows((k) => this._value(k) ?? GITHUB_PANEL_PROTECTION_DEFAULTS[k], "data-key")}
        ${text("repo_rulesets_from", "p_rulesets_from", this._t("p_rulesets_from_hint"), ` maxlength="140" placeholder="${esc(this._gh?.login || "owner")}/ha-template"`)}
      </div>`;
  }

  // ── Settings tab ──

  _value(key) {
    return key in this._draft ? this._draft[key] : this._settings?.[key];
  }


  _changed() {
    return Object.keys(this._draft).some((k) => this._draft[k] !== this._settings?.[k]);
  }

  /** The Settings header card: its banner says whether the changes are saved. */
  _settingsTop() {
    const changed = this._changed();
    const patterns = this._value("filter") || "";
    // The tab's header opens the first settings card: alone in a card of its own, it was only an icon and a pill
    return `<div class="sethead">${this._banner("cog", this._t("settings"), { tone: changed ? "warn" : "good", text: this._t(changed ? "unsaved" : "up_to_date") }, patterns, "#7a8594")}</div>`;
  }

  /** Settings of My repositories: the background fetch interval (Off by default) and its notifications. */
  _ownedSettingsHtml(toggle) {
    const esc = githubPanelEsc;
    const minutes = Number(this._value("owned_refresh_minutes") ?? 0);
    const presets = [0, 15, 60, 360];
    const other = this._ownedOther || !presets.includes(minutes);
    const label = (m) => (m === 0 ? this._t("off") : m < 60 ? `${m} min` : `${m / 60} h`);
    const seg = presets.map((m) => `<button data-owned-refresh="${m}" aria-pressed="${!other && m === minutes}">${esc(label(m))}</button>`).join("");
    const field = other
      ? `<label class="field" title="${esc(this._t("s_owned_refresh"))}"><input type="number" inputmode="numeric" data-key="owned_refresh_minutes" aria-label="${esc(this._t("s_owned_refresh"))}" min="0" max="${GITHUB_PANEL_MAX_REFRESH}" step="1" value="${esc(String(minutes))}"></label>`
      : "";
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("owned"))}</h2></div>
        <div class="interval"><span class="ctl-l">${esc(this._t("s_owned_refresh"))}</span>
          <div class="seg" role="group" aria-label="${esc(this._t("s_owned_refresh"))}">${seg}<button data-owned-refresh="other" aria-pressed="${other}">${esc(this._t("other"))}</button></div>
          ${field}<small class="note">${esc(this._t("s_owned_refresh_hint"))}</small></div>
        <div class="rows">${toggle("owned_hide_archived", "s_owned_hide_archived", "s_owned_hide_archived_hint")}</div>
        <div class="rows${minutes ? "" : " off"}">${toggle("owned_notify_issues", "s_notify_issues", "s_owned_notify_hint", !minutes)}${toggle("owned_notify_pulls", "s_notify_pulls", "", !minutes)}${toggle("owned_notify_releases", "s_notify_releases", "", !minutes)}</div>
      </div>`;
  }

  _renderSettings() {
    const host = this.shadowRoot.getElementById?.("settings");
    if (!host) return;
    const esc = githubPanelEsc;
    if (!this._settings) {
      host.innerHTML = `<div class="card top">${this._banner("cog", this._t("settings"), null, this._t("loading"), "#7a8594")}</div>`;
      return;
    }
    const toggle = (key, label, hint, off = false) => `<label class="row toggle"><div class="who"><span class="n">${esc(this._t(label))}</span>${hint ? `<small>${esc(this._t(hint))}</small>` : ""}</div>
        <input type="checkbox" class="sw" role="switch" data-key="${key}"${this._value(key) ? " checked" : ""}${off ? " disabled" : ""}></label>`;
    const minutes = Number(this._value("refresh_minutes") ?? 15);
    const presets = [5, 15, 30, 60];
    const other = this._refreshOther || !presets.includes(minutes);
    const preset = presets
      .map((m) => `<button data-refresh="${m}" aria-pressed="${!other && m === minutes}">${esc(m < 60 ? `${m} min` : `${m / 60} h`)}</button>`)
      .join("");
    const changed = this._changed();
    host.innerHTML = `
      <div class="card list">
        ${this._settingsTop()}
        <div class="lhead"><h2 class="lname">${esc(this._t("s_filter"))}</h2></div>
        <label class="ctl"><span>${esc(this._t("s_patterns"))}</span>
          <div class="field"><input type="text" data-key="filter" value="${esc(this._value("filter"))}" placeholder="juju35/ha-*" spellcheck="false"></div>
          <small>${esc(this._t("s_filter_hint"))}</small></label>
        <div class="rows">${toggle("suggest_starred", "s_starred", "s_starred_hint")}${toggle("ignore_archived", "s_archived", "s_archived_hint")}</div>
      </div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_notify"))}</h2></div>
        <div class="rows">${toggle("notify_issues", "s_notify_issues", "s_notify_hint")}${toggle("notify_pulls", "s_notify_pulls", "")}${toggle("notify_releases", "s_notify_releases", "")}</div>
      </div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_refresh"))}</h2></div>
        <div class="interval">
          <div class="seg" role="group" aria-label="${esc(this._t("s_refresh"))}">${preset}<button data-refresh="other" aria-pressed="${other}">${esc(this._t("other"))}</button></div>
          ${other ? `<label class="field" title="${esc(this._t("s_refresh"))}"><input type="number" inputmode="numeric" data-key="refresh_minutes" aria-label="${esc(this._t("s_refresh"))}" min="${GITHUB_PANEL_MIN_REFRESH}" max="${GITHUB_PANEL_MAX_REFRESH}" step="1" value="${esc(String(this._value("refresh_minutes")))}"></label>` : ""}
          <small class="note">${esc(this._t("s_refresh_hint"))}</small>
        </div>
      </div>
      ${this._ownedSettingsHtml(toggle)}
      ${this._ghSettingsHtml()}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_branches"))}</h2></div>
        <label class="ctl"><span>${esc(this._t("s_branch_age"))}</span>
          <div class="field"><input type="number" inputmode="numeric" data-key="branch_age_days" min="0" max="${GITHUB_PANEL_MAX_BRANCH_AGE}" step="1" value="${esc(String(this._value("branch_age_days") ?? 1))}"></div>
          <small>${esc(this._t("s_branch_age_hint"))}</small></label>
      </div>
      ${this._newRepoSettingsHtml()}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_panel"))}</h2></div>
        <div class="rows"><div class="row toggle"><div class="who"><span class="n">${esc(this._t("s_hide_toolbar"))}</span><small>${esc(this._t("s_hide_toolbar_hint"))}</small></div>
          <div class="seg" role="group" aria-label="${esc(this._t("s_hide_toolbar"))}">${["off", "all", "non_admin"]
            .map((m) => `<button data-hide="${m}" aria-pressed="${githubPanelHideMode(this._value("hide_toolbar")) === m}">${esc(this._t(`hide_${m}`))}</button>`)
            .join("")}</div></div></div>
      </div>
      <div class="card savebar"><button class="act" data-action="save"${changed ? "" : " disabled"}>${esc(this._t("save"))}</button>
        ${changed ? `<button class="act quiet" data-action="revert">${esc(this._t("cancel"))}</button>` : ""}
        <span class="note ${this._saved ? "good" : changed ? "warn" : ""}" role="status">${esc(this._saved ? this._t("saved") : changed ? this._t("unsaved") : "")}</span></div>`;
    for (const input of host.querySelectorAll("input[data-key]")) {
      input.addEventListener(input.type === "checkbox" ? "change" : "input", () => {
        this._draft[input.dataset.key] =
          input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value;
        this._saved = false;
        // Typing only refreshes the header, the button and the message, so the field keeps its focus
        const now = this._changed();
        const save = host.querySelector("[data-action=save]");
        if (save) save.disabled = !now;
        const note = host.querySelector(".savebar .note");
        if (note) {
          note.className = `note ${now ? "warn" : ""}`;
          note.textContent = now ? this._t("unsaved") : "";
        }
        const top = host.querySelector(".sethead");
        if (top && (top.dataset.changed !== String(now) || input.dataset.key === "filter")) {
          top.outerHTML = this._settingsTop();
          host.querySelector(".sethead").dataset.changed = String(now);
        }
      });
    }
    for (const button of host.querySelectorAll("[data-refresh]"))
      button.addEventListener("click", () => {
        if (button.dataset.refresh === "other") this._refreshOther = true;
        else {
          this._refreshOther = false;
          this._draft.refresh_minutes = Number(button.dataset.refresh);
          this._saved = false;
        }
        this._renderSettings();
      });
    for (const button of host.querySelectorAll("[data-owned-refresh]"))
      button.addEventListener("click", () => {
        if (button.dataset.ownedRefresh === "other") this._ownedOther = true;
        else {
          this._ownedOther = false;
          this._draft.owned_refresh_minutes = Number(button.dataset.ownedRefresh);
          this._saved = false;
        }
        this._renderSettings();
      });
    for (const button of host.querySelectorAll("[data-repo-visibility]"))
      button.addEventListener("click", () => {
        this._draft.repo_visibility = button.dataset.repoVisibility;
        if (this._draft.repo_visibility === this._settings?.repo_visibility) delete this._draft.repo_visibility;
        this._saved = false;
        this._renderSettings();
      });
    for (const button of host.querySelectorAll("[data-hide]"))
      button.addEventListener("click", () => {
        this._draft.hide_toolbar = button.dataset.hide;
        if (this._draft.hide_toolbar === this._settings?.hide_toolbar) delete this._draft.hide_toolbar;
        this._saved = false;
        this._renderSettings();
      });
    host.querySelector("[data-action=gh-check]")?.addEventListener("click", async () => {
      this._ghChecking = true;
      this._renderSettings();
      await this._loadGh(true);
      this._ghChecking = false;
      this._renderSettings();
    });
    host.querySelector("[data-action=save]")?.addEventListener("click", () => this._save());
    host.querySelector("[data-action=revert]")?.addEventListener("click", () => {
      this._draft = {};
      this._refreshOther = false;
      this._ownedOther = false;
      this._renderSettings();
    });
  }

  async _save() {
    const draft = { ...this._draft };
    if ("refresh_minutes" in draft) {
      const n = Math.round(Number(draft.refresh_minutes));
      draft.refresh_minutes = Number.isFinite(n)
        ? Math.min(GITHUB_PANEL_MAX_REFRESH, Math.max(GITHUB_PANEL_MIN_REFRESH, n))
        : this._settings.refresh_minutes;
    }
    if ("owned_refresh_minutes" in draft) {
      const n = Math.round(Number(draft.owned_refresh_minutes));
      draft.owned_refresh_minutes = Number.isFinite(n) ? Math.min(GITHUB_PANEL_MAX_REFRESH, Math.max(0, n)) : this._settings.owned_refresh_minutes;
    }
    if ("branch_age_days" in draft) {
      const n = Math.round(Number(draft.branch_age_days));
      draft.branch_age_days = Number.isFinite(n) ? Math.min(GITHUB_PANEL_MAX_BRANCH_AGE, Math.max(0, n)) : this._settings.branch_age_days;
    }
    try {
      const res = await this._hass.callWS({ type: "github_card/update_settings", ...draft });
      if (res.ok) {
        this._settings = res.settings;
        this._draft = {};
        this._saved = true;
        this._syncBare();
      }
    } catch (err) {
      console.error("GitHub panel: could not save the settings", err);
    }
    this._renderSettings();
    this._renderCreate();
    this._renderBranches();
    this._renderOwned();
    // The settings choose the repositories offered
    await this._load();
  }
}

if (!customElements.get("github-panel")) customElements.define("github-panel", GitHubPanel);
