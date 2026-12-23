import { GITHUB_PANEL_MAX_BRANCH_AGE, GITHUB_PANEL_MAX_REFRESH, GITHUB_PANEL_MIN_REFRESH } from "./core.js";
import { githubPanelEsc, githubPanelHideMode, githubPanelIcon, githubPanelKeepView } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// Settings tab: the repositories suggested, notifications, refresh intervals, My repositories, gh, branches,
// new repositories and the top bar.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelSettings {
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
        <label class="ctl"><span>${esc(this._t("s_release_ignore"))}</span>
          <div class="field"><input type="text" data-key="release_ignore" value="${esc(this._value("release_ignore") ?? "")}" placeholder="ci, docs, chore(deps)" spellcheck="false" autocapitalize="off"></div>
          <small>${esc(this._t("s_release_ignore_hint"))}</small></label>
        <div class="rows${minutes ? "" : " off"}">${toggle("owned_notify_issues", "s_notify_issues", "s_owned_notify_hint", !minutes)}${toggle("owned_notify_pulls", "s_notify_pulls", "", !minutes)}${toggle("owned_notify_releases", "s_notify_releases", "", !minutes)}${toggle("owned_notify_ci", "s_notify_ci", "s_notify_ci_hint", !minutes)}</div>
      </div>`;
  }

  _renderSettings() {
    this._syncScene();
    const host = this.shadowRoot.getElementById?.("settings");
    if (host) githubPanelKeepView(host, () => this._drawSettings(host));
  }

  _drawSettings(host) {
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
        <div class="lhead"><h2 class="lname">${esc(this._t("s_filter"))}</h2><span class="grow"></span>
          <button class="act quiet" data-action="open-follow">${githubPanelIcon("plus")}${esc(this._t("add_repo"))}</button></div>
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
      ${this._aiSettingsHtml()}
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
            .join("")}</div></div>
        <div class="row toggle"><div class="who"><span class="n">${esc(this._t("phone_header"))}</span></div>
          <div class="seg" role="group" aria-label="${esc(this._t("phone_header"))}">${["normal", "tall"]
            .map((m) => `<button data-phone="${m}" aria-pressed="${(this._value("phone_header") || "normal") === m}">${esc(this._t(`phone_${m}`))}</button>`)
            .join("")}</div></div></div>
      </div>
      <div class="card savebar"><button class="act" data-action="save"${changed ? "" : " disabled"}>${esc(this._t("save"))}</button>
        ${changed ? `<button class="act quiet" data-action="revert">${esc(this._t("cancel"))}</button>` : ""}
        <span class="note ${this._saveError ? "bad" : this._saved ? "good" : changed ? "warn" : ""}" role="status">${esc(this._saveError ? this._t("error", { error: this._saveError }) : this._saved ? this._t("saved") : changed ? this._t("unsaved") : "")}</span></div>`;
    // Typing only refreshes the header, the button and the message, so the field keeps its focus
    const typed = (key) => {
      this._saved = false;
      this._saveError = "";
      const now = this._changed();
      this._syncScene();
      const save = host.querySelector("[data-action=save]");
      if (save) save.disabled = !now;
      const note = host.querySelector(".savebar .note");
      if (note) {
        note.className = `note ${now ? "warn" : ""}`;
        note.textContent = now ? this._t("unsaved") : "";
      }
      const top = host.querySelector(".sethead");
      if (top && (top.dataset.changed !== String(now) || key === "filter")) {
        top.outerHTML = this._settingsTop();
        host.querySelector(".sethead").dataset.changed = String(now);
      }
    };
    for (const input of host.querySelectorAll("input[data-key]")) {
      input.addEventListener(input.type === "checkbox" ? "change" : "input", () => {
        this._draft[input.dataset.key] =
          input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value;
        typed(input.dataset.key);
      });
    }
    const prompt = host.querySelector("textarea[data-ai-prompt]");
    prompt?.addEventListener("input", () => {
      const key = prompt.dataset.aiPrompt;
      this._aiDraft(key, prompt.value);
      typed("");
      const own = Boolean(this._value(`ai_prompt_${key}`));
      const dot = host.querySelector(`[data-ai-edit=${key}] .own`);
      if (dot) dot.hidden = !own;
      const standard = host.querySelector("[data-action=ai-standard]");
      if (standard) standard.disabled = !own;
    });
    for (const button of host.querySelectorAll("[data-ai-edit]"))
      button.addEventListener("click", () => {
        this._aiEdit = button.dataset.aiEdit;
        this._renderSettings();
      });
    host.querySelector("[data-action=ai-standard]")?.addEventListener("click", () => {
      this._aiDraft(prompt.dataset.aiPrompt, "");
      this._saved = false;
      this._renderSettings();
    });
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
    for (const button of host.querySelectorAll("[data-ai-pick]"))
      button.addEventListener("click", () => {
        this._draft.ai_assistant = button.dataset.aiPick;
        if (this._draft.ai_assistant === this._settings?.ai_assistant) delete this._draft.ai_assistant;
        this._saved = false;
        this._renderSettings();
      });
    for (const button of host.querySelectorAll("[data-phone]"))
      button.addEventListener("click", () => {
        this._draft.phone_header = button.dataset.phone;
        if (this._draft.phone_header === this._settings?.phone_header) delete this._draft.phone_header;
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
    host.querySelector("[data-action=open-follow]")?.addEventListener("click", () => this._openFollow());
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
      this._saveError = "";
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
    this._saveError = "";
    try {
      const res = await this._hass.callWS({ type: "github_card/update_settings", ...draft });
      if (!res.ok) this._saveError = this._errorText(res.error);
      else {
        this._settings = res.settings;
        this._draft = {};
        this._saved = true;
        this._syncBare();
      }
    } catch (err) {
      this._saveError = this._errorText(err);
    }
    this._renderSettings();
    this._renderCreate();
    this._renderBranches();
    this._renderOwned();
    this._renderMyIssues();
    // The settings choose the repositories offered
    await this._load();
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelSettings);
