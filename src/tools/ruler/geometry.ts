/** Pure maths for the ruler. Everything is in window pixels. */

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Sides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Length in pixels. */
  value: number;
}

/** The box made smaller by `s` on each side. */
export const inset = (box: Rect, s: Sides): Rect => ({
  left: box.left + s.left,
  top: box.top + s.top,
  right: box.right - s.right,
  bottom: box.bottom - s.bottom,
});

/** The four bands around a box: top, right, bottom, left. This is how margin and padding are painted. */
export function strips(box: Rect, s: Sides): Rect[] {
  const [top, right, bottom, left] = [s.top, s.right, s.bottom, s.left].map((n) => Math.max(0, n));
  return [
    { left: box.left - left, right: box.right + right, top: box.top - top, bottom: box.top },
    { left: box.right, right: box.right + right, top: box.top, bottom: box.bottom },
    { left: box.left - left, right: box.right + right, top: box.bottom, bottom: box.bottom + bottom },
    { left: box.left - left, right: box.left, top: box.top, bottom: box.bottom },
  ];
}

/** Where on the other axis to draw a line: the middle of the shared part, or the middle of `b` when nothing is shared. */
function lane(a1: number, a2: number, b1: number, b2: number) {
  const [from, to] = [Math.max(a1, b1), Math.min(a2, b2)];
  return from < to ? (from + to) / 2 : (b1 + b2) / 2;
}

/** One axis: a gap when the boxes are apart, else how far each pair of edges is from each other. */
function along(a1: number, a2: number, b1: number, b2: number): [number, number][] {
  if (b1 >= a2) return [[a2, b1]];
  if (b2 <= a1) return [[b2, a1]];
  return [
    [Math.min(a1, b1), Math.max(a1, b1)],
    [Math.min(a2, b2), Math.max(a2, b2)],
  ];
}

/** The lines a design tool draws between a selected box and the one under the mouse. */
export function distances(a: Rect, b: Rect): Segment[] {
  const y = lane(a.top, a.bottom, b.top, b.bottom);
  const x = lane(a.left, a.right, b.left, b.right);
  return [
    ...along(a.left, a.right, b.left, b.right).map(([x1, x2]) => ({ x1, y1: y, x2, y2: y, value: x2 - x1 })),
    ...along(a.top, a.bottom, b.top, b.bottom).map(([y1, y2]) => ({ x1: x, y1, x2: x, y2, value: y2 - y1 })),
  ].filter((s) => s.value >= 0.5);
}

/** 12.00 becomes "12", 12.5 stays "12.5". */
export const px = (n: number) => String(Math.round(n * 10) / 10);
