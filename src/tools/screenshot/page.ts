import type { Box } from "./plan.ts";

/** Runs inside the web page. Gets it ready for a stitched picture, scrolls it, and puts everything back. */

export interface Ready {
  view: Box;
  clip: Box;
  innerWidth: number;
  /** The page was longer than we are willing to capture. */
  cut: boolean;
}

const MAX_SCREENS = 40;
const LAZY_SCROLL_MS = 20_000;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
// A hidden tab never gets an animation frame, so do not wait for one forever.
const frames = () => Promise.race([new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))), wait(300)]);

const isPageScroller = (el: Element) => el === document.scrollingElement;

function canScroll(el: Element) {
  if (isPageScroller(el)) return el.scrollHeight > el.clientHeight + 1;
  return el.scrollHeight > el.clientHeight + 1 && /auto|scroll|overlay/.test(getComputedStyle(el).overflowY);
}

/** Every element, including those inside open shadow roots. */
function* everyElement(root: Document | ShadowRoot = document): Generator<HTMLElement> {
  for (const el of root.querySelectorAll<HTMLElement>("*")) {
    yield el;
    if (el.shadowRoot) yield* everyElement(el.shadowRoot);
  }
}

/** Most pages scroll as a whole. App-like pages (mail, boards) scroll one big box inside. */
function mainScroller(): Element {
  const page = document.scrollingElement ?? document.documentElement;
  if (canScroll(page)) return page;
  let best: Element = page;
  let bestArea = innerWidth * innerHeight * 0.4;
  for (const el of everyElement()) {
    const area = el.clientWidth * el.clientHeight;
    if (area > bestArea && canScroll(el)) [best, bestArea] = [el, area];
  }
  return best;
}

/** The box that moves this element when it scrolls. Null when it is pinned to the window. */
function scrollerOf(el: Element): Element | null {
  for (let at: Element | null = el; at; at = at.parentElement ?? ((at.getRootNode() as ShadowRoot).host ?? null)) {
    if (at !== el && !isPageScroller(at) && canScroll(at)) return at;
    if (getComputedStyle(at).position === "fixed") return null;
  }
  return document.scrollingElement;
}

const windowBox = (): Box => ({
  x: 0,
  y: 0,
  w: document.documentElement.clientWidth || innerWidth,
  h: innerHeight,
});

function viewOf(scroller: Element | null): Box {
  if (!scroller || isPageScroller(scroller)) return windowBox();
  const r = scroller.getBoundingClientRect();
  const x = Math.max(0, r.left + scroller.clientLeft);
  const y = Math.max(0, r.top + scroller.clientTop);
  return {
    x,
    y,
    w: Math.min(innerWidth, r.left + scroller.clientLeft + scroller.clientWidth) - x,
    h: Math.min(innerHeight, r.top + scroller.clientTop + scroller.clientHeight) - y,
  };
}

let undo: (() => void)[] = [];
let scroller: Element | null = null;
let target: Element | null = null;
/** Fixed and sticky elements we already dealt with, and how to give a fixed one its own look back. */
const handled = new Map<HTMLElement, { kind: "top" | "bottom" | "other"; show: () => void }>();

function setStyle(el: HTMLElement, styles: Record<string, string>) {
  const before = el.getAttribute("style");
  for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, "important");
  return () => (before === null ? el.removeAttribute("style") : el.setAttribute("style", before));
}

