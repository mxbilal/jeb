import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright";
import { serve, startJeb, until } from "./jeb.ts";

const PAGE = `<!doctype html><title>Ruler</title><style>body{margin:0;font:16px/24px Georgia}
  #a{box-sizing:border-box;width:200px;height:100px;margin:30px;padding:10px 20px;background:#fff3d6;border-radius:8px}
  #b{position:absolute;left:400px;top:60px;width:100px;height:100px;background:#246}</style>
  <div id="wrap"><div id="a"><a href="/gone" id="link">Hello pocket</a></div></div><div id="b"></div>
  <div style="height:2000px"></div>`;

/** The ruler's shadow root is open, so a test can read what it drew. */
const drawn = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector("jeb-ruler")?.shadowRoot;
    const all = (selector: string) => [...(root?.querySelectorAll<HTMLElement>(selector) ?? [])];
    return {
      on: Boolean(root),
      pills: all(".pill:not(.gap)").map((p) => p.textContent).sort(),
      gaps: all(".pill.gap").map((p) => p.textContent).sort(),
      tag: all(".tag").map((t) => t.textContent).join(),
      selected: all(".selected").map((s) => [s.style.left, s.style.top, s.style.width, s.style.height].join()),
      name: root?.querySelector(".name")?.textContent ?? "",
      buttons: all("button").map((b) => b.textContent),
      hint: root?.querySelector(".hint")?.textContent ?? "",
    };
  });

test("ruler: padding and margin on hover, distances from a selected element, CSS to paste", async () => {
  const site = await serve({ "/": PAGE });
  const jeb = await startJeb();
  try {
    const page = await jeb.context.newPage();
    await page.goto(site.url("/"));
    await (await jeb.clickJeb(page)).click("[data-tool=measure]");
    await page.locator("jeb-ruler").waitFor({ state: "attached" });

    // Hover: the box model of what is under the mouse. The corner of #a, away from its link.
    await page.mouse.move(35, 35);
    const hover = await until(async () => {
      const d = await drawn(page);
      return d.tag.includes("div#a") && d;
    }, "the hovered element");
    assert.match(hover.tag, /div#a200 × 100/);
    assert.deepEqual(hover.pills, ["10", "10", "20", "20", "30", "30", "30", "30"]);

    // Click selects, and does not follow the link under the mouse.
    await page.mouse.click(60, 50);
    const link = await until(async () => {
      const d = await drawn(page);
      return d.selected.length === 1 && d;
    }, "a selection");
    assert.equal(link.name, "#link");
    assert.equal(page.url(), site.url("/"));
    // Arrow up moves to the parent, arrow down comes back.
    await page.keyboard.press("ArrowUp");
    await until(async () => (await drawn(page)).name === "#a", "the parent");
    assert.deepEqual((await drawn(page)).selected, ["30px,30px,200px,100px"]);
    assert.deepEqual((await drawn(page)).buttons, ["Move", "Copy CSS", "Copy details", "Picture"]);
    await page.keyboard.press("ArrowDown");
    await until(async () => (await drawn(page)).name === "#link", "the child again");
    await page.keyboard.press("ArrowUp");

    // Hover something else: the space between the two.
    await page.mouse.move(450, 110);
    const far = await until(async () => {
      const d = await drawn(page);
      return d.gaps.length > 0 && d;
    }, "distances");
    assert.deepEqual(far.gaps, ["170", "30", "30"]);
    assert.match(far.tag, /div#b100 × 100/);

    // The lines follow the page when it scrolls.
    await page.mouse.wheel(0, 20);
    await until(async () => (await drawn(page)).selected[0] === "30px,10px,200px,100px", "the selection to follow the scroll");
    await page.mouse.wheel(0, -20);
    await until(async () => (await drawn(page)).selected[0] === "30px,30px,200px,100px", "the scroll back");

    await jeb.context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const press = async (label: string) => {
      const box = await page.evaluate((text) => {
        const button = [...document.querySelector("jeb-ruler")!.shadowRoot!.querySelectorAll("button")].find((b) => b.textContent === text)!;
        const r = button.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }, label);
      await page.mouse.click(box.x, box.y);
    };
    await press("Copy CSS");
    await until(async () => (await drawn(page)).buttons.includes("Copied"), "the copy");
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      [
        "#a {", "  display: block;", "  width: 200px;", "  height: 100px;", "  margin: 30px;", "  padding: 10px 20px;",
        "  border-radius: 8px;", "  background-color: rgb(255, 243, 214);", "  color: rgb(0, 0, 0);", "  font-family: Georgia;",
        "  font-size: 16px;", "  line-height: 24px;", "}",
      ].join("\n"),
    );
    await page.waitForTimeout(1300);
    await press("Copy details");
    await until(async () => (await drawn(page)).buttons.includes("Copied"), "the second copy");
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^\*\*Element:\*\* `#a`\n[^]*- Padding: 10px 20px\n- Margin: 30px\n/);

    // Drag measures any area.
    await page.mouse.move(600, 300);
    await page.mouse.down();
    await page.mouse.move(720, 350, { steps: 4 });
    await page.mouse.up();
    await until(async () => (await drawn(page)).pills.includes("120 × 50"), "the dragged size");

    // Esc: first the dragged box, then the selection, then the ruler itself.
    await page.keyboard.press("Escape");
    await until(async () => !(await drawn(page)).pills.includes("120 × 50"), "the dragged box to go");
    assert.equal((await drawn(page)).selected.length, 1);
    await page.keyboard.press("Escape");
    await until(async () => (await drawn(page)).selected.length === 0, "the selection to go");
    await page.keyboard.press("Escape");
    await until(async () => !(await drawn(page)).on, "the ruler to close");

    // The page works again, and the picture button hands the element to the screenshot tool.
    await (await jeb.clickJeb(page)).click("[data-tool=measure]");
    await page.locator("jeb-ruler").waitFor({ state: "attached" });
    await page.mouse.move(35, 35);
    await page.mouse.click(35, 35);
    await until(async () => (await drawn(page)).buttons.includes("Picture"), "the selection");
    const shot = await jeb.shotFrom(() => press("Picture"));
    assert.equal(await shot.locator("#meta").innerText(), "200 × 100 px");
    assert.equal(await page.locator("jeb-ruler").count(), 0);

    // The same button switches it off.
    await (await jeb.clickJeb(page)).click("[data-tool=measure]");
    await page.locator("jeb-ruler").waitFor({ state: "attached" });
    await (await jeb.clickJeb(page)).click("[data-tool=measure]");
    await page.locator("jeb-ruler").waitFor({ state: "detached" });
    assert.deepEqual(jeb.problems, []);
  } finally {
    await jeb.close();
    site.close();
  }
});
