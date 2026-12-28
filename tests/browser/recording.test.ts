import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { type Jeb, pause, serve, startJeb, until } from "./jeb.ts";

/** Chrome's share window cannot be clicked by a test, so Chrome is told beforehand which tab to share. */
const page = `<!doctype html><title>Moving page</title><body style="margin:0;background:#0a0"><h1 id="n">0</h1>
  <script>let n=0;setInterval(()=>{document.getElementById("n").textContent=n++;document.body.style.background=n%2?"#0a0":"#a00"},100);
  const a=new AudioContext(),o=a.createOscillator();o.connect(a.destination);o.start()</script>`;
const args = [
  "--screen-info={1600x1000}",
  "--auto-select-tab-capture-source-by-title=Moving page",
  "--auto-accept-camera-and-microphone-capture",
  "--use-fake-device-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
];

async function record(jeb: Jeb, url: string, mic: boolean, during: (tab: import("playwright").Page) => Promise<unknown>) {
  const tab = await jeb.context.newPage();
  await tab.goto(url);
  // An odd size, because H.264 cannot store one and real windows often have one.
  await jeb.worker.evaluate(async () => {
    const win = (await chrome.windows.getAll()).find((w) => w.type === "normal")!;
    await chrome.windows.update(win.id!, { width: 901, height: 701 });
  });
  const popup = await jeb.clickJeb(tab);
  const [recorder] = await Promise.all([
    jeb.context.waitForEvent("page", (p) => p.url().includes("recorder.html")),
    popup.click("#record"),
  ]);
  await recorder.locator("body[data-ready]").waitFor();
  if (mic) await recorder.locator("#mic").check();
  await recorder.click("#start");
  await until(async () => (await recorder.locator("#running").isVisible()) || (await recorder.locator("#status").innerText()), "the start");
  assert.equal(await recorder.locator("#status").innerText(), "");
  await during(tab);
  return { tab, recorder };
}

function look(path: string) {
  const out = execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=codec_name,codec_type,width,height,nb_read_frames:format=duration", "-of", "json", path]);
  const { streams, format } = JSON.parse(String(out));
  const kind = (type: string) => streams.find((s: { codec_type: string }) => s.codec_type === type);
  return { video: kind("video"), audio: kind("audio"), duration: Number(format.duration) };
}

test("record a tab with sound and microphone, stop from the popup, save a playable file", async () => {
  const site = await serve({ "/": page });
  const jeb = await startJeb({ args });
  try {
    const { tab, recorder } = await record(jeb, site.url("/"), true, () => pause(3000));
    const popup = await jeb.clickJeb(tab);
    assert.match(await popup.text(), /Recording 0:0[2-9]/);
    await popup.click("#stop");
    await recorder.locator("#done").waitFor();
    assert.equal(await jeb.worker.evaluate(async () => (await chrome.storage.session.get("recordingSince")).recordingSince), null);
    const [file] = await Promise.all([recorder.waitForEvent("download"), recorder.click("#save")]);
    assert.match(file.suggestedFilename(), /^Recording \d{4}-\d\d-\d\d \d\d\.\d\d\.(mp4|webm)$/);
    const seen = look(await file.path());
    console.log(file.suggestedFilename().split(".").pop(), JSON.stringify(seen));
    assert.ok(Number(seen.video.nb_read_frames) > 50, "has moving pictures");
    assert.ok(seen.audio, "has sound");
    execFileSync("ffmpeg", ["-v", "error", "-xerror", "-i", await file.path(), "-f", "null", "-"]); // Throws on a broken file.
    if (process.env.JEB_KEEP) await file.saveAs(`${process.env.JEB_KEEP}/${file.suggestedFilename()}`);
    assert.deepEqual(jeb.problems, []);
  } finally {
    await jeb.close();
    site.close();
  }
});

test("a still page keeps its full length, and a resized window stays in one picture size", async () => {
  const still = "<!doctype html><title>Moving page</title><body style='background:#0a0'>Still";
  const site = await serve({ "/": still });
  const jeb = await startJeb({ args });
  try {
    const began = Date.now();
    const { recorder } = await record(jeb, site.url("/"), false, async () => {
      await pause(2500);
      await jeb.worker.evaluate(async () => {
        const win = (await chrome.windows.getAll()).find((w) => w.type === "normal")!;
        await chrome.windows.update(win.id!, { width: 650, height: 700 });
      });
      await pause(2500);
    });
    await recorder.evaluate(() => document.getElementById("stop")!.click());
    await recorder.locator("#done").waitFor();
    const [file] = await Promise.all([recorder.waitForEvent("download"), recorder.click("#save")]);
    const seen = look(await file.path());
    console.log(JSON.stringify(seen), `clock ${Date.now() - began} ms`);
    assert.ok(seen.duration > 4.9, "nothing was lost at the end");
    assert.ok(Number(seen.video.nb_read_frames) > 60, "steady pictures");
    execFileSync("ffmpeg", ["-v", "error", "-xerror", "-i", await file.path(), "-f", "null", "-"]);
    if (process.env.JEB_KEEP) await file.saveAs(`${process.env.JEB_KEEP}/resized.${file.suggestedFilename().split(".").pop()}`);
    assert.deepEqual(jeb.problems, []);
  } finally {
    await jeb.close();
    site.close();
  }
});

test("closing the recorded tab ends the recording and keeps it", async () => {
  const site = await serve({ "/": page });
  const jeb = await startJeb({ args });
  try {
    const { recorder } = await record(jeb, site.url("/"), false, async (tab) => {
      await pause(1500);
      await tab.close();
    });
    await recorder.locator("#done").waitFor();
    assert.match(await recorder.locator("#size").innerText(), /MB/);
  } finally {
    await jeb.close();
    site.close();
  }
});
