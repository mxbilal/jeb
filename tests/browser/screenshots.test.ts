import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { type Jeb, pause, pixels, serve, startJeb } from "./jeb.ts";

/** Every 50 px of page has its own colour, so a missing, repeated or shifted strip shows up. */
const bandColour = (i: number) => [40 + ((i * 7) % 200), 40 + ((i * 53) % 200), 40 + ((i * 101) % 200)];
const bands = (count: number) =>
  Array.from({ length: count }, (_, i) => `<div style="height:50px;background:rgb(${bandColour(i)})"></div>`).join("");
const HEADER = "255,0,0";
const FOOTER = "0,0,255";
const PICTURE = "0,255,0";

const longPage = `<!doctype html><title>Long page</title><style>body{margin:0}html{scroll-behavior:smooth}
  header{position:sticky;top:0;height:50px;background:rgb(${HEADER});z-index:2}
  footer{position:fixed;bottom:0;left:0;right:0;height:50px;background:rgb(${FOOTER});z-index:2}</style>
  <header></header>${bands(70)}<div id="lazy" style="height:100px"></div>
  <img loading="lazy" src="/slow.svg" style="display:block;width:100%;height:100px">${bands(20)}<div style="height:50px"></div><footer></footer>
  <script>new IntersectionObserver((e,o)=>{if(e[0].isIntersecting){o.disconnect();setTimeout(()=>lazy.style.background='rgb(${PICTURE})',60)}}).observe(lazy)</script>`;
const appPage = `<!doctype html><title>App</title><style>body{margin:0;height:100vh;display:flex;overflow:hidden}
  nav{width:200px;background:#222}main{flex:1;overflow:auto}</style><nav></nav><main>${bands(60)}</main>`;
const elementPage = `<!doctype html><title>Elements</title><style>body{margin:0;font:16px/24px Georgia}
  header{position:fixed;top:0;left:0;right:0;height:80px;background:rgb(${HEADER})}</style><header></header>
  <div style="height:1200px"></div><div id="tall" style="width:400px;margin-left:100px">${bands(40)}</div>
  <p id="card" class="card" style="width:300px;margin:40px;padding:12px 16px;border-radius:8px;color:oklch(0.2 0 0);background:#fff3d6">Hello pocket</p>
  <div style="height:1200px"></div>`;

let site: Awaited<ReturnType<typeof serve>>;
before(async () => {
  site = await serve({
    "/long": longPage,
    "/app": appPage,
    "/elements": elementPage,
    "/strict": (res) => {
      res.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'");
      res.setHeader("content-type", "text/html");
      res.end(`<!doctype html><title>Strict</title><style>body{margin:0}</style>${bands(40)}`);
    },
    "/slow.svg": (res) => {
      setTimeout(() => {
        res.setHeader("content-type", "image/svg+xml");
        res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 1" preserveAspectRatio="none"><rect width="10" height="1" fill="rgb(${PICTURE})"/></svg>`);
      }, 400);
    },
  });
});
after(() => site.close());

