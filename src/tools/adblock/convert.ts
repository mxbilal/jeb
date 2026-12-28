/**
 * Turns public filter lists (EasyList syntax) into Chrome's declarativeNetRequest rules
 * and into CSS that hides ad boxes. Runs at build time only.
 */

export type ResourceType =
  | "main_frame" | "sub_frame" | "stylesheet" | "script" | "image" | "font"
  | "object" | "xmlhttprequest" | "ping" | "media" | "websocket" | "other";

export interface Condition {
  urlFilter?: string;
  regexFilter?: string;
  isUrlFilterCaseSensitive?: boolean;
  domainType?: "firstParty" | "thirdParty";
  requestDomains?: string[];
  initiatorDomains?: string[];
  excludedInitiatorDomains?: string[];
  resourceTypes?: ResourceType[];
  excludedResourceTypes?: ResourceType[];
}

export interface Rule {
  id: number;
  priority: number;
  action: { type: "block" | "allow" | "allowAllRequests" };
  condition: Condition;
}

/** Ids from here up are "allow" rules, so the popup can leave them out of the blocked count. */
export const ALLOW_IDS_FROM = 1_000_000;

const TYPES: Record<string, ResourceType> = {
  script: "script", image: "image", stylesheet: "stylesheet", css: "stylesheet", object: "object",
  xmlhttprequest: "xmlhttprequest", xhr: "xmlhttprequest", subdocument: "sub_frame", frame: "sub_frame",
  ping: "ping", beacon: "ping", websocket: "websocket", media: "media", font: "font", other: "other",
};
const COSMETIC_OPTIONS = new Set(["generichide", "ghide", "elemhide", "ehide", "specifichide", "shide"]);

type Skip = (reason: string) => null;

const isAscii = (text: string) => /^[\x21-\x7e]*$/.test(text);
const DOMAIN = /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;

function splitOptions(line: string): [pattern: string, options: string[]] {
  // The last "$" that is followed by something option-like. A "$" inside a regex stays in the pattern.
  const at = line.lastIndexOf("$");
  if (at < 0 || !/^~?[a-z0-9_-]+(=|,|$)/i.test(line.slice(at + 1))) return [line, []];
  return [line.slice(0, at), line.slice(at + 1).split(",")];
}

export function convertFilter(line: string, skip: Skip): Omit<Rule, "id"> | null {
  const allow = line.startsWith("@@");
  let [pattern, options] = splitOptions(allow ? line.slice(2) : line);
  const condition: Condition = {};
  const only = new Set<ResourceType>();
  const not = new Set<ResourceType>();
  let wholePage = false;
  let popup = false;
  let priority = 1;

  for (const option of options) {
    const [rawName, ...rest] = option.split("=");
    const value = rest.join("=");
    const off = rawName.startsWith("~");
    const name = rawName.replace("~", "").toLowerCase();
    if (TYPES[name]) (off ? not : only).add(TYPES[name]);
    else if (name === "third-party" || name === "3p") condition.domainType = off ? "firstParty" : "thirdParty";
    else if (name === "first-party" || name === "1p") condition.domainType = off ? "thirdParty" : "firstParty";
    else if (name === "match-case") condition.isUrlFilterCaseSensitive = true;
    else if (name === "important") priority = 2;
    else if (name === "popup") popup = !off;
    else if (name === "document" || name === "doc") wholePage = !off;
    else if (name === "domain" || name === "from") {
      const domains = value.toLowerCase().split("|");
      const yes = domains.filter((d) => !d.startsWith("~"));
      const no = domains.filter((d) => d.startsWith("~")).map((d) => d.slice(1));
      const yesOk = yes.filter((d) => DOMAIN.test(d));
      if (yes.length && !yesOk.length) return skip("domain Chrome cannot match");
      if (yesOk.length) condition.initiatorDomains = yesOk.sort();
      // Losing an exclusion would block more than the list asks for.
      if (no.some((d) => !DOMAIN.test(d))) return skip("domain Chrome cannot match");
      if (no.length) condition.excludedInitiatorDomains = no.sort();
    } else if (COSMETIC_OPTIONS.has(name)) return skip("hiding rule, handled apart");
    else return skip(`option ${name}`);
  }

  if (wholePage && allow) {
    only.clear();
    not.clear();
    condition.resourceTypes = ["main_frame", "sub_frame"];
  } else {
    if ((popup || wholePage) && !only.size) return skip(popup ? "popup" : "whole page block");
    if (only.size) condition.resourceTypes = [...only].sort();
    // Without this Chrome would also match the page itself once an exclusion is present.
    else if (not.size) condition.excludedResourceTypes = ["main_frame", ...[...not].sort()];
  }

  if (/^\/.*\/$/.test(pattern) && pattern.length > 2) {
    const regex = pattern.slice(1, -1);
    if (/\(\?[=!<]|\\[1-9]/.test(regex)) return skip("regex Chrome cannot run");
    if (!isAscii(regex)) return skip("not plain text");
    condition.regexFilter = regex;
  } else {
    pattern = pattern.replace(/^\*+/, "").replace(/\*+$/, "").replace(/\*{2,}/g, "*");
    if (!isAscii(pattern)) return skip("not plain text");
    const host = /^\|\|([a-z0-9_.-]+)\^$/i.exec(pattern)?.[1].toLowerCase();
    if (host && DOMAIN.test(host)) condition.requestDomains = [host];
    else if (pattern === "||" || pattern.startsWith("||*")) return skip("pattern too wide");
    else if (pattern) condition.urlFilter = pattern;
    else if (!condition.initiatorDomains) return skip("pattern too wide");
  }

  const type = allow ? (wholePage ? "allowAllRequests" : "allow") : "block";
  return { priority, action: { type }, condition };
}

/** Joins rules that differ in one domain list only. This is what fits 100,000 filters under Chrome's limit. */
function mergeBy(rules: Omit<Rule, "id">[], field: "requestDomains" | "initiatorDomains") {
  const groups = new Map<string, Omit<Rule, "id">>();
  const out: Omit<Rule, "id">[] = [];
  for (const rule of rules) {
    const domains = rule.condition[field];
    if (!domains) {
      out.push(rule);
      continue;
    }
    const key = JSON.stringify([rule.priority, rule.action, { ...rule.condition, [field]: 0 }]);
    const group = groups.get(key);
    if (group) group.condition[field]!.push(...domains);
    else {
      const copy = { ...rule, condition: { ...rule.condition, [field]: [...domains] } };
      groups.set(key, copy);
      out.push(copy);
    }
  }
  for (const rule of groups.values()) rule.condition[field] = [...new Set(rule.condition[field])].sort();
  return out;
}

export function convertNetwork(list: string) {
  const skipped: Record<string, number> = {};
  const skip: Skip = (reason) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1;
    return null;
  };
  const seen = new Set<string>();
  let filters = 0;
  let rules: Omit<Rule, "id">[] = [];
  for (const raw of list.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("!") || line.startsWith("[") || /#[@?$%]*#/.test(line)) continue;
    filters++;
    const rule = convertFilter(line, skip);
    if (!rule) continue;
    const key = JSON.stringify(rule);
    if (!seen.has(key)) rules.push(rule);
    seen.add(key);
  }
  rules = mergeBy(mergeBy(rules, "requestDomains"), "initiatorDomains");
  let block = 1;
  let allow = ALLOW_IDS_FROM;
  const numbered: Rule[] = rules.map((r) => ({ id: r.action.type === "block" ? block++ : allow++, ...r }));
  return { rules: numbered, filters, skipped };
}

