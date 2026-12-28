import type { Cosmetic } from "./convert.ts";
import { cssFor, needsOwnCss } from "./hiding.ts";
import { ALL_SITES, isOff, readSettings, siteOf } from "./settings.ts";

const SCRIPT_ID = "hide-boxes";
const SITE_RULES = [1, 2];

let cosmetic: Promise<Cosmetic> | undefined;
const loadCosmetic = () =>
  (cosmetic ??= fetch(chrome.runtime.getURL("rules/cosmetic.json")).then((r) => r.json() as Promise<Cosmetic>));

/** Makes Chrome match the saved switches. Safe to call at any time. */
export async function applyAdSettings() {
  const { ads, trackers, hideBoxes, offSites } = await readSettings();
  const dnr = chrome.declarativeNetRequest;

  const on = [ads && "ads", trackers && "trackers"].filter((id) => id !== false);
  await dnr.updateEnabledRulesets({
    enableRulesetIds: on,
    disableRulesetIds: ["ads", "trackers"].filter((id) => !on.includes(id)),
  });

  await dnr.updateDynamicRules({
    removeRuleIds: SITE_RULES,
    addRules: offSites.length
      ? [
          {
            id: SITE_RULES[0],
            priority: 1000,
            action: { type: "allowAllRequests" },
            condition: { requestDomains: offSites, resourceTypes: ["main_frame"] },
          },
          // Requests from a site's service worker belong to no page, so they need their own rule.
          { id: SITE_RULES[1], priority: 1000, action: { type: "allow" }, condition: { initiatorDomains: offSites } },
        ]
      : [],
  });
  await dnr.setExtensionActionOptions({ displayActionCountAsBadgeText: true });

  if ((await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] })).length)
    await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  if (await chrome.scripting.getRegisteredContentScripts({ ids: [`${SCRIPT_ID}-css`] }).then((s) => s.length))
    await chrome.scripting.unregisterContentScripts({ ids: [`${SCRIPT_ID}-css`] });
  if (!ads || !hideBoxes || !(await chrome.permissions.contains({ origins: [ALL_SITES] }))) return;

  const patterns = (sites: string[]) => sites.map((s) => `*://*.${s}/*`);
  const everywhere = { matches: ["http://*/*", "https://*/*"], allFrames: true, runAt: "document_start" as const };
  await chrome.scripting.registerContentScripts([
    { ...everywhere, id: SCRIPT_ID, js: ["hide.js"], excludeMatches: patterns(offSites) },
    {
      ...everywhere,
      id: `${SCRIPT_ID}-css`,
      css: ["rules/generic.css"],
      excludeMatches: patterns([...offSites, ...needsOwnCss(await loadCosmetic())]),
    },
  ]);
}

/** hide.js asks for the hiding rules made for its site. */
export async function hideOn(sender: chrome.runtime.MessageSender) {
  if (sender.tab?.id === undefined || !sender.url) return;
  const site = siteOf(sender.url);
  const tabSite = siteOf(sender.tab.url);
  const { offSites } = await readSettings();
  if (!site || isOff(site, offSites) || (tabSite && isOff(tabSite, offSites))) return;
  const css = cssFor(new URL(sender.url).hostname, await loadCosmetic());
  if (!css) return;
  await chrome.scripting.insertCSS({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] },
    css,
    origin: "USER",
  });
}
