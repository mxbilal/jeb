/** "My page: part 2" on 28 Dec becomes "My page part 2 2026-12-28 15.40.png". */
export function fileName(title: string, when: Date, extension: string): string {
  const clean = title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").replace(/^[. ]+/, "").trim();
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}`;
  return `${[...clean].slice(0, 60).join("").trim() || "Picture"} ${day} ${two(when.getHours())}.${two(when.getMinutes())}.${extension}`;
}

export function download(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
