import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { manifest, NAME } from "../src/manifest.ts";
import { buildLists } from "./lists.ts";

/**
 * Makes the folder you load in Chrome: dist/. With --test it makes dist-test/, which starts with access to all sites.
 * JEB_ROOT puts both somewhere else, so tests never touch the dist/ that your own Chrome has loaded.
 */
const forTests = process.argv.includes("--test");
const out = `${process.env.JEB_ROOT ?? "."}/${forTests ? "dist-test" : "dist"}`;
rmSync(out, { recursive: true, force: true });
for (const dir of ["icons", "ocr"]) mkdirSync(`${out}/${dir}`, { recursive: true });

await build({
  entryPoints: {
    background: "src/background.ts",
    popup: "src/popup/popup.ts",
    shot: "src/shot/shot.ts",
    recorder: "src/tools/record/recorder.ts",
  },
  outdir: out,
  bundle: true,
  format: "esm",
  target: "chrome128",
  charset: "utf8",
});
// Scripts that run inside web pages cannot be modules.
await build({
  entryPoints: { injected: "src/tools/screenshot/injected.ts", hide: "src/tools/adblock/hide.ts" },
  outdir: out,
  bundle: true,
  format: "iife",
  target: "chrome128",
  charset: "utf8",
});

const icon = (name: string) =>
  readFileSync(`node_modules/lucide-static/icons/${name}.svg`, "utf8")
    .replace(/<!--.*?-->\s*/s, "")
    .replace(/\s*(class|width|height|stroke-width)="[^"]*"/g, (all, attribute, at) => (at < 200 ? "" : all))
    .replace("<svg", '<svg aria-hidden="true"');
for (const [from, to] of [
  ["src/popup/popup.html", "popup.html"],
  ["src/shot/shot.html", "shot.html"],
  ["src/tools/record/recorder.html", "recorder.html"],
])
  writeFileSync(
    `${out}/${to}`,
    readFileSync(from, "utf8").replaceAll("{{NAME}}", NAME).replace(/\{\{icon:([\w-]+)\}\}/g, (_, name) => icon(name)),
  );
for (const [from, to] of [
  ["src/ui/base.css", "base.css"],
  ["src/popup/popup.css", "popup.css"],
  ["src/shot/shot.css", "shot.css"],
  ["src/tools/record/recorder.css", "recorder.css"],
  ["NOTICE.md", "NOTICE.md"],
  ["node_modules/mediabunny/dist/bundles/mediabunny.worker.js", "mediabunny.worker.js"],
  ["node_modules/tesseract.js/dist/worker.min.js", "ocr/worker.min.js"],
  ["node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "ocr/core.wasm.js"],
  ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "ocr/eng.traineddata.gz"],
  ["node_modules/@tesseract.js-data/urd/4.0.0_best_int/urd.traineddata.gz", "ocr/urd.traineddata.gz"],
  ...["16", "32", "48", "128", "recording-16", "recording-32"].map((n) => [`src/ui/icons/${n}.png`, `icons/${n}.png`]),
])
  copyFileSync(from, `${out}/${to}`);

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const file: Record<string, unknown> = manifest(version);
if (forTests) {
  // Chrome's own "allow access" question cannot be clicked by a test, so the test copy starts with access.
  file.host_permissions = file.optional_host_permissions;
  delete file.optional_host_permissions;
}
writeFileSync(`${out}/manifest.json`, JSON.stringify(file, null, 2));
console.log(buildLists(out));
console.log(`Ready in ${out}/`);
if (out === "./dist") console.log("Now press the round arrow on Jeb's card at chrome://extensions");
