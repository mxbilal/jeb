/** Pure maths for stitched pictures. All input is in page pixels; `ratio` turns it into screen pixels. */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const steps = (from: number, length: number, window: number) => {
  const out: number[] = [];
  for (let at = from; at < from + length - 0.5; at += window) out.push(at);
  return out;
};

/** Where to scroll so that windows of size `view` cover `clip`. */
export function planTiles(clip: Box, view: Box): { x: number; y: number }[] {
  return steps(clip.y, clip.h, view.h).flatMap((y) => steps(clip.x, clip.w, view.w).map((x) => ({ x, y })));
}

export interface Draw {
  /** In the captured picture. */
  from: { x: number; y: number };
  /** In the finished picture. */
  to: { x: number; y: number };
  w: number;
  h: number;
}

/**
 * Which part of one capture goes where. `wanted` is the tile we asked for and `scroll` is where the page
 * really stopped, which differs at the end of a page. Edges are rounded the same way for every tile,
 * so tiles meet without a seam and nothing is resized.
 */
export function placeTile(clip: Box, view: Box, wanted: { x: number; y: number }, scroll: { x: number; y: number }, ratio: number): Draw | null {
  const left = Math.max(clip.x, wanted.x, scroll.x);
  const top = Math.max(clip.y, wanted.y, scroll.y);
  const right = Math.min(clip.x + clip.w, wanted.x + view.w, scroll.x + view.w);
  const bottom = Math.min(clip.y + clip.h, wanted.y + view.h, scroll.y + view.h);
  if (right <= left || bottom <= top) return null;
  const px = (n: number) => Math.round(n * ratio);
  const to = { x: px(left - clip.x), y: px(top - clip.y) };
  return {
    from: { x: px(left - scroll.x + view.x), y: px(top - scroll.y + view.y) },
    to,
    w: px(right - clip.x) - to.x,
    h: px(bottom - clip.y) - to.y,
  };
}

const MAX_SIDE = 65_535;
const MAX_AREA = 180_000_000;

/** Below 1 when the finished picture would be bigger than Chrome can hold. */
export function fitScale(w: number, h: number): number {
  return Math.min(1, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_AREA / (w * h)));
}
