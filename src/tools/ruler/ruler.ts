import { rowsFor, toMarkdown } from "../inspect/describe.ts";
import { measure } from "../inspect/measure.ts";
import { elementAt } from "../screenshot/picker.ts";
import { CSS_PROPERTIES, cssBlock } from "./css.ts";
import { distances, inset, px, type Rect, type Sides, strips } from "./geometry.ts";

/**
 * Runs inside the web page. Hover shows an element's size, padding and margin. Click selects it,
 * then hovering another element shows the distances between the two. Drag measures any area.
 */

const STYLE = `
  :host { all: initial; position: fixed; inset: 0; width: 100vw; height: 100vh; margin: 0; padding: 0; border: 0;
    max-width: none; max-height: none; overflow: hidden; background: transparent; z-index: 2147483647; cursor: crosshair; }
  * { box-sizing: border-box; }
  .layer, .layer * { position: fixed; pointer-events: none; }
  .margin { background: rgb(233 162 59 / .38); }
  .padding { background: rgb(82 168 110 / .38); }
  .hover { outline: 1.5px dashed #E9A23B; }
  .selected { outline: 2px solid #E9A23B; }
  .free { outline: 1.5px dashed #E9A23B; background: rgb(233 162 59 / .12); }
  .line { background: #D4321F; }
  .pill, .tag { padding: 0 4px; border-radius: 4px; font: 500 11px/16px ui-monospace, Menlo, monospace; white-space: nowrap;
    font-variant-numeric: tabular-nums; }
  .pill { transform: translate(-50%, -50%); background: #14181B; color: #F4F1EA; }
  .pill.gap { background: #D4321F; color: #fff; }
  .tag { padding: 2px 6px; background: #14181B; color: #F4F1EA; font-size: 12px; }
  .tag b { position: static; margin-left: 8px; font-weight: 500; color: #E9A23B; }

  .panel { position: fixed; right: 16px; bottom: 16px; width: 288px; padding: 12px; border-radius: 12px; cursor: default;
    background: #1F2122; color: #F0EEE8; font: 400 12px/18px system-ui, sans-serif; box-shadow: 0 0 0 1px rgb(240 238 232 / .1), 0 8px 24px rgb(0 0 0 / .3); }
  .panel.left { right: auto; left: 16px; }
  .top { display: flex; gap: 8px; align-items: flex-start; }
  .name { flex: 1; font: 400 12px/18px ui-monospace, Menlo, monospace; color: #E9A23B; overflow-wrap: anywhere; }
  .move { flex: none; height: 20px; margin: -1px 0; padding: 0 6px; color: #AEABA3; }
  dl { display: grid; grid-template-columns: 84px 1fr; gap: 2px 8px; margin: 8px 0 0; }
  dt { color: #AEABA3; } dd { margin: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  .dot { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 3px; vertical-align: -1px; box-shadow: 0 0 0 1px rgb(240 238 232 / .2); }
  .buttons { display: flex; gap: 8px; margin-top: 12px; }
  button { flex: 1; height: 28px; padding: 0 8px; border: 1px solid rgb(240 238 232 / .1); border-radius: 8px; background: #2A2C2E;
    color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }
  button:hover { background: #36393B; }
  button:focus-visible { outline: 2px solid #E9A23B; outline-offset: 2px; }
  .hint { margin-top: 8px; color: #AEABA3; }
`;

let close: (() => void) | null = null;

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
};

function sidesOf(el: Element) {
  const s = getComputedStyle(el);
  const read = (before: string, after = ""): Sides => ({
    top: parseFloat(s.getPropertyValue(`${before}-top${after}`)) || 0,
    right: parseFloat(s.getPropertyValue(`${before}-right${after}`)) || 0,
    bottom: parseFloat(s.getPropertyValue(`${before}-bottom${after}`)) || 0,
    left: parseFloat(s.getPropertyValue(`${before}-left${after}`)) || 0,
  });
  return { margin: read("margin"), padding: read("padding"), border: read("border", "-width") };
}

function nameOf(el: Element) {
  const classes = [...el.classList].slice(0, 2).map((c) => `.${c}`).join("");
  return el.localName + (el.id ? `#${el.id}` : "") + classes;
}

/** Pages without https have no clipboard API, so fall back to the old way. */
async function copy(text: string, root: ShadowRoot) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const box = document.createElement("textarea");
    box.value = text;
    root.append(box);
    box.select();
    document.execCommand("copy");
    box.remove();
  }
}

