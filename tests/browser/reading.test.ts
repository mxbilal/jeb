import assert from "node:assert/strict";
import { test } from "node:test";
import { startJeb, until } from "./jeb.ts";
import { draw, ENGLISH, readPicture, score, URDU } from "./reading.ts";

test("text from the screen and from a file, with no connection to the internet", async () => {
  const jeb = await startJeb({ scale: 2, args: ["--host-resolver-rules=MAP * ~NOTFOUND"] });
  try {
    // From the screen: draw text on a page, then drag around it.
    const page = await jeb.context.newPage();
    await page.route("http://sample.test/", (r) => r.fulfill({ contentType: "text/html", body: "<title>Sample</title>" }));
    await page.goto("http://sample.test/");
    await draw(page, ENGLISH, "font:14px/20px system-ui");
    const popup = await jeb.clickJeb(page);
    await popup.click("[data-tool=text]");
    await page.locator("jeb-picker").waitFor({ state: "attached" });
    const box = (await page.locator("#t").boundingBox())!;
    const shot = await jeb.shotFrom(async () => {
      await page.mouse.move(box.x + 1, box.y + 1);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 1, box.y + box.height - 1, { steps: 3 });
      await page.mouse.up();
    });
    await until(async () => (await shot.locator("#status").innerText()) === "Done", "the text", 30_000);
    assert.ok(score(ENGLISH, await shot.locator("#text").inputValue()).letters > 98);

    // From a file, in Urdu.
    const urdu = await draw(page, URDU, "font:20px/36px 'Geeza Pro'");
    const read = await readPicture(jeb, shot, urdu, "urd");
    assert.ok(score(URDU, read).letters > 95, read);
    assert.match(await shot.locator("#sure").innerText(), /Nastaliq/);
    assert.deepEqual(jeb.problems, []);

    // Chrome itself refuses to let Jeb's pages send anything out.
    const blocked = await shot.evaluate(() => fetch("https://example.com/").then(() => false, () => true));
    assert.ok(blocked);
  } finally {
    await jeb.close();
  }
});
