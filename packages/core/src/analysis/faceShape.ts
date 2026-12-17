/**
 * Face-shape classification as soft prototype matching.
 *
 * Real faces are hybrids, so we score every shape and report probabilities rather than
 * forcing one label. Prototypes are expressed in the same landmark-derived ratios that
 * computeFaceGeometry produces; the "oval" prototype is anchored on the MediaPipe canonical
 * (population-average) face mesh, and the others are offsets from it that follow the
 * barbering/anthropometry definitions of each shape.
 *
 * CALIBRATION: these are hand-set priors. Replace with a fitted model (e.g. multinomial
 * logistic regression) once we have labelled consultations across diverse populations.
 */
import type { Confidence, FaceMetrics, FaceShape, FaceShapeResult } from "../types";
import { FACE_SHAPES } from "../types";
import { round } from "../geometry";

type Feature = "lengthToWidth" | "foreheadToCheek" | "jawToCheek" | "chinToJaw" | "jawAngleDeg";

export const SHAPE_PROTOTYPES: Record<FaceShape, Record<Feature, number>> = {
  oval: { lengthToWidth: 1.4, foreheadToCheek: 0.82, jawToCheek: 0.77, chinToJaw: 0.39, jawAngleDeg: 135 },
  round: { lengthToWidth: 1.22, foreheadToCheek: 0.82, jawToCheek: 0.8, chinToJaw: 0.43, jawAngleDeg: 141 },
  square: { lengthToWidth: 1.25, foreheadToCheek: 0.85, jawToCheek: 0.86, chinToJaw: 0.45, jawAngleDeg: 126 },
  oblong: { lengthToWidth: 1.58, foreheadToCheek: 0.83, jawToCheek: 0.8, chinToJaw: 0.4, jawAngleDeg: 130 },
  diamond: { lengthToWidth: 1.42, foreheadToCheek: 0.74, jawToCheek: 0.72, chinToJaw: 0.34, jawAngleDeg: 136 },
  heart: { lengthToWidth: 1.36, foreheadToCheek: 0.89, jawToCheek: 0.72, chinToJaw: 0.33, jawAngleDeg: 137 },
  triangle: { lengthToWidth: 1.36, foreheadToCheek: 0.75, jawToCheek: 0.85, chinToJaw: 0.44, jawAngleDeg: 128 },
};

const SIGMA: Record<Feature, number> = {
  lengthToWidth: 0.08,
  foreheadToCheek: 0.035,
  jawToCheek: 0.035,
  chinToJaw: 0.05,
  jawAngleDeg: 5,
};

const WEIGHT: Record<Feature, number> = {
  lengthToWidth: 1.4,
  foreheadToCheek: 1,
  jawToCheek: 1.1,
  chinToJaw: 0.6,
  jawAngleDeg: 0.9,
};

const NAMES: Record<FaceShape, string> = {
  oval: "Oval",
  round: "Round",
  square: "Square",
  oblong: "Oblong",
  diamond: "Diamond",
  heart: "Heart",
  triangle: "Triangle",
};

export const shapeName = (s: FaceShape) => NAMES[s];

export function classifyFaceShape(m: FaceMetrics, opts: { hairlineMeasured?: boolean } = {}): FaceShapeResult {
  const logits = {} as Record<FaceShape, number>;
  for (const shape of FACE_SHAPES) {
    const p = SHAPE_PROTOTYPES[shape];
    let d = 0;
    for (const f of Object.keys(p) as Feature[]) {
      // Face length depends on the hairline; if it was estimated, trust that axis less.
      const w = f === "lengthToWidth" && opts.hairlineMeasured === false ? WEIGHT[f] * 0.6 : WEIGHT[f];
      d += w * ((m[f] - p[f]) / SIGMA[f]) ** 2;
    }
    logits[shape] = -d / 2;
  }
  // Temperature-scaled softmax: temperature > 1 keeps probabilities honest about overlap.
  const T = 2.2;
  const max = Math.max(...Object.values(logits));
  let z = 0;
  const scores = {} as Record<FaceShape, number>;
  for (const s of FACE_SHAPES) {
    scores[s] = Math.exp((logits[s] - max) / T);
    z += scores[s];
  }
  for (const s of FACE_SHAPES) scores[s] = round(scores[s] / z, 3);

  const ranked = [...FACE_SHAPES].sort((a, b) => scores[b] - scores[a]);
  const primary = ranked[0]!;
  const second = ranked[1]!;
  const top = scores[primary];
  const secondary = scores[second] >= top * 0.6 ? second : null;
  let confidence: Confidence = top > 0.55 ? "high" : top > 0.35 ? "medium" : "low";
  if (opts.hairlineMeasured === false && confidence === "high") confidence = "medium";
  return {
    primary,
    secondary,
    scores,
    label: secondary ? `${NAMES[primary]}–${NAMES[second]} hybrid` : NAMES[primary],
    confidence,
  };
}