/** Switches the ruler on, or off when it is already on. */
export function toggleRuler(takePicture: (el: Element) => void) {
  if (close) return close();

  const host = document.createElement("jeb-ruler");
  const root = host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(STYLE);
  root.adoptedStyleSheets = [sheet];
  const layer = document.createElement("div");
  layer.className = "layer";
  const panel = document.createElement("div");
  panel.className = "panel";
  root.append(layer, panel);
  document.documentElement.append(host);
  host.popover = "manual"; // The top layer is the only place above an open <dialog>.
  host.showPopover();

  let hovered: Element | null = null;
  let selected: Element | null = null;
  const children: Element[] = [];
  let free: Rect | null = null;
  let press: { x: number; y: number; dragging: boolean } | null = null;
  let pointer = { x: 0, y: 0 };
  let drawn = "";
  let shown = "";

  const add = (name: string, r: Rect, text = "") => {
    const el = document.createElement("div");
    el.className = name;
    Object.assign(el.style, {
      left: `${r.left}px`,
      top: `${r.top}px`,
      width: `${r.right - r.left}px`,
      height: `${r.bottom - r.top}px`,
    });
    el.textContent = text;
    layer.append(el);
    return el;
  };
  const pill = (name: string, x: number, y: number, text: string) => {
    const el = document.createElement("div");
    el.className = `pill ${name}`;
    Object.assign(el.style, { left: `${x}px`, top: `${y}px` });
    el.textContent = text;
    layer.append(el);
  };
  const tag = (el: Element, r: Rect) => {
    const label = document.createElement("div");
    label.className = "tag";
    const size = document.createElement("b");
    size.textContent = `${px(r.right - r.left)} × ${px(r.bottom - r.top)}`;
    label.append(nameOf(el), size);
    layer.append(label);
    const above = r.top - 26;
    const top = above > 4 ? above : r.bottom + 6 < innerHeight - 24 ? r.bottom + 6 : r.top + 4;
    Object.assign(label.style, {
      top: `${top}px`,
      left: `${Math.max(4, Math.min(r.left, innerWidth - label.offsetWidth - 4))}px`,
    });
  };
  /** Padding in green and margin in amber, each side with its number. */
  const boxModel = (el: Element, r: Rect) => {
    const { margin, padding, border } = sidesOf(el);
    const content = inset(inset(r, border), padding);
    for (const [name, around, sides] of [["margin", r, margin], ["padding", content, padding]] as const)
      for (const [i, strip] of strips(around, sides).entries()) {
        const value = [sides.top, sides.right, sides.bottom, sides.left][i];
        if (value < 0.5) continue;
        add(name, strip);
        if (value >= 2) pill("", (strip.left + strip.right) / 2, (strip.top + strip.bottom) / 2, px(value));
      }
  };

  function draw() {
    if (hovered && !hovered.isConnected) hovered = null;
    if (selected && !selected.isConnected) selected = null;
    const other = hovered && hovered !== selected ? hovered : null;
    const [h, s] = [other && rectOf(other), selected && rectOf(selected)];
    const now = JSON.stringify([h, s, free, innerWidth, innerHeight]);
    if (now !== drawn) {
      drawn = now;
      layer.replaceChildren();
      if (s) add("selected", s);
      if (h) add("hover", h);
      if (s && h) {
        for (const d of distances(s, h)) {
          const flat = d.y1 === d.y2;
          add("line", flat
            ? { left: d.x1, right: d.x2, top: d.y1 - 0.5, bottom: d.y1 + 0.5 }
            : { left: d.x1 - 0.5, right: d.x1 + 0.5, top: d.y1, bottom: d.y2 });
          pill("gap", (d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2, px(d.value));
        }
        tag(other!, h);
      } else if (h) {
        boxModel(other!, h);
        tag(other!, h);
      } else if (s) {
        boxModel(selected!, s);
        tag(selected!, s);
      }
      if (free) {
        add("free", free);
        pill("", (free.left + free.right) / 2, free.bottom + 14, `${px(free.right - free.left)} × ${px(free.bottom - free.top)}`);
      }
    }
    showInfo(selected ?? hovered);
  }

  function showInfo(el: Element | null) {
    const r = el?.getBoundingClientRect();
    const key = el ? `${nameOf(el)} ${r!.width} ${r!.height} ${el === selected}` : "";
    // Rebuilding on every frame would be slow, and would lose a "Copied" label.
    if (key === shown && (el !== null || panel.childElementCount)) return;
    shown = key;
    const hint = document.createElement("div");
    hint.className = "hint";
    if (!el) {
      hint.textContent = "Hover to see size, padding and margin. Click to select. Drag to measure. Esc closes";
      return panel.replaceChildren(hint);
    }
    const info = measure(el);
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = info.selector;
    const top = document.createElement("div");
    top.className = "top";
    const move = document.createElement("button");
    move.className = "move";
    move.textContent = "Move";
    move.title = "Move this panel to the other side";
    move.onclick = () => panel.classList.toggle("left");
    top.append(name, move);
    const list = document.createElement("dl");
    for (const [label, value] of rowsFor(info)) {
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = label;
      if (/^#[0-9A-F]{6,8}$/.test(value)) {
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.style.background = value;
        dd.append(dot);
      }
      dd.append(value);
      list.append(dt, dd);
    }
    if (el !== selected) {
      hint.textContent = "Click to select it";
      return panel.replaceChildren(top, list, hint);
    }
    const buttons = document.createElement("div");
    buttons.className = "buttons";
    const button = (label: string, run: () => unknown) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.onclick = async () => {
        await run();
        if (!b.isConnected) return;
        b.textContent = "Copied";
        setTimeout(() => (b.textContent = label), 1200);
      };
      buttons.append(b);
    };
    button("Copy CSS", () => {
      const style = getComputedStyle(el);
      const values = Object.fromEntries(CSS_PROPERTIES.map((p) => [p, style.getPropertyValue(p)]));
      return copy(cssBlock(info.selector, values, Boolean(info.text)), root);
    });
    button("Copy details", () => copy(toMarkdown(info, { title: document.title, url: location.href }), root));
    button("Picture", () => {
      stop();
      // Two frames, so the page is painted without the ruler before the picture is taken.
      requestAnimationFrame(() => requestAnimationFrame(() => takePicture(el)));
    });
    hint.textContent = "Hover another element for distances. ↑ parent, ↓ back, Esc lets go";
    panel.replaceChildren(top, list, buttons, hint);
  }

  const overPanel = (e: MouseEvent) => {
    const r = panel.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  };
  const select = (el: Element | null) => {
    selected = el;
    children.length = 0;
    if (!el) return;
    // The panel now stays where it is so its buttons can be reached, so start it on the side away from the element.
    const r = el.getBoundingClientRect();
    panel.classList.toggle("left", (r.left + r.right) / 2 > innerWidth / 2);
  };

  const listeners = new AbortController();
  let alive = true;
  const stop = () => {
    alive = false;
    listeners.abort();
    host.remove();
    close = null;
  };
  close = stop;

  /** Keeps the page from reacting (links, buttons), except inside our own panel. */
  const on = <K extends keyof WindowEventMap>(type: K, run: (e: WindowEventMap[K]) => void) =>
    window.addEventListener(
      type,
      (e) => {
        if (e instanceof MouseEvent && overPanel(e) && !press) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        run(e);
      },
      { capture: true, signal: listeners.signal, passive: false },
    );

  on("pointerdown", (e) => {
    if (e.button !== 0) return;
    press = { x: e.clientX, y: e.clientY, dragging: false };
    free = null;
  });
  window.addEventListener(
    "pointermove",
    (e) => {
      pointer = { x: e.clientX, y: e.clientY };
      if (press) {
        if (Math.abs(e.clientX - press.x) + Math.abs(e.clientY - press.y) > 4) press.dragging = true;
        if (press.dragging)
          free = {
            left: Math.min(press.x, e.clientX),
            top: Math.min(press.y, e.clientY),
            right: Math.max(press.x, e.clientX),
            bottom: Math.max(press.y, e.clientY),
          };
        hovered = null;
      } else hovered = overPanel(e) ? null : elementAt(e.clientX, e.clientY, host);
      // Out of the way while you are still looking around. Once something is selected it stays, so its buttons can be reached.
      if (!selected) panel.classList.toggle("left", pointer.x > innerWidth - 340 && pointer.y > innerHeight - 320);
    },
    { capture: true, signal: listeners.signal },
  );
  on("pointerup", (e) => {
    if (!press) return;
    const wasDrag = press.dragging;
    press = null;
    if (wasDrag) return;
    const el = elementAt(e.clientX, e.clientY, host);
    select(el === selected ? null : el);
  });
  for (const type of ["mousedown", "mouseup", "click", "dblclick", "contextmenu"] as const) on(type, () => {});
  window.addEventListener(
    "keydown",
    (e) => {
      if (!["Escape", "ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        if (free) free = null;
        else if (selected) select(null);
        else stop();
      } else if (e.key === "ArrowUp" && selected?.parentElement) {
        children.push(selected);
        selected = selected.parentElement;
      } else if (e.key === "ArrowDown" && children.length) selected = children.pop()!;
    },
    { capture: true, signal: listeners.signal },
  );

  // Redrawn every frame, so the lines follow when the page scrolls, resizes or moves.
  const frame = () => {
    if (!alive) return;
    draw();
    requestAnimationFrame(frame);
  };
  frame();
}