export interface Cosmetic {
  /** Selectors for every site. */
  generic: string[];
  /** Selectors for one site, by domain ("example.com" or "google.*"). */
  specific: Record<string, string[]>;
  /** Selectors that must stay visible on a site. */
  exceptions: Record<string, string[]>;
  /** Sites where the generic selectors break the page. */
  noGeneric: string[];
  /** Sites where nothing may be hidden. */
  noHide: string[];
}

// Extra selector words that ad blockers invented and Chrome's CSS does not know.
const NOT_CSS =
  /:(-abp-|has-text|contains|xpath|matches-|upward|remove|style\(|min-text|nth-ancestor|watch-attr|others|if\(|if-not)|^\+js|^\^|[{}]|\/\*/;

export function convertCosmetic(list: string) {
  const out: Cosmetic = { generic: [], specific: {}, exceptions: {}, noGeneric: [], noHide: [] };
  const generic = new Set<string>();
  let skipped = 0;
  const add = (map: Record<string, string[]>, domain: string, selector: string) =>
    (Object.hasOwn(map, domain) ? map[domain] : (map[domain] = [])).push(selector);

  for (const raw of list.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("!") || line.startsWith("[")) continue;

    const hide = /^@@\|\|([a-z0-9.-]+)\^?\$(.*)$/.exec(line);
    if (hide) {
      const options = hide[2].split(",");
      if (options.some((o) => o === "elemhide" || o === "ehide" || o === "document")) out.noHide.push(hide[1]);
      else if (options.some((o) => o === "generichide" || o === "ghide")) out.noGeneric.push(hide[1]);
      continue;
    }

    const match = /^([^#]*)#(@?)(\??)#(.+)$/.exec(line);
    if (!match) {
      if (/#[@?$%]+#/.test(line)) skipped++;
      continue;
    }
    const [, where, except, , selector] = match;
    if (NOT_CSS.test(selector)) {
      skipped++;
      continue;
    }
    const domains = where.toLowerCase().split(",").filter(Boolean);
    const yes = domains.filter((d) => !d.startsWith("~"));
    const no = domains.filter((d) => d.startsWith("~")).map((d) => d.slice(1));
    if (except) for (const domain of yes) add(out.exceptions, domain, selector);
    else if (!yes.length) generic.add(selector);
    else for (const domain of yes) add(out.specific, domain, selector);
    if (!except) for (const domain of no) add(out.exceptions, domain, selector);
  }
  out.generic = [...generic];
  return { cosmetic: out, skipped };
}
