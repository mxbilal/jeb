import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { type Jeb, pause, serve, startJeb, until } from "./jeb.ts";

/** Real list entries, tried against a local server that pretends to be those sites. */
const page = (title: string) => `<!doctype html><title>${title}</title><p id="story">Story</p>
  <div class="ads-banner" id="generic">box</div>
  <script src="//g.doubleclick.net/ad.js"></script><script src="//scorecardresearch.com/analytics.js"></script>
  <script src="/app.js"></script><script src="//cdn.example.org/lib.js"></script>`;
const js = (res: import("node:http").ServerResponse) => {
  res.setHeader("content-type", "text/javascript");
  res.setHeader("cache-control", "no-store");
  res.end(";");
};
let site: Awaited<ReturnType<typeof serve>>;
let port: string;
before(async () => {
  site = await serve({
    "/": page("News"), "/ad.js": js, "/analytics.js": js, "/app.js": js, "/lib.js": js,
  });
  port = `--host-resolver-rules=MAP * 127.0.0.1:${site.port}`;
});
after(() => site.close());

const args = () => [port, "--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable"];
const count = (path: string) => site.hits.filter((h) => h === path).length;

describe("ads", { concurrency: false }, () => {
  describe("the build you install, with no site access", () => {
    let jeb: Jeb;
    before(async () => void (jeb = await startJeb({ args: args() })));
    after(() => jeb.close());

    test("asks for no site access", async () => {
      const { origins } = await jeb.worker.evaluate(() => chrome.permissions.getAll());
      assert.deepEqual(origins, []);
    });

    test("ads and trackers are blocked, the site's own files are not, and the count is right", async () => {
      site.hits.length = 0;
      const tab = await jeb.context.newPage();
      await tab.goto("http://news.test/");
      assert.deepEqual([count("/ad.js"), count("/analytics.js"), count("/app.js"), count("/lib.js")], [0, 0, 1, 1]);
      const popup = await jeb.clickJeb(tab);
      assert.match(await popup.text(), /news\.test\s+2 requests blocked on this page/);
    });

    test("switch off for one site, then on again", async () => {
      const tab = await jeb.context.newPage();
      await tab.goto("http://news.test/");
      let popup = await jeb.clickJeb(tab);
      await popup.click("#site-on");
      await until(async () => (await popup.text()).includes("Blocking is off on this site"), "the switch");
      site.hits.length = 0;
      await tab.reload();
      assert.deepEqual([count("/ad.js"), count("/analytics.js")], [1, 1]);
      const other = await jeb.context.newPage();
      await other.goto("http://other.test/");
      assert.equal(count("/ad.js"), 1, "still blocked elsewhere");

      popup = await jeb.clickJeb(tab);
      await popup.click("#site-on");
      await until(async () => !(await popup.text()).includes("Blocking is off"), "the switch");
      site.hits.length = 0;
      await tab.reload();
      assert.equal(count("/ad.js"), 0);
    });

    test("trackers can be allowed on their own", async () => {
      const tab = await jeb.context.newPage();
      await tab.goto("http://news.test/");
      const popup = await jeb.clickJeb(tab);
      await popup.click("#trackers");
      await until(() => jeb.worker.evaluate(async () => (await chrome.declarativeNetRequest.getEnabledRulesets()).join() === "ads"), "the list");
      site.hits.length = 0;
      await tab.reload();
      assert.deepEqual([count("/ad.js"), count("/analytics.js")], [0, 1]);
    });
  });

  describe("hiding boxes, once site access is given", () => {
    let jeb: Jeb;
    before(async () => {
      jeb = await startJeb({ dir: "dist-test", args: args() });
      await jeb.worker.evaluate(() => chrome.storage.local.set({ hideBoxes: true, offSites: ["off.test"] }));
      const tab = await jeb.context.newPage();
      await tab.goto("http://news.test/");
      const popup = await jeb.clickJeb(tab);
      await popup.run("chrome.runtime.sendMessage({ type: 'ad-settings-changed' })");
      await tab.close();
    });
    after(() => jeb.close());

    const visible = async (url: string, html = "") => {
      const tab = await jeb.context.newPage();
      await tab.goto(url);
      await tab.evaluate((h) => document.body.insertAdjacentHTML("beforeend", h), html);
      await pause(500);
      return tab.evaluate(() => [...document.querySelectorAll("div,p")].filter((e) => e.checkVisibility()).map((e) => e.id));
    };

    test("the box is hidden, the story stays", async () => assert.deepEqual(await visible("http://news.test/"), ["story"]));
    test("nothing is hidden on a site that is switched off", async () =>
      assert.deepEqual(await visible("http://off.test/"), ["story", "generic"]));
    test("rules made for one site work there only", async () => {
      const { domain, selector } = await jeb.worker.evaluate(async () => {
        const c = await (await fetch("/rules/cosmetic.json")).json();
        const own = Object.entries<string[]>(c.specific).find(
          ([d, s]) => /^[a-z]+\.com$/.test(d) && /^\.[a-z-]+$/.test(s[0]) && !c.generic.includes(s[0]) && !c.exceptions[d],
        )!;
        return { domain: own[0], selector: own[1][0] };
      });
      const box = `<div id="own" class="${selector.slice(1)}">x</div>`;
      assert.deepEqual(await visible(`http://${domain}/`, box), ["story"], domain);
      assert.deepEqual(await visible("http://news.test/", box), ["story", "own"]);
    });
  });
});
