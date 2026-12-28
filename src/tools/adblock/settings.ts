export const ALL_SITES = "<all_urls>";

export interface AdSettings {
  ads: boolean;
  trackers: boolean;
  hideBoxes: boolean;
  /** Sites where blocking is switched off. */
  offSites: string[];
}

export const DEFAULTS: AdSettings = { ads: true, trackers: true, hideBoxes: false, offSites: [] };

export async function readSettings(): Promise<AdSettings> {
  return (await chrome.storage.local.get({ ...DEFAULTS })) as unknown as AdSettings;
}

/** The site name a switch works on, or null for pages that are not web sites. */
export function siteOf(url: string | undefined): string | null {
  if (!url || !/^https?:/.test(url)) return null;
  return new URL(url).hostname.replace(/^www\./, "");
}

const covers = (listed: string, site: string) => site === listed || site.endsWith(`.${listed}`);

export const isOff = (site: string, offSites: string[]) => offSites.some((s) => covers(s, site));

/** Switching a site back on also removes a parent site that was covering it. */
export function toggleSite(site: string, offSites: string[], blockHere: boolean): string[] {
  const rest = offSites.filter((s) => !covers(s, site));
  return blockHere ? rest : [...rest, site].sort();
}
