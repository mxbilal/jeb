/** Turns an element's computed style into a short CSS block worth pasting. */

const ALWAYS = ["display", "width", "height"];
const BOX = ["margin", "padding", "border", "border-radius", "box-shadow", "opacity", "overflow", "z-index"];
const PAINT = ["background-color", "background-image", "color"];
const TEXT = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-align", "text-transform"];
const PLACED = ["top", "right", "bottom", "left"];
const FLEX = ["flex-direction", "flex-wrap", "justify-content", "align-items", "gap"];
const GRID = ["grid-template-columns", "grid-template-rows", "justify-items", "align-items", "gap"];

export const CSS_PROPERTIES = [...new Set([...ALWAYS, "position", ...PLACED, ...BOX, ...PAINT, ...TEXT, ...FLEX, ...GRID])];

// What a plain element has anyway. Writing these out would only be noise.
const PLAIN = /^(none|normal|auto|0px|static|visible|start|stretch|row|nowrap|1|400|rgba\(0, 0, 0, 0\)|0px none .*)$/;

export function cssBlock(selector: string, style: Record<string, string>, hasText: boolean): string {
  const display = style.display ?? "";
  const wanted = [
    ...ALWAYS,
    ...(style.position && style.position !== "static" ? ["position", ...PLACED] : []),
    ...BOX,
    ...PAINT.filter((p) => hasText || p !== "color"),
    ...(hasText ? TEXT : []),
    ...(display.includes("flex") ? FLEX : []),
    ...(display.includes("grid") ? GRID : []),
  ];
  const lines = [...new Set(wanted)]
    // "top: 0px" on a sticky header matters, so offsets only lose "auto".
    .filter((name) => style[name] && (ALWAYS.includes(name) || (PLACED.includes(name) ? style[name] !== "auto" : !PLAIN.test(style[name]))))
    .map((name) => `  ${name}: ${style[name]};`);
  return `${selector} {\n${lines.join("\n")}\n}`;
}
