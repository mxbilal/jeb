import { createWorker, OEM } from "tesseract.js";
import { prepare } from "./prepare.ts";

export type Language = "eng" | "urd" | "eng+urd";

/** Reads text with Tesseract. The reader and both languages are files inside this extension. */
export async function readText(picture: Blob, language: Language, onProgress: (percent: number) => void) {
  const file = (path: string) => chrome.runtime.getURL(`ocr/${path}`);
  const worker = await createWorker(language.split("+"), OEM.LSTM_ONLY, {
    workerPath: file("worker.min.js"),
    corePath: file("core.wasm.js"),
    langPath: chrome.runtime.getURL("ocr"),
    workerBlobURL: false,
    cacheMethod: "none",
    logger: (m) => m.status === "recognizing text" && onProgress(Math.round(m.progress * 100)),
  });
  try {
    const { data } = await worker.recognize(await prepare(picture));
    return { text: data.text.trim(), confidence: data.confidence };
  } finally {
    await worker.terminate();
  }
}