describe("pictures", { concurrency: 4 }, () => {
for (const scale of [1, 2, 1.25])
  describe(`screen scale ${scale}`, { concurrency: 1 }, () => {
    let jeb: Jeb;
    before(async () => void (jeb = await startJeb({ scale })));
    after(() => jeb.close());

    const open = async (path: string) => {
      const page = await jeb.context.newPage();
      await page.goto(site.url(path));
      return page;
    };

    test("full page: every strip once, bars once, lazy pictures there, page put back", async () => {
      const page = await open("/long");
      await page.evaluate(() => scrollTo({ top: 300, behavior: "instant" }));
      const popup = await jeb.clickJeb(page);
      const shot = await jeb.shotFrom(() => popup.click("[data-tool=full]"));
      const p = await pixels(shot);
      const total = 50 + 70 * 50 + 200 + 20 * 50 + 50;
      assert.equal(p.height, Math.round(total * scale));
      assert.equal(p.at(25 * scale), HEADER);
      for (let i = 0; i < 70; i++) assert.equal(p.at((50 + i * 50 + 25) * scale), bandColour(i).join(), `strip ${i}`);
      assert.equal(p.at((3550 + 50) * scale), PICTURE, "script-loaded box");
      assert.equal(p.at((3650 + 50) * scale), PICTURE, "loading=lazy picture");
      for (let i = 0; i < 20; i++) assert.equal(p.at((3750 + i * 50 + 25) * scale), bandColour(i).join(), `last strip ${i}`);
      assert.equal(p.at((total - 25) * scale), FOOTER);
      const left = await page.evaluate(() => ({
        y: scrollY,
        header: getComputedStyle(document.querySelector("header")!).position,
        styles: document.adoptedStyleSheets.length,
        footer: document.querySelector("footer")!.getAttribute("style") || null,
      }));
      assert.deepEqual(left, { y: 300, header: "sticky", styles: 0, footer: null });
    });

    test("visible part has the size of the window", async () => {
      const page = await open("/strict");
      const popup = await jeb.clickJeb(page);
      const p = await pixels(await jeb.shotFrom(() => popup.click("[data-tool=visible]")));
      const inner = await page.evaluate(() => [innerWidth, innerHeight]);
      // Chrome rounds half a pixel down, so allow one.
      assert.ok(Math.abs(p.width - inner[0] * scale) < 1 && Math.abs(p.height - inner[1] * scale) < 1);
    });

    test("selected area on a page with a strict security policy", async () => {
      const page = await open("/strict");
      const popup = await jeb.clickJeb(page);
      await popup.click("[data-tool=area]");
      await page.locator("jeb-picker").waitFor({ state: "attached" });
      const shot = await jeb.shotFrom(async () => {
        await page.mouse.move(100, 100);
        await page.mouse.down();
        await page.mouse.move(400, 300, { steps: 4 });
        await page.mouse.up();
      });
      const p = await pixels(shot);
      assert.deepEqual([p.width, p.height], [300 * scale, 200 * scale]);
      for (let i = 0; i < 4; i++) assert.equal(p.at((i * 50 + 25) * scale), bandColour(i + 2).join());
      assert.equal(await page.locator("jeb-picker").count(), 0);
    });

    test("an app that scrolls inside a box", async () => {
      const page = await open("/app");
      const popup = await jeb.clickJeb(page);
      const p = await pixels(await jeb.shotFrom(() => popup.click("[data-tool=full]")));
      assert.equal(p.height, Math.round(3000 * scale));
      for (let i = 0; i < 60; i++) assert.equal(p.at((i * 50 + 25) * scale), bandColour(i).join(), `strip ${i}`);
    });

    test("an element taller than the window, without the bar that covers it", async () => {
      const page = await open("/elements");
      await page.evaluate(() => scrollTo(0, 1100));
      const popup = await jeb.clickJeb(page);
      await popup.click("[data-tool=element]");
      await page.locator("jeb-picker").waitFor({ state: "attached" });
      await page.mouse.move(200, 400);
      await page.keyboard.press("ArrowUp"); // From one strip to the whole block.
      const p = await pixels(await jeb.shotFrom(() => page.keyboard.press("Enter")));
      assert.deepEqual([p.width, p.height], [400 * scale, 2000 * scale]);
      for (let i = 0; i < 40; i++) assert.equal(p.at((i * 50 + 25) * scale), bandColour(i).join(), `strip ${i}`);
    });
  });

describe("element details, copy and save", { concurrency: 1 }, () => {
  let jeb: Jeb;
  before(async () => void (jeb = await startJeb()));
  after(() => jeb.close());

  test("details can be pasted, the picture can be copied and saved", async () => {
    const page = await jeb.context.newPage();
    await page.goto(site.url("/elements"));
    await page.locator("#card").scrollIntoViewIfNeeded();
    const popup = await jeb.clickJeb(page);
    await popup.click("[data-tool=details]");
    await page.locator("jeb-picker").waitFor({ state: "attached" });
    const box = (await page.locator("#card").boundingBox())!;
    const shot = await jeb.shotFrom(async () => {
      await page.mouse.move(box.x + 20, box.y + 10);
      await page.mouse.click(box.x + 20, box.y + 10);
    });
    await jeb.context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await shot.click("#copy-details");
    await shot.getByText("Details copied").waitFor();
    assert.equal(
      await shot.evaluate(() => navigator.clipboard.readText()),
      [
        "**Element:** `#card`",
        "**Text:** Hello pocket",
        "- Size: 332 × 48 px",
        "- Font: Georgia, 16px / 24px, weight 400",
        "- Text colour: #161616",
        "- Background: #FFF3D6",
        "- Contrast: 16.41:1",
        "- Padding: 12px 16px",
        "- Margin: 40px",
        "- Corner radius: 8px",
        `**Page:** [Elements](${site.url("/elements")})`,
      ].join("\n"),
    );
    await shot.click("#copy");
    await shot.getByText("Picture copied").waitFor();
    const copied = await shot.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const image = await createImageBitmap(await item.getType("image/png"));
      return [image.width, image.height];
    });
    assert.deepEqual(copied, [332, 48]);
    const [file] = await Promise.all([shot.waitForEvent("download"), shot.click("#save")]);
    assert.match(file.suggestedFilename(), /^Elements \d{4}-\d\d-\d\d \d\d\.\d\d\.png$/);
  });

  test("Esc cancels, and moving to another tab stops a long picture with a clear message", async () => {
    const page = await jeb.context.newPage();
    await page.goto(site.url("/long"));
    let popup = await jeb.clickJeb(page);
    await popup.click("[data-tool=area]");
    await page.locator("jeb-picker").waitFor({ state: "attached" });
    await page.keyboard.press("Escape");
    await page.locator("jeb-picker").waitFor({ state: "detached" });

    popup = await jeb.clickJeb(page);
    const shot = await jeb.shotFrom(async () => {
      await popup.click("[data-tool=full]");
      await pause(2500);
      await (await jeb.context.newPage()).bringToFront();
    });
    assert.match(await shot.locator("#note").innerText(), /another tab/);
    assert.equal(await page.evaluate(() => document.adoptedStyleSheets.length), 0);
    assert.deepEqual(jeb.problems, []);
  });
});
});
