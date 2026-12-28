import type { Box } from "./plan.ts";

/** Runs inside the web page. Draws the box you drag, or the outline of the element under the mouse. */

export type PickMode = "area" | "element" | "measure";
export type Picked = { box: Box } | { element: Element } | null;

const CSS_TEXT = `
  :host { all: initial; position: fixed; inset: 0; width: 100vw; height: 100vh; margin: 0; padding: 0; border: 0;
    max-width: none; max-height: none; overflow: hidden; background: transparent; z-index: 2147483647; cursor: crosshair; }
  * { box-sizing: border-box; pointer-events: none; }
  .box { position: fixed; display: none; outline: 1.5px dashed #E9A23B; box-shadow: 0 0 0 200vmax rgb(16 20 24 / .45); }
  .element .box { box-shadow: none; outline-style: solid; background: rgb(233 162 59 / .16); }
  .tag { position: fixed; display: none; padding: 4px 8px; border-radius: 6px; background: #14181B; color: #F4F1EA;
    font: 500 12px/16px ui-monospace, Menlo, monospace; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .hint { position: fixed; left: 50%; top: 20px; transform: translateX(-50%); padding: 8px 14px; border-radius: 10px;
    background: #14181B; color: #F4F1EA; font: 400 13px/20px system-ui, sans-serif; white-space: nowrap; }
`;
const HINTS: Record<PickMode, string> = {
  area: "Drag to select an area. Esc to cancel",
  element: "Click an element. Arrow up picks its parent. Esc to cancel",
  measure: "Drag to measure. Esc to close",
};

let cancelOpen: (() => void) | null = null;

function elementAt(x: number, y: number, host: Element): Element | null {
  let found = document.elementsFromPoint(x, y).find((el) => el !== host) ?? null;
  while (found?.shadowRoot) {
    const inner: Element | undefined = found.shadowRoot.elementsFromPoint(x, y).find((el) => found!.shadowRoot!.contains(el));
    if (!inner || inner === found) break;
    found = inner;
  }
  return found;
}

export function pick(mode: PickMode): Promise<Picked> {
  cancelOpen?.();
  return new Promise((done) => {
    const host = document.createElement("jeb-picker");
    const root = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT);
    root.adoptedStyleSheets = [sheet];
    const wrap = document.createElement("div");
    wrap.className = mode;
    const make = (name: string) => {
      const el = document.createElement("div");
      el.className = name;
      wrap.append(el);
      return el;
    };
    const boxEl = make("box");
    const tag = make("tag");
    const hint = make("hint");
    hint.textContent = HINTS[mode];
    root.append(wrap);
    document.documentElement.append(host);
    // The top layer is the only place above an open <dialog>.
    host.popover = "manual";
    host.showPopover();

    let start: { x: number; y: number } | null = null;
    let current: Element | null = null;
    const children: Element[] = [];

    const show = (b: Box, label: string) => {
      Object.assign(boxEl.style, { display: "block", left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
      tag.style.display = "block";
      tag.textContent = label;
      const below = b.y + b.h + 8;
      const top = below + 24 < innerHeight ? below : b.y - 32 > 0 ? b.y - 32 : b.y + b.h - 32;
      tag.style.top = `${top}px`;
      tag.style.left = `${Math.max(4, Math.min(b.x, innerWidth - tag.offsetWidth - 4))}px`;
    };
    const showElement = (el: Element) => {
      current = el;
      const r = el.getBoundingClientRect();
      const name = el.localName + (el.id ? `#${el.id}` : "");
      show({ x: r.left, y: r.top, w: r.width, h: r.height }, `${name}  ${Math.round(r.width)} × ${Math.round(r.height)}`);
    };
    const dragged = (e: PointerEvent): Box => ({
      x: Math.max(0, Math.min(start!.x, e.clientX)),
      y: Math.max(0, Math.min(start!.y, e.clientY)),
      w: Math.abs(Math.min(innerWidth, Math.max(0, e.clientX)) - start!.x),
      h: Math.abs(Math.min(innerHeight, Math.max(0, e.clientY)) - start!.y),
    });

    const listeners = new AbortController();
    const finish = (result: Picked) => {
      listeners.abort();
      cancelOpen = null;
      host.remove();
      // Let Chrome paint the page without our box before anyone takes a picture.
      requestAnimationFrame(() => requestAnimationFrame(() => done(result)));
    };
    cancelOpen = () => finish(null);

    const on = <K extends keyof WindowEventMap>(type: K, run: (e: WindowEventMap[K]) => void) =>
      window.addEventListener(
        type,
        (e) => {
          e.preventDefault();
          e.stopImmediatePropagation();
          run(e);
        },
        { capture: true, signal: listeners.signal, passive: false },
      );

    on("pointerdown", (e) => {
      if (e.button === 0) start = { x: e.clientX, y: e.clientY };
      hint.style.display = "none";
    });
    on("pointermove", (e) => {
      if (mode === "element") {
        const el = elementAt(e.clientX, e.clientY, host);
        if (el && el !== current) {
          children.length = 0;
          showElement(el);
        }
      } else if (start) {
        const b = dragged(e);
        show(b, `${Math.round(b.w)} × ${Math.round(b.h)}`);
      }
    });
    on("pointerup", (e) => {
      if (!start) return;
      if (mode === "element") {
        const el = current ?? elementAt(e.clientX, e.clientY, host);
        return finish(el && { element: el });
      }
      const b = dragged(e);
      start = null;
      if (mode === "area" && b.w >= 4 && b.h >= 4) finish({ box: b });
    });
    for (const type of ["mousedown", "mouseup", "click", "contextmenu", "dblclick"] as const) on(type, () => {});
    window.addEventListener(
      "keydown",
      (e) => {
        if (!["Escape", "ArrowUp", "ArrowDown", "Enter"].includes(e.key)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === "Escape") finish(null);
        else if (mode !== "element" || !current) return;
        else if (e.key === "Enter") finish({ element: current });
        else if (e.key === "ArrowUp" && current.parentElement) {
          children.push(current);
          showElement(current.parentElement);
        } else if (e.key === "ArrowDown" && children.length) showElement(children.pop()!);
      },
      { capture: true, signal: listeners.signal },
    );
  });
}
