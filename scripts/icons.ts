import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

/** Draws the toolbar icons. Only needed again when the drawing changes. */
const svg = (size: number, recording: boolean) => {
  const small = size <= 32;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">
    <path d="M4 5h24v14.5c0 1.6-.9 3-2.3 3.8L16 29l-9.700-5.700A4.400 4.400 0 0 1 4 19.500z" fill="#26343D"/>
    <path d="M4 5h24v5H4z" fill="#3A4C57"/>
    <path d="M7.500 13.500v6c0 .5.3 1 .7 1.200L16 25.200l7.800-4.500c.4-.2.7-.7.7-1.200v-6" fill="none" stroke="#E9A23B"
      stroke-width="${small ? 2 : 1.5}" stroke-dasharray="${small ? "3.400 2" : "2.600 1.700"}"/>
    ${recording ? '<circle cx="24" cy="8" r="7.500" fill="#fff"/><circle cx="24" cy="8" r="6" fill="#D4321F"/>' : ""}
  </svg>`;
};
mkdirSync("src/ui/icons", { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [size, recording] of [[16, 0], [32, 0], [48, 0], [128, 0], [16, 1], [32, 1]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg(size, Boolean(recording))}`);
  writeFileSync(`src/ui/icons/${recording ? "recording-" : ""}${size}.png`, await page.screenshot({ omitBackground: true }));
}
await browser.close();
