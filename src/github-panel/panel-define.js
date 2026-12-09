import { GitHubPanel } from "./panel.js";

// Defined once every tab module has added its methods (they are concatenated before this one)
// Home Assistant paints the custom panel's wrapper (ha-panel-custom) with the page color, as an inline style:
// make it transparent, so the page background a theme sets (ha-panel-background) shows behind the panel.
{
  const connected = GitHubPanel.prototype.connectedCallback;
  GitHubPanel.prototype.connectedCallback = function (...args) {
    const wrapper = this.parentElement;
    if (wrapper?.localName === "ha-panel-custom") wrapper.style.backgroundColor = "transparent";
    return connected?.apply(this, args);
  };
}
if (!customElements.get("github-panel")) customElements.define("github-panel", GitHubPanel);
