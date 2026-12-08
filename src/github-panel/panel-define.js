import { GitHubPanel } from "./panel.js";

// Defined once every tab module has added its methods (they are concatenated before this one)
if (!customElements.get("github-panel")) customElements.define("github-panel", GitHubPanel);
