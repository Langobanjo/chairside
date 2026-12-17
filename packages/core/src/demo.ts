/**
 * Synthetic demo subject.
 *
 * Lets anyone (and our tests and CI) run the whole consultation end to end without
 * uploading biometric data: front landmarks come from the MediaPipe canonical face mesh,
 * reshaped by a few persona parameters; segmentation label maps for all four angles are
 * drawn procedurally. Nothing here is a real person.
 */
import type { Angle, CaptureMeta, LabelMap, Landmark, QualityReport } from "./types";
import { SegClass } from "./types";
import { CANONICAL_FACE } from "./data/canonicalFace";
import { encodeLabelMap, clamp } from "./geometry";

export interface Persona {
  id: string;
  name: string;
  /** Widen the lower face (0 = average). */
  jawWiden: number;
  /** Stretch face length (1 = average). */
  faceLength: number;
  /** Temple recession as a fraction of face length (0 = full hairline). */
  recession: number;
  /** Hair height above hairline as a fraction of face length. */
  hairHeight: number;
  /** Back-of-head bulge (0 = flat, 0.12 = rounded). */
  occiput: number;
  earScale: number;
}

export const DEMO_PERSONAS: Persona[] = [
  { id: "alex", name: "Alex — square jaw, flat back of head", jawWiden: 0.12, faceLength: 0.95, recession: 0.02, hairHeight: 0.1, occiput: 0.0, earScale: 1 },
  { id: "sam", name: "Sam — long face, receding temples", jawWiden: 0, faceLength: 1.14, recession: 0.08, hairHeight: 0.08, occiput: 0.12, earScale: 1 },
  { id: "jordan", name: "Jordan — round face, prominent ears", jawWiden: 0.06, faceLength: 0.86, recession: 0, hairHeight: 0.12, occiput: 0.1, earScale: 1.8 },
];

export const DEMO_IMAGE = { width: 600, height: 800 } as const;
const LW = 128,
  LH = 171; // label map size
const K = LW / DEMO_IMAGE.width;
/** Subject scale: 1 = selfie-close; 0.62 frames the head like a real 5 ft (1.5 m) shot. */
const ZOOM = 0.62;
const ZC = { x: 300, y: 330 }; // zoom origin

const allPass = (angle: Angle): QualityReport => ({
  angle,
  ok: true,
  checks: [
    { id: "face_detected", severity: "pass", prompt: "" },
    { id: "framing", severity: "pass", prompt: "" },
    { id: "pose", severity: "pass", prompt: "" },
    { id: "exposure", severity: "pass", prompt: "" },
    { id: "sharpness", severity: "pass", prompt: "" },
    { id: "background", severity: "pass", prompt: "" },
  ],
  primaryPrompt: null,
  score: 1,
});

export function demoLandmarks(p: Persona): Landmark[] {
  const C = CANONICAL_FACE;
  const yNose = C[2]![1];
  const yChin = C[152]![1];
  const yTop = C[10]![1];
  const s = 8.6 * ZOOM; // px per model unit
  const cx = ZC.x,
    cy = ZC.y;
  return C.map(([x, y, z]) => {
    let X = x,
      Y = y;
    if (Y < yNose) {
      const t = clamp((yNose - Y) / (yNose - yChin));
      X *= 1 + p.jawWiden * t;
      Y = yNose - (yNose - Y) * p.faceLength;
    } else {
      Y = yNose + (Y - yNose) * (1 + (p.faceLength - 1) * 0.5);
    }
    void yTop;
    return { x: (cx + X * s) / DEMO_IMAGE.width, y: (cy - Y * s) / DEMO_IMAGE.height, z: (-z * s) / DEMO_IMAGE.width };
  });
}

const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

