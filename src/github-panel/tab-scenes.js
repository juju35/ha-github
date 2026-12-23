// ---------------------------------------------------------------------------
// The panel's top bar: one picture per tab, across the page
// ---------------------------------------------------------------------------

// Every picture is drawn in the same box, 360 × 80 from x = 0, standing on the floor strip (y = 80), the round buttons
// of the top bar on its right (x 360 to 510); the land, the sky and the walls go on to the left (LEFT), so the banner
// is filled whatever its width. `n`: dark theme; `s`: what the tab shows (GitHubPanel._sceneState):
// - `is`: "on", "bad" (failing checks, unsaved changes), "calm" (nothing open), "wait" (not loaded yet) or "done" (a
//   repository was just created); `count`, `label`, `labels`, `review`, `steps`: the details some pictures show.
// No ids, and one top-level name: the card's script and other cards share the page's scope.
export const GITHUB_PANEL_SCENES = (() => {
  const LEFT = -3490;
  const RIGHT = 510;
  const WIDTH = RIGHT - LEFT;
  const f = (n) => (typeof n === "number" ? +n.toFixed(1) : n);
  const R = (x, y, w, h, c, r = 0, e = "") => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${r ? ` rx="${r}"` : ""} fill="${c}"${e ? " " + e : ""}/>`;
  const C = (x, y, r, c, e = "") => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${c}"${e ? " " + e : ""}/>`;
  const E = (x, y, a, b, c, e = "") => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${a}" ry="${b}" fill="${c}"${e ? " " + e : ""}/>`;
  const P = (d, c, e = "") => `<path d="${d}" fill="${c}"${e ? " " + e : ""}/>`;
  const L = (d, c, w = 1.5, e = "") => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${e ? " " + e : ""}/>`;
  const T = (x, y, s, c, t, e = "") => `<text x="${x}" y="${y}" font-size="${s}" font-weight="700" fill="${c}" text-anchor="middle"${e ? " " + e : ""}>${t}</text>`;
  const G = (t, inner, cls = "") => `<g${t ? ` transform="${t}"` : ""}${cls ? ` class="${cls}"` : ""}>${inner}</g>`;
  const tick = (x, y, r = 6) => C(x, y, r, "#2fae54", 'stroke="#fff" stroke-width="1.3"') + L(`M${f(x - r * 0.42)} ${f(y)}l${f(r * 0.32)} ${f(r * 0.36)}l${f(r * 0.56)} ${f(-r * 0.7)}`, "#fff", r * 0.27);
  const prIcon = (x, y, s, c) => G(`translate(${x} ${y}) scale(${s})`, `<circle cx="-3.5" cy="-4" r="1.8" fill="none" stroke="${c}" stroke-width="1.5"/><circle cx="-3.5" cy="4.5" r="1.8" fill="none" stroke="${c}" stroke-width="1.5"/><circle cx="4" cy="4.5" r="1.8" fill="none" stroke="${c}" stroke-width="1.5"/>` + L("M-3.5 -2.200V2.700M4 2.700V-1Q4 -4 1 -4H.2M1.8 -6L0 -4L1.8 -2", c, 1.5));
  const issueIcon = (x, y, r, c) => C(x, y, r, "none", `stroke="${c}" stroke-width="${f(r * 0.36)}"`) + C(x, y, r * 0.3, c);
  const cloud = (x, y, s, c, o = 1) => G(`translate(${x} ${y}) scale(${s})`, P("M-16 5a5.5 5.5 0 0 1 1 -11a8 8 0 0 1 14 -3a6.5 6.5 0 0 1 11 4a5 5 0 0 1 1 10Z", c, `opacity="${o}"`));

  // Land from the left end of the box to its right end: joined waves.
  const hill = (y, amp, per, ph, c) => {
    let d = `M${LEFT} 80V${y}`;
    for (let x = LEFT + ph, i = 0; x < RIGHT + per; x += per, i++) d += `Q${x - per / 2} ${f(y - (i % 2 ? amp * 0.55 : amp))} ${x} ${y}`;
    return P(`${d}V80Z`, c);
  };
  // Stars all along the sky, in two paths (dots of zero length with round ends), a few of them blinking.
  const stars = (yMax = 46, c = "#fff") =>
    [0, 1, 2]
      .map((k) => {
        let d = "";
        for (let x = LEFT + 11 + k * 13, i = k; x < RIGHT; x += k === 2 ? 97 : 53, i++) d += `M${x + ((i * 17) % 23)} ${3 + ((i * i * 7 + i * 11) % yMax)}h0`;
        return L(d, c, k ? 1.4 : 2.1, k === 2 ? 'class="gp-blink"' : 'opacity=".8"');
      })
      .join("");
  // A row repeated from end to end as one dashed line: `on` px drawn every `per` px, the first at `x0`.
  const row = (y, h, on, per, x0, c, to = RIGHT) => {
    const from = x0 - Math.ceil((x0 - LEFT) / per) * per;
    return `<path d="M${from} ${y}H${to}" stroke="${c}" stroke-width="${h}" stroke-dasharray="${on} ${f(per - on)}"/>`;
  };
  const draw = {
    owned(n, s) {
      const k = (a, b) => (n ? b : a);
      const weeks = ["01000", "23401", "41302", "14203", "32104", "12430", "03214"];
      const lv = n ? ["#2a3a33", "#0e4429", "#006d32", "#26a641", "#39d353"] : ["#d5e3da", "#9be9a8", "#40c463", "#30a14e", "#216e39"];
      let o = "";
      // Window
      o += R(40, 6, 50, 38, k("#fff", "#4a5468"), 2) + R(43, 9, 44, 32, k("#a9d8f5", "#101a33"), 1);
      o += n ? C(76, 18, 5, "#f5edc9") + C(78.5, 16.5, 4.3, "#101a33") + C(52, 15, 0.8, "#fff") + C(60, 22, 0.7, "#fff") + C(67, 13, 0.6, "#fff") : cloud(63, 21, 0.62, "#fff");
      o += P("M43 41V33q8 -6 16 -1q9 -7 17 -1q6 -4 11 0V41Z", k("#7cbf83", "#1f3b34"));
      o += L("M65 9V41M43 25H87", k("#fff", "#4a5468"), 1.8);
      // Contributions, framed
      o += R(104, 4, 106, 41, k("#fff", "#202a38"), 3, `stroke="${k("#c2ccda", "#3d4a5e")}" stroke-width="1"`);
      for (let i = 0; i < 75; i++) { const w = Math.floor(i / 5); o += R(108.5 + w * 6.6, 8.2 + (i % 5) * 6.7, 5.4, 5.4, lv[weeks[(w * 3) % 7][i % 5]], 1.2); }
      // Desk
      o += R(30, 62, 320, 4.5, k("#c99a68", "#7a5a40"), 1) + R(30, 66, 320, 1.5, k("#a57a4e", "#5b4130"));
      o += L("M40 68V80M340 68V80", k("#a57a4e", "#5b4130"), 4) + R(262, 67, 50, 13, k("#b98a5c", "#694c36"), 1) + R(282, 72, 10, 2, k("#8b6238", "#a88763"), 1);
      // Repositories: boxes on the desk
      const box = (x, y, c, d) => R(x, y, 19, 12, c, 1.5) + R(x + 7.5, y, 4, 12, d) + L(`M${x + 2.5} ${y + 9}h3`, "#fff", 1.2, 'opacity=".8"');
      o += box(42, 50, "#8957e5", "#6f3fd0") + box(63, 50, "#2f81f7", "#1c63cf") + box(52.5, 38, "#f0883e", "#cf6a22");
      // Mug, duck
      o += P("M98 53h10v6q0 3 -3 3h-4q-3 0 -3 -3Z", k("#24384f", "#8fa3c0")) + L("M108 55q4 0 0 4", k("#24384f", "#8fa3c0"), 1.5) + `<path class="gp-steam" d="M101 50q-2 -3 0 -5" fill="none" stroke="#9aa7b8" stroke-width="1.3" stroke-linecap="round"/><path class="gp-steam s2" d="M105 50q-2 -3 0 -5" fill="none" stroke="#9aa7b8" stroke-width="1.3" stroke-linecap="round"/>`;
      o += P("M133 62q-9 0 -9 -7q0 -5 5 -5h5q-1 -8 6 -8t6 7q0 4 -3 5q2 8 -10 8Z", "#ffd23f") + P("M145.5 48l6 1.200l-6 2.300Z", "#ff8a2b") + C(141.5, 47, 1.1, "#24384f") + L("M128 55q3 3 7 1", "#e8b21c", 1.2);
      // Lamp
      o += R(158, 60, 16, 2.2, k("#3b4656", "#9aa8bb"), 1) + L("M166 60L160 46L172 34", k("#3b4656", "#9aa8bb"), 2) + P("M167 31l10 -3l4 9l-11 3Z", "#e5534b") + P("M170 40l11 -3l10 25h-34Z", "#ffe9a8", `opacity="${n ? 0.24 : 0.16}"`);
      // Main screen: the graph
      const bad = s.is === "bad", g = bad ? "#f85149" : "#4ade80";
      o += R(198, 14, 92, 40, "#1c2330", 3) + R(201, 17, 86, 34, "#0d1420", 1.5) + R(238, 54, 12, 6, "#59636f") + R(229, 60, 30, 2.2, "#59636f", 1);
      o += L("M206 44H282", g, 2) + L("M216 44Q222 44 224 34H254Q260 34 262 44", "#58a6ff", 2) + L("M230 34Q234 34 236 24H270", "#d2a8ff", 2);
      [[208, 44, g], [234, 44, g], [270, 44, g], [228, 34, "#58a6ff"], [248, 34, "#58a6ff"], [241, 24, "#d2a8ff"], [270, 24, "#d2a8ff"]].forEach(([x, y, c]) => { o += C(x, y, 2.8, "#0d1420", `stroke="${c}" stroke-width="1.8"`); });
      o += C(270, 24, 2.8, "none", 'stroke="#d2a8ff" stroke-width="1" class="gp-ring"');
      // Code screen
      o += R(296, 22, 34, 40, "#1c2330", 2.5) + R(298.5, 24.5, 29, 33, "#0d1420", 1);
      [[301, 28, 13, "#ff7b72"], [305, 33, 17, "#79c0ff"], [305, 38, 10, "#7ee787"], [309, 43, 13, "#d2a8ff"], [305, 48, 8, "#7ee787"], [301, 53, 6, "#ff7b72"]].forEach(([x, y, w, c]) => { o += R(x, y, w, 2.2, c, 1); });
      // CI light
      o += R(337, 58, 10, 4, "#3b4656", 1) + R(340.5, 50, 3, 9, "#7a8696") + (bad ? C(342, 46, 9, "#f85149", 'opacity=".3" class="gp-blink"') : "") + P("M337.5 50v-4a4.5 4.5 0 0 1 9 0v4Z", bad ? "#f85149" : "#2fae54") + E(340.3, 45.5, 1, 1.8, "#fff", 'opacity=".6"');
      o += bad ? C(234, 44, 5.5, "#f85149", 'stroke="#fff" stroke-width="1.2"') + L("M232 42l4 4M236 42l-4 4", "#fff", 1.5) : "";
      return o;
    },
    runs(n, s) {
      const k = (a, b) => (n ? b : a); let o = "";
      const on = s.is === "on";
      // Workshop wall with its windows
      for (let x = LEFT + 10; x < RIGHT; x += 74) o += R(x, 8, 52, 22, k("#cfe6f5", "#1c2c49"), 2, `stroke="${k("#a9b8c6", "#3a4a60")}" stroke-width="1.6"`) + L(`M${x + 26} 8v22M${x} 19h52`, k("#a9b8c6", "#3a4a60"), 1.2);
      // Conveyor from end to end, its rollers and legs
      o += R(LEFT, 62, WIDTH, 5, k("#5b6876", "#2d3949")) + row(68.5, 3, 3, 9, 0, k("#8a97a5", "#50607a")) + row(75, 10, 4, 74, 20, k("#77848f", "#3c4a5e"));
      // Parcels going to the testing gate, checked after it
      const box = (x, c, d) => R(x, 48, 18, 14, c, 1.5) + R(x + 7, 48, 4, 14, d);
      let boxes = "";
      for (let x = LEFT + 6; x < 330; x += 42) if (x < 176 || x > 214) boxes += box(x, k("#d9a766", "#94714e"), k("#b98548", "#6f5236")) + (x > 214 ? tick(x + 9, 44, 4.5) : "");
      o += on ? `<g class="gp-belt">${boxes}</g>` : boxes;
      // Testing gate with its lamp and its screen
      o += R(178, 26, 34, 36, "#1f6feb", 3) + R(182, 40, 26, 22, k("#12305f", "#0b1c3b"), 1.5) + R(181, 29.5, 28, 7, "#0d1b33", 1) + L("M183 33h5l2 -2.500l3 4.500l2 -2h12", "#4ade80", 1.2, on ? 'class="gp-blink"' : "");
      o += R(193, 20, 4, 6, "#59636f") + C(195, 17, 4, on ? "#ffb020" : "#4ade80") + (on ? C(195, 17, 7, "#ffb020", 'opacity=".3" class="gp-blink"') : "");
      // Robot arm putting a parcel down
      o += R(268, 76, 20, 4, "#59636f", 1) + G("", L("M278 62V44L300 28L312 38", "#f0a020", 5) + C(278, 44, 3.6, "#59636f") + C(300, 28, 3.2, "#59636f") + L("M308 40l8 -1M309 40v5M316 39v5", "#59636f", 2));
      return o;
    },
    myissues(n, s) {
      const k = (a, b) => (n ? b : a); let o = "";
      const wd = k("#a9764a", "#6d4a31"), wd2 = k("#8b5d38", "#523622"), full = s.count > 0;
      // Pinned butterflies
      o += R(26, 7, 62, 38, wd, 2) + R(29, 10, 56, 32, k("#fbf6e8", "#e5dcc4"), 1);
      const bf = (x, y, z, a, b) => G(`translate(${x} ${y}) scale(${z})`, P("M0 0Q-3 -9 -9 -7Q-11 0 0 1M0 0Q3 -9 9 -7Q11 0 0 1", a) + P("M0 1Q-8 1 -6 6Q-2 7 0 2M0 1Q8 1 6 6Q2 7 0 2", b) + L("M0 -4V5M0 -4q-1 -3 -3 -4M0 -4q1 -3 3 -4", "#3a2b22", 1));
      o += bf(43, 25, 1.05, "#58a6ff", "#2f6fd0") + bf(70, 25, 1.05, "#f0883e", "#c95f1c") + L("M36 36h14M63 36h14", "#b9a884", 1.4);
      // Shelf of jars
      o += R(102, 45, 158, 3.5, wd, 1) + L("M114 48.500v5M248 48.500v5", wd2, 2.5);
      const jar = (x, base, bug, lab) => R(x, base - 28, 26, 28, k("#e4f3f7", "#8fb8c8"), 5, `opacity="${n ? 0.28 : 0.85}" `) + R(x, base - 28, 26, 28, "none", 5, `stroke="${k("#8fb4c0", "#9fc4d2")}" stroke-width="1.2"`) + (lab ? bug : "") + R(x + 2, base - 33, 22, 5.5, k("#c7974f", "#9c7238"), 1.5) + L(`M${x + 4} ${base - 23}v13`, "#fff", 1.8, 'opacity=".75"') + (lab ? R(x + 5.5, base - 8.5, 15, 6, "#fff", 1) + T(x + 13, base - 3.7, 5, "#5a4632", lab) : "");
      const leg = (x, y, c = "#2a2420") => L(`M${x - 4} ${y - 2}l-3.5 -2M${x - 4.5} ${y + 1}h-3.500M${x - 4} ${y + 4}l-3 2M${x + 4} ${y - 2}l3.5 -2M${x + 4.5} ${y + 1}h3.500M${x + 4} ${y + 4}l3 2`, c, 1);
      const lady = (x, y) => leg(x, y) + C(x, y - 5, 2.7, "#2a2420") + E(x, y + 1, 5.5, 6, "#e5383b") + L(`M${x} ${y - 5}v12`, "#2a2420", 1) + C(x - 2.7, y - 1, 1.1, "#2a2420") + C(x + 2.7, y - 1, 1.1, "#2a2420") + C(x - 2.4, y + 3.5, 1, "#2a2420") + C(x + 2.4, y + 3.5, 1, "#2a2420");
      const beet = (x, y, c, d) => leg(x, y) + L(`M${x - 1.5} ${y - 7}l-2 -3M${x + 1.5} ${y - 7}l2 -3`, "#2a2420", 1) + E(x, y - 4.5, 3.5, 2.8, d) + E(x, y + 1.5, 5, 6, c) + L(`M${x} ${y - 3}v10`, d, 1.1) + L(`M${x - 2.7} ${y - 1}q-1 2 0 4`, "#fff", 0.9, 'opacity=".6"');
      const wig = (g) => G("", g, "gp-wig");
      [wig(lady(121, 28)), wig(beet(155, 28, "#2fae54", "#1c7a3a")), wig(beet(189, 28, "#8957e5", "#5f33b5")), wig(beet(239, 28, "#2f81f7", "#1c4f9c"))].forEach((bug, i) => {
        o += jar([108, 142, 176, 226][i], 45, bug, s.labels[i] || "");
      });
      // Table with the magnifier
      o += R(96, 66, 236, 4, k("#c99a68", "#7a5a40"), 1) + L("M106 70V80M322 70V80", wd2, 3.5);
      o += P("M118 66V57l14 -2l14 2v9l-14 -2Z", k("#fff", "#d9dfe8"), `stroke="${k("#c2ccda", "#8a97a8")}" stroke-width=".8"`) + L("M132 55v9M121 59.500l8 -1M121 62.500l8 -1M135 58.500l8 1M135 61.500l8 1", "#9aa7b8", 0.9);
      o += R(161, 60, 28, 6, "#2f81f7", 1) + R(164, 54, 23, 6, "#f0883e", 1) + R(168, 61.8, 9, 1.3, "#fff", 0.5) + R(170, 55.8, 8, 1.3, "#fff", 0.5);
          o += C(286, 48, 17, k("#dff1fa", "#a9cfe0"), `opacity="${n ? 0.16 : 0.5}"`) + (full ? G("translate(286 50) scale(1.7)", wig(lady(0, 0))) : "") + C(286, 48, 17, "none", `stroke="${k("#3b4656", "#b4bfce")}" stroke-width="3"`) + L("M276 41q3 -6 9 -7", "#fff", 2, 'opacity=".8"') + L("M298.5 60L306 66", "#8b5d38", 5);
      if (s.is === "calm") o += tick(286, 48, 8);
      // Net leaning on the wall
      o += L("M338 80L322 22", k("#b98a5c", "#94714e"), 2.5) + P("M310 14q14 -8 24 3q9 12 14 24q-10 -3 -15 -11q-9 -2 -23 -16Z", k("#fff", "#c9d6e2"), `opacity="${n ? 0.4 : 0.8}"`) + L("M317 20l22 14M314 12l18 22M326 12l8 20", k("#b7c4d2", "#8294a8"), 0.7) + E(322, 16, 13, 6, "none", `stroke="${k("#59636f", "#b4bfce")}" stroke-width="2" transform="rotate(14 322 16)"`);
      return o;
    },
    mine(n, s) {
      const k = (a, b) => (n ? b : a); let o = "";
      o += n ? stars(34) + C(300, 15, 7, "#f5edc9") + C(303.5, 13, 6, "#17223b") : C(300, 16, 8, "#ffd257") + cloud(95, 16, 0.8, "#fff", 0.95) + cloud(230, 12, 0.6, "#fff", 0.85);
      o += hill(50, 34, 110, 60, k("#b4dcb0", "#233f41")) + hill(56, 16, 170, 20, k("#86c488", "#1b3236"));
      [[24, 45], [34, 48], [325, 40], [338, 43]].forEach(([x, y]) => { o += R(x - 1, y + 6, 2, 6, "#7a5638") + P(`M${x} ${y - 8}l6 15h-12Z`, k("#3f8f5b", "#17473a")); });
      // Embankment of the branch line, sloping down to main
      o += P(`M${LEFT} 80V52H196Q232 52 262 72V80Z`, k("#a98a64", "#4a3d31")) + P(`M${LEFT} 52H196Q232 52 262 72l-4 1Q228 57 196 57H${LEFT}V52Z`, k("#c7a97e", "#64533f"));
      const rail = k("#59636f", "#9aa8bb");
      o += row(51.8, 2.5, 5, 9, 4, k("#6d4a31", "#2c2119"), 200);
      o += row(77, 3, 5, 9, 4, k("#6d4a31", "#2c2119"));
      o += L(`M${LEFT} 50H196Q232 50 266 74.500H${RIGHT}`, rail, 1.8);
      o += L(`M${LEFT} 74.500H${RIGHT}`, rail, 1.8);
      // The train: my pull requests
      if (s.count > 0) {
        const go = s.is === "on";
        const car = (x, c, d) => R(x, 29, 40, 17, c, 2.5) + R(x, 40, 40, 2, d) + R(x + 5, 32, 12, 6, k("#e8f3fb", "#ffe08a"), 1) + R(x + 23, 32, 12, 6, k("#e8f3fb", "#ffe08a"), 1) + C(x + 9, 47, 3, "#2a3340") + C(x + 31, 47, 3, "#2a3340") + C(x + 9, 47, 1.1, "#9aa8bb") + C(x + 31, 47, 1.1, "#9aa8bb");
        o += G("", (s.count > 2 ? L("M88 44h6", "#2a3340", 2) + car(48, "#2f81f7", "#1c63cf") : "") + (s.count > 1 ? L("M134 44h6", "#2a3340", 2) + car(94, "#2fae54", "#1f8a3f") : "")
          + P("M140 46V28q0 -2 2 -2h26q14 3 18 16v4Z", "#8957e5") + P("M140 40h45q1 2 1 3h-46Z", "#6f3fd0") + P("M165 29h5q8 3 11 9h-16Z", k("#e8f3fb", "#ffe08a")) + prIcon(152, 34.5, 0.82, "#fff") + C(150, 47, 3, "#2a3340") + C(174, 47, 3, "#2a3340") + C(150, 47, 1.1, "#9aa8bb") + C(174, 47, 1.1, "#9aa8bb") + C(184.5, 42, 1.4, "#fff3b0") + (n ? P("M186 42l34 -7v15Z", "#fff3b0", 'opacity=".2"') : ""), go ? "gp-train" : "");
      } else if (s.is === "calm") o += tick(118, 38, 8);
      // Signal
      const green = s.is !== "bad";
      o += R(209, 22, 2.5, 34, k("#3b4656", "#8a97a8")) + R(204.5, 8, 11.5, 23, "#1c2330", 3) + C(210.3, 14, 3.3, green ? "#5a2a2c" : "#f85149") + C(210.3, 24.5, 3.3, green ? "#4ade80" : "#214a31") + C(210.3, green ? 24.5 : 14, 6, green ? "#4ade80" : "#f85149", 'opacity=".3" class="gp-blink"');
      // main sign
      o += R(293, 48, 2, 27, k("#59636f", "#8a97a8")) + R(327, 48, 2, 27, k("#59636f", "#8a97a8")) + R(286, 42, 50, 15, "#1f6feb", 2.5) + R(287.5, 43.5, 47, 12, "none", 1.5, 'stroke="#fff" stroke-width=".9"') + T(311, 53, 9, "#fff", "main");
      return o;
    },
    repos(n, s) {
      const k = (a, b) => (n ? b : a); let o = "";
      const st = (x, y, r, c, cls = "") => P(`M${x} ${f(y - r)}l${f(r * 0.3)} ${f(r * 0.62)}l${f(r * 0.7)} ${f(r * 0.1)}l${f(-r * 0.5)} ${f(r * 0.48)}l${f(r * 0.12)} ${f(r * 0.7)}l${f(-r * 0.62)} ${f(-r * 0.34)}l${f(-r * 0.62)} ${f(r * 0.34)}l${f(r * 0.12)} ${f(-r * 0.7)}l${f(-r * 0.5)} ${f(-r * 0.48)}l${f(r * 0.7)} ${f(-r * 0.1)}Z`, c, cls ? `class="${cls}"` : "");
      const on = s.is !== "calm" && s.is !== "wait", gold = on ? k("#e39a00", "#ffd257") : k("#b7a9c9", "#5d6890"), ln = k("#a583c8", "#7f8fd0");
      o += stars(44, k("#fff", "#cfd8ff"));
      // Constellations: a star is a followed repository
      o += L("M26 34L52 16L84 26L108 10L136 22M84 26L92 44", ln, 1, on ? "" : 'stroke-dasharray="2 3"') + L("M160 12L186 26L208 12", ln, 1, on ? "" : 'stroke-dasharray="2 3"');
      [[26, 34, 5], [52, 16, 7], [84, 26, 5.5], [108, 10, 5], [136, 22, 7], [92, 44, 4.5], [160, 12, 5], [186, 26, 6], [208, 12, 5]].forEach(([x, y, r], i) => { o += st(x, y, r, gold, on && i % 2 ? "gp-blink" : ""); });
      // Hills
      o += hill(66, 24, 150, 90, k("#b79ad0", "#27305a")) + hill(70, 22, 210, 0, k("#8d74b3", "#1a2145"));
      [[18, 66], [28, 69], [120, 64], [345, 60]].forEach(([x, y]) => { o += P(`M${x} ${y - 9}l5.5 14h-11Z`, k("#5d4a86", "#10163a")) + R(x - 0.8, y + 4, 1.6, 5, k("#5d4a86", "#10163a")); });
      // Dome
      o += R(246, 45, 70, 25, k("#f4f1fa", "#8f9bc4"), 1.5) + R(246, 45, 70, 4, k("#cfc5e2", "#6b78a8")) + R(274, 54, 13, 16, k("#6a5494", "#28315c"), 1.5) + C(284, 62, 0.9, "#ffd257") + R(254, 54, 11, 8, k("#ffe08a", "#ffdf80"), 1) + R(296, 54, 11, 8, k("#ffe08a", "#ffdf80"), 1);
      o += P("M249 45a32 31 0 0 1 64 0Z", k("#dcd4ec", "#aab4d8")) + P("M297 45a32 31 0 0 0 -16 -31a32 31 0 0 1 32 31Z", k("#bfb2d8", "#8c98c4")) + P("M258 27L271 17L286 45H268Z", k("#4b3a72", "#141a3a"));
      // Telescope
      o += G("translate(272 36) rotate(-52)", R(-9, -6, 22, 12, k("#7d8aa0", "#c5cde0"), 1.5) + R(13, -4.8, 20, 9.6, "#fff", 1) + R(30, -6, 5, 12, "#8957e5", 1) + R(13, -4.8, 20, 3, k("#e6e9f0", "#dfe5f2"), 1));
      // Path and small sign
      o += P("M276 70h9l6 10h-22Z", k("#cdbbe0", "#3a4474"));
      // Second telescope, on a tripod
      o += L("M212 62L206 78M212 62L218 78M212 62V77", k("#4b3a72", "#aab4d8"), 1.6) + G("translate(212 60) rotate(-38)", R(-9, -2.6, 20, 5.2, "#2f81f7", 1) + R(9, -3.5, 4, 7, "#1c63cf", 1) + R(-12, -1.5, 4, 3, k("#4b3a72", "#aab4d8")));
      return o;
    },
    issues(n, s) {
      const k = (a, b) => (n ? b : a); let o = "";
      const on = s.count > 0;
      // Hall: beams and windows
      o += row(5.5, 11, 44, 60, 8, k("#c8e6f5", "#1b2c48")) + row(5.5, 11, 1.5, 60, 29.2, k("#fff", "#38465c"));
      o += R(LEFT, 12, WIDTH, 2.5, k("#aebccb", "#3d4b62"));
      // Counter board
      o += L("M152 14v5M206 14v5", k("#7a8696", "#7a8696"), 1.5) + R(142, 19, 74, 21, "#151d2a", 3) + issueIcon(154, 29.5, 4.5, on ? "#4ade80" : "#59636f") + `<text x="186" y="34" font-size="13" font-weight="700" fill="${on ? "#ffb020" : "#59636f"}" text-anchor="middle" letter-spacing="1">${s.label}</text>`;
      // Pigeonholes, one per label
      o += R(254, 18, 92, 62, k("#8b98a8", "#56647a"), 2);
      const lab = ["#e5383b", "#0ea5b7", "#2f81f7", "#8957e5", "#f0a020", "#2fae54"];
      for (let i = 0; i < 6; i++) { const x = 258 + (i % 3) * 28.5, y = 22 + Math.floor(i / 3) * 28; o += R(x, y, 26, 25, k("#e9eef4", "#222c3b"), 1) + R(x, y + 20, 26, 5, lab[i]) + (on ? [0, 1, 2, 3].slice(0, [4, 2, 3, 1, 3, 2][i]).map((j) => R(x + 3 + (j % 2), y + 16.5 - j * 3.3, 19, 2.6, ["#fff", "#f6e3b4", "#fff", "#cfe6ff"][j], 0.5, `stroke="${k("#aab6c4", "#0c1320")}" stroke-width=".5"`)).join("") : ""); }
      // Conveyor
      o += R(8, 60, 226, 7, k("#3b4656", "#2b3444"), 3.5) + R(8, 60, 226, 2, k("#566275", "#4a586e"), 1); for (let x = 14; x < 232; x += 14) o += C(x, 64, 2.2, k("#aebccb", "#8291a8"));
      o += L("M28 67V80M118 67V80M212 67V80", k("#7a8696", "#5d6b82"), 4) + P("M234 60l20 -8v5l-20 9Z", k("#aebccb", "#5d6b82"));
      // Tickets on the belt
      const ticket = (x, c, r) => G(`translate(${x} 60) rotate(${r})`, R(0, -19, 27, 19, k("#fff", "#e8edf4"), 2, `stroke="${k("#b4c0ce", "#0c1320")}" stroke-width=".7"`) + issueIcon(6.5, -12.5, 3, "#2da44e") + L("M12 -13.500h11M12 -10.500h8", "#8a97a8", 1.3) + R(3.5, -6.5, 11, 3.5, c, 1.7));
      if (on) o += G("", ticket(16, lab[0], 0) + ticket(52, lab[2], 0) + ticket(88, lab[1], 0) + ticket(166, lab[4], 0) + ticket(202, lab[3], 0), "gp-belt"); else if (s.is === "calm") o += tick(186, 52, 7);
      // Scanner arch
      o += P("M124 60V44q0 -6 6 -6h20q6 0 6 6V60h-7V46h-18V60Z", "#8957e5") + C(140, 42, 1.7, on ? "#4ade80" : "#c9b6f2") + (on ? P("M131 46h18v14h-18Z", "#4ade80", 'opacity=".28" class="gp-blink"') : "");
      // Mail bag
      o += P("M44 80q-5 -9 1 -11h14q6 2 1 11Z", k("#c7974f", "#8a6632")) + L("M46 69h12", k("#8b5d38", "#5b4023"), 1.6) + R(80, 70, 22, 10, k("#c99a68", "#7a5a40"), 1) + R(88, 70, 5, 10, k("#e3c08f", "#96724f"));
      return o;
    },
    pulls(n, s) {
      const k = (a, b) => (n ? b : a); let o = "";
      const on = s.count > 0;
      o += n ? stars(34) + C(40, 24, 6, "#f5edc9") + C(43, 22, 5.2, "#1a2742") : cloud(46, 20, 0.8, "#fff", 0.95) + cloud(196, 14, 0.55, "#fff", 0.8);
      // City behind
      [[4, 48, 20], [26, 38, 16], [44, 54, 22], [68, 44, 14], [330, 42, 18], [350, 52, 14], [368, 36, 20], [392, 50, 22], [418, 44, 16], [438, 56, 22], [464, 40, 18], [486, 52, 24], [-20, 40, 18], [-46, 56, 22], [-68, 46, 16], [-96, 52, 22], [-124, 42, 18], [-150, 58, 22]].forEach(([x, y, w]) => { o += R(x, y, w, 80 - y, k("#b9cfe2", "#22314d")); for (let j = y + 5; j < 74; j += 7) o += R(x + 3, j, 3, 3, k("#dcebf7", "#ffe08a"), 0, n ? 'opacity=".5"' : "") + (w > 15 ? R(x + 10, j, 3, 3, k("#dcebf7", "#ffe08a"), 0, n ? 'opacity=".25"' : "") : ""); });
      // The building: main, floors already merged
      const fl = (y, c, d) => R(214, y, 88, 14, c) + R(214, y + 12, 88, 2, d) + [0, 1, 2, 3].map((i) => R(220 + i * 21, y + 3, 13, 7, k("#e8f3fb", i % 2 ? "#ffe08a" : "#33415a"), 1)).join("");
      o += fl(66, "#2f81f7", "#1c63cf") + fl(52, "#2fae54", "#1f8a3f") + (on ? "" : fl(38, "#8957e5", "#6f3fd0"));
      if (on) o += R(214, 38, 22, 14, "#8957e5") + R(214, 50, 22, 2, "#6f3fd0") + R(218, 41, 13, 7, k("#e8f3fb", "#ffe08a"), 1) + R(280, 38, 22, 14, "#8957e5") + R(280, 50, 22, 2, "#6f3fd0") + R(285, 41, 13, 7, k("#e8f3fb", "#33415a"), 1) + L("M236.5 38v14M279.5 38v14", "#fff", 1, 'stroke-dasharray="2 2" opacity=".8"');
      else o += L("M258 38V18", "#8a97a8", 1.8) + P("M258 18h20l-4 5l4 5h-20Z", "#8957e5");
      // Scaffold
      o += L("M306 80V34M322 80V34M306 34H322M306 49H322M306 64H322M306 49L322 34M306 64L322 49M306 80L322 64", k("#d08a2c", "#b57a2a"), 1.5);
      // Crane
      const y1 = "#f5b301", y2 = "#c98a00";
      o += R(142, 76, 28, 4, k("#7a8696", "#5d6b82"), 1) + L("M151 76V10M161 76V10", y1, 2.2) + L("M151 76L161 66L151 56L161 46L151 36L161 26L151 16L161 10", y2, 1.3);
      o += L("M118 14H290M126 8H284M156 2L284 8M156 2L126 8", y1, 1.8) + L("M126 8l6 6l6 -6l6 6l6 -6l6 6l6 -6l6 6l6 -6l6 6l6 -6l6 6l6 -6l6 6l6 -6l6 6l6 -6l6 6l6 -6l6 6l6 -6l6 6l6 -6l6 6l6 -6l6 6l6 -6", y2, 0.9) + R(114, 12, 18, 12, k("#7a8696", "#5d6b82"), 1.5) + R(161, 14, 12, 12, y1, 1.5) + R(164, 16, 7, 6, k("#e8f3fb", "#ffe08a"), 1);
      if (on) o += G("", L("M258 14V20M258 20L244 25M258 20L272 25", k("#3b4656", "#c5cedb"), 1.2) + R(238, 24, 40, 14, "#a371f7", 1.5) + R(238, 36, 40, 2, "#6f3fd0") + prIcon(258, 30.3, 0.82, "#fff"), "gp-sway"); else o += L("M190 14V24", k("#3b4656", "#c5cedb"), 1.2) + L("M190 24q4 0 3 4t-6 1", k("#3b4656", "#c5cedb"), 1.8);
      // Review board
      o += L("M92 80V52M118 80V52", k("#8b5d38", "#7a5a40"), 2.5) + R(84, 42, 44, 26, k("#fff", "#dfe6ee"), 2, `stroke="${k("#8b5d38", "#7a5a40")}" stroke-width="1.5"`);
      if (!s.review) o += issueIcon(94, 55, 4.5, "#8a97a8");
      else if (s.review === "wait") o += C(94, 55, 5.5, "#f0a020") + L("M94 52v3.200l2 1.5", "#fff", 1.4);
      else if (s.review === "bad") o += C(94, 55, 5.5, "#e5383b") + L("M92 53l4 4M96 53l-4 4", "#fff", 1.5); else o += tick(94, 55, 5.5);
      o += L("M103 50h19M103 55h15M103 60h17", "#8a97a8", 1.8);
      // Cones
      [[186, 80], [200, 80]].forEach(([x, y]) => { o += P(`M${x - 5} ${y}l4 -13h2l4 13Z`, "#f0642d") + P(`M${x - 3.3} ${y - 5.5}l.9 -3h4.800l.9 3Z`, "#fff"); });
      return o;
    },
    branches(n, s) {
      const k = (a, b) => (n ? b : a); let o = "";
      const old = s.count > 0;
      o += n ? stars(36) + C(50, 18, 7, "#f5edc9") : C(50, 20, 8, "#ffd257") + cloud(112, 16, 0.7, "#fff", 0.95) + cloud(330, 14, 0.7, "#fff", 0.9);
      o += hill(60, 26, 190, 40, k("#c3e0ae", "#21403a")) + hill(70, 14, 240, 120, k("#94c97f", "#193330"));
      // Fence
      for (let x = -189; x < 120; x += 13) o += P(`M${x} 80V63l3 -3l3 3V80Z`, k("#fff", "#66778c")); o += R(-192, 67, 312, 2.5, k("#eef2f6", "#56677c")) + R(-192, 73, 312, 2.5, k("#eef2f6", "#56677c"));
      // Foliage behind, trunk (main), living branches on the right
      const lf = k("#3fa45b", "#23704a"), lf2 = k("#62bd6f", "#2f8a58"), lf3 = k("#2f8a4a", "#195a3b");
      const tr = k("#8a5a36", "#6b4a33"), dry = k("#a99a8c", "#76706c");
      o += C(212, 14, 17, lf3) + C(262, 20, 18, lf3) + C(236, 8, 18, lf3);
      if (!old) o += C(182, 20, 18, lf3) + C(166, 34, 13, lf3);
      o += P("M215 80q5 -14 4 -34q0 -18 -2 -30h9q-1 14 1 30q0 20 6 34Z", tr) + L("M225 50Q238 44 246 30M224 36Q232 28 236 16M226 60Q250 58 268 42", tr, 4.5) + L("M222 70q2 -14 0 -30", k("#6f4527", "#4d3423"), 1.2);
      const db = old ? dry : tr;
      o += L("M219 46Q200 44 184 28M218 60Q196 60 172 48", db, 4.5);
      if (old) o += L("M184 28l-10 -9M184 28l-13 1M196 38l-3 -14M193 24l-6 -7M193 24l5 -8M172 48l-13 -5M172 48l-11 6M186 54l-6 11M190 57l-14 -14", dry, 2);
      o += C(240, 20, 14, lf) + C(222, 10, 14, lf) + C(258, 28, 13, lf) + C(274, 38, 12, lf) + C(256, 12, 12, lf2) + C(236, 10, 9, lf2) + C(272, 32, 7, lf2);
      if (!old) o += C(182, 24, 15, lf) + C(166, 42, 13, lf) + C(196, 14, 12, lf2) + C(170, 38, 7, lf2);
      [[236, 24], [258, 22], [270, 42], [224, 12], [250, 8]].forEach(([x, y]) => { o += C(x, y, 2.8, "#e5534b") + C(x - 0.8, y - 0.9, 0.8, "#fff", 'opacity=".7"'); });
      // Commits on the living branches
      [[222, 60, "#4ade80"], [221, 46, "#4ade80"], [221, 74, "#4ade80"], [244, 57, "#58a6ff"], [238, 41, "#a371f7"]].forEach(([x, y, c]) => { o += C(x, y, 3, k("#fff", "#0d1420"), `stroke="${c}" stroke-width="2"`); });
      if (old) o += [[200, 42.5], [196, 58]].map(([x, y]) => C(x, y, 3, k("#fff", "#0d1420"), `stroke="${k("#8a8078", "#9a948f")}" stroke-width="2"`)).join("");
      // Falling leaves
      if (old) o += `<g class="gp-fall">${P("M150 58q4 -5 8 0q-4 4 -8 0Z", "#d08a2c")}${P("M178 70q4 -5 8 0q-4 4 -8 0Z", "#c9722c")}</g>`;
      // Shears on the dry branch
      if (old) o += G("translate(158 30) rotate(24)", L("M-2 0L-22 -7M-2 0L-22 7", "#e5534b", 3.6) + P("M-3 -2.500Q6 -8 15 -2Q6 0 -2 2Z", k("#7a8696", "#d3dbe6")) + P("M-3 2.500Q6 7 14 3Q6 0 -2 -2Z", k("#59636f", "#aab6c4")) + C(-2, 0, 1.8, "#24384f"), "");
      // Ladder
      o += L("M286 80L298 28M300 80L309 28", k("#c99a68", "#a47c52"), 2.4) + L("M288 72H301.500M290 63.500H303M292 55H304.500M294 46.500H306M296 38H307.5", k("#c99a68", "#a47c52"), 2);
      // Wheelbarrow with the cut branches
      o += (old ? L("M322 64l-4 -14M330 64l1 -18M338 64l7 -14M331 54l6 -6M320 56l-6 -2", dry, 2.2) : P("M318 64q4 -12 14 -10q12 -2 14 10Z", lf2) + C(326, 58, 2.5, "#e5534b") + C(335, 57, 2.5, "#e5534b")) + P("M314 62H350L344 74H322Z", "#2f81f7") + L("M350 62l8 -3M322 74l-3 6M344 74l4 6", k("#3b4656", "#9aa8bb"), 2) + C(332, 76, 4, "#2a3340") + C(332, 76, 1.5, "#aebccb");
      return o;
    },
    create(n, s) {
      const k = (a, b) => (n ? b : a); let o = "";
      const go = s.is === "done";
      o += n ? stars(46) : "";
      o += n ? C(316, 16, 9, "#f5edc9") + C(313, 14, 1.8, "#ddd3a6") + C(319, 19, 1.3, "#ddd3a6") : C(318, 16, 8, "#ffd257") + cloud(90, 18, 0.8, "#fff", 0.95) + cloud(270, 26, 0.55, "#fff", 0.85);
      // Sea and shore
      o += R(LEFT, 62, WIDTH, 18, k("#7fc4e8", "#16325a")) + L("M20 67h16M70 70h22M130 66h12M300 68h18M336 72h14M390 66h20M440 70h14M-60 68h18M-20 71h12", k("#b8e2f6", "#2c5488"), 1.3) + hill(75, 12, 260, 60, k("#d9c79a", "#3d4152"));
      // Control bunker with the steps of the form
      o += R(28, 50, 78, 30, k("#e9eef4", "#4a5a74"), 3) + R(24, 47, 86, 5, k("#8b98a8", "#6b7c98"), 2) + L("M46 47V34", k("#7a8696", "#9aa8bb"), 1.5) + P("M37 36q9 6 18 -2l-3 -8Z", k("#fff", "#c5cedb"), `stroke="${k("#8b98a8", "#7a8696")}" stroke-width=".8"`) + C(46, 26.5, 1.6, "#e5383b", 'class="gp-blink"');
      o += R(34, 56, 44, 20, "#0d1420", 2); s.steps.forEach((ok, i) => { o += (ok ? L(`M37.5 ${60.5 + i * 5}l1.2 1.300l2.2 -2.8`, "#4ade80", 1.2) : C(39.3, 60.5 + i * 5, 1.1, "#59636f")) + R(44, 59.5 + i * 5, [28, 20, 24][i], 1.8, ok ? ["#79c0ff", "#d2a8ff", "#ffa657"][i] : "#3b4656", 0.9); });
      o += R(84, 60, 14, 20, k("#59636f", "#26324a"), 1.5) + C(95, 70, 1, "#ffd257");
      // Tower
      const tw = k("#d0564b", "#b0483f");
      o += L("M232 74V12M246 74V12M232 12H246", tw, 2.2) + L("M232 74L246 62L232 50L246 38L232 26L246 14M232 62H246M232 50H246M232 38H246M232 26H246", tw, 1.1) + L("M239 12V4", tw, 1.5) + C(239, 4, 1.5, "#ff5a4d", 'class="gp-blink"');
      if (!go) o += L("M232 24H219M232 46H219", k("#59636f", "#9aa8bb"), 2.6);
      // Pad
      o += P("M164 76h90l6 4H158Z", k("#7a8696", "#5d6b82")) + R(186, 72, 34, 4, k("#59636f", "#46536a"), 1);
      // Rocket
      const rk = P("M203 4q13 11 13 30v28h-26V34q0 -19 13 -30Z", k("#fff", "#e8edf4"), `stroke="${k("#b4c0ce", "#8a97a8")}" stroke-width=".8"`) + P("M203 4q7.5 6.5 10.8 16h-21.600q3.3 -9.5 10.8 -16Z", "#8957e5") + P("M208 9q8 10 8 25v28h-6V34q0 -15 -2 -25Z", "#24384f", 'opacity=".12"') + C(203, 29, 5, "#1c2330") + C(203, 29, 3.5, "#79c0ff") + L("M201 28q1 -1.5 2.5 -1.5", "#fff", 0.9)
        + P("M190 46L180 60V69L190 63ZM216 46L226 60V69L216 63Z", "#8957e5") + R(190, 58, 26, 4, "#8957e5") + `<text x="203" y="51" font-size="13" font-weight="700" fill="#8957e5" text-anchor="middle">{ }</text>` + P("M195 62h16l3 6h-22Z", "#3b4656");
      const smoke = k("#fff", "#b8c3d4");
      if (go) o += `<g transform="translate(0 -9)">${P("M194 69h18q0 12 -9 21q-9 -9 -9 -21Z", "#ff9f1c", 'class="gp-blink"')}${P("M198 69h10q0 8 -5 13q-5 -5 -5 -13Z", "#fff3b0")}${rk}</g>` + [[172, 74, 9], [184, 76, 8], [222, 76, 8], [234, 74, 10], [160, 77, 6], [247, 77, 6], [196, 78, 6], [211, 78, 6]].map(([x, y, r]) => C(x, y, r, smoke, 'opacity=".95"')).join("");
      else o += rk + `<g class="gp-steam">${C(180, 75, 4, smoke, 'opacity=".9"')}${C(173, 77, 3, smoke, 'opacity=".8"')}${C(226, 75, 4, smoke, 'opacity=".9"')}${C(233, 77, 3, smoke, 'opacity=".8"')}</g>`;
      // Tank, palm trees
      o += L("M284 70l-6 10M296 70l6 10M290 72V80", k("#59636f", "#7a8aa4"), 1.8) + C(290, 62, 11, k("#fff", "#c5cedb"), `stroke="${k("#b4c0ce", "#7a8696")}" stroke-width=".8"`) + L("M279 62q11 4 22 0", "#2f81f7", 2);
      const palm = (x, y, z) => G(`translate(${x} ${y}) scale(${z})`, L("M0 0Q3 -12 0 -24", k("#9a6b40", "#5b4632"), 2.8) + L("M0 -24q-9 -5 -14 3M0 -24q9 -5 14 3M0 -24q-5 -9 -11 -8M0 -24q5 -9 11 -8M0 -24q-6 1 -7 8", k("#3f9a5b", "#24694a"), 2.6));
      o += palm(326, 78, 1.05) + palm(343, 79, 0.8);
      return o;
    },
    settings(n, s) {
      const k = (a, b) => (n ? b : a); let o = "";
      const ch = s.is === "bad";
      // Panelled wall, pipes
      o += row(40, 80, 1, 45, 0, k("#b9c9cf", "#2f4047")) + row(5, 1.8, 1.8, 45, 3, k("#9bb0b8", "#46606a")) + row(5, 1.8, 1.8, 45, 40, k("#9bb0b8", "#46606a"));
      o += L(`M${LEFT} 13H26Q34 13 34 21V80`, k("#c98a4b", "#8f6134"), 6) + L(`M${LEFT} 11.500H26Q35.5 11.5 35.5 21V80`, "#fff", 1.2, 'opacity=".45"') + R(28.5, 40, 11, 5, k("#8f6134", "#5f4022"), 1) + R(28.5, 66, 11, 5, k("#8f6134", "#5f4022"), 1) + L("M34 50h13", k("#c98a4b", "#8f6134"), 4) + G("", C(49, 50, 7, "none", 'stroke="#e5383b" stroke-width="2.4"') + L("M42 50h14M49 43v14", "#e5383b", 1.6), "gp-spin");
      const gear = (x, y, r, t, c, d, cls) => { let p = ""; for (let i = 0; i < t; i++) p += `<rect x="${f(x - r * 0.17)}" y="${f(y - r * 1.2)}" width="${f(r * 0.34)}" height="${f(r * 0.4)}" rx="1" fill="${c}" transform="rotate(${f(i * 360 / t)} ${x} ${y})"/>`; return G("", p + C(x, y, r, c) + C(x, y, r * 0.7, d) + L(`M${x} ${f(y - r * 0.7)}V${f(y + r * 0.7)}M${f(x - r * 0.7)} ${y}H${f(x + r * 0.7)}`, c, r * 0.2) + C(x, y, r * 0.3, c) + C(x, y, r * 0.12, d), cls); };
      const wall = k("#d3e0e4", "#1d2b31");
      o += gear(92, 30, 21, 12, k("#7a8696", "#7d8ca0"), wall, "gp-spin") + gear(127, 50, 13.5, 9, "#8957e5", wall, "gp-back") + gear(98, 63, 8.5, 8, k("#c98a4b", "#b47c42"), wall, "gp-back");
      // Console
      o += R(158, 6, 192, 50, k("#4a5a68", "#33434f"), 4) + R(161, 9, 186, 44, k("#24313b", "#141e25"), 2.5);
      // Gauges
      const gauge = (x, y, a, c) => C(x, y, 13, k("#f4f7f9", "#dfe6ea")) + C(x, y, 13, "none", 'stroke="#8a97a8" stroke-width="1.6"') + L(`M${x - 8.5} ${y + 3}A9 9 0 0 1 ${x + 1} ${y - 9}`, "#2fae54", 2.2) + L(`M${x + 3} ${y - 8.5}A9 9 0 0 1 ${x + 8.5} ${y + 3}`, c, 2.2) + `<path d="M${x} ${y}V${y - 8}" stroke="#e5383b" stroke-width="1.6" stroke-linecap="round" transform="rotate(${a} ${x} ${y})"/>` + C(x, y, 1.9, "#24384f");
      o += gauge(179, 25, -35, "#f0a020") + gauge(210, 25, ch ? 62 : 20, "#e5383b");
      ["#4ade80", "#4ade80", ch ? "#ffb020" : "#4ade80", "#4ade80", "#58a6ff"].forEach((c, i) => { o += C(171 + i * 11.5, 46, 2.6, c, i === 2 && ch ? 'class="gp-blink"' : ""); });
      // Sliders and switches: the settings
      [[232, 0.3, "#8957e5"], [246, 0.7, "#58a6ff"], [260, 0.45, "#2fae54"]].forEach(([x, v, c]) => { const y = 14 + (1 - v) * 28; o += R(x - 1.5, 13, 3, 35, "#4b5a68", 1.5) + R(x - 1.5, y, 3, 48 - y, c, 1.5) + R(x - 5.5, y - 3, 11, 6, "#fff", 2); });
      const sw = (x, y, on) => R(x, y, 18, 9, on ? "#2fae54" : "#59636f", 4.5) + C(on ? x + 13.5 : x + 4.5, y + 4.5, 3.3, "#fff");
      [[1, 0], [1, 1], [ch ? 0 : 1, 1]].forEach(([a, b], i) => { o += sw(276, 14 + i * 12.5, a) + sw(300, 14 + i * 12.5, b); });
      // Status lamp
      o += R(326, 14, 16, 34, "#33434f", 3) + C(334, 23, 5, ch ? "#ffb020" : "#4a3f22") + C(334, 39, 5, ch ? "#1f4a31" : "#4ade80") + C(334, ch ? 23 : 39, 8, ch ? "#ffb020" : "#4ade80", 'opacity=".28" class="gp-blink"');
      // Desk under the console, lever, toolbox
      o += P("M154 56H354L348 64H160Z", k("#6b7c8a", "#47596a")) + R(166, 64, 176, 16, k("#8b9aa6", "#38475a"), 1) + [0, 1, 2, 3].map((i) => R(172 + i * 42, 67, 37, 10, k("#9fadb8", "#2e3b4b"), 1) + R(186 + i * 42, 71, 9, 1.8, k("#5d6b78", "#73849a"), 0.9)).join("");
      o += R(58, 68, 30, 12, "#e5383b", 1.5) + R(58, 72, 30, 1.6, "#b3262a") + L("M66 68v-4h14v4", k("#3b4656", "#9aa8bb"), 1.8) + R(70, 70.5, 6, 4, "#ffd257", 0.8);
      return o;
    },
  };
  return {
    svg: (tab, night, s) =>
      `<svg class="gh-scene gp-scene" viewBox="${LEFT} -12 ${WIDTH} 92" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">${draw[tab](night, s)}</svg>`,
    tabs: Object.keys(draw),
  };
})();

