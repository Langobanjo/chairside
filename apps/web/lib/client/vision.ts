"use client";
/**
 * On-device vision: MediaPipe FaceLandmarker (468+10 landmarks, head pose) and the
 * selfie-multiclass segmenter (background/hair/body-skin/face-skin/clothes/other).
 * Raw pixels never leave the device for these steps; only the photo the user approves
 * and the compact derived metadata are uploaded.
 *
 * In a React Native app, the same CaptureMeta is produced by MediaPipe's native SDKs
 * inside a VisionCamera frame processor; everything downstream is shared.
 */
import { FaceLandmarker, FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import { assessQuality, downsampleLabels, encodeLabelMap, estimatePose, type Angle, type CaptureMeta, type Landmark, type Pose, type QualityReport } from "@chairside/core";

const VERSION = "1.4.0";
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const SEG_MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite";

export interface Vision {
  face: FaceLandmarker;
  seg: ImageSegmenter;
}

let loading: Promise<Vision> | null = null;

export function loadVision(): Promise<Vision> {
  loading ??= (async () => {
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const mk = async (delegate: "GPU" | "CPU") =>
      Promise.all([
        FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: FACE_MODEL, delegate }, runningMode: "IMAGE", numFaces: 1, outputFacialTransformationMatrixes: false }),
        ImageSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetPath: SEG_MODEL, delegate }, runningMode: "IMAGE", outputCategoryMask: true, outputConfidenceMasks: false }),
      ]);
    let face: FaceLandmarker, seg: ImageSegmenter;
    try {
      [face, seg] = await mk("GPU");
    } catch {
      [face, seg] = await mk("CPU");
    }
    return { face, seg };
  })();
  loading.catch(() => (loading = null));
  return loading;
}

export interface FrameAnalysis {
  report: QualityReport;
  landmarks?: Landmark[];
  pose?: Pose;
  labels: Uint8Array;
  width: number;
  height: number;
}

/** Analyse a canvas that already holds the frame (any size; work is done at canvas size). */
export function analyzeCanvas(v: Vision, canvas: HTMLCanvasElement, angle: Angle): FrameAnalysis {
  const w = canvas.width,
    h = canvas.height;
  const fr = v.face.detect(canvas);
  const lm = fr.faceLandmarks[0]?.map((p) => ({ x: p.x, y: p.y, z: p.z }));
  // Landmark-based pose keeps one sign convention across web, native and uploads. Near full
  // profile it saturates, and the quality checks switch to segmentation-based facing instead.
  const pose: Pose | undefined = lm ? estimatePose(lm, w, h) : undefined;
  const sr = v.seg.segment(canvas);
  const mask = sr.categoryMask;
  let labels: Uint8Array = new Uint8Array(w * h);
  if (mask) {
    const raw = mask.getAsUint8Array();
    labels = mask.width === w && mask.height === h ? Uint8Array.from(raw) : downsampleLabels(raw, mask.width, mask.height, w, h);
    mask.close();
  }
  const rgba = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  // Pixel checks run at a small working size for speed and threshold stability.
  const small = shrink(rgba, labels, w, h, 192);
  const report = assessQuality({ angle, frame: { width: small.w, height: small.h, rgba: small.rgba }, labels: small.labels, landmarks: lm, pose });
  return { report, landmarks: lm, pose, labels, width: w, height: h };
}

function shrink(rgba: Uint8ClampedArray, labels: Uint8Array, w: number, h: number, tw: number) {
  if (w <= tw) return { rgba, labels, w, h };
  const th = Math.round((h * tw) / w);
  const out = new Uint8ClampedArray(tw * th * 4);
  const lab = new Uint8Array(tw * th);
  for (let y = 0; y < th; y++)
    for (let x = 0; x < tw; x++) {
      const sx = Math.floor((x * w) / tw),
        sy = Math.floor((y * h) / th);
      const si = sy * w + sx;
      out.set(rgba.subarray(si * 4, si * 4 + 4), (y * tw + x) * 4);
      lab[y * tw + x] = labels[si]!;
    }
  return { rgba: out, labels: lab, w: tw, h: th };
}

/** Build the upload payload from a full-resolution canvas. */
export async function buildCapture(v: Vision, canvas: HTMLCanvasElement, angle: Angle, source: "camera" | "upload"): Promise<{ blob: Blob; meta: CaptureMeta; report: QualityReport }> {
  // Analyse at ≤720px wide (models run at 256 internally; landmarks are resolution-normalised).
  const work = document.createElement("canvas");
  const scale = Math.min(1, 720 / canvas.width);
  work.width = Math.round(canvas.width * scale);
  work.height = Math.round(canvas.height * scale);
  work.getContext("2d")!.drawImage(canvas, 0, 0, work.width, work.height);
  const a = analyzeCanvas(v, work, angle);
  const LW = 128,
    LH = Math.min(320, Math.round((work.height * LW) / work.width));
  const labelMap = encodeLabelMap(downsampleLabels(a.labels, a.width, a.height, LW, LH), LW, LH);
  const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.9));
  const meta: CaptureMeta = {
    angle,
    imageWidth: canvas.width,
    imageHeight: canvas.height,
    landmarks: a.landmarks,
    pose: a.pose,
    labelMap,
    quality: a.report,
    source,
    capturedAt: new Date().toISOString(),
  };
  return { blob, meta, report: a.report };
}

export async function fileToCanvas(file: File, maxSide = 1600): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

let lastSpoken = { text: "", at: 0 };
/** Hands-free coaching for profile/back shots where the subject can't see the screen. */
export function speak(text: string, force = false) {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !text) return;
  const t = Date.now();
  if (!force && (text === lastSpoken.text ? t - lastSpoken.at < 6000 : t - lastSpoken.at < 2500)) return;
  lastSpoken = { text, at: t };
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/—/g, ","));
  u.rate = 1.02;
  window.speechSynthesis.speak(u);
}
