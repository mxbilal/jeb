import { type ElementInfo, toHex } from "./describe.ts";

/** Runs inside the web page. Reads one element's look. */

const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!;

/** Pages write colours in many ways (rgb, oklch, lab). Painting one pixel turns them all into hex. */
function hex(css: string): string {
  canvas.clearRect(0, 0, 1, 1);
  canvas.fillStyle = "#000";
  canvas.fillStyle = css;
  canvas.fillRect(0, 0, 1, 1);
  return toHex(canvas.getImageData(0, 0, 1, 1).data);
}

function backgroundBehind(el: Element): string | null {
  for (let at: Element | null = el; at; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.backgroundImage !== "none") return null;
    const colour = hex(style.backgroundColor);
    if (!colour.endsWith("00") || colour.length === 7) return colour;
  }
  return "#FFFFFF";
}

const isUnique = (selector: string, root: Document | ShadowRoot) => root.querySelectorAll(selector).length === 1;
// Names made by build tools (css-1x2y3z, sc-abc) change on every build, so they make poor addresses.
const isStable = (name: string) => !/\d{3,}|^(css|sc|jsx|emotion)-|__[\w-]{5,}$|[:/[\]]/.test(name);

export function selectorFor(el: Element): string {
  const root = el.getRootNode() as Document | ShadowRoot;
  const parts: string[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) {
    const tag = at.localName;
    const testId = at.getAttribute("data-testid");
    let part = tag;
    if (at.id && isStable(at.id)) part = `#${CSS.escape(at.id)}`;
    else if (testId) part = `[data-testid="${CSS.escape(testId)}"]`;
    else {
      const names = [...at.classList].filter(isStable).slice(0, 2);
      part += names.map((n) => `.${CSS.escape(n)}`).join("");
      const twins = at.parentElement ? [...at.parentElement.children].filter((c) => c.matches(part)) : [];
      if (twins.length > 1) part = `${tag}:nth-child(${[...at.parentElement!.children].indexOf(at) + 1})`;
    }
    parts.unshift(part);
    if (isUnique(parts.join(" > "), root)) break;
  }
  return parts.join(" > ");
}

export function measure(el: Element): ElementInfo {
  const s = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const text = ((el as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim();
  return {
    selector: selectorFor(el),
    width: r.width,
    height: r.height,
    text: text.length > 80 ? `${text.slice(0, 79)}…` : text,
    color: hex(s.color),
    background: backgroundBehind(el),
    font: s.fontFamily.split(",")[0].replace(/["']/g, "").trim(),
    fontSize: s.fontSize,
    fontWeight: s.fontWeight,
    lineHeight: s.lineHeight,
    padding: s.padding,
    margin: s.margin,
    radius: s.borderRadius,
    gap: s.gap,
  };
}
