import type { Request } from "../../messages.ts";
import { download, fileName } from "../../shot/files.ts";
import { timeText } from "./format.ts";
import { startWriting } from "./writer.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const say = (text: string, bad = false) => {
  $("status").textContent = text;
  $("status").classList.toggle("bad", bad);
};
const tell = (message: Request) => chrome.runtime.sendMessage(message).catch(() => {});
const view = (name: "setup" | "running" | "done") => {
  for (const id of ["setup", "running", "done"]) $(id).hidden = id !== name;
};

let stop: (() => void) | null = null;
let finished: { file: File; name: string; saved: boolean } | null = null;

/** Joins the sound of the tab and the microphone into one track, because a recording can hold only one. */
function mixSound(streams: MediaStream[]) {
  const withSound = streams.filter((s) => s.getAudioTracks().length);
  if (!withSound.length) return { tracks: [] as MediaStreamTrack[], close: () => {} };
  const audio = new AudioContext();
  const out = audio.createMediaStreamDestination();
  for (const stream of withSound) audio.createMediaStreamSource(stream).connect(out);
  return { tracks: out.stream.getAudioTracks(), close: () => void audio.close() };
}

async function start() {
  say("");
  const surface = document.querySelector<HTMLInputElement>("input[name=source]:checked")!.value;
  const wantSound = $<HTMLInputElement>("sound").checked;
  const wantMic = $<HTMLInputElement>("mic").checked;

  // Asked first, so a refused microphone does not waste a chosen screen.
  let mic: MediaStream | null = null;
  if (wantMic) {
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return say("The microphone is blocked. Allow it for this window, or switch it off.", true);
    }
  }

  let screen: MediaStream;
  try {
    screen = await navigator.mediaDevices.getDisplayMedia({
      // Sharper than Chrome's own default, which stops at the size of the screen in points.
      video: { displaySurface: surface, frameRate: { ideal: 30, max: 60 }, width: { max: 2880 }, height: { max: 1800 } },
      audio: wantSound,
      systemAudio: "include",
      monitorTypeSurfaces: "include",
      surfaceSwitching: "exclude",
    } as DisplayMediaStreamOptions);
  } catch (error) {
    for (const track of mic?.getTracks() ?? []) track.stop();
    const { name, message } = error as Error;
    // On a Mac the same error means either "Cancel" or "Chrome may not record the screen".
    return say(
      name === "NotAllowedError" && !/system/i.test(message)
        ? "Nothing was chosen."
        : "The Mac did not allow it. Open System Settings, Privacy & Security, Screen Recording, and switch Chrome on.",
      true,
    );
  }

  const [video] = screen.getVideoTracks();
  const streams = [screen, ...(mic ? [mic] : [])];
  const sound = mixSound(streams);
  const began = Date.now();
  const recording = await startWriting(video, sound.tracks[0]).catch((error) => {
    for (const stream of streams) for (const track of stream.getTracks()) track.stop();
    sound.close();
    throw error;
  });
  const clock = setInterval(() => {
    $("time").textContent = timeText(Date.now() - began);
  }, 500);

  const end = async (failure?: unknown) => {
    if (!stop) return; // Already ending.
    stop = null;
    const length = timeText(Date.now() - began);
    clearInterval(clock);
    video.onended = null;
    say("Finishing the file");
    const file = await recording.finish().catch((error) => {
      failure ??= error;
      return null;
    });
    for (const stream of streams) for (const track of stream.getTracks()) track.stop();
    sound.close();
    await tell({ type: "recording", on: false });
    const win = await chrome.windows.getCurrent();
    await chrome.windows.update(win.id!, { state: "normal", focused: true });
    const reason = failure instanceof Error ? failure.message : failure;
    if (!file?.size) {
      view("setup");
      return say(`The recording failed. ${reason ?? "Please try again."}`, true);
    }
    finished = { file, name: fileName("Recording", new Date(began), recording.extension), saved: false };
    $<HTMLVideoElement>("video").src = URL.createObjectURL(file);
    $("size").textContent = `${length}, ${(file.size / 1e6).toFixed(1)} MB, ${recording.extension.toUpperCase()}`;
    say(reason ? `Stopped early. ${reason}` : "", Boolean(reason));
    view("done");
  };
  stop = () => void end();
  recording.failed.catch(end);
  // Also fires when you press "Stop sharing" in Chrome's own bar or close the recorded tab.
  video.onended = () => void end();

  const noSound = wantSound && !screen.getAudioTracks().length;
  $("what").textContent = noSound
    ? "Recording without the tab or computer sound, because it was not shared"
    : "Recording";
  view("running");
  await tell({ type: "recording", on: true });
  // Out of the way, unless this is the only place that says the sound is missing.
  if (!noSound) {
    const win = await chrome.windows.getCurrent();
    await chrome.windows.update(win.id!, { state: "minimized" });
  }
}

$("start").onclick = async () => {
  const button = $<HTMLButtonElement>("start");
  button.disabled = true;
  await start().catch((error) => say(String((error as Error).message ?? error), true));
  button.disabled = false;
};
$("stop").onclick = () => stop?.();
$("save").onclick = () => {
  download(finished!.file, finished!.name);
  finished!.saved = true;
  say("Saved to Downloads");
};
$("again").onclick = () => {
  if (finished && !finished.saved && !confirm("This recording is not saved. Record again anyway?")) return;
  URL.revokeObjectURL($<HTMLVideoElement>("video").src);
  finished = null;
  $("time").textContent = "";
  say("");
  view("setup");
};
chrome.runtime.onMessage.addListener((message: Request) => {
  if (message.type === "stop-recording") stop?.();
});
addEventListener("beforeunload", (e) => {
  if (stop || (finished && !finished.saved)) e.preventDefault();
});
addEventListener("pagehide", () => stop && tell({ type: "recording", on: false }));
document.body.dataset.ready = "true";
