/** Turns what we measured on a page into text you can paste into GitHub, Linear or Claude. */

export interface ElementInfo {
  selector: string;
  width: number;
  height: number;
  text: string;
  color: string;
  background: string | null;
  font: string;
  fontSize: string;
  fontWeight: string;
  lineHeight: string;
  padding: string;
  margin: string;
  radius: string;
  gap: string;
}

export function toHex([r, g, b, a = 255]: ArrayLike<number> & Iterable<number>): string {
  const hex = [r, g, b, ...(a < 255 ? [a] : [])].map((n) => Math.round(n).toString(16).padStart(2, "0"));
  return `#${hex.join("").toUpperCase()}`;
}

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.floor(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

const isZero = (value: string) => !value || value === "normal" || value.split(" ").every((v) => parseFloat(v) === 0);
const short = (n: number) => String(Math.round(n * 100) / 100);

export const sizeOf = (info: ElementInfo) => `${short(info.width)} × ${short(info.height)} px`;

export function rowsFor(info: ElementInfo): [label: string, value: string][] {
  const rows: [string, string][] = [["Size", sizeOf(info)]];
  if (info.text) rows.push(["Font", `${info.font}, ${info.fontSize} / ${info.lineHeight}, weight ${info.fontWeight}`]);
  if (info.text) rows.push(["Text colour", info.color]);
  if (info.background) rows.push(["Background", info.background]);
  if (info.text && info.background && info.color.length === 7 && info.background.length === 7)
    rows.push(["Contrast", `${contrast(info.color, info.background)}:1`]);
  if (!isZero(info.padding)) rows.push(["Padding", info.padding]);
  if (!isZero(info.margin)) rows.push(["Margin", info.margin]);
  if (!isZero(info.gap)) rows.push(["Gap", info.gap]);
  if (!isZero(info.radius)) rows.push(["Corner radius", info.radius]);
  return rows;
}

const code = (text: string) => (text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``);

export function toMarkdown(info: ElementInfo, page: { title: string; url: string }): string {
  const lines = [`**Element:** ${code(info.selector)}`];
  if (info.text) lines.push(`**Text:** ${info.text}`);
  lines.push(...rowsFor(info).map(([label, value]) => `- ${label}: ${value}`));
  lines.push(`**Page:** [${page.title.replace(/[[\]]/g, "") || page.url}](${page.url})`);
  return lines.join("\n");
}
