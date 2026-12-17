/**
 * Real-time capture quality validation.
 *
 * Runs on every analysed preview frame on-device (~8 fps on a mid-range phone) and again,
 * identically, on uploaded files. Inputs are a small downscaled RGBA frame (~192px wide),
 * the per-pixel segmentation labels at the same resolution, and optional face landmarks/pose.
 * Pure functions: no DOM, so it runs in the browser, React Native (via a frame processor) or Node.
 *
 * Thresholds are first-pass values tuned on a ~192px working resolution. They live in
 * QUALITY_THRESHOLDS so they can be recalibrated from logged `value`s without code changes.
 */
import type { Angle, Landmark, Pose, QualityCheck, QualityCheckId, QualityReport } from "../types";
import { SegClass } from "../types";
import { Grid, estimatePose } from "../geometry";
import { ANGLE_SPECS, poseCorrection } from "./guidance";

export interface FrameSample {
  width: number;
  height: number;
  /** RGBA bytes, length = width*height*4. */
  rgba: ArrayLike<number>;
}

export interface QualityInput {
  angle: Angle;
  frame: FrameSample;
  /** Segmentation labels at frame resolution (SegClass values). */
  labels?: ArrayLike<number>;
  landmarks?: Landmark[];
  pose?: Pose;
}

export const QUALITY_THRESHOLDS = {
  sharpness: { fail: 18, warn: 35 }, // variance of Laplacian inside head box
  exposure: { dark: 70, bright: 200, clipped: 0.12 },
  imbalance: { warn: 0.22, fail: 0.38 }, // |L-R|/mean across the face
  backlight: 55, // background mean minus face mean
  background: { warn: 30, fail: 48 }, // luminance std-dev of background pixels
  contrast: 18, // hair vs background luminance gap
  headHeight: { tooSmall: 0.075, tooBig: 0.3 }, // head box height / frame height
  centered: 0.17, // max |head centre x - 0.5|
} as const;

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

export function toGray(frame: FrameSample): Float32Array {
  const { width, height, rgba } = frame;
  const out = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) out[i] = luma(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!);
  return out;
}

/** Variance of the 4-neighbour Laplacian inside a box: the standard focus/blur measure. */
export function laplacianVariance(
  gray: Float32Array,
  w: number,
  h: number,
  box = { minX: 1, minY: 1, maxX: w - 2, maxY: h - 2 },
): number {
  let sum = 0,
    sum2 = 0,
    n = 0;
  const x0 = Math.max(1, box.minX),
    x1 = Math.min(w - 2, box.maxX);
  const y0 = Math.max(1, box.minY),
    y1 = Math.min(h - 2, box.maxY);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      const l = gray[i - 1]! + gray[i + 1]! + gray[i - w]! + gray[i + w]! - 4 * gray[i]!;
      sum += l;
      sum2 += l * l;
      n++;
    }
  if (!n) return 0;
  const mean = sum / n;
  return sum2 / n - mean * mean;
}

