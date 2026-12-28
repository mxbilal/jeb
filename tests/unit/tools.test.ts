import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fileName } from "../../src/shot/files.ts";
import { addColour } from "../../src/tools/colour/history.ts";
import { contrast, type ElementInfo, toHex, toMarkdown } from "../../src/tools/inspect/describe.ts";
import { readingScale, toInk } from "../../src/tools/ocr/prepare.ts";
import { timeText } from "../../src/tools/record/format.ts";
import { fitScale, placeTile, planTiles } from "../../src/tools/screenshot/plan.ts";

describe("joining long pictures", () => {
  const view = { x: 0, y: 0, w: 1000, h: 700 };
  test("tiles cover the page and never overlap, at any screen scale", () => {
    for (const ratio of [1, 1.1, 1.25, 1.5, 2, 3])
      for (const height of [100, 700, 701, 2345.5]) {
        const clip = { x: 0, y: 0, w: 1000, h: height };
        const last = Math.max(0, height - view.h);
        let bottom = 0;
        for (const tile of planTiles(clip, view)) {
          const d = placeTile(clip, view, tile, { x: 0, y: Math.min(tile.y, last) }, ratio)!;
          assert.equal(d.to.y, bottom);
          bottom += d.h;
        }
        assert.equal(bottom, Math.round(height * ratio));
      }
  });
  test("wide pages get columns too", () => {
    assert.deepEqual(planTiles({ x: 0, y: 0, w: 1500, h: 700 }, view), [{ x: 0, y: 0 }, { x: 1000, y: 0 }]);
  });
  test("a tile the page never reached draws nothing", () => {
    assert.equal(placeTile({ x: 0, y: 0, w: 1000, h: 2100 }, view, { x: 0, y: 1400 }, { x: 0, y: 0 }, 1), null);
  });
  test("huge pictures are made smaller, normal ones are not", () => {
    assert.equal(fitScale(2880, 20_000), 1);
    const s = fitScale(2880, 80_000);
    assert.ok(s < 1 && 80_000 * s <= 65_535 && 2880 * 80_000 * s * s <= 180_000_001);
  });
});

test("colour history: newest first, no doubles, eight at most", () => {
  assert.deepEqual(addColour(["#AAAAAA", "#BBBBBB"], "#bbbbbb"), ["#BBBBBB", "#AAAAAA"]);
  assert.equal(addColour(Array.from({ length: 8 }, (_, i) => `#${i}`), "#new").length, 8);
});

describe("element details", () => {
  const info: ElementInfo = {
    selector: "a.btn", width: 120.456, height: 40, text: "Buy", color: "#FFFFFF", background: "#767676", font: "Inter",
    fontSize: "14px", fontWeight: "500", lineHeight: "20px", padding: "0px 16px", margin: "0px", radius: "8px", gap: "normal",
  };
  test("only useful lines are written", () => {
    const text = toMarkdown(info, { title: "Shop [new]", url: "https://x.com/" });
    assert.match(text, /- Size: 120.46 × 40 px/);
    assert.match(text, /- Contrast: 4.54:1/);
    assert.match(text, /\[Shop new\]\(https:\/\/x\.com\/\)/);
    assert.doesNotMatch(text, /Margin|Gap/);
  });
  test("colours", () => {
    assert.equal(toHex([255, 0, 10]), "#FF000A");
    assert.equal(toHex([0, 0, 0, 128]), "#00000080");
    assert.equal(contrast("#000000", "#FFFFFF"), 21);
  });
});

test("file names are safe", () => {
  const when = new Date(2026, 11, 28, 9, 5);
  assert.equal(fileName('A/B: "x"?', when, "png"), "A B x 2026-12-28 09.05.png");
  assert.equal(fileName("../..", when, "png"), "Picture 2026-12-28 09.05.png");
  assert.equal(fileName("اردو خبر", when, "png"), "اردو خبر 2026-12-28 09.05.png");
});

describe("reading pictures", () => {
  test("light text on dark is turned around, dark on light is not", () => {
    const dark = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255]);
    toInk(dark);
    assert.deepEqual([dark[0], dark[8]], [255, 0]);
    const light = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255]);
    toInk(light);
    assert.deepEqual([light[0], light[8]], [255, 0]);
  });
  test("small pictures are enlarged, huge ones are not", () => {
    assert.equal(readingScale(400, 100), 3);
    assert.ok(readingScale(3000, 12_000) < 1);
  });
});

test("recording clock", () => {
  assert.equal(timeText(65_000), "1:05");
  assert.equal(timeText(3_725_000), "1:02:05");
});