function freeze() {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    *, *::before, *::after {
      scroll-behavior: auto !important; transition: none !important; scroll-snap-type: none !important;
      animation-duration: 0s !important; animation-delay: 0s !important; animation-timeline: auto !important;
      caret-color: transparent !important;
    }
    * { scrollbar-width: none !important; }
    *::-webkit-scrollbar { display: none !important; }`);
  document.adoptedStyleSheets.push(sheet);
  undo.push(() => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
  });
}

/**
 * Bars that stay on screen would repeat in every tile. Sticky ones go back to their natural place in the page.
 * Fixed ones show once: top bars in the first tile, bottom bars in the last.
 */
function settleStickyThings(first: boolean, last: boolean) {
  for (const el of everyElement()) {
    const style = getComputedStyle(el);
    if (style.display === "none") continue;
    let known = handled.get(el);
    if (!known) {
      if (style.position === "sticky" && !(target && el.contains(target))) {
        undo.push(setStyle(el, { position: "relative", inset: "auto" }));
        handled.set(el, { kind: "other", show: () => {} });
        continue;
      }
      if (style.position !== "fixed" || (target && (el.contains(target) || target.contains(el)))) continue;
      const r = el.getBoundingClientRect();
      const atBottom = r.height < innerHeight / 2 && innerHeight - r.bottom < r.top;
      const show = setStyle(el, {});
      undo.push(show);
      known = { kind: target ? "other" : atBottom ? "bottom" : "top", show };
      handled.set(el, known);
    } else if (style.position !== "fixed") continue;
    if ((known.kind === "top" && first) || (known.kind === "bottom" && last)) known.show();
    else el.style.setProperty("opacity", "0", "important");
  }
}

async function picturesLoaded(limit: number) {
  const until = Date.now() + limit;
  const pending = () =>
    [...document.images].some((img) => {
      if (img.complete || !img.currentSrc) return false;
      const r = img.getBoundingClientRect();
      return r.width > 0 && r.bottom > -innerHeight && r.top < innerHeight * 2;
    });
  while (pending() && Date.now() < until) await wait(50);
}

/** Many pages load pictures only when you scroll near them. So walk the whole page once first. */
async function wakeLazyContent(box: Element) {
  for (const img of document.querySelectorAll<HTMLImageElement>("img[loading=lazy]")) img.loading = "eager";
  const start = box.scrollTop;
  const step = viewOf(box).h * 0.9;
  const until = Date.now() + LAZY_SCROLL_MS;
  for (let i = 0; i < MAX_SCREENS && Date.now() < until; i++) {
    const before = box.scrollTop;
    box.scrollTop = before + step;
    await wait(90);
    if (box.scrollTop <= before) break;
  }
  await picturesLoaded(3000);
  box.scrollTop = start;
}

export async function prepare(element: Element | null): Promise<Ready> {
  restore();
  target = element;
  if (element) {
    element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    scroller = scrollerOf(element);
  } else scroller = mainScroller();

  const oldScroll = scroller && { x: scroller.scrollLeft, y: scroller.scrollTop };
  if (oldScroll) undo.push(() => scroller?.scrollTo({ left: oldScroll.x, top: oldScroll.y, behavior: "instant" }));
  freeze();
  if (!element && scroller) await wakeLazyContent(scroller);
  settleStickyThings(true, false);
  await frames();

  const view = viewOf(scroller);
  if (element) {
    const r = element.getBoundingClientRect();
    const sx = scroller?.scrollLeft ?? 0;
    const sy = scroller?.scrollTop ?? 0;
    const clip = { x: r.left - view.x + sx, y: r.top - view.y + sy, w: r.width, h: r.height };
    if (!scroller) {
      // Pinned to the window: only the part on screen can be captured.
      const x = Math.max(0, clip.x);
      const y = Math.max(0, clip.y);
      return ready(view, { x, y, w: Math.min(view.w, r.right) - x, h: Math.min(view.h, r.bottom) - y }, false);
    }
    return ready(view, { ...clip, h: Math.min(clip.h, view.h * MAX_SCREENS) }, clip.h > view.h * MAX_SCREENS);
  }

  const box = scroller!;
  const hidden = isPageScroller(box)
    ? [document.documentElement, document.body].some((el) => el && /hidden|clip/.test(getComputedStyle(el).overflowX))
    : !/auto|scroll/.test(getComputedStyle(box).overflowX);
  const max = view.h * MAX_SCREENS;
  return ready(
    view,
    { x: 0, y: 0, w: hidden ? view.w : Math.max(view.w, box.scrollWidth), h: Math.min(max, Math.max(view.h, box.scrollHeight)) },
    box.scrollHeight > max,
  );
}

const ready = (view: Box, clip: Box, cut: boolean): Ready => ({ view, clip, innerWidth, cut });

export async function scrollToTile(x: number, y: number, first: boolean, last: boolean) {
  scroller?.scrollTo({ left: x, top: y, behavior: "instant" });
  await frames();
  settleStickyThings(first, last);
  await picturesLoaded(1500);
  await frames();
  return { x: scroller?.scrollLeft ?? 0, y: scroller?.scrollTop ?? 0 };
}

export function restore() {
  for (const step of undo.reverse()) step();
  undo = [];
  handled.clear();
  target = null;
}
