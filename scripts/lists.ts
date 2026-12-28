import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { convertCosmetic, convertNetwork } from "../src/tools/adblock/convert.ts";
import { toCss } from "../src/tools/adblock/hiding.ts";

const LISTS = {
  ads: { file: "lists/easylist.txt", url: "https://easylist.to/easylist/easylist.txt" },
  trackers: { file: "lists/easyprivacy.txt", url: "https://easylist.to/easylist/easyprivacy.txt" },
};
const GUARANTEED_RULES = 30_000;

async function download() {
  await Promise.all(
    Object.values(LISTS).map(async ({ file, url }) => {
      const response = await fetch(url);
      const text = await response.text();
      // A half or wrong download must not replace a good list.
      if (!response.ok || !text.startsWith("[Adblock") || text.length < 500_000)
        throw new Error(`${url} did not return a filter list (${response.status}, ${text.length} bytes)`);
      writeFileSync(file, text);
    }),
  );
}

/** Writes the Chrome rules into <dir>/rules and returns a short summary. */
export function buildLists(dir: string) {
  mkdirSync(`${dir}/rules`, { recursive: true });
  const lines: string[] = [];
  let total = 0;
  for (const [id, { file }] of Object.entries(LISTS)) {
    const { rules, filters, skipped } = convertNetwork(readFileSync(file, "utf8"));
    writeFileSync(`${dir}/rules/${id}.json`, JSON.stringify(rules));
    const left = Object.values(skipped).reduce((a, b) => a + b, 0);
    total += rules.length;
    lines.push(`${id}: ${filters} filters became ${rules.length} rules, ${left} left out ${JSON.stringify(skipped)}`);
  }
  if (total > GUARANTEED_RULES) throw new Error(`${total} rules is over the ${GUARANTEED_RULES} Chrome guarantees`);
  const { cosmetic, skipped } = convertCosmetic(readFileSync(LISTS.ads.file, "utf8"));
  writeFileSync(`${dir}/rules/generic.css`, toCss(cosmetic.generic));
  writeFileSync(`${dir}/rules/cosmetic.json`, JSON.stringify(cosmetic));
  lines.push(
    `boxes: ${cosmetic.generic.length} for all sites, ${Object.keys(cosmetic.specific).length} sites with their own, ${skipped} left out`,
  );
  return lines.join("\n");
}

if (process.argv.includes("--download")) {
  await download();
  console.log("Lists downloaded. Now run: npm run build");
}
