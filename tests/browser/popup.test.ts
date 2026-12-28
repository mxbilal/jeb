import assert from "node:assert/strict";
import { test } from "node:test";
import { serve, startJeb, until } from "./jeb.ts";

test("popup: fits, picks and remembers colours, and explains pages Chrome keeps closed", async () => {
  const site = await serve({ "/": "<title>Page</title><body style='background:#36c'>" });
  const jeb = await startJeb();
  try {
    const tab = await jeb.context.newPage();
    await tab.goto(site.url("/"));
    const popup = await jeb.clickJeb(tab);
    const height = await popup.run<number>(
      "document.querySelector('details').open = true, document.body.offsetHeight",
    );
    assert.ok(height <= 600, `Chrome cuts popups at 600 px, this is ${height}`);

    // Chrome's real picker opens from the popup. A test cannot click on the screen with it, so the click is played.
    const opened = await popup.run<string>(`(async () => {
      const stop = new AbortController();
      const picked = new EyeDropper().open({ signal: stop.signal }).catch((e) => e.name);
      const first = await Promise.race([picked, new Promise((d) => setTimeout(() => d("open"), 500))]);
      stop.abort();
      return first;
    })()`);
    assert.equal(opened, "open");
    await popup.run("window.EyeDropper = class { open = async () => ({ sRGBHex: '#3366cc' }) }, 0");
    await popup.run("navigator.clipboard.writeText = async (t) => { window.copied = t }, 0");
    await popup.click("#colour");
    await until(() => popup.run("document.querySelectorAll('#colours button').length === 1"), "the colour");
    assert.equal(await popup.run("window.copied"), "#3366CC");
    assert.deepEqual(await jeb.worker.evaluate(() => chrome.storage.local.get("colours")), { colours: ["#3366CC"] });

    const inner = await jeb.context.newPage();
    await inner.goto("chrome://version/");
    const closed = await jeb.clickJeb(inner);
    assert.match(await closed.text(), /Not a web site/);
    assert.equal(await closed.run("document.querySelector('[data-tool=full]').disabled"), true);
    const shot = await jeb.shotFrom(() => closed.click("[data-tool=visible]"));
    assert.match(await shot.locator("#meta").innerText(), /^\d+ × \d+ px$/);
    assert.deepEqual(jeb.problems, []);
  } finally {
    await jeb.close();
    site.close();
  }
});
