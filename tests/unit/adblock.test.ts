import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ALLOW_IDS_FROM, convertCosmetic, convertNetwork } from "../../src/tools/adblock/convert.ts";
import { cssFor, hostKeys, needsOwnCss, toCss } from "../../src/tools/adblock/hiding.ts";
import { isOff, siteOf, toggleSite } from "../../src/tools/adblock/settings.ts";

const one = (line: string) => convertNetwork(line).rules[0];
const reason = (line: string) => Object.keys(convertNetwork(line).skipped)[0];

describe("filters to Chrome rules", () => {
  test("a plain domain becomes a domain match", () => {
    assert.deepEqual(one("||ads.example.com^"), {
      id: 1, priority: 1, action: { type: "block" }, condition: { requestDomains: ["ads.example.com"] },
    });
  });
  test("many domains with the same options share one rule", () => {
    const { rules } = convertNetwork("||b.com^\n||a.com^\n||a.com^\n||c.com^$third-party\n||d.com^$third-party");
    assert.deepEqual(rules.map((r) => r.condition), [
      { requestDomains: ["a.com", "b.com"] },
      { requestDomains: ["c.com", "d.com"], domainType: "thirdParty" },
    ]);
  });
  test("options: types, sites and exclusions", () => {
    assert.deepEqual(one("/banner/*$image,script,domain=a.com|~x.a.com").condition, {
      urlFilter: "/banner/", resourceTypes: ["image", "script"], initiatorDomains: ["a.com"], excludedInitiatorDomains: ["x.a.com"],
    });
  });
  test("an excluded type never makes Chrome block the page itself", () => {
    assert.deepEqual(one("||a.com/x$~script").condition.excludedResourceTypes, ["main_frame", "script"]);
  });
  test("rules for different sites but the same pattern are joined", () => {
    const { rules } = convertNetwork("/ad.js$domain=a.com\n/ad.js$domain=b.com");
    assert.deepEqual(rules.map((r) => r.condition.initiatorDomains), [["a.com", "b.com"]]);
  });
  test("exceptions get their own id range, whole-page ones allow everything", () => {
    assert.equal(one("@@||a.com/ok.js$script").id, ALLOW_IDS_FROM);
    assert.equal(one("@@||a.com/ok.js$script").action.type, "allow");
    assert.equal(one("@@||a.com^$document").action.type, "allowAllRequests");
  });
  test("regex: kept when Chrome can run it, a $ inside stays", () => {
    assert.equal(one(String.raw`/^https?:\/\/x\.com\/\d+$/$script`).condition.regexFilter, String.raw`^https?:\/\/x\.com\/\d+$`);
    assert.equal(reason("/foo(?!bar)/"), "regex Chrome cannot run");
  });
  test("what Chrome cannot do is counted, not guessed", () => {
    assert.equal(reason("||a.com^$popup"), "popup");
    assert.equal(reason("||a.com^$csp=script-src"), "option csp");
    assert.equal(reason("/x$domain=google.*"), "domain Chrome cannot match");
    assert.equal(reason("*$image"), "pattern too wide");
  });
  test("comments and hiding lines are not filters", () => {
    assert.equal(convertNetwork("! hi\n[Adblock Plus 2.0]\n##.ad\na.com#@#.ad\na.com#?#.x:has-text(Ad)").filters, 0);
  });
});

describe("hiding ad boxes", () => {
  const list = [
    "##.ad", "###banner", "##div[id^=\"ad-\"]", "shop.com##.promo", "google.*##.sponsor", "news.com#@#.ad", "~quiet.com##.side",
    "x.com##.a:has-text(Ad)", "x.com##+js(foo)", "x.com##.bad{color:red}",
    "@@||bank.com^$generichide", "@@||gov.org^$elemhide",
  ].join("\n");
  const { cosmetic, skipped } = convertCosmetic(list);

  test("selectors are sorted into the right place", () => {
    assert.deepEqual(cosmetic.generic, [".ad", "#banner", "div[id^=\"ad-\"]", ".side"]);
    assert.deepEqual(cosmetic.specific, { "shop.com": [".promo"], "google.*": [".sponsor"] });
    assert.deepEqual(cosmetic.exceptions, { "news.com": [".ad"], "quiet.com": [".side"] });
    assert.equal(skipped, 3);
  });
  test("each site gets its own CSS", () => {
    assert.equal(cssFor("www.shop.com", cosmetic), ".promo{display:none!important}");
    assert.equal(cssFor("www.google.co.uk", cosmetic), ".sponsor{display:none!important}");
    assert.equal(cssFor("other.com", cosmetic), "");
    assert.doesNotMatch(cssFor("news.com", cosmetic), /\.ad[,{]/);
    assert.match(cssFor("news.com", cosmetic), /#banner/);
    assert.equal(cssFor("bank.com", cosmetic), "");
    assert.equal(cssFor("gov.org", cosmetic), "");
    assert.deepEqual(needsOwnCss(cosmetic).sort(), ["bank.com", "gov.org", "news.com", "quiet.com"]);
  });
  test("one odd selector cannot break its neighbours", () => {
    assert.equal(toCss([".a", "b:weird(", "#c"]), ".a,#c{display:none!important}\nb:weird({display:none!important}".replace("({", "({"));
  });
  test("host forms", () => {
    assert.deepEqual(hostKeys("a.google.com"), ["a.google.com", "google.com", "a.google.*", "a.*", "google.*"]);
    assert.deepEqual(hostKeys("localhost"), []);
  });
});

describe("per-site switch", () => {
  test("site names", () => {
    assert.equal(siteOf("https://www.dawn.com/news"), "dawn.com");
    assert.equal(siteOf("chrome://settings"), null);
    assert.equal(siteOf(undefined), null);
  });
  test("off covers subdomains but not lookalikes", () => {
    assert.ok(isOff("m.dawn.com", ["dawn.com"]));
    assert.ok(!isOff("notdawn.com", ["dawn.com"]));
  });
  test("switching on again removes the site that covered it", () => {
    assert.deepEqual(toggleSite("dawn.com", ["a.com"], false), ["a.com", "dawn.com"]);
    assert.deepEqual(toggleSite("m.dawn.com", ["a.com", "dawn.com"], true), ["a.com"]);
  });
});
