import type { Cosmetic } from "./convert.ts";

const HIDE = "{display:none!important}";
const SIMPLE = /^[.#][\w-]+$/;

/**
 * One broken selector makes Chrome drop its whole rule. So only plain class and id names
 * share a rule, and everything else gets a rule of its own.
 */
export function toCss(selectors: string[]): string {
  const simple = selectors.filter((s) => SIMPLE.test(s));
  const rest = selectors.filter((s) => !SIMPLE.test(s));
  const lines: string[] = [];
  for (let i = 0; i < simple.length; i += 100) lines.push(simple.slice(i, i + 100).join(",") + HIDE);
  for (const selector of rest) lines.push(selector + HIDE);
  return lines.join("\n");
}

/** "a.b.example.com" gives itself, "b.example.com", "example.com", and the "example.*" forms the lists use. */
export function hostKeys(host: string): string[] {
  const parts = host.split(".");
  const keys: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) keys.push(parts.slice(i).join("."));
  for (let i = 0; i < parts.length - 1; i++) {
    keys.push([...parts.slice(i, -1), "*"].join("."));
    if (parts.length - i > 2) keys.push([...parts.slice(i, -2), "*"].join("."));
  }
  return [...new Set(keys)].filter((k) => k !== "*");
}

const isUnder = (host: string, domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));

/** Sites that must not get the shared stylesheet. They get their own CSS from cssFor(). */
export const needsOwnCss = (c: Cosmetic) => [
  ...new Set([...Object.keys(c.exceptions), ...c.noGeneric, ...c.noHide].filter((d) => !d.includes("*"))),
];

export function cssFor(host: string, c: Cosmetic): string {
  if (isUnder(host, c.noHide)) return "";
  const keys = hostKeys(host);
  const pick = (map: Record<string, string[]>) => keys.flatMap((k) => (Object.hasOwn(map, k) ? map[k] : []));
  const exceptions = new Set(pick(c.exceptions));
  const selectors = pick(c.specific);
  // The shared stylesheet is switched off for these sites, so add the generic part here.
  if (isUnder(host, needsOwnCss(c)) && !isUnder(host, c.noGeneric)) selectors.push(...c.generic);
  return toCss([...new Set(selectors)].filter((s) => !exceptions.has(s)));
}
