import type { Landmark, LabelMap, Pose } from "./types";
import { SegClass } from "./types";

export interface Vec2 {
  x: number;
  y: number;
}

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const round = (v: number, dp = 3) => Math.round(v * 10 ** dp) / 10 ** dp;

/** Convert a normalized landmark to pixel space so ratios respect the image aspect. */
export function px(l: Landmark, w: number, h: number): Vec2 {
  return { x: l.x * w, y: l.y * h };
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function mid(a: Vec2, b: Vec2): Vec2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Interior angle at vertex b (degrees) of the polyline a-b-c. */
export function angleAt(a: Vec2, b: Vec2, c: Vec2): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1);
  return (Math.acos(clamp(cos, -1, 1)) * 180) / Math.PI;
}

/** Euler angles (degrees) from a column-major 4x4 transform (MediaPipe facialTransformationMatrixes). */
export function poseFromMatrix(m: ArrayLike<number>): Pose {
  // Rotation part (column-major): r00=m[0] r10=m[1] r20=m[2] r01=m[4] r11=m[5] r21=m[6] r02=m[8] r12=m[9] r22=m[10]
  const r20 = m[2] ?? 0;
  const r21 = m[6] ?? 0;
  const r22 = m[10] ?? 1;
  const r10 = m[1] ?? 0;
  const r00 = m[0] ?? 1;
  const yaw = Math.asin(clamp(-r20, -1, 1));
  const pitch = Math.atan2(r21, r22);
  const roll = Math.atan2(r10, r00);
  const deg = (r: number) => (r * 180) / Math.PI;
  return { yaw: deg(yaw), pitch: deg(pitch), roll: deg(roll) };
}

/**
 * Landmark-only pose fallback (works on uploads where no transform matrix is available).
 * Yaw from nose-tip offset between the cheek extremes; roll from the eye line; pitch from
 * nose-tip height between eye line and chin.
 */
export function estimatePose(lm: Landmark[], w: number, h: number): Pose {
  const g = (i: number) => px(lm[i]!, w, h);
  const leftCheek = g(234); // image-left
  const rightCheek = g(454); // image-right
  const nose = g(1);
  const span = rightCheek.x - leftCheek.x || 1;
  const r = (nose.x - leftCheek.x) / span - 0.5; // -0.5..0.5
  const yaw = (Math.asin(clamp(r * 2, -1, 1)) * 180) / Math.PI;
  const eyeL = g(33);
  const eyeR = g(263);
  const roll = (Math.atan2(eyeR.y - eyeL.y, eyeR.x - eyeL.x) * 180) / Math.PI;
  const eyeMid = mid(eyeL, eyeR);
  const chin = g(152);
  const t = (nose.y - eyeMid.y) / (chin.y - eyeMid.y || 1); // ~0.42 when level
  const pitch = (t - 0.42) * 120;
  return { yaw, pitch, roll };
}

// ---------------------------------------------------------------------------
// Label maps
// ---------------------------------------------------------------------------
export function encodeLabelMap(labels: ArrayLike<number>, width: number, height: number): LabelMap {
  const rle: number[] = [];
  let prev = labels[0] ?? 0;
  let run = 0;
  for (let i = 0; i < width * height; i++) {
    const v = labels[i] ?? 0;
    if (v === prev && run < 65535) run++;
    else {
      rle.push(prev, run);
      prev = v;
      run = 1;
    }
  }
  rle.push(prev, run);
  return { width, height, rle };
}

export function decodeLabelMap(map: LabelMap): Uint8Array {
  const out = new Uint8Array(map.width * map.height);
  let o = 0;
  for (let i = 0; i < map.rle.length; i += 2) {
    const v = map.rle[i]!;
    const n = map.rle[i + 1]!;
    out.fill(v, o, o + n);
    o += n;
  }
  return out;
}

/** Downsample a full-resolution category mask to a small label map (nearest neighbour). */
export function downsampleLabels(
  src: ArrayLike<number>,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Uint8Array {
  const out = new Uint8Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / dw));
      out[y * dw + x] = src[sy * sw + sx] ?? 0;
    }
  }
  return out;
}

export class Grid {
  constructor(
    readonly w: number,
    readonly h: number,
    readonly data: Uint8Array,
  ) {}
  static from(map: LabelMap) {
    return new Grid(map.width, map.height, decodeLabelMap(map));
  }
  at(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return SegClass.Background;
    return this.data[y * this.w + x]!;
  }
  is(x: number, y: number, ...classes: SegClass[]) {
    return classes.includes(this.at(x, y));
  }
  count(...classes: SegClass[]): number {
    let n = 0;
    for (let i = 0; i < this.data.length; i++) if (classes.includes(this.data[i]!)) n++;
    return n;
  }
  /** Bounding box of the given classes, or null. */
  bbox(...classes: SegClass[]) {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        if (classes.includes(this.at(x, y))) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
    return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
  }
  /** Leftmost / rightmost x of a class set on a row, or null. */
  rowExtent(y: number, ...classes: SegClass[]) {
    let lo = -1,
      hi = -1;
    for (let x = 0; x < this.w; x++)
      if (classes.includes(this.at(x, y))) {
        if (lo < 0) lo = x;
        hi = x;
      }
    return lo < 0 ? null : { lo, hi };
  }
}
