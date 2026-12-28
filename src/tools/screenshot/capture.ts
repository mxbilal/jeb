import type { ElementInfo } from "../inspect/describe.ts";
import type { Progress } from "../../messages.ts";
import type { Injected } from "./injected.ts";
import { type Box, fitScale, placeTile, planTiles } from "./plan.ts";
import { saveShot } from "./store.ts";

/** Runs in the background worker. Takes the pictures and joins them. */

// Chrome allows two captures a second (MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND).
const CAPTURE_GAP = 520;
let lastCapture = 0;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

type Tab = chrome.tabs.Tab;
type PageInfo = { title: string; url: string };

async function captureTab(tab: Tab): Promise<ImageBitmap> {
  for (let attempt = 0; ; attempt++) {
    await wait(Math.max(0, lastCapture + CAPTURE_GAP - Date.now()));
    // Chrome captures whichever tab is in front. Never save a picture of another tab.
    if (!(await chrome.tabs.get(tab.id!)).active) throw new Error("You moved to another tab, so the picture was stopped.");
    lastCapture = Date.now();
    try {
      const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
      return await createImageBitmap(await (await fetch(url)).blob());
    } catch (error) {
      if (attempt >= 3 || !String(error).includes("MAX_CAPTURE")) throw error;
    }
  }
}

export async function inject(tab: Tab) {
  await chrome.scripting.executeScript({ target: { tabId: tab.id! }, files: ["injected.js"] });
}

async function inPage<K extends keyof Injected>(tab: Tab, name: K, ...args: Parameters<Injected[K]>) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id! },
    func: (fn: string, params: unknown[]) => (globalThis.__jeb as any)[fn](...params),
    args: [name, args as unknown[]],
  });
  return result as Awaited<ReturnType<Injected[K]>>;
}

export async function choose(tab: Tab, ...args: Parameters<Injected["choose"]>) {
  await inject(tab);
  await inPage(tab, "choose", ...args);
}

export async function ruler(tab: Tab) {
  await inject(tab);
  await inPage(tab, "ruler");
}

async function finish(canvas: OffscreenCanvas, extra: Omit<Parameters<typeof saveShot>[0], "picture" | "width" | "height">) {
  const picture = await canvas.convertToBlob({ type: "image/png" });
  return saveShot({ ...extra, picture, width: canvas.width, height: canvas.height });
}

function canvasOf(w: number, h: number) {
  const canvas = new OffscreenCanvas(Math.max(1, w), Math.max(1, h));
  const paint = canvas.getContext("2d");
  if (!paint) throw new Error("The picture is too big for this computer's memory.");
  return { canvas, paint };
}

export async function shootVisible(tab: Tab, page: PageInfo) {
  const image = await captureTab(tab);
  const { canvas, paint } = canvasOf(image.width, image.height);
  paint.drawImage(image, 0, 0);
  return finish(canvas, page);
}

export async function shootArea(tab: Tab, page: PageInfo, box: Box, innerWidth: number, readText: boolean) {
  const image = await captureTab(tab);
  const ratio = image.width / innerWidth;
  const [x, y] = [Math.round(box.x * ratio), Math.round(box.y * ratio)];
  const { canvas, paint } = canvasOf(Math.round((box.x + box.w) * ratio) - x, Math.round((box.y + box.h) * ratio) - y);
  paint.drawImage(image, -x, -y);
  return finish(canvas, { ...page, readText });
}

export async function shootLong(tab: Tab, page: PageInfo, what: "page" | "element", info?: ElementInfo) {
  const progress = (done: number, total: number) =>
    // Fails when the popup is closed, which is fine.
    chrome.runtime.sendMessage({ type: "progress", done, total } satisfies Progress).catch(() => {});
  await inject(tab);
  try {
    const { view, clip, innerWidth, cut } = await inPage(tab, "prepare", what);
    if (clip.w < 1 || clip.h < 1) throw new Error("That element has no visible size.");
    const tiles = planTiles(clip, view);
    let out: ReturnType<typeof canvasOf> | undefined;
    let scale = 1;
    for (const [i, tile] of tiles.entries()) {
      progress(i, tiles.length);
      const scroll = await inPage(tab, "scrollToTile", tile.x, tile.y, i === 0, i === tiles.length - 1);
      const image = await captureTab(tab);
      const ratio = image.width / innerWidth;
      if (!out) {
        const [w, h] = [Math.round(clip.w * ratio), Math.round(clip.h * ratio)];
        scale = fitScale(w, h);
        out = canvasOf(Math.floor(w * scale), Math.floor(h * scale));
        out.paint.scale(scale, scale);
      }
      const d = placeTile(clip, view, tile, scroll, ratio);
      if (d) out.paint.drawImage(image, d.from.x, d.from.y, d.w, d.h, d.to.x, d.to.y, d.w, d.h);
      image.close();
    }
    const notes = [
      cut && "This page is very long, so the picture stops after 40 screens.",
      scale < 1 && `Made smaller (${Math.round(scale * 100)}%) because Chrome cannot hold a bigger picture.`,
    ].filter(Boolean);
    return await finish(out!.canvas, { ...page, info, note: notes.join(" ") || undefined });
  } finally {
    await inPage(tab, "restore").catch(() => {}); // The page may be gone by now.
  }
}
