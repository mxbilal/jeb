/** Makes a picture easier to read: grey, dark text on light, and big enough. */

const MAX_PIXELS = 12_000_000;

/** Screen text is small for a reader made for scanned paper, so enlarge it, but stay inside memory. */
export function readingScale(width: number, height: number): number {
  const wanted = width < 1000 ? 3 : width < 2000 ? 2 : 1;
  return Math.max(0.25, Math.min(wanted, Math.sqrt(MAX_PIXELS / (width * height))));
}

/** Changes RGBA pixels in place. Light text on a dark page is turned around. */
export function toInk(pixels: Uint8ClampedArray) {
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const grey = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    pixels[i] = grey;
    sum += pixels[i];
  }
  const dark = sum / (pixels.length / 4) < 128;
  for (let i = 0; i < pixels.length; i += 4) {
    const grey = dark ? 255 - pixels[i] : pixels[i];
    pixels[i] = pixels[i + 1] = pixels[i + 2] = grey;
    pixels[i + 3] = 255;
  }
}

export async function prepare(picture: Blob): Promise<Blob> {
  const image = await createImageBitmap(picture);
  const scale = readingScale(image.width, image.height);
  // A white edge helps when letters touch the side of the selection.
  const edge = 20;
  const w = Math.round(image.width * scale);
  const h = Math.round(image.height * scale);
  const inner = new OffscreenCanvas(w, h);
  const paint = inner.getContext("2d", { willReadFrequently: true })!;
  paint.fillStyle = "#fff";
  paint.fillRect(0, 0, w, h);
  paint.imageSmoothingQuality = "high";
  paint.drawImage(image, 0, 0, w, h);
  const data = paint.getImageData(0, 0, w, h);
  toInk(data.data);
  paint.putImageData(data, 0, 0);

  const page = new OffscreenCanvas(w + edge * 2, h + edge * 2);
  const out = page.getContext("2d")!;
  out.fillStyle = "#fff";
  out.fillRect(0, 0, page.width, page.height);
  out.drawImage(inner, edge, edge);
  return page.convertToBlob({ type: "image/png" });
}
