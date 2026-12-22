// ---------------------------------------------------------------------------
// The illustrated header's picture, for the cards and the panel: a developer's workstation
// ---------------------------------------------------------------------------

// Functions only: the card's and the panel's scripts both carry this module and can be loaded by the same page, where a
// second top-level `const` of the same name would be an error (a function may be declared again).

// The picture, 230 × 80 (x 200 to 430), drawn from the right of the banner: the wall of contributions, a desk with a
// monitor showing a commit graph, a second screen with code, a rubber duck and a steaming mug. `state`:
// - "ok": nothing open, two branches and a green tick; - "issues": a third branch open and `label`, the open count, in an
// amber pill; - "merge": that branch joins main, purple; - "unknown": the graph grey; - "error": grey with a red cross;
// - "plain": the graph alone (the panel).
// No ids, so that two cards on a page never share one.
export function ghSceneSvg(state, night, label = "") {
  const k = (day, dark) => (night ? dark : day);
  // The wall of contributions: 17 weeks of five days, their level from 0 (none) to 4, repeated every five weeks.
  const weeks = ["00000", "23401", "41302", "14203", "32104"];
  const levels = night ? ["#2a3a33", "#0e4429", "#006d32", "#26a641", "#39d353"] : ["#d5e3da", "#9be9a8", "#40c463", "#30a14e", "#216e39"];
  const wall = Array.from({ length: 85 }, (_, i) => {
    const week = Math.floor(i / 5);
    return `<rect x="${(224 + week * 6.2).toFixed(1)}" y="${(6 + (i % 5) * 6.2).toFixed(1)}" width="5" height="5" rx="1" fill="${levels[weeks[week % 5][i % 5]]}"/>`;
  }).join("");
  const live = state !== "unknown" && state !== "error";
  const [main, branch, open] = live ? ["#4ade80", "#58a6ff", "#f78166"] : ["#59636f", "#59636f", "#59636f"];
  const third = state !== "ok";
  const line = (d, color, extra = "") => `<path ${extra}d="${d}" stroke="${color}"/>`;
  const dots = [[310, 44, main], [330, 34, branch], [334, 44, main], [346, 34, branch], [358, 44, main], ...(third ? [[342, 24, open]] : [])]
    .map(([x, y, c], i) => `<circle class="gh-dot" style="animation-delay:${(i * 0.45).toFixed(2)}s" cx="${x}" cy="${y}" r="3" stroke="${c}"/>`)
    .join("");
  const [hx, hy, hc] = third ? [362, 24, open] : [358, 44, main];
  const head = `${third ? `<circle cx="${hx}" cy="${hy}" r="3" stroke="${hc}"/>` : ""}${live ? `<circle class="gh-ring" cx="${hx}" cy="${hy}" r="3" stroke="${hc}"/>` : ""}`;
  const wide = 9 + label.length * 4;
  const badge =
    {
      ok: '<circle cx="371" cy="16" r="7.5" fill="#2fae54" stroke="#fff" stroke-width="1.5"/><path d="M367.63 16l2.4 2.63l4.5 -5.25" stroke="#fff" stroke-width="2.03" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
      issues: `<rect x="${380 - wide / 2}" y="7.5" width="${wide}" height="11" rx="5.5" fill="#f59f00"/><text x="380" y="15.8">${label}</text>`,
      merge: '<circle cx="357" cy="44" r="6" fill="#a371f7" stroke="#fff" stroke-width="1.6"/><path d="M354.5 41.5v5M354.5 43q1 2.5 4.5 2.5" stroke="#fff" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><g transform="translate(374 34) scale(0.8)"><path d="M0 -5q.8 4.2 5 5q-4.2 .8 -5 5q-.8 -4.2 -5 -5q4.2 -.8 5 -5" fill="#ffd257"/></g><g transform="translate(340 18) scale(0.7)"><path d="M0 -5q.8 4.2 5 5q-4.2 .8 -5 5q-.8 -4.2 -5 -5q4.2 -.8 5 -5" fill="#ffd257"/></g>',
      error: '<circle cx="339" cy="33" r="9" fill="#e5383b" stroke="#fff" stroke-width="1.5"/><path d="M335.58 29.58l6.84 6.84M342.42 29.58l-6.84 6.84" stroke="#fff" stroke-width="2.43" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    }[state] || "";
  const code = live ? ["#f78166", "#79c0ff", "#7ee787", "#d2a8ff"] : ["#59636f", "#59636f", "#59636f", "#59636f"];
  const lines = [[389, 28, 14, state === "ok" ? "#4ade80" : code[0]], [393, 33, 18, code[1]], [393, 38, 10, code[2]], [397, 43, 14, code[3]], [393, 48, 8, code[2]], [389, 53, 6, state === "ok" ? "#4ade80" : code[0]]]
    .map(([x, y, w, c]) => `<rect x="${x}" y="${y}" width="${w}" height="2" rx="1" fill="${c}"/>`)
    .join("");
  return `<svg class="gh-scene gh-is-${state}" viewBox="200 0 230 80" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">
    ${wall}
    <path d="M300 80V72h34v8M306 72V66h22v6" fill="${k("#3b4656", "#2b3340")}"/>
    <rect x="216" y="62" width="214" height="4" fill="${k("#c99a68", "#7a5a40")}" rx="1"/>
    <path d="M224 66V80M422 66V80" stroke="${k("#a57a4e", "#5b4130")}" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="300" y="12" width="78" height="42" fill="#1c2330" rx="2.5"/>
    <rect x="303" y="15" width="72" height="36" fill="#0f1722" rx="1"/>
    <g class="gh-graph">${line("M308 44H368", main)}${line("M318 44Q324 44 326 34H350Q354 34 356 44", branch)}${third ? line("M332 34Q336 34 338 24H362", open) : ""}${
      state === "merge" ? line("M362 24Q372 24 370 34T359 43", "#a371f7", 'class="gh-mergeline" pathLength="1" ') : ""
    }${dots}${head}</g>
    <rect x="334" y="54" width="10" height="6" fill="#59636f"/>
    <rect x="326" y="60" width="26" height="2" fill="#59636f" rx="1"/>
    <rect x="384" y="22" width="36" height="40" fill="#1c2330" rx="2"/>
    <rect x="386.5" y="24.5" width="31" height="33" fill="#0f1722" rx="1"/>
    ${lines}
    <path d="M262 62q-9 0 -9 -7q0 -5 5 -5h5q-1 -8 6 -8t6 7q0 4 -3 5q2 8 -10 8Z" fill="#ffd23f"/>
    <path d="M274.5 48l6 1.2l-6 2.3Z" fill="#ff8a2b"/>
    <circle cx="270.5" cy="47" r="1.1" fill="#24384f"/>
    <rect x="288" y="58.5" width="14" height="3.5" fill="#dfe5ea" rx="1"/>
    <path d="M234 54h9v5q0 3 -3 3h-3q-3 0 -3 -3Z" fill="${k("#24384f", "#8fa3c0")}"/>
    <path d="M243 55.5q3.5 0 0 4" stroke="${k("#24384f", "#8fa3c0")}" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <path class="gh-steam" d="M236.5 51q-2 -3 0 -5"/><path class="gh-steam s2" d="M240 51q-2 -3 0 -5"/>
    ${badge ? `<g class="gh-badge ${state}">${badge}</g>` : ""}
  </svg>`;
}

// The picture fades in right of the header's text, whatever its length and the card's width: --sf0 and --sf1 are where
// the fade starts and ends in the picture. `limit`: the share of the picture the text may cover at most.
export function fitScene(root, text, limit) {
  const banner = root?.querySelector?.(".banner");
  const box = banner?.querySelector?.(".gh-scene")?.getBoundingClientRect?.();
  if (!box?.width || !banner.style?.setProperty) return;
  let end = 0;
  for (const n of banner.querySelectorAll(text)) {
    const range = document.createRange();
    range.selectNodeContents(n);
    end = Math.max(end, Math.min(n.getBoundingClientRect().right, range.getBoundingClientRect().right));
  }
  const from = Math.round(Math.min(Math.max(end - box.left - 4, 0), box.width * limit));
  banner.style.setProperty("--sf0", `${from}px`);
  banner.style.setProperty("--sf1", `${from + Math.round(box.width * 0.15)}px`);
}

export function ghSceneStyle() {
  return `
  .gh-scene { overflow: hidden;
              -webkit-mask-image: linear-gradient(90deg, transparent var(--sf0, 0px), #000 var(--sf1, 34px), #000 calc(100% - var(--sf2, 0px)), transparent); mask-image: linear-gradient(90deg, transparent var(--sf0, 0px), #000 var(--sf1, 34px), #000 calc(100% - var(--sf2, 0px)), transparent); }
  .gh-graph path { fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .gh-graph circle { fill: #0f1722; stroke-width: 2; }
  .gh-graph .gh-ring { fill: none; stroke-width: 1; opacity: 0; transform-box: fill-box; transform-origin: center; }
  .gh-mergeline { stroke-dasharray: 1; stroke-dashoffset: 0; }
  .gh-badge text { fill: #fff; font-size: 7.5px; font-weight: 700; text-anchor: middle; font-family: Roboto, Arial, sans-serif; }
  .gh-steam { fill: none; stroke: #8b98a8; stroke-width: 1.2; stroke-linecap: round; opacity: 0; }
  .night .gh-steam { stroke: #c3cad4; }
  /* Animations: commits pop along the graph, the head commit pulses, steam rises, the merge draws in. */
  :is(.gh-is-ok, .gh-is-issues, .gh-is-merge, .gh-is-plain) .gh-dot { animation: gh-pop 3.6s ease-in-out infinite; }
  :is(.gh-is-ok, .gh-is-issues, .gh-is-plain) .gh-ring { animation: gh-ring 2.4s ease-out infinite; }
  .gh-steam { animation: gh-steam 3.2s ease-in-out infinite; } .gh-steam.s2 { animation-delay: 1.6s; }
  .gh-mergeline { animation: gh-merge 3s ease-in-out infinite; }
  .gh-badge.issues, .gh-badge.error { animation: gh-blink 2.4s ease-in-out infinite; }
  @keyframes gh-pop { 0%, 70%, 100% { opacity: 1; } 80% { opacity: .35; } }
  @keyframes gh-ring { 0% { opacity: .9; transform: scale(1); } 100% { opacity: 0; transform: scale(2.6); } }
  @keyframes gh-steam { 0% { opacity: 0; transform: translateY(2px); } 40% { opacity: .9; } 100% { opacity: 0; transform: translateY(-4px); } }
  @keyframes gh-merge { 0% { stroke-dashoffset: 1; } 45%, 100% { stroke-dashoffset: 0; } }
  @keyframes gh-blink { 50% { opacity: .7; } }
  @media (prefers-reduced-motion: reduce) {
    .gh-dot, .gh-ring, .gh-steam, .gh-mergeline, .gh-badge { animation: none !important; }
    .gh-steam { opacity: .6; }
  }
`;
}
