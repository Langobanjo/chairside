import type { AnalysisResult, Angle, CaptureMeta, Preferences } from "../types";
import { computeFaceGeometry, type FaceGeometry } from "./face";
import { classifyFaceShape } from "./faceShape";
import { analyzeHead } from "./head";
import { analyzeHair, type HairObservation } from "./hair";

export const ANALYSIS_VERSION = "2026.12-mvp1";

export class AnalysisError extends Error {
  constructor(
    message: string,
    readonly code: "missing_front" | "no_landmarks",
  ) {
    super(message);
  }
}

export interface AnalyzeInput {
  captures: Partial<Record<Angle, CaptureMeta>>;
  preferences?: Preferences;
  vlm?: HairObservation;
  now?: Date;
}

export interface AnalyzeOutput {
  result: AnalysisResult;
  geometry: FaceGeometry;
}

export function analyze({ captures, preferences = {}, vlm, now = new Date() }: AnalyzeInput): AnalyzeOutput {
  const front = captures.front;
  if (!front) throw new AnalysisError("A front photo is required.", "missing_front");
  if (!front.landmarks?.length) throw new AnalysisError("No face landmarks on the front photo.", "no_landmarks");

  const geometry = computeFaceGeometry(front.landmarks, front.imageWidth, front.imageHeight, front.labelMap);
  const caveats: string[] = [];
  if (!geometry.metrics.hairlineMeasured)
    caveats.push("We couldn't trace your hairline precisely, so face length uses a proportional estimate.");

  const hairOut = analyzeHair(front, geometry, captures.back, preferences, vlm);
  const headOut = analyzeHead(
    front,
    geometry,
    [captures.left, captures.right].filter((c): c is CaptureMeta => !!c),
    hairOut.hair.currentLength.value,
  );
  const shape = classifyFaceShape(geometry.metrics, { hairlineMeasured: geometry.metrics.hairlineMeasured });

  for (const c of Object.values(captures)) {
    if (c && c.quality.checks.some((q) => q.severity === "warn"))
      caveats.push(`Your ${c.angle} photo had minor quality issues (${c.quality.checks.filter((q) => q.severity === "warn").map((q) => q.id.replace("_", " ")).join(", ")}).`);
  }
  caveats.push(...hairOut.caveats, ...headOut.caveats);
  if (vlm?.notes?.length) caveats.push(...vlm.notes.slice(0, 2));

  return {
    geometry,
    result: {
      version: ANALYSIS_VERSION,
      vertical: "mens_hair",
      face: { metrics: geometry.metrics, shape },
      head: headOut.head,
      hair: hairOut.hair,
      caveats: [...new Set(caveats)],
      createdAt: now.toISOString(),
    },
  };
}

export { computeFaceGeometry, classifyFaceShape, analyzeHair, analyzeHead };
export type { HairObservation, FaceGeometry };