// The pages behind the pictures (sky or wall, floor strip), light and dark, and the pictures' animations.
export function githubPanelSceneStyle() {
  // [light sky, dark sky, light floor [slab, joint, edge], dark floor, width of a slab]
  const looks = {
    owned: ["#edf1f7,#d3dbe8", "#1b2230,#273142", ["#dcb077", "#c79a5f", "#b98a5c"], ["#5b4630", "#4a3825", "#6b5335"], 40],
    runs: ["#e3eaf1,#d5dee8", "#141d2c,#212d41", ["#a3adb8", "#8c97a3", "#77828f"], ["#39455a", "#2b3547", "#4b586d"], 37],
    myissues: ["#f1efe2,#dfe3cd", "#25281f,#33372a", ["#b98d6a", "#9d7350", "#8b6242"], ["#4a3527", "#3a291d", "#5f4635"], 24],
    mine: ["#cfe9f8,#eaf5ea", "#17223b,#22384a", ["#a7a29a", "#8f8a82", "#7d7870"], ["#3a3c42", "#2c2e34", "#4b4e55"], 9],
    repos: ["#d6cdf0,#fbdfd3", "#0e1433,#232c5c", ["#7a639f", "#6b558f", "#5d4a86"], ["#141a3a", "#0e1330", "#28315c"], 70],
    issues: ["#e6edf3,#d3dee8", "#1a2433,#26334a", ["#9aa7b5", "#8290a0", "#738292"], ["#39465a", "#2b3647", "#4c5b72"], 60],
    pulls: ["#c9e4f7,#eef4f4", "#1a2742,#2a3a52", ["#c9b08a", "#b1966d", "#9c8259"], ["#4b4236", "#3a332a", "#5f5444"], 18],
    branches: ["#d3ecf8,#f0f6de", "#14263a,#1f3b3c", ["#7fb568", "#6aa354", "#5b9447"], ["#21452f", "#183624", "#2f5a3f"], 14],
    create: ["#bfe2f7,#fdebd5", "#0f1a38,#2a3560", ["#b7bec7", "#9aa3af", "#87919d"], ["#434e63", "#333d50", "#56627a"], 30],
    settings: ["#dfe9ec,#c9d8dd", "#17232a,#24343c", ["#8796a1", "#6e7e8a", "#5f6f7b"], ["#36454f", "#283640", "#4a5b66"], 20],
  };
  const floor = ([slab, joint, edge], w) =>
    `linear-gradient(${edge}, ${edge}) 0 0 / 100% 1px no-repeat, repeating-linear-gradient(90deg, ${slab} 0 ${w}px, ${joint} ${w}px ${w + 1}px)`;
  const rules = Object.entries(looks).map(
    ([tab, [day, night, ground, dark, w]]) => `
    .topbar .banner.sc-${tab} { background:linear-gradient(${day}); }
    .topbar .banner.night.sc-${tab} { background:linear-gradient(${night}); }
    .sc-${tab} .ground { background:${floor(ground, w)}; }
    .night.sc-${tab} .ground { background:${floor(dark, w)}; }`,
  );
  return `${rules.join("")}
    .topbar .banner { --gh-muted:#46505b; }
    .topbar .banner.night { --gh-muted:rgba(255,255,255,.82); }
    .gp-scene text { font-family:Roboto, Arial, sans-serif; }
    .gp-spin, .gp-back, .gp-ring, .gp-wig, .gp-sway { transform-box:fill-box; transform-origin:center; }
    .gp-sway { transform-origin:top center; }
    .gp-spin { animation:gp-spin 24s linear infinite; } .gp-back { animation:gp-spin 16s linear infinite reverse; }
    .gp-blink { animation:gp-blink 2.4s ease-in-out infinite; }
    .gp-ring { animation:gp-ring 2.4s ease-out infinite; }
    .gp-steam { animation:gp-steam 3.6s ease-in-out infinite; } .gp-steam.s2 { animation-delay:1.8s; }
    .gp-wig { animation:gp-wig 2.4s ease-in-out infinite; }
    .gp-sway { animation:gp-sway 3.6s ease-in-out infinite; }
    .gp-train, .gp-belt { animation:gp-shift 7.2s ease-in-out infinite; }
    .gp-fall { animation:gp-fall 3.6s ease-in infinite; }
    @keyframes gp-spin { to { transform:rotate(360deg); } }
    @keyframes gp-blink { 50% { opacity:.35; } }
    @keyframes gp-ring { from { opacity:.9; } to { opacity:0; transform:scale(2.6); } }
    @keyframes gp-steam { 50% { opacity:.35; transform:translateY(-2px); } }
    @keyframes gp-wig { 25% { transform:rotate(-5deg); } 75% { transform:rotate(5deg); } }
    @keyframes gp-sway { 25% { transform:rotate(-1.5deg); } 75% { transform:rotate(1.5deg); } }
    @keyframes gp-shift { 50% { transform:translateX(5px); } }
    @keyframes gp-fall { to { transform:translate(-5px, 12px); opacity:.2; } }
    @media (prefers-reduced-motion: reduce) { .gp-scene * { animation:none !important; } }
`;
}