function inPoly(x: number, y: number, poly: { x: number; y: number }[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!,
      b = poly[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function paint(fn: (x: number, y: number) => SegClass): LabelMap {
  const out = new Uint8Array(LW * LH);
  // fn draws in un-zoomed image px; map each label pixel back through the zoom.
  for (let y = 0; y < LH; y++)
    for (let x = 0; x < LW; x++) out[y * LW + x] = fn((x / K - ZC.x) / ZOOM + ZC.x, (y / K - ZC.y) / ZOOM + ZC.y);
  return encodeLabelMap(out, LW, LH);
}

export function demoFrontLabels(p: Persona, lm: Landmark[]): LabelMap {
  const W = DEMO_IMAGE.width,
    H = DEMO_IMAGE.height;
  const P = (i: number) => ({ x: (lm[i]!.x * W - ZC.x) / ZOOM + ZC.x, y: (lm[i]!.y * H - ZC.y) / ZOOM + ZC.y });
  const oval = FACE_OVAL.map(P);
  const glab = P(9),
    sub = P(2),
    chin = P(152),
    cheekL = P(234),
    cheekR = P(454);
  const eyeY = (P(33).y + P(263).y) / 2;
  const cx = (cheekL.x + cheekR.x) / 2;
  const faceW = cheekR.x - cheekL.x;
  const trichY = glab.y - (sub.y - glab.y) * 1.0;
  const faceLen = chin.y - trichY;
  const top = trichY - p.hairHeight * faceLen - faceLen * 0.12; // skull above hairline + hair
  const headRx = faceW * 0.56;
  const headCy = (top + chin.y) / 2;
  const headRy = (chin.y - top) / 2;
  const templeHalf = (P(284).x - P(54).x) / 2;
  const neckBottom = chin.y + faceLen * 0.38;
  return paint((x, y) => {
    const inHead = ((x - cx) / headRx) ** 2 + ((y - headCy) / headRy) ** 2 <= 1;
    const dx = (x - cx) / templeHalf;
    const hairline = trichY - p.recession * faceLen * Math.min(1.6, dx * dx) * 1.4;
    // ears
    const earRy = (sub.y - eyeY) * 0.65,
      earCy = (sub.y + eyeY) / 2,
      earRx = faceW * 0.06 * p.earScale;
    for (const ex of [cheekL.x - earRx * 0.6, cheekR.x + earRx * 0.6])
      if (((x - ex) / earRx) ** 2 + ((y - earCy) / earRy) ** 2 <= 1) return SegClass.FaceSkin;
    if (inPoly(x, y, oval) && y >= hairline) return SegClass.FaceSkin;
    if (Math.abs(x - cx) < templeHalf * 1.3 && y >= hairline && y < eyeY && inHead) return SegClass.FaceSkin;
    if (inHead && y < eyeY) return SegClass.Hair;
    if (Math.abs(x - cx) < faceW * 0.3 && y > chin.y - 20 && y < neckBottom) return SegClass.BodySkin;
    if (y >= neckBottom - 4 && Math.abs(x - cx) < faceW * (1.2 + (y - neckBottom) / 60)) return SegClass.Clothes;
    return SegClass.Background;
  });
}

function demoProfileLabels(p: Persona, facing: "left" | "right"): LabelMap {
  const cx = 300,
    top = 150,
    chinY = 470;
  const H = chinY - top;
  const cy = top + H / 2;
  const ry = H / 2;
  const rxFront = 105,
    rxBackBase = 92;
  const hairlineY = top + H * 0.3;
  const napeY = top + H * 0.82;
  const mirror = (x: number) => (facing === "left" ? x : 2 * cx - x);
  return paint((X, y) => {
    const x = mirror(X); // draw as if nose points image-left
    const t = (y - top) / H;
    const bulge = 1 + p.occiput * Math.exp(-(((t - 0.55) / 0.16) ** 2)) * 1.6;
    const isFront = x < cx;
    const rx = isFront ? rxFront : rxBackBase * bulge;
    let inHead = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
    // Flat occiput: the back of the skull runs nearly vertical instead of curving out.
    if (!isFront && p.occiput < 0.03 && x > cx + rxBackBase * 0.72) inHead = false;
    // nose
    if (((x - (cx - rxFront - 6)) / 14) ** 2 + ((y - (top + H * 0.62)) / 18) ** 2 <= 1) return SegClass.FaceSkin;
    if (inHead) {
      if (isFront && x < cx - rxFront * 0.15 && y > hairlineY) return SegClass.FaceSkin;
      if (y > napeY && !isFront) return SegClass.BodySkin;
      if (y > top + H * 0.78 && x < cx + 10) return SegClass.FaceSkin; // jaw
      return SegClass.Hair;
    }
    if (y > chinY - 10 && y < chinY + 90 && x > cx - 50 && x < cx + 55) return SegClass.BodySkin;
    if (y >= chinY + 90) return SegClass.Clothes;
    return SegClass.Background;
  });
}

function demoBackLabels(p: Persona): LabelMap {
  const cx = 300,
    cy = 300,
    rx = 112 * (1 + p.occiput * 0.2),
    ry = 165;
  return paint((x, y) => {
    if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 && y < cy + ry * 0.82) return SegClass.Hair;
    if (Math.abs(x - cx) < 62 && y >= cy + ry * 0.6 && y < cy + ry + 60) return SegClass.BodySkin;
    if (y >= cy + ry + 60 - 4 && Math.abs(x - cx) < 160 + (y - cy - ry) * 0.8) return SegClass.Clothes;
    return SegClass.Background;
  });
}

export function demoCaptures(personaId = "alex", now = new Date()): Record<Angle, CaptureMeta> {
  const p = DEMO_PERSONAS.find((x) => x.id === personaId) ?? DEMO_PERSONAS[0]!;
  const lm = demoLandmarks(p);
  const base = { imageWidth: DEMO_IMAGE.width, imageHeight: DEMO_IMAGE.height, source: "demo" as const, capturedAt: now.toISOString() };
  return {
    front: { ...base, angle: "front", landmarks: lm, pose: { yaw: 0, pitch: 0, roll: 0 }, labelMap: demoFrontLabels(p, lm), quality: allPass("front") },
    left: { ...base, angle: "left", labelMap: demoProfileLabels(p, "left"), quality: allPass("left") },
    right: { ...base, angle: "right", labelMap: demoProfileLabels(p, "right"), quality: allPass("right") },
    back: { ...base, angle: "back", labelMap: demoBackLabels(p), quality: allPass("back") },
  };
}
