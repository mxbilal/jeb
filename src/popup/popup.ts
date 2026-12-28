import type { Progress, Reply, Request, Tool } from "../messages.ts";
import { ALLOW_IDS_FROM } from "../tools/adblock/convert.ts";
import { type AdSettings, ALL_SITES, isOff, readSettings, siteOf, toggleSite } from "../tools/adblock/settings.ts";
import { readColours, rememberColour } from "../tools/colour/history.ts";
import { timeText } from "../tools/record/format.ts";
import { recordingSince } from "../tools/record/state.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $("status");
const say = (text: string, bad = false) => {
  status.textContent = text;
  status.style.color = bad ? "var(--bad)" : "";
};
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

// ---- Tools that work on the page ----

const canRunHere = /^(https?|file):/.test(tab.url ?? "") && !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/.test(tab.url!);
const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-tool]")];

for (const button of buttons) {
  const tool = button.dataset.tool as Tool;
  button.disabled = !canRunHere && tool !== "visible";
  if (button.disabled) button.title = "Chrome does not let extensions work on this page";
  button.onclick = async () => {
    for (const b of buttons) b.disabled = true;
    say("Taking the picture");
    const reply: Reply = await chrome.runtime.sendMessage({ type: "tool", tool, tabId: tab.id! } satisfies Request);
    if (reply.ok) window.close();
    else {
      say(reply.error, true);
      for (const b of buttons) b.disabled = false;
    }
  };
}
chrome.runtime.onMessage.addListener((message: Progress) => {
  if (message.type === "progress") say(`Picture ${message.done + 1} of ${message.total}`);
});

// ---- Colours ----

function showColours(colours: string[]) {
  $("colours").replaceChildren(
    ...colours.map((colour) => {
      const swatch = document.createElement("button");
      swatch.style.setProperty("--c", colour);
      swatch.title = `Copy ${colour}`;
      swatch.setAttribute("aria-label", swatch.title);
      swatch.onclick = () => copyColour(colour);
      return swatch;
    }),
  );
}
async function copyColour(colour: string) {
  await navigator.clipboard.writeText(colour);
  say(`Copied ${colour}`);
}
$("colour").onclick = async () => {
  try {
    const { sRGBHex } = await new EyeDropper().open();
    // Save first. If Chrome closed the popup, the colour is still in the list next time.
    showColours(await rememberColour(sRGBHex));
    await copyColour(sRGBHex.toUpperCase());
  } catch (error) {
    if ((error as Error).name !== "AbortError") say("The colour picker did not open", true);
  }
};
showColours(await readColours());

// ---- Ads ----

const site = siteOf(tab.url);
let settings = await readSettings();

async function save(change: Partial<AdSettings>) {
  settings = { ...settings, ...change };
  await chrome.storage.local.set(change);
  await chrome.runtime.sendMessage({ type: "ad-settings-changed" } satisfies Request);
  $("reload").hidden = !site;
  await showAds();
}

async function showAds() {
  const on = Boolean(site) && !isOff(site!, settings.offSites);
  $("site").textContent = site ?? "Not a web site";
  $<HTMLInputElement>("site-on").checked = on;
  $<HTMLInputElement>("site-on").disabled = !site;
  $<HTMLInputElement>("ads").checked = settings.ads;
  $<HTMLInputElement>("trackers").checked = settings.trackers;
  $<HTMLInputElement>("hide-boxes").checked =
    settings.hideBoxes && (await chrome.permissions.contains({ origins: [ALL_SITES] }));
  $("blocked").textContent = !site
    ? "Nothing to block here"
    : !on
      ? "Blocking is off on this site"
      : !settings.ads && !settings.trackers
        ? "Blocking is off on all sites"
        : await blockedText();
}
async function blockedText() {
  try {
    const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ tabId: tab.id });
    const n = rulesMatchedInfo.filter((r) => r.rule.ruleId < ALLOW_IDS_FROM && r.rule.rulesetId !== "_dynamic").length;
    return n ? `${n} ${n === 1 ? "request" : "requests"} blocked on this page` : "Nothing blocked on this page yet";
  } catch {
    return "Blocking is on"; // Chrome limits how often the count may be read.
  }
}

$<HTMLInputElement>("site-on").onchange = (e) =>
  save({ offSites: toggleSite(site!, settings.offSites, (e.target as HTMLInputElement).checked) });
$<HTMLInputElement>("ads").onchange = (e) => save({ ads: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>("trackers").onchange = (e) => save({ trackers: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>("hide-boxes").onchange = async (e) => {
  const on = (e.target as HTMLInputElement).checked;
  // Saved before asking, because Chrome may close this popup while it asks. The background worker finishes the job.
  const saved = chrome.storage.local.set({ hideBoxes: on });
  const allowed = on
    ? await chrome.permissions.request({ origins: [ALL_SITES] })
    : await chrome.permissions.remove({ origins: [ALL_SITES] }).catch(() => false);
  await saved;
  await save({ hideBoxes: on && allowed });
};
$("reload").onclick = async () => {
  await chrome.tabs.reload(tab.id!);
  window.close();
};
await showAds();

// ---- Recording ----

$("record").onclick = async () => {
  await chrome.windows.create({ url: "recorder.html", type: "popup", width: 420, height: 520 });
  window.close();
};
$("picture-file").onclick = () => chrome.tabs.create({ url: "shot.html" }).then(() => window.close());
$("stop").onclick = async () => {
  await chrome.runtime.sendMessage({ type: "stop-recording" } satisfies Request).catch(() => {});
  window.close();
};
const since = await recordingSince();
if (since) {
  $("recording").hidden = false;
  $<HTMLButtonElement>("record").disabled = true;
  const tick = () => {
    $("recording-time").textContent = `Recording ${timeText(Date.now() - since)}`;
  };
  tick();
  setInterval(tick, 1000);
}
document.body.dataset.ready = "true";
