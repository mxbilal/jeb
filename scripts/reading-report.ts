import { mkdirSync, writeFileSync } from "node:fs";
import { startJeb } from "../tests/browser/jeb.ts";
import { CODE, draw, ENGLISH, readPicture, score, URDU } from "../tests/browser/reading.ts";

/** Prints how many letters and words are read correctly. Usage: node scripts/reading-report.ts [folder for the pictures] */
const folder = process.argv[2];
if (folder) mkdirSync(folder, { recursive: true });
const SAMPLES: [string, string, string, string[]][] = [
  ["English 14px", ENGLISH, "font:14px/20px system-ui", ["eng", "eng+urd"]],
  ["English 12px grey", ENGLISH, "font:12px/18px Helvetica;color:#777", ["eng"]],
  ["English 14px dark", ENGLISH, "font:14px/20px system-ui;background:#1c1c1e;color:#eee", ["eng"]],
  ["Code 13px dark", CODE, "font:13px/20px Menlo;background:#1e1e1e;color:#d4d4d4", ["eng"]],
  ["Urdu Naskh 16px", URDU, "font:16px/28px 'Geeza Pro'", ["urd", "eng+urd"]],
  ["Urdu Naskh 24px", URDU, "font:24px/40px 'Geeza Pro'", ["urd"]],
  ["Urdu Nastaliq 16px", URDU, "font:16px/40px 'Noto Nastaliq Urdu'", ["urd"]],
  ["Urdu Nastaliq 24px", URDU, "font:24px/60px 'Noto Nastaliq Urdu'", ["urd", "eng+urd"]],
  ["Urdu Nastaliq 40px", URDU, "font:40px/100px 'Noto Nastaliq Urdu'", ["urd"]],
];
await Promise.all(
  [1, 2].map(async (scale) => {
    const jeb = await startJeb({ scale });
    const canvas = await jeb.context.newPage();
    const reader = await jeb.context.newPage();
    await reader.goto(`chrome-extension://${jeb.id}/shot.html`);
    await reader.locator("body[data-ready]").waitFor();
    for (const [name, text, css, languages] of SAMPLES) {
      const picture = await draw(canvas, text, css);
      if (folder) writeFileSync(`${folder}/${name} ${scale}x.png`, picture);
      for (const language of languages) {
        const read = await readPicture(jeb, reader, picture, language);
        const { letters, words } = score(text, read);
        console.log(`${scale}x  ${name.padEnd(20)} ${language.padEnd(8)} letters ${letters}%  words ${words}%`);
        if (folder) writeFileSync(`${folder}/${name} ${scale}x ${language}.txt`, read);
      }
    }
    await jeb.close();
  }),
);
