import type { Reply, Request, Tool } from "./messages.ts";
import { applyAdSettings, hideOn } from "./tools/adblock/background.ts";
import { showRecordingIcon } from "./tools/record/state.ts";
import { choose, ruler, shootArea, shootLong, shootVisible } from "./tools/screenshot/capture.ts";
import { forgetShots } from "./tools/screenshot/store.ts";

type Tab = chrome.tabs.Tab;

const pageOf = (tab: Tab) => ({ title: tab.title ?? "", url: tab.url ?? "" });

async function openShot(id: string, tab: Tab) {
  await chrome.tabs.create({ url: `shot.html?id=${id}`, index: tab.index + 1, windowId: tab.windowId, openerTabId: tab.id });
}

/** The popup shows errors itself. When it is closed, say it on a page of our own. */
async function openError(error: unknown) {
  if ((await chrome.runtime.getContexts({ contextTypes: ["POPUP"] })).length) return;
  const text = error instanceof Error ? error.message : String(error);
  await chrome.tabs.create({ url: `shot.html?error=${encodeURIComponent(text)}` });
}

async function runTool(tool: Tool, tab: Tab) {
  if (tool === "visible") await openShot(await shootVisible(tab, pageOf(tab)), tab);
  else if (tool === "full") await openShot(await shootLong(tab, pageOf(tab), "page"), tab);
  else if (tool === "area") await choose(tab, "area", "picture");
  else if (tool === "text") await choose(tab, "area", "text");
  else if (tool === "element") await choose(tab, "element", "picture");
  else if (tool === "details") await choose(tab, "element", "details");
  else await ruler(tab);
}

async function handle(message: Request, sender: chrome.runtime.MessageSender) {
  const tab = sender.tab;
  if (message.type === "tool") await runTool(message.tool, await chrome.tabs.get(message.tabId));
  else if (message.type === "ad-settings-changed") await applyAdSettings();
  else if (message.type === "recording") await showRecordingIcon(message.on);
  else if (message.type === "hide") await hideOn(sender);
  else if (message.type === "area-picked" && tab)
    await openShot(await shootArea(tab, message.page, message.box, message.innerWidth, message.readText), tab);
  else if (message.type === "element-picked" && tab)
    await openShot(await shootLong(tab, message.page, "element", message.info), tab);
}

chrome.runtime.onMessage.addListener((message: Request, sender, reply: (r: Reply) => void) => {
  if (message.type === "stop-recording") return; // For the recorder window, not for us.
  handle(message, sender).then(
    () => reply({ ok: true }),
    async (error) => {
      reply({ ok: false, error: error instanceof Error ? error.message : String(error) });
      if (message.type !== "hide") await openError(error);
    },
  );
  return true; // The reply comes later.
});

const COMMANDS: Record<string, Tool> = { "shot-area": "area", "shot-full": "full", "read-text": "text", ruler: "measure" };
chrome.commands.onCommand.addListener((command, tab) => {
  if (tab?.id !== undefined && COMMANDS[command]) runTool(COMMANDS[command], tab).catch(openError);
});

chrome.runtime.onInstalled.addListener(() => applyAdSettings());
chrome.runtime.onStartup.addListener(() => Promise.all([applyAdSettings(), forgetShots(), showRecordingIcon(false)]));
// The popup may close while Chrome asks for access, so the switch is finished here.
chrome.permissions.onAdded.addListener(() => applyAdSettings());
chrome.permissions.onRemoved.addListener(() => applyAdSettings());
