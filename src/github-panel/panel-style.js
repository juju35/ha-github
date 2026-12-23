import { ghSceneStyle } from "../github-card/desk-scene.js";
import { githubPanelSceneStyle } from "./tab-scenes.js";
// The panel's stylesheet (the cards' charter: header cards, lists, rows, tiles, pills), set once in its shadow root.
export const GITHUB_PANEL_STYLE = `${ghSceneStyle()}
    :host { display:block; min-height:100%; background:transparent; color:var(--primary-text-color);
            --gh-accent:#8957e5; --tone-good:var(--success-color, #43a047); --tone-warn:var(--warning-color, #ffa600); --tone-bad:var(--error-color, #db4437); }
    .i { width:18px; height:18px; fill:currentColor; flex:none; }
    /* The top bar: the open tab's picture across the page (title, status, Refresh / GitHub / settings in its corner), as
       on the ENT ONE panel; the tabs under it, on the page background, sticky */
    .topbar .banner { height:90px; }
    .topbar .bhead { padding:0 8px; right:calc(min(230px, 44%) + 150px); }
    .topbar .bname { font-size:20px; }
    .topbar .hmenu { flex:none; color:inherit; }
    .topbar .gh-scene { left:0; right:0; bottom:10px; width:100%; height:92px; }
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
    @media (max-width: 600px) { .topbar .gh-scene { display:none; } .topbar .bhead { right:150px; } }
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
    .more .pop .chip { justify-content:space-between; border-radius:8px; min-height:32px; border-color:transparent; }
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
    /* Buttons: an outline on a see-through face, never filled (ha-* charter; the look is set below) */
    .act { display:inline-flex; align-items:center; gap:6px; cursor:pointer; font:inherit; font-size:13px; font-weight:500; padding:6px 12px;
           border-radius:18px; color:color-mix(in srgb, var(--gh-accent) 40%, var(--primary-text-color, #212121)); background:none; border:1px solid color-mix(in srgb, var(--gh-accent) 60%, transparent); white-space:nowrap; }
    .act .i { width:16px; height:16px; }
    .act:hover:not([disabled]) { background:color-mix(in srgb, var(--gh-accent) 8%, transparent); }
    .act.quiet { color:var(--primary-text-color); border-color:color-mix(in srgb, var(--primary-text-color, #212121) 18%, transparent); }
    .act.bad { color:color-mix(in srgb, var(--tone-bad) 40%, var(--primary-text-color, #212121)); border-color:color-mix(in srgb, var(--tone-bad) 60%, transparent); }
    .act[disabled] { opacity:.5; cursor:default; }
    .act:focus-visible, .tab:focus-visible, a:focus-visible, input:focus-visible { outline:2px solid var(--gh-accent); outline-offset:1px; }
    /* The rounded field shows the focus itself: no second frame around its text */
    .search input:focus-visible, .field input:focus-visible, .field textarea:focus-visible { outline:0; }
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
    .info { display:inline-flex; align-items:center; gap:10px; font-size:12px; color:var(--secondary-text-color); flex:none; }
    .info > span { display:inline-flex; align-items:center; gap:3px; }
    .info .i { width:14px; height:14px; }
    .info .star .i { color:#e3a008; } .info .ok .i { color:var(--tone-good); } .info .tag .i { color:var(--gh-accent); } .info .dl .i { color:#3b82f6; }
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
    /* My repositories: a failing CI on the default branch — a red edge on the row, its flag opening the checks, and
       the filter that shows only these repositories */
    .row.ci-bad { border-color:color-mix(in srgb, var(--tone-bad) 45%, transparent); background:color-mix(in srgb, var(--tone-bad) 7%, var(--gh-sec, transparent)); }
    .row a.rev.ci { text-decoration:none; }
    .row a.rev.ci:hover { text-decoration:underline; }
    .act.ci-chip { color:color-mix(in srgb, var(--tone-bad) 55%, var(--primary-text-color)); border-color:color-mix(in srgb, var(--tone-bad) 40%, transparent); }
    .act.ci-chip .i { color:var(--tone-bad); }
    .act.ci-chip[aria-pressed=true] { border-color:var(--tone-bad); box-shadow:inset 0 0 0 1px var(--tone-bad); }
    .row[hidden], .detail[hidden], .note[hidden] { display:none; }
    /* An unfolded repository of My repositories: its open pull requests and issues under its details */
    .ritems { display:flex; flex-direction:column; gap:10px; margin-top:10px; }
    .rsec { display:flex; flex-direction:column; gap:6px; }
    .rhead { display:flex; align-items:center; gap:6px; margin:0; font-size:12px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:var(--secondary-text-color); }
    .rhead .i { width:16px; height:16px; }
    .more-gh { align-self:flex-start; font-size:12.5px; color:var(--gh-accent); text-decoration:none; }
    .more-gh:hover { text-decoration:underline; }
    @media (max-width: 600px) { .row .flag.muted { display:none; } }
    /* A small screen keeps the dot of a running CI, not its words (the tooltip and the screen readers keep them) */
    @media (max-width: 600px) { .row a.rev.ci.warn { font-size:0; gap:0; padding:4px 6px; } }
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
    /* The head of a tab: its banner, the buttons of its list, Refresh as a round icon; on a phone the buttons go under it */
    .vhead { display:flex; align-items:center; gap:8px; min-width:0; }
    .vhead > .thead { flex:1 1 0; min-width:220px; padding:0; }
    .vtools { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; gap:8px; }
    .vtools:empty { display:none; } .vtools > .search { flex:0 1 240px; width:240px; }
    .vhead .act.rf { flex:none; width:36px; height:36px; padding:0; justify-content:center; }
    .act.rf .i { width:18px; height:18px; } .act.rf.spin .i { animation:gh-spin 1s linear infinite; }
    @media (prefers-reduced-motion: reduce) { .act.rf.spin .i { animation:none; } }
    .card.top > .vhead { padding:12px 16px 0; }
    /* Not clipped: the menu of the repositories may be taller than the list */
    .card.list.view { padding:12px 16px 16px; gap:10px; overflow:visible; }
    .vempty { display:flex; flex-direction:column; align-items:center; gap:4px; padding:18px 12px 22px; text-align:center; font-size:14px; color:var(--secondary-text-color); }
    .vempty .ic { width:48px; height:48px; margin-bottom:4px; border-radius:50%; display:grid; place-items:center; color:var(--tone-good); background:color-mix(in srgb, var(--tone-good) 16%, transparent); }
    .vempty .ic .i { width:26px; height:26px; }
    .vempty b { font-size:15px; font-weight:500; color:var(--primary-text-color); }
    @media (max-width:600px) {
      main { padding:10px; } .card.list.view { padding:12px; } .card.top > .vhead { padding:12px 12px 0; }
      .card.top > .cbody { padding:12px; } .cbody > .chips > .search { flex:1 1 100%; box-sizing:border-box; }
      .vhead { flex-wrap:wrap; } .vhead > .thead { min-width:0; } .vtools { order:3; flex:1 1 100%; }
      .vtools > * { flex:1 1 auto; justify-content:center; } .vtools > .search { flex:1 1 100%; width:auto; box-sizing:border-box; }
    }
    .lhead { display:flex; align-items:center; gap:8px; flex-wrap:wrap; min-height:36px; }
    .pick-acts { display:contents; }
    .lname { flex:1 1 140px; margin:0; font-size:12px; font-weight:500; letter-spacing:.05em; text-transform:uppercase; color:var(--secondary-text-color); }
    .rows { display:flex; flex-direction:column; gap:6px; container-type:inline-size; }
    .grow { flex:1; }
    /* Banner */
    .banner { position:relative; height:90px; overflow:hidden; color:#1f2328; --gh-muted:#5d6670; container-type:inline-size; }
    .banner.night { color:#fff; --gh-muted:rgba(255,255,255,.78); }
    .gh-scene { position:absolute; }
    .ground { position:absolute; left:0; right:0; bottom:0; height:10px; }
${githubPanelSceneStyle()}    .bhead { position:absolute; left:0; top:0; bottom:10px; right:calc(min(230px, 44%) + 28px); padding:0 16px; display:flex; align-items:center; gap:12px; min-width:0; }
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
    @container (max-width:420px) { .gh-scene { display:none; } .bhead { right:0; } }
    /* Tiles and rows */
    .kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:8px; }
    /* Running CI: a run's state, its jobs, the releases told apart */
    .ic.run .i { animation:gh-turn 1.1s linear infinite; } @keyframes gh-turn { to { transform:rotate(360deg); } }
    .ic.run { color:color-mix(in srgb, var(--tone-warn) 70%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-warn) 16%, transparent); }
    .ic.wait { color:var(--secondary-text-color); background:color-mix(in srgb, var(--secondary-text-color) 14%, transparent); }
    .row.rel { border-color:color-mix(in srgb, #3b82f6 45%, transparent); background:color-mix(in srgb, #3b82f6 7%, var(--gh-sec)); }
    .rmeta { display:flex; align-items:center; gap:6px; flex:none; } .rmeta .rev { display:inline-flex; align-items:center; gap:4px; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .rmeta .rev .i { width:12px; height:12px; flex:none; } .rmeta .dur { font-size:12.5px; font-variant-numeric:tabular-nums; min-width:64px; text-align:right; color:var(--secondary-text-color); }
    .rev.info2 { color:color-mix(in srgb, #3b82f6 60%, var(--primary-text-color)); background:color-mix(in srgb, #3b82f6 15%, transparent); }
    .jobs { display:flex; flex-direction:column; gap:2px; } .job { display:flex; align-items:center; gap:8px; font-size:13px; padding:5px 0; min-width:0; }
    .job .i { width:16px; height:16px; flex:none; color:var(--secondary-text-color); } .job.done .i { color:var(--tone-good); } .job.bad .i { color:var(--tone-bad); } .job.now .i { color:var(--tone-warn); animation:gh-turn 1.1s linear infinite; }
    .job .jn { font-weight:500; } .job .js { color:var(--secondary-text-color); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1; min-width:0; } .job .jt { color:var(--secondary-text-color); font-variant-numeric:tabular-nums; }
    .rmeta .rev:has(.i)::before { display:none; }
    #runs .act.stop { min-width:0; } #runs .act.stop .i { color:var(--tone-bad); }
    @media (prefers-reduced-motion: reduce) { .ic.run .i, .job.now .i { animation:none; } }
    #runs { container-type:inline-size; }
    @container (max-width:600px) { #runs .row:not(.confirm) { flex-wrap:wrap; } #runs .row .who { flex:1 1 calc(100% - 90px); } #runs .rmeta { order:2; flex:1 1 0; padding-left:36px; min-width:0; } #runs .rmeta .dur { margin-left:auto; } #runs .rmeta .ev, #runs .row.rel .rev.muted { display:none; } #runs .rmeta .dur { white-space:nowrap; } #runs .act.stop { padding:8px; } #runs .act.stop, #runs .row .link { order:3; } #runs .act.stop span { display:none; } }
    .rate { display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px; font-size:12.5px; color:var(--secondary-text-color); font-variant-numeric:tabular-nums; } .rate:empty { display:none; }
    /* My repositories: the counters in pairs, four in a row, two on a phone */
    #owned .kpis { grid-template-columns:repeat(4, minmax(0, 1fr)); }
    #owned .card.top > .cbody { container-type:inline-size; }
    @container (max-width:560px) { #owned .kpis { grid-template-columns:repeat(2, minmax(0, 1fr)); } #owned .kpis .kv span { white-space:normal; } }
    .tile { display:flex; align-items:center; gap:10px; min-height:56px; padding:8px 10px 8px 8px; border-radius: 10px; background:var(--gh-sec); box-sizing:border-box; min-width:0; }
    .kv { display:flex; flex-direction:column; min-width:0; }
    .kv b { font-size:17px; font-weight:500; line-height:1.2; }
    .kv span { font-size:12px; color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .ic { width:40px; height:40px; flex:none; border-radius:50%; display:grid; place-items:center; color:var(--primary-text-color);
          background:color-mix(in srgb, var(--secondary-text-color) 14%, transparent); }
    .ic .i { width:20px; height:20px; }
    .ic.acc { color:var(--gh-ink); background:color-mix(in srgb, var(--gh-accent) 16%, transparent); }
    .ic.good { color:color-mix(in srgb, var(--tone-good) 70%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-good) 16%, transparent); }
    .ic.done { color:color-mix(in srgb, #8250df 75%, var(--primary-text-color)); background:color-mix(in srgb, #8250df 16%, transparent); }
    .crow { display:flex; align-items:center; gap:6px; min-width:0; }
    .crow > .item { flex:1; min-width:0; }
    .crow.dim > .item { opacity:.7; }
    .crow .rd { all:unset; width:36px; height:36px; flex:none; border-radius:50%; display:grid; place-items:center; cursor:pointer;
                color:var(--primary-text-color); background:var(--gh-sec); }
    .crow .rd:hover { color:var(--gh-ink); }
    .crow .rd:focus-visible { outline:2px solid var(--gh-accent); outline-offset:1px; }
    .crow .rd .i { width:18px; height:18px; }
    /* Dependabot's pull requests together */
    .botrow { margin-bottom:8px; }
    .card.list > .botrow:only-child { margin-bottom:0; }
    .botrow .crow > .row { flex:1; background:none; border:0; }
    .botrow .cnt { display:flex; flex-wrap:wrap; gap:6px; justify-content:flex-end; }
    .botrow .mask .note { display:flex; align-items:center; gap:8px; }
    .botrow .mask:not(.bot) .note { display:block; }
    .botrow .mask .note .i { width:16px; height:16px; flex:none; }
    .bprog { height:6px; border-radius:3px; margin-top:8px; overflow:hidden; background:color-mix(in srgb, var(--primary-text-color) 12%, transparent); }
    .bprog i { display:block; height:100%; border-radius:3px; background:#8250df; transition:width .3s; }
    @container (max-width:600px) { .botrow .act.mg.botgo { padding:6px 12px; } .botrow .act.mg.botgo span { display:inline; } .botrow .crow { flex-wrap:wrap; justify-content:flex-end; padding-bottom:10px; } .botrow .crow > .row { flex:1 1 100%; } .botrow .cnt { flex:1 1 100%; justify-content:flex-start; padding-left:50px; } }
    /* My repositories waiting for a release */
    .row.rel-wait { border-color:color-mix(in srgb, #0969da 45%, transparent); background:color-mix(in srgb, #0969da 7%, var(--gh-sec, transparent)); }
    /* Many flags on a middle-sized panel: they go to a second line rather than over the name */
    @container (min-width:601px) { .row[data-owned] { flex-wrap:wrap; justify-content:flex-end; } .row[data-owned] > .who { flex:1 1 130px; min-width:130px; } }
    .rev.wait { color:color-mix(in srgb, #0969da 60%, var(--primary-text-color)); background:color-mix(in srgb, #0969da 16%, transparent); }
    .row a.rev.wait:hover { text-decoration:underline; }
    .act.ci-chip.wait-chip { color:color-mix(in srgb, #0969da 60%, var(--primary-text-color)); border-color:color-mix(in srgb, #0969da 45%, transparent); }
    .act.ci-chip.wait-chip .i { color:inherit; }
    .act.ci-chip.wait-chip[aria-pressed=true] { border-color:#0969da; box-shadow:inset 0 0 0 1px #0969da; }
    .wsec { margin:4px 0 12px; }
    .wlist { display:flex; flex-direction:column; border-radius:10px; overflow:hidden; background:var(--gh-sec); }
    .wcommit { display:flex; align-items:center; gap:10px; padding:8px 12px; font-size:13.5px; color:var(--primary-text-color); text-decoration:none; }
    .wcommit + .wcommit { border-top:1px solid var(--divider-color, rgba(127,127,127,.15)); }
    .wcommit:hover .t { text-decoration:underline; }
    .wcommit .t { flex:1; min-width:0; overflow-wrap:anywhere; }
    .wcommit code { font-size:12px; color:var(--secondary-text-color); }
    /* The pull requests linked to an issue, in its tile */
    .irow { min-width:0; border-radius:10px; background:var(--gh-sec); }
    .irow > a.row.item { background:none; border:0; }
    .irow > a.row.item:hover { background:color-mix(in srgb, var(--gh-accent) 7%, transparent); }
    .crow > .irow { flex:1; } .crow.dim > .irow { opacity:.7; }
    .lprs { display:flex; flex-direction:column; gap:2px; padding:0 10px 8px 52px; }
    .lpr { display:flex; align-items:center; gap:8px; min-width:0; padding:5px 8px; border-radius:8px; font-size:13px; color:var(--primary-text-color); text-decoration:none; }
    .lpr:hover { background:color-mix(in srgb, var(--gh-accent) 9%, transparent); } .lpr:hover .t { text-decoration:underline; }
    .lpr:focus-visible { outline:2px solid var(--gh-accent); outline-offset:-1px; }
    .lpr > .i { width:16px; height:16px; flex:none; color:var(--gh-ink); }
    .lpr .num { flex:none; color:var(--secondary-text-color); }
    .lpr .t { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .lpr .rev { flex:none; }
    @container (max-width:600px) { .lprs { padding-left:10px; } .lpr { flex-wrap:wrap; } .lpr .t { order:3; flex:1 1 100%; white-space:normal; } }
    /* Ask AI */
    .ailogo { display:inline-flex; width:18px; height:18px; flex:none; color:var(--primary-text-color); }
    .ailogo svg { width:100%; height:100%; }
    a.act { text-decoration:none; }
    .act.ai[aria-expanded=true], .aipick[aria-pressed=true] { border-color:var(--gh-accent); box-shadow:inset 0 0 0 1px var(--gh-accent); }
    .aisheet { display:flex; flex-direction:column; gap:12px; margin:8px 0 12px; padding:14px; border-radius:10px; border:1px solid color-mix(in srgb, var(--gh-accent) 35%, transparent); background:color-mix(in srgb, var(--gh-accent) 5%, transparent); }
    .aisheet .b { display:flex; justify-content:flex-end; flex-wrap:wrap; gap:8px; }
    .aiprompt summary { cursor:pointer; width:fit-content; font-size:13px; color:var(--secondary-text-color); }
    .aiprompt pre { margin:8px 0 0; padding:12px; max-height:320px; overflow:auto; border-radius:10px; background:var(--gh-sec); font:12.5px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space:pre-wrap; overflow-wrap:anywhere; }
    .airel { display:flex; flex-direction:column; border-radius:10px; overflow:hidden; background:var(--gh-sec); }
    .airow { display:flex; align-items:center; flex-wrap:wrap; gap:6px 12px; padding:9px 12px; cursor:pointer; }
    .airow + .airow { border-top:1px solid var(--divider-color, rgba(127,127,127,.15)); }
    .airow.off { cursor:default; } .airow.off .who, .airow.off .ver { opacity:.6; }
    .airow .who { flex:1; min-width:120px; }
    .airow .ver { font-size:13.5px; white-space:nowrap; font-variant-numeric:tabular-nums; }
    /* Settings: a prompt at a time, a dot on those the user wrote */
    .aiedit { display:flex; flex-direction:column; gap:10px; margin-top:6px; } .aiedit h3 { flex:none; }
    .aiedit .own { width:7px; height:7px; border-radius:50%; background:var(--gh-accent); margin-left:6px; flex:none; } .aiedit .own[hidden] { display:none; }
    .field textarea { flex:1; min-width:0; box-sizing:border-box; border:0; outline:0; background:none; color:var(--primary-text-color); font:13px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; padding:10px 12px; resize:vertical; min-height:160px; }
    .aifoot { display:flex; align-items:center; gap:10px; flex-wrap:wrap; } .aifoot .note { flex:1 1 240px; }
    .aipicks { display:flex; flex-wrap:wrap; gap:8px; }
    .wsec .rhead .act { text-transform:none; letter-spacing:0; }
    .wsec .rhead .ailogo { width:18px; height:18px; }
    .aibar { display:flex; justify-content:flex-end; margin:6px 0 10px; }
    /* Branches: merged or not */
    .rev.mrgd { color:color-mix(in srgb, #8250df 60%, var(--primary-text-color)); background:color-mix(in srgb, #8250df 15%, transparent); }
    .bst { display:flex; flex-wrap:wrap; gap:6px; justify-content:flex-end; }
    .lost { color:color-mix(in srgb, var(--tone-bad) 60%, var(--primary-text-color)); }
    /* The pager under a long list */
    .pager { display:flex; align-items:center; justify-content:center; gap:12px; padding:12px 0 2px; font-size:13px; color:var(--secondary-text-color); font-variant-numeric:tabular-nums; }
    .pager { flex-wrap:wrap; }
    .pgs { font:inherit; color:var(--primary-text-color); height:36px; padding:0 10px; border-radius:18px; cursor:pointer; background:var(--card-background-color, #fff);
           border:1px solid color-mix(in srgb, var(--primary-text-color, #212121) 18%, transparent); }
    .pgs:focus-visible { outline:2px solid var(--gh-accent); outline-offset:1px; }
    .act.pg { width:36px; height:36px; padding:0; justify-content:center; box-sizing:border-box; }
    .act.pg .i { width:20px; height:20px; }
    .act.pg.prev .i { transform:rotate(180deg); }
    .card.list, .rsec { scroll-margin-top:140px; }
    /* A pull request and its Merge button in one tile, the confirmation under them */
    .mrow { border-radius:10px; background:var(--gh-sec); border:1px solid transparent; box-sizing:border-box; }
    .mrow.asking { border-color:color-mix(in srgb, var(--tone-good) 45%, transparent); }
    .mrow .crow { padding-right:10px; }
    .mrow a.row.item { background:none; border:0; }
    .mrow .crow:has(a.item:hover) { background:color-mix(in srgb, var(--gh-accent) 7%, transparent); border-radius:10px; }
    .act.mg, .act.mgo { flex:none; color:color-mix(in srgb, #8250df 60%, var(--primary-text-color)); border-color:color-mix(in srgb, #8250df 55%, transparent); }
    .act.mg:hover:not([disabled]), .act.mgo:hover:not([disabled]) { background:color-mix(in srgb, #8250df 10%, transparent); }
    .act.mg.up, .act.mgo.up { color:color-mix(in srgb, var(--tone-warn) 50%, var(--primary-text-color)); border-color:color-mix(in srgb, var(--tone-warn) 60%, transparent); }
    .act.mg.up .i, .act.mgo.up .i { color:inherit; }
    .act.mg.up:hover:not([disabled]), .act.mgo.up:hover:not([disabled]) { background:color-mix(in srgb, var(--tone-warn) 10%, transparent); }
    .mask { display:flex; align-items:center; gap:10px; flex-wrap:wrap; padding:8px 10px 10px 58px; border-top:1px solid var(--divider-color, rgba(127,127,127,.15)); }
    .mask .mtext { flex:1 1 220px; min-width:0; }
    .mask .note { padding:2px 0; }
    .mask .b { display:flex; gap:8px; margin-left:auto; }
    .mrow.asking:has(.mask.warn) { border-color:color-mix(in srgb, var(--tone-warn) 55%, transparent); }
    @container (max-width:600px) { .act.mg { padding:8px; } .act.mg span { display:none; } .mask { padding-left:10px; } }
    .ic.gold { color:#9a6b00; background:rgba(232,168,0,.18); }
    .ic.blue { color:color-mix(in srgb, #3b82f6 75%, var(--primary-text-color)); background:color-mix(in srgb, #3b82f6 16%, transparent); }
    .row { border-top:0; padding:8px 10px 8px 8px; min-height:56px; border-radius:10px; background:var(--gh-sec); box-sizing:border-box; border:1px solid transparent; }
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
    /* No filled button (ha-* charter): an outline on a see-through face, 36 px high (border-box). The main action of a
       block (save, create, follow) shows by its accent outline, icon and text, a destructive one in red; the others
       are neutral. */
    .act { min-height:36px; box-sizing:border-box; padding:0 13px; border-radius:18px; border:1px solid color-mix(in srgb, var(--gh-accent) 60%, transparent); color:color-mix(in srgb, var(--gh-accent) 40%, var(--primary-text-color, #212121)); background:transparent; }
    .act .i { color:var(--gh-accent); }
    .act:hover:not([disabled]) { background:color-mix(in srgb, var(--gh-accent) 8%, transparent); border-color:color-mix(in srgb, var(--gh-accent) 40%, transparent); }
    .act.quiet { color:var(--primary-text-color); border-color:color-mix(in srgb, var(--primary-text-color, #212121) 18%, transparent); background:transparent; }
    .act.quiet .i { color:var(--secondary-text-color); }
    .act.quiet:hover:not([disabled]) { background:color-mix(in srgb, var(--gh-accent) 8%, transparent); border-color:color-mix(in srgb, var(--gh-accent) 40%, transparent); }
    .row .act.quiet { background:transparent; }
    .act.bad { color:color-mix(in srgb, var(--tone-bad) 40%, var(--primary-text-color, #212121)); border-color:color-mix(in srgb, var(--tone-bad) 60%, transparent); background:transparent; }
    .row > .act { min-width:0; }
    .search { flex:0 1 260px; min-width:160px; height:36px; border:0; border-radius:18px; padding:0 4px 0 12px; gap:6px; color:var(--secondary-text-color); background:var(--gh-sec); }
    .search .i { width:16px; height:16px; }
    .search:focus-within { box-shadow:inset 0 0 0 2px var(--gh-accent); }
    .search input { padding:8px 6px; color:var(--primary-text-color); }
    /* Segmented choices: an outlined group on a see-through face, the chosen one ringed in the accent (no fill). */
    .seg { display:inline-flex; flex-wrap:wrap; gap:2px; padding:2px; border-radius:18px; box-sizing:border-box; border:1px solid color-mix(in srgb, var(--primary-text-color, #212121) 18%, transparent); background:transparent; }
    .seg button { border:0; background:none; cursor:pointer; font:inherit; font-size:13px; font-weight:500; padding:6px 12px; border-radius:15px; color:var(--secondary-text-color); }
    .seg button:hover { color:var(--primary-text-color); }
    .seg button[aria-pressed="true"] { background:transparent; color:color-mix(in srgb, var(--gh-accent) 40%, var(--primary-text-color, #212121)); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--gh-accent) 60%, transparent); }
    .seg button:focus-visible, .chip:focus-visible { outline:2px solid var(--gh-accent); outline-offset:1px; }
    .chips { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
    /* Branches: the date and age of the last commit, the select-all box */
    .row .bdate { cursor:default; min-height:24px; font-size:12px; font-variant-numeric:tabular-nums; background:var(--gh-sec); border-color:transparent; }
    .row a.rev { text-decoration:none; display:inline-flex; align-items:center; gap:3px; }
    .ball { display:inline-flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; }
    /* New repository: the topics typed as chips (not buttons), the result next to the Create button */
    .ctopics:empty { display:none; }
    .ctopics .chip { cursor:default; min-height:26px; font-size:12px; background:var(--gh-sec); border-color:transparent; }
    .cnote { display:flex; flex-direction:column; gap:2px; min-width:0; }
    .cnote a { color:var(--gh-accent); font-weight:600; }
    .chip { display:inline-flex; align-items:center; gap:6px; min-height:34px; padding:0 12px; border-radius:18px; box-sizing:border-box; border:1px solid color-mix(in srgb, var(--primary-text-color, #212121) 18%, transparent); cursor:pointer;
            font:inherit; font-size:13px; font-weight:500; color:var(--primary-text-color); background:transparent; }
    button.chip:hover { background:color-mix(in srgb, var(--gh-accent) 8%, transparent); border-color:color-mix(in srgb, var(--gh-accent) 40%, transparent); }
    .chip em { font-style:normal; font-size:11.5px; opacity:.7; }
    .chip[aria-pressed="true"] { color:color-mix(in srgb, var(--gh-accent) 40%, var(--primary-text-color, #212121)); background:transparent; border-color:color-mix(in srgb, var(--gh-accent) 60%, transparent); }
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
    .toggle.row > .seg { flex:none; flex-direction:row; flex-wrap:nowrap; gap:2px; font-size:inherit; background:transparent; }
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
