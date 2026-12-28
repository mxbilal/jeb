import type { Page } from "playwright";
import type { Jeb } from "./jeb.ts";

/** Shared by the reading test and the accuracy report: draw known text, read it back, count wrong letters. */

export const ENGLISH = `The quick brown fox jumps over the lazy dog near the river bank.
Your invoice INV-2048 for $1,250.75 is due on 15 January 2027.
Please reply to the team before 5:30 pm if you need more time.`;
export const CODE = `const total = items.reduce((sum, item) => sum + item.price, 0);
if (!user || user.role !== "admin") return res.status(403).end();
npm install --save-dev typescript@5.4.2`;
export const URDU = `پاکستان جنوبی ایشیا کا ایک اہم ملک ہے۔
آج موسم بہت اچھا ہے اور بچے باغ میں کھیل رہے ہیں۔
حکومت نے نئے سال کے لیے تعلیم کا بجٹ بڑھانے کا فیصلہ کیا ہے۔
براہ کرم اپنا نام اور فون نمبر یہاں لکھیں۔`;

const clean = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    // Arabic keyboard forms of the same Urdu letters are not reading mistakes.
    .replace(/[\u0643]/g, "ک").replace(/[\u064a\u0649]/g, "ی").replace(/[\u0647]/g, "ہ")
    .replace(/\s+/g, " ")
    .trim();

function distance<T>(a: T[], b: T[]) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, x] of a.entries()) {
    const next = [i + 1];
    for (const [j, y] of b.entries()) next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + (x === y ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}
export function score(truth: string, read: string) {
  const [t, r] = [clean(truth), clean(read)];
  const right = (wrong: number, all: number) => Math.max(0, Math.round((1 - wrong / all) * 1000) / 10);
  const [tw, rw] = [t.split(" "), r.split(" ")];
  return { letters: right(distance([...t], [...r]), [...t].length), words: right(distance(tw, rw), tw.length) };
}

export async function draw(page: Page, text: string, css: string): Promise<Buffer> {
  const urdu = /[\u0600-\u06ff]/.test(text);
  await page.setContent(
    `<body style="margin:0"><div id="t" ${urdu ? 'dir="rtl" lang="ur"' : ""} style="display:inline-block;padding:12px;white-space:pre;background:#fff;color:#111;${css}"></div>`,
  );
  await page.locator("#t").evaluate((el, t) => (el.textContent = t), text);
  return page.locator("#t").screenshot();
}

export async function readPicture(jeb: Jeb, reader: Page, picture: Buffer, language: string) {
  await reader.evaluate((l) => ((document.getElementById("language") as HTMLSelectElement).value = l), language);
  await reader.evaluate(() => (document.getElementById("status")!.textContent = ""));
  await reader.setInputFiles("#file", { name: "sample.png", mimeType: "image/png", buffer: picture });
  await reader.waitForFunction(() => {
    const s = document.getElementById("status")!;
    return s.textContent === "Done" || document.getElementById("sure")!.textContent!.startsWith("No text") || s.style.color;
  });
  void jeb;
  return reader.locator("#text").inputValue();
}
