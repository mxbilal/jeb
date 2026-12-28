import { type ElementInfo, rowsFor, toMarkdown } from "../tools/inspect/describe.ts";
import { type Language, readText } from "../tools/ocr/read.ts";
import { loadShot } from "../tools/screenshot/store.ts";
import { download, fileName } from "./files.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const say = (text: string, bad = false) => {
  $("status").textContent = text;
  $("status").style.color = bad ? "var(--bad)" : "";
};
/** Runs a click and shows any failure instead of hiding it. */
const attempt = (run: () => Promise<string | void>) => () =>
  run().then(
    (text) => text && say(text),
    (error) => say(error instanceof Error ? error.message : String(error), true),
  );

let picture: Blob | null = null;
let title = "Picture";

function show(blob: Blob, width: number, height: number) {
  picture = blob;
  const img = $<HTMLImageElement>("picture");
  URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(blob);
  // A sharp screen has 2 picture pixels per point. Show the size you saw, not double.
  img.style.width = `${width / devicePixelRatio}px`;
  img.hidden = false;
  $("drop").hidden = true;
  $("title").textContent = title;
  $("meta").textContent = `${width} × ${height} px`;
  for (const id of ["read", "save", "copy"]) $(id).hidden = false;
}

function showDetails(info: ElementInfo, page: { title: string; url: string }) {
  $("details").hidden = false;
  $("selector").textContent = info.selector;
  $("rows").replaceChildren(
    ...rowsFor(info).flatMap(([label, value]) => {
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = label;
      if (/^#[0-9A-F]{6,8}$/.test(value)) {
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.style.background = value;
        dd.append(dot);
      }
      dd.append(value);
      return [dt, dd];
    }),
  );
  $("copy-details").onclick = attempt(async () => {
    await navigator.clipboard.writeText(toMarkdown(info, page));
    return "Details copied";
  });
}

// ---- Text from the picture ----

const language = $<HTMLSelectElement>("language");
language.value = (await chrome.storage.local.get({ language: "eng" })).language as string;
let reading = 0;

async function read() {
  if (!picture) return;
  const mine = ++reading;
  const lang = language.value as Language;
  const box = $<HTMLTextAreaElement>("text");
  $("reader").hidden = false;
  $("sure").textContent = "";
  box.value = "";
  box.classList.toggle("urdu", lang !== "eng");
  say("Reading");
  const result = await readText(picture, lang, (percent) => mine === reading && say(`Reading ${percent}%`));
  if (mine !== reading) return; // The language was changed meanwhile.
  box.value = result.text;
  $("sure").textContent = !result.text
    ? "No text found. Try a bigger area or another language."
    : lang !== "eng"
      ? "Please check it. Plain Urdu type (Naskh) reads well, but about half the words in Nastaliq come out wrong."
      : result.confidence < 70
        ? "Not sure about this one. Please check it."
        : "";
  say(result.text ? "Done" : "");
}
$("read").onclick = attempt(read);
language.onchange = attempt(async () => {
  await chrome.storage.local.set({ language: language.value });
  await read();
});
$("copy-text").onclick = attempt(async () => {
  await navigator.clipboard.writeText($<HTMLTextAreaElement>("text").value);
  return "Text copied";
});

// ---- Picture ----

$("copy").onclick = attempt(async () => {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": picture! })]);
  return "Picture copied";
});
$("save").onclick = () => {
  download(picture!, fileName(title, new Date(), "png"));
  say("Saved to Downloads");
};

/** A picture from a file, a paste or a drop. Redrawn as PNG so Copy and Save always work. */
async function useFile(file: File | null | undefined) {
  if (!file?.type.startsWith("image/")) throw new Error("That is not a picture.");
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("Chrome cannot open this kind of picture.");
  });
  const canvas = new OffscreenCanvas(image.width, image.height);
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  title = file.name.replace(/\.\w+$/, "") || "Picture";
  $("details").hidden = true;
  $("note").hidden = true;
  show(await canvas.convertToBlob({ type: "image/png" }), image.width, image.height);
  await read();
}
$<HTMLInputElement>("file").onchange = (e) => attempt(() => useFile((e.target as HTMLInputElement).files?.[0]))();
document.addEventListener("paste", (e) => {
  const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
  if (file) attempt(() => useFile(file))();
});
document.addEventListener("dragover", (e) => {
  e.preventDefault();
  $("drop").classList.add("over");
});
document.addEventListener("dragleave", () => $("drop").classList.remove("over"));
document.addEventListener("drop", (e) => {
  e.preventDefault();
  $("drop").classList.remove("over");
  attempt(() => useFile(e.dataTransfer?.files[0]))();
});

// ---- Start ----

const params = new URLSearchParams(location.search);
const note = (text: string) => {
  $("note").hidden = false;
  $("note").textContent = text;
};
const id = params.get("id");
const shot = id ? await loadShot(id) : undefined;
if (shot) {
  title = shot.title || "Picture";
  document.title = title;
  show(shot.picture, shot.width, shot.height);
  if (shot.note) note(shot.note);
  if (shot.info) showDetails(shot.info, shot);
  if (shot.readText) attempt(read)();
} else {
  $("drop").hidden = false;
  if (params.has("error")) {
    $("title").textContent = "The picture was not taken";
    note(params.get("error")!);
  } else if (id) note("This picture is no longer kept. Only the last five stay, until Chrome closes.");
}
document.body.dataset.ready = "true";
