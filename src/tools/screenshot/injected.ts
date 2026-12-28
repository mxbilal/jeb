import type { Request } from "../../messages.ts";
import { measure } from "../inspect/measure.ts";
import { toggleRuler } from "../ruler/ruler.ts";
import { type PickMode, pick } from "./picker.ts";
import { prepare, restore, scrollToTile } from "./page.ts";

/** The one script Jeb puts into a page, only after you choose a tool. The background worker calls it by name. */

let element: Element | null = null;

async function choose(mode: PickMode, use: "picture" | "text" | "details") {
  const picked = await pick(mode);
  if (!picked) return;
  const page = { title: document.title, url: location.href };
  let message: Request;
  if ("box" in picked) message = { type: "area-picked", box: picked.box, innerWidth, page, readText: use === "text" };
  else {
    element = picked.element;
    message = { type: "element-picked", page, info: use === "details" ? measure(element) : undefined };
  }
  await chrome.runtime.sendMessage(message);
}

const jeb = {
  choose: (mode: PickMode, use: "picture" | "text" | "details") => void choose(mode, use),
  ruler: () =>
    toggleRuler((picked) => {
      element = picked;
      const page = { title: document.title, url: location.href };
      void chrome.runtime.sendMessage({ type: "element-picked", page, info: measure(picked) } satisfies Request);
    }),
  prepare: (what: "page" | "element") => prepare(what === "element" ? element : null),
  scrollToTile,
  restore,
};
export type Injected = typeof jeb;

declare global {
  var __jeb: Injected | undefined;
}
globalThis.__jeb ??= jeb;