function stats(values: number[]) {
  if (!values.length) return { mean: 0, std: 0, n: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const v = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  return { mean, std: Math.sqrt(v), n: values.length };
}

const check = (id: QualityCheckId, severity: QualityCheck["severity"], prompt: string, value?: number): QualityCheck => ({
  id,
  severity,
  prompt: severity === "pass" ? "" : prompt,
  value: value === undefined ? undefined : Math.round(value * 1000) / 1000,
});

/** Which way the head is facing, from segmentation alone (works when landmarks can't lock on). */
export function facingFromLabels(grid: Grid): {
  facing: Angle | "none";
  offset: number;
  faceFraction: number;
} {
  const head = grid.bbox(SegClass.Hair, SegClass.FaceSkin);
  if (!head) return { facing: "none", offset: 0, faceFraction: 0 };
  let hx = 0,
    hn = 0,
    fx = 0,
    fn = 0;
  for (let y = head.minY; y <= head.maxY; y++)
    for (let x = head.minX; x <= head.maxX; x++) {
      const c = grid.at(x, y);
      if (c === SegClass.Hair || c === SegClass.FaceSkin) {
        hx += x;
        hn++;
      }
      if (c === SegClass.FaceSkin) {
        fx += x;
        fn++;
      }
    }
  const width = head.maxX - head.minX + 1;
  const faceFraction = fn / Math.max(1, hn);
  if (faceFraction < 0.06) return { facing: "back", offset: 0, faceFraction };
  const offset = (fx / Math.max(1, fn) - hx / Math.max(1, hn)) / width;
  // Face skin pulled toward image-left ⇒ nose points image-left ⇒ subject shows their LEFT side.
  if (offset < -0.09) return { facing: "left", offset, faceFraction };
  if (offset > 0.09) return { facing: "right", offset, faceFraction };
  return { facing: "front", offset, faceFraction };
}

const PRIORITY: QualityCheckId[] = [
  "face_detected",
  "framing",
  "pose",
  "exposure",
  "lighting_balance",
  "obstruction",
  "sharpness",
  "background",
];

export function assessQuality(input: QualityInput): QualityReport {
  const { angle, frame } = input;
  const { width: w, height: h } = frame;
  const spec = ANGLE_SPECS[angle];
  const T = QUALITY_THRESHOLDS;
  const gray = toGray(frame);
  const grid = input.labels ? new Grid(w, h, Uint8Array.from(input.labels)) : null;
  const checks: QualityCheck[] = [];

  // 1. Subject present -------------------------------------------------------
  const head = grid?.bbox(SegClass.Hair, SegClass.FaceSkin) ?? null;
  const facing = grid ? facingFromLabels(grid) : null;
  const needsFace = angle === "front";
  const subjectFound = needsFace ? !!input.landmarks?.length : !!head;
  checks.push(
    check(
      "face_detected",
      subjectFound ? "pass" : "fail",
      needsFace ? "We can't see your face — look straight at the camera" : "Step into the frame",
    ),
  );
  if (!subjectFound) return finalize(angle, checks);

  // 2. Framing ----------------------------------------------------------------
  if (head) {
    const hh = (head.maxY - head.minY + 1) / h;
    const cx = (head.minX + head.maxX) / 2 / w;
    if (hh > T.headHeight.tooBig)
      checks.push(check("framing", "fail", "Too close — step back to about 5 ft (1.5 m)", hh));
    else if (hh < T.headHeight.tooSmall) checks.push(check("framing", "fail", "Too far — step a little closer", hh));
    else if (head.minY < 2) checks.push(check("framing", "fail", "Top of your head is cut off — lower the camera or step back", hh));
    else if (Math.abs(cx - 0.5) > T.centered)
      checks.push(check("framing", "warn", "Shift toward the centre of the frame", cx));
    else checks.push(check("framing", "pass", "", hh));
  }

  // 3. Pose -------------------------------------------------------------------
  const pose = input.pose ?? (input.landmarks?.length ? estimatePose(input.landmarks, w, h) : undefined);
  if (angle === "front" && pose) {
    const fix = poseCorrection(angle, pose);
    checks.push(check("pose", fix.severity, fix.prompt, pose.yaw));
  } else if (angle !== "front") {
    // Profiles/back: trust landmark yaw while it's available, otherwise segmentation facing.
    if (pose && input.landmarks?.length && Math.abs(pose.yaw) < 70 && angle !== "back") {
      const fix = poseCorrection(angle, pose);
      checks.push(check("pose", fix.severity, fix.prompt, pose.yaw));
    } else if (facing) {
      const ok = facing.facing === angle;
      checks.push(check("pose", ok ? "pass" : "fail", spec.turnPrompt, facing.offset));
    }
  }

  // 4. Exposure & lighting ------------------------------------------------------
  const faceBox = landmarkBox(input.landmarks, w, h) ?? head;
  if (faceBox) {
    const vals: number[] = [];
    let clipped = 0;
    for (let y = faceBox.minY; y <= faceBox.maxY; y++)
      for (let x = faceBox.minX; x <= faceBox.maxX; x++) {
        if (grid && !grid.is(x, y, SegClass.FaceSkin, SegClass.Hair)) continue;
        const v = gray[y * w + x]!;
        vals.push(v);
        if (v > 250 || v < 5) clipped++;
      }
    const s = stats(vals);
    const clipFrac = clipped / Math.max(1, s.n);
    // Hair-only views (back) and darker hair/skin are naturally lower-luminance: the floor is
    // deliberately forgiving so deep skin tones aren't nagged to "add light" that isn't needed.
    const darkFloor = angle === "back" ? T.exposure.dark - 35 : T.exposure.dark - 15;
    if (s.mean < darkFloor)
      checks.push(check("exposure", s.mean < darkFloor - 25 ? "fail" : "warn", "Too dark — face a window or turn on a light", s.mean));
    else if (s.mean > T.exposure.bright || clipFrac > T.exposure.clipped)
      checks.push(check("exposure", "fail", "Too bright — move out of direct sunlight", s.mean));
    else checks.push(check("exposure", "pass", "", s.mean));

    if (grid) {
      const bg: number[] = [];
      for (let i = 0; i < w * h; i++) if (grid.data[i] === SegClass.Background) bg.push(gray[i]!);
      const bgS = stats(bg);
      if (bgS.n > w * h * 0.15 && bgS.mean - s.mean > T.backlight && bgS.mean > 200)
        checks.push(check("lighting_balance", "fail", "Light is behind you — turn around to face the light", bgS.mean - s.mean));
    }
    if (angle === "front" && !checks.some((c) => c.id === "lighting_balance")) {
      const midX = Math.round((faceBox.minX + faceBox.maxX) / 2);
      const L: number[] = [],
        R: number[] = [];
      for (let y = faceBox.minY; y <= faceBox.maxY; y++)
        for (let x = faceBox.minX; x <= faceBox.maxX; x++) {
          if (grid && !grid.is(x, y, SegClass.FaceSkin)) continue;
          (x < midX ? L : R).push(gray[y * w + x]!);
        }
      const l = stats(L).mean,
        r = stats(R).mean;
      const imb = Math.abs(l - r) / Math.max(1, (l + r) / 2);
      const sev = imb > T.imbalance.fail ? "fail" : imb > T.imbalance.warn ? "warn" : "pass";
      checks.push(check("lighting_balance", sev, "Harsh shadow on one side — face the light source directly", imb));
    }
  }

  // 5. Sharpness ----------------------------------------------------------------
  const sharpBox = faceBox ?? { minX: 1, minY: 1, maxX: w - 2, maxY: h - 2 };
  const lv = laplacianVariance(gray, w, h, sharpBox);
  checks.push(
    check(
      "sharpness",
      lv < T.sharpness.fail ? "fail" : lv < T.sharpness.warn ? "warn" : "pass",
      "Image is blurry — hold still or prop the phone up",
      lv,
    ),
  );

  // 6. Background ---------------------------------------------------------------
  if (grid) {
    const bg: number[] = [];
    const hairVals: number[] = [];
    for (let i = 0; i < w * h; i++) {
      if (grid.data[i] === SegClass.Background) bg.push(gray[i]!);
      else if (grid.data[i] === SegClass.Hair) hairVals.push(gray[i]!);
    }
    const bgS = stats(bg);
    const hairS = stats(hairVals);
    if (bgS.n > 50) {
      if (bgS.std > T.background.fail)
        checks.push(check("background", "fail", "Busy background — stand in front of a plain wall", bgS.std));
      else if (hairS.n > 30 && Math.abs(hairS.mean - bgS.mean) < T.contrast)
        checks.push(
          check(
            "background",
            "warn",
            hairS.mean < 110 ? "Your hair blends into the wall — try a lighter background" : "Your hair blends into the wall — try a darker background",
            Math.abs(hairS.mean - bgS.mean),
          ),
        );
      else if (bgS.std > T.background.warn) checks.push(check("background", "warn", "Background is a bit busy — a plain wall works best", bgS.std));
      else checks.push(check("background", "pass", "", bgS.std));
    }

    // 7. Obstruction (hat heuristic): "other" class sitting on top of the head.
    if (head) {
      let other = 0,
        total = 0;
      const y1 = head.minY + Math.round((head.maxY - head.minY) * 0.25);
      for (let y = Math.max(0, head.minY - 2); y < y1; y++)
        for (let x = head.minX; x <= head.maxX; x++) {
          total++;
          if (grid.at(x, y) === SegClass.Other) other++;
        }
      const frac = other / Math.max(1, total);
      checks.push(check("obstruction", frac > 0.18 ? "fail" : "pass", "Remove your hat so we can see your hair", frac));
    }
  }

  return finalize(angle, checks);
}

function landmarkBox(lm: Landmark[] | undefined, w: number, h: number) {
  if (!lm?.length) return null;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of lm) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return {
    minX: Math.max(0, Math.floor(minX * w)),
    minY: Math.max(0, Math.floor(minY * h)),
    maxX: Math.min(w - 1, Math.ceil(maxX * w)),
    maxY: Math.min(h - 1, Math.ceil(maxY * h)),
  };
}

function finalize(angle: Angle, checks: QualityCheck[]): QualityReport {
  const ordered = [...checks].sort((a, b) => PRIORITY.indexOf(a.id) - PRIORITY.indexOf(b.id));
  const fail = ordered.find((c) => c.severity === "fail");
  const warn = ordered.find((c) => c.severity === "warn");
  const weights = { pass: 1, warn: 0.6, fail: 0 } as const;
  const score = ordered.length ? ordered.reduce((a, c) => a + weights[c.severity], 0) / ordered.length : 0;
  return {
    angle,
    ok: !fail,
    checks: ordered,
    primaryPrompt: fail?.prompt ?? warn?.prompt ?? null,
    score: Math.round(score * 100) / 100,
  };
}
