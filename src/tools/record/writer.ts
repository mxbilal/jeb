import {
  canEncodeVideo,
  MediaStreamAudioTrackSource,
  MediaStreamVideoTrackSource,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  WebMOutputFormat,
} from "mediabunny";

/**
 * Writes the recording to a file inside the extension's own storage as it happens, so a long one does not fill
 * the memory. Chrome's simpler MediaRecorder makes MP4 files that QuickTime cannot open or cannot play past a
 * window resize, so Mediabunny writes the file instead.
 */
const FILE = "recording";
// Extensions may not start workers from generated code, so point Mediabunny at its worker file (copied by the build).
(globalThis as any)[Symbol.for("mediabunny:workerUrl")] = chrome.runtime.getURL("mediabunny.worker.js");

export async function startWriting(video: MediaStreamTrack, sound: MediaStreamTrack | undefined) {
  const folder = await navigator.storage.getDirectory();
  const handle = await folder.getFileHandle(FILE, { create: true }); // Replaces the last recording.
  const size = video.getSettings();
  // H.264 needs even numbers, and a window can have any size.
  const even = (n: number) => Math.max(2, n - (n % 2));
  const [width, height] = [even(size.width ?? 1920), even(size.height ?? 1080)];
  const mp4 = await canEncodeVideo("avc", { width, height });

  const output = new Output({
    format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(),
    target: new StreamTarget(await handle.createWritable(), { chunked: true }),
  });
  const pictures = new MediaStreamVideoTrackSource(video as MediaStreamVideoTrack, {
    codec: mp4 ? "avc" : "vp9",
    bitrate: 10_000_000,
    keyFrameInterval: 2,
    // When the recorded window changes size, fit it into the first size with bars around it.
    sizeChangeBehavior: "contain",
    transform: { width, height },
    // Mediabunny asks for "realtime", but on a Mac that mode can hold back every picture of a small window.
    onEncoderConfig: (config) => {
      config.latencyMode = "quality";
    },
  });
  output.addVideoTrack(pictures);
  const failures = [pictures.errorPromise];
  if (sound) {
    const audio = new MediaStreamAudioTrackSource(sound as MediaStreamAudioTrack, {
      codec: mp4 ? "aac" : "opus",
      bitrate: 128_000,
    });
    output.addAudioTrack(audio);
    failures.push(audio.errorPromise);
  }
  await output.start();

  return {
    extension: mp4 ? "mp4" : "webm",
    /** Rejects when Chrome cannot go on. Never resolves. */
    failed: Promise.race(failures),
    async finish(): Promise<File> {
      await output.finalize();
      const file = await handle.getFile();
      return new File([file], FILE, { type: mp4 ? "video/mp4" : "video/webm" });
    },
  };
}
