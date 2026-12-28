import { ALL_SITES } from "./tools/adblock/settings.ts";

/** Change the name here. It shows in Chrome, the popup and the page titles. */
export const NAME = "Jeb";

export function manifest(version: string) {
  return {
    manifest_version: 3,
    name: NAME,
    version,
    description:
      "Your own pocket of tools: ad blocker, screenshots, colours, text from pictures and recording. Nothing leaves this computer.",
    minimum_chrome_version: "128",
    icons: { 16: "icons/16.png", 32: "icons/32.png", 48: "icons/48.png", 128: "icons/128.png" },
    action: { default_popup: "popup.html", default_title: NAME },
    background: { service_worker: "background.js", type: "module" },
    // activeTab: the open page only, and only after you click Jeb.
    // scripting: draw the selection box on that page.
    // storage: remember switches and colours on this computer.
    // declarativeNetRequest: give Chrome the block list. Chrome does the blocking, Jeb never sees the requests.
    permissions: ["activeTab", "scripting", "storage", "declarativeNetRequest"],
    // Asked for only when "Hide empty ad boxes" is switched on.
    optional_host_permissions: [ALL_SITES],
    declarative_net_request: {
      rule_resources: [
        { id: "ads", enabled: true, path: "rules/ads.json" },
        { id: "trackers", enabled: true, path: "rules/trackers.json" },
      ],
    },
    commands: {
      _execute_action: { suggested_key: { default: "Alt+Shift+J" } },
      "shot-area": { suggested_key: { default: "Alt+Shift+S" }, description: "Picture of a selected area" },
      "shot-full": { suggested_key: { default: "Alt+Shift+F" }, description: "Picture of the full page" },
      "read-text": { suggested_key: { default: "Alt+Shift+T" }, description: "Copy text from a selected area" },
      // Chrome allows four suggested keys. Give this one a key at chrome://extensions/shortcuts.
      ruler: { description: "CSS ruler on or off" },
    },
    // connect-src 'self' makes Chrome itself refuse any upload from Jeb's own pages.
    content_security_policy: {
      extension_pages:
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; connect-src 'self' blob: data:; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'",
    },
  };
}
