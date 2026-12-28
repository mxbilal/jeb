import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cssBlock } from "../../src/tools/ruler/css.ts";
import { distances, inset, px, strips } from "../../src/tools/ruler/geometry.ts";

const box = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h });
const lengths = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => distances(a, b).map((d) => d.value);

describe("ruler distances", () => {
  const a = box(100, 100, 200, 100);
  test("side by side: one gap across, and how far top and bottom edges differ", () => {
    assert.deepEqual(lengths(a, box(340, 120, 50, 50)), [40, 20, 30]);
  });
  test("apart on both axes: one gap each way", () => {
    assert.deepEqual(lengths(a, box(400, 300, 50, 50)), [100, 100]);
    assert.deepEqual(lengths(a, box(0, 0, 50, 50)), [50, 50]);
  });
  test("a child inside its parent: the four insets, like padding", () => {
    assert.deepEqual(lengths(box(110, 120, 150, 50), a), [10, 40, 20, 30]);
  });
  test("lines are drawn through the part both boxes share", () => {
    const [gap] = distances(a, box(340, 120, 50, 50));
    assert.deepEqual([gap.x1, gap.x2, gap.y1, gap.y2], [300, 340, 145, 145]);
  });
  test("edges that line up give no line", () => {
    assert.deepEqual(lengths(a, box(300, 100, 50, 100)), []);
  });
});

test("ruler bands: padding goes inside, margin goes around", () => {
  const sides = { top: 10, right: 20, bottom: 30, left: 40 };
  const outer = box(0, 0, 200, 100);
  assert.deepEqual(inset(outer, sides), { left: 40, top: 10, right: 180, bottom: 70 });
  const [top, right, bottom, left] = strips(inset(outer, sides), sides);
  assert.deepEqual(top, { left: 0, right: 200, top: 0, bottom: 10 });
  assert.deepEqual(right, { left: 180, right: 200, top: 10, bottom: 70 });
  assert.deepEqual(bottom, { left: 0, right: 200, top: 70, bottom: 100 });
  assert.deepEqual(left, { left: 0, right: 40, top: 10, bottom: 70 });
  // A negative margin has no band to paint.
  assert.equal(strips(outer, { ...sides, top: -8 })[0].bottom - strips(outer, { ...sides, top: -8 })[0].top, 0);
  assert.equal(px(12), "12");
  assert.equal(px(12.46), "12.5");
});

describe("copied CSS", () => {
  const style = {
    display: "flex", width: "320px", height: "48px", position: "static", top: "auto",
    margin: "0px", padding: "12px 16px", border: "0px none rgb(0, 0, 0)", "border-radius": "8px", "box-shadow": "none",
    opacity: "1", overflow: "visible", "z-index": "auto", "background-color": "rgb(255, 243, 214)", "background-image": "none",
    color: "rgb(22, 22, 22)", "font-family": "Georgia", "font-size": "16px", "font-weight": "400", "line-height": "24px",
    "letter-spacing": "normal", "text-align": "start", "text-transform": "none",
    "flex-direction": "row", "flex-wrap": "nowrap", "justify-content": "space-between", "align-items": "center", gap: "8px",
    "grid-template-columns": "none",
  };
  test("keeps what you would write by hand and drops browser defaults", () => {
    assert.equal(
      cssBlock("#card", style, true),
      [
        "#card {", "  display: flex;", "  width: 320px;", "  height: 48px;", "  padding: 12px 16px;", "  border-radius: 8px;",
        "  background-color: rgb(255, 243, 214);", "  color: rgb(22, 22, 22);", "  font-family: Georgia;", "  font-size: 16px;",
        "  line-height: 24px;", "  justify-content: space-between;", "  align-items: center;", "  gap: 8px;", "}",
      ].join("\n"),
    );
  });
  test("no font lines for a box without text, no flex lines for a plain block", () => {
    const css = cssBlock("div.box", { ...style, display: "block" }, false);
    assert.ok(!/font|color: rgb\(22|justify|gap/.test(css), css);
    assert.match(css, /background-color/);
  });
  test("placed elements keep their offsets", () => {
    assert.match(cssBlock("nav", { ...style, position: "sticky", top: "0px" }, true), /position: sticky;\n {2}top: 0px;/);
  });
});
