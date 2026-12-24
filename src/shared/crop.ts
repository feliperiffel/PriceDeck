/** Part of a photo, in fractions of its width and height. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const WHOLE: Rect = { x: 0, y: 0, width: 1, height: 1 };

/** The sides being dragged: -1 for left or top, 1 for right or bottom. Two zeros move the whole frame. */
export interface Grip {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

/** Finds what a finger holds. reach is how far from a side it still counts. Null when it is outside the frame. */
export function findGrip(frame: Rect, point: { x: number; y: number }, reach: { x: number; y: number }): Grip | null {
  const x = side(point.x, frame.x, frame.width, reach.x);
  const y = side(point.y, frame.y, frame.height, reach.y);
  return x === null || y === null ? null : { x, y };
}

function side(point: number, start: number, length: number, reach: number): Grip['x'] | null {
  const before = point - start;
  const after = start + length - point;
  if (before < -reach || after < -reach) return null;
  if (Math.min(before, after) > Math.min(reach, length / 3)) return 0;
  return before < after ? -1 : 1;
}

/** The frame after a drag. It never leaves the photo nor gets smaller than min. */
export function dragFrame(frame: Rect, grip: Grip, moved: { x: number; y: number }, min: { x: number; y: number }): Rect {
  const moving = grip.x === 0 && grip.y === 0;
  const [x, width] = dragSide(frame.x, frame.width, grip.x, moved.x, min.x, moving);
  const [y, height] = dragSide(frame.y, frame.height, grip.y, moved.y, min.y, moving);
  return { x, y, width, height };
}

function dragSide(start: number, length: number, grip: number, moved: number, min: number, moving: boolean): [number, number] {
  const end = start + length;
  const smallest = Math.min(min, length);
  if (grip < 0) {
    const next = clamp(start + moved, 0, end - smallest);
    return [next, end - next];
  }
  if (grip > 0) return [start, clamp(end + moved, start + smallest, 1) - start];
  return [moving ? clamp(start + moved, 0, 1 - length) : start, length];
}

/** The same part of the photo after it turns 90° clockwise. */
export function turnFrame({ x, y, width, height }: Rect): Rect {
  return { x: Math.max(0, 1 - y - height), y: x, width: height, height: width };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
