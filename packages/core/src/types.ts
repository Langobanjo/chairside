/**
 * Domain model for the consultation platform.
 *
 * Everything in @chairside/core is platform-agnostic: no DOM, no Node APIs, no
 * network. The web app, a future React Native app and server workers all import
 * these types and pure functions.
 */

// ---------------------------------------------------------------------------
// Verticals: MVP ships `mens_hair`; the others are reserved so the data model,
// analysis records and recommendation engine don't need a migration later.
// ---------------------------------------------------------------------------
export type Vertical = "mens_hair" | "womens_hair" | "beard" | "hair_color" | "skincare";

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------
export type Angle = "front" | "left" | "right" | "back";
export const ANGLES: readonly Angle[] = ["front", "left", "right", "back"] as const;

/** Normalized landmark as produced by MediaPipe FaceLandmarker (x,y in [0,1] of image; z ~ same scale as x). */
export interface Landmark {
  x: number;
  y: number;
  z: number;
}

export interface Pose {
  /** Degrees. Positive yaw = nose points to image-right. */
  yaw: number;
  pitch: number;
  roll: number;
}

/**
 * Compact semantic label map from the on-device multiclass segmenter
 * (MediaPipe selfie_multiclass_256x256). Stored run-length encoded.
 */
export enum SegClass {
  Background = 0,
  Hair = 1,
  BodySkin = 2,
  FaceSkin = 3,
  Clothes = 4,
  Other = 5,
}

export interface LabelMap {
  width: number;
  height: number;
  /** RLE: alternating [classId, runLength, classId, runLength, ...] row-major. */
  rle: number[];
}

export type QualityCheckId =
  | "face_detected"
  | "pose"
  | "framing"
  | "sharpness"
  | "exposure"
  | "lighting_balance"
  | "background"
  | "obstruction";

export type QualitySeverity = "pass" | "warn" | "fail";

export interface QualityCheck {
  id: QualityCheckId;
  severity: QualitySeverity;
  /** Short corrective prompt, e.g. "Turn 10° left". Empty on pass. */
  prompt: string;
  /** Raw measured value, for logging/calibration. */
  value?: number;
}

export interface QualityReport {
  angle: Angle;
  ok: boolean;
  checks: QualityCheck[];
  /** The single most important prompt to show the user right now. */
  primaryPrompt: string | null;
  score: number; // 0..1
}

/** Everything the device sends alongside a photo. Images themselves go to encrypted storage. */
export interface CaptureMeta {
  angle: Angle;
  imageWidth: number;
  imageHeight: number;
  /** Present for front (always) and profiles (when the landmarker still locks on). */
  landmarks?: Landmark[];
  pose?: Pose;
  labelMap?: LabelMap;
  quality: QualityReport;
  source: "camera" | "upload" | "demo";
  capturedAt: string;
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------
export type FaceShape =
  | "oval"
  | "round"
  | "square"
  | "oblong"
  | "diamond"
  | "heart"
  | "triangle";

export const FACE_SHAPES: readonly FaceShape[] = [
  "oval",
  "round",
  "square",
  "oblong",
  "diamond",
  "heart",
  "triangle",
] as const;

export type Confidence = "low" | "medium" | "high";

export interface Estimate<T> {
  value: T;
  confidence: Confidence;
  /** Plain-English basis for the estimate, shown in "How we measured this". */
  basis: string;
}

export interface FaceMetrics {
  /** All ratios are scale-invariant; no absolute dimensions are ever reported. */
  lengthToWidth: number;
  foreheadToCheek: number;
  jawToCheek: number;
  chinToJaw: number;
  /** Mean gonial (jaw) angle in degrees from the frontal outline; lower = more angular. */
  jawAngleDeg: number;
  /** Upper/middle/lower facial thirds as fractions summing to 1. */
  thirds: [number, number, number];
  /** 0 (recessed) .. 1 (projected), estimated from mesh depth; low confidence by nature. */
  chinProjection: number;
  /** True if the trichion (hairline) was located from the hair mask rather than estimated. */
  hairlineMeasured: boolean;
}

export interface FaceShapeResult {
  primary: FaceShape;
  secondary: FaceShape | null;
  /** Softmax probabilities over all shapes. */
  scores: Record<FaceShape, number>;
  label: string; // e.g. "Oval–Square hybrid"
  confidence: Confidence;
}

export type Level = "low" | "average" | "high";

export interface HeadMetrics {
  crownHeight: Estimate<Level>;
  occipitalProjection: Estimate<Level>;
  flatSpots: Estimate<("crown" | "occiput")[]>;
  headToFaceWidth: Estimate<number>;
  earProminence: Estimate<Level>;
  neckLength: Estimate<Level>;
}

export type HairTexture = "straight" | "wavy" | "curly" | "coily";
export type HairDensity = "low" | "medium" | "high";
export type HairlineShape = "straight" | "rounded" | "widows_peak" | "m_shaped" | "receding" | "uneven";
export type WhorlLocation = "crown_center" | "crown_left" | "crown_right" | "double" | "unknown";

export interface HairMetrics {
  texture: Estimate<HairTexture>;
  density: Estimate<HairDensity>;
  /** Strand thickness. */
  thickness: Estimate<"fine" | "medium" | "coarse">;
  hairline: Estimate<HairlineShape>;
  /** Hamilton–Norwood stage 1..7 (1 = no recession). An estimate, never a diagnosis. */
  norwood: Estimate<number>;
  crownThinning: Estimate<boolean>;
  whorl: Estimate<WhorlLocation>;
  frontCowlick: Estimate<boolean>;
  growthDirection: Estimate<string>;
  facialHair: Estimate<"none" | "patchy" | "moderate" | "full">;
  currentLength: Estimate<"buzzed" | "short" | "medium" | "long">;
}

export interface AnalysisResult {
  version: string;
  vertical: Vertical;
  face: { metrics: FaceMetrics; shape: FaceShapeResult };
  head: HeadMetrics;
  hair: HairMetrics;
  /** Human-readable caveats (e.g. "Back photo was slightly dark; crown analysis is low confidence"). */
  caveats: string[];
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Preferences (optional, lightweight)
// ---------------------------------------------------------------------------
export interface Preferences {
  stylingMinutes?: 0 | 2 | 5 | 10;
  lengthComfort?: "short" | "medium" | "long" | "open";
  profession?: "corporate" | "creative" | "trades" | "active" | "student" | "other";
  lifestyle?: ("gym" | "outdoors" | "helmet" | "swims")[];
  cutFrequencyWeeks?: 2 | 4 | 6 | 8;
  selfReportedTexture?: HairTexture;
  wearsBeard?: boolean;
}

// ---------------------------------------------------------------------------
// Cut library, recommendations, cut specs
// ---------------------------------------------------------------------------
export type Strategy = "balance" | "sharpen" | "soften" | "camouflage" | "low_maintenance";

export type FadeHeight = "low" | "mid" | "high" | "drop" | "burst";
export type SideTechnique = "taper" | "fade" | "skin_fade" | "scissor" | "even_clipper";
export type Neckline = "blocked" | "rounded" | "tapered";
export type PartStyle = "natural" | "hard" | "side" | "center" | "none";

export interface BarberSpec {
  sides: {
    technique: SideTechnique;
    fadeHeight?: FadeHeight;
    /** Clipper guards from bottom to top, e.g. ["0.5", "1", "2"]. */
    guards: string[];
    blending: string;
  };
  back: { guards: string[]; notes: string };
  top: {
    lengthIn: [number, number];
    method: "scissor" | "clipper_over_comb" | "clipper" | "scissor_over_comb";
    layering: string;
    texturizing: string;
  };
  transition: string;
  weightLine: string;
  disconnection: string | null;
  neckline: Neckline;
  sideburns: string;
  lineUp: string | null;
  part: PartStyle;
  finish: string;
}

export interface Product {
  type: "clay" | "paste" | "pomade" | "cream" | "sea_salt_spray" | "mousse" | "gel" | "oil" | "leave_in" | "powder" | "none";
  hold: "none" | "light" | "medium" | "strong";
  finish: "matte" | "natural" | "shine";
  why: string;
}

export interface CutDefinition {
  id: string;
  vertical: Vertical;
  name: string;
  aliases: string[];
  summary: string;
  lengthCategory: "buzz" | "short" | "medium" | "long";
  strategies: Strategy[];
  /** -1 (avoid) .. 1 (ideal) per face shape. */
  faceShapeFit: Record<FaceShape, number>;
  /** -1 .. 1 per texture. */
  textureFit: Record<HairTexture, number>;
  densityFit: Record<HairDensity, number>;
  /** Visual effect vectors (0..1) used by the strategy matcher. */
  effects: {
    height: number; // vertical volume on top
    width: number; // volume at the sides
    structure: number; // 0 soft/organic .. 1 sharp/geometric
    hairlineCover: number; // forward fringe / texture that masks recession
    crownCover: number; // weight left over the crown
    earCover: number; // length left over/around ears
  };
  requiresFullHairline: boolean;
  maintenance: 1 | 2 | 3 | 4 | 5;
  weeksBetweenCuts: [number, number];
  dailyStylingMinutes: number;
  formality: number; // 0 casual .. 1 boardroom
  spec: BarberSpec;
  products: Product[];
  tags: string[];
}

export interface FeatureReason {
  feature: string;
  text: string;
  weight: number;
}

export interface PersonalizedSpec extends BarberSpec {
  /** Adjustments made for this specific head, e.g. "Leave #2 over the ears: prominent ears". */
  adjustments: string[];
  /** One-paragraph script the user can read out to the barber. */
  barberScript: string;
}

export interface Recommendation {
  cutId: string;
  cutName: string;
  rank: number;
  score: number; // 0..100
  strategy: Strategy;
  strategies: Strategy[];
  why: string;
  reasons: FeatureReason[];
  watchOuts: string[];
  maintenance: CutDefinition["maintenance"];
  weeksBetweenCuts: [number, number];
  dailyStylingMinutes: number;
  products: Product[];
  spec: PersonalizedSpec;
}

export interface StrategyNeed {
  strategy: Strategy;
  reason: string;
  weight: number;
}

export interface RecommendationSet {
  version: string;
  strategiesNeeded: StrategyNeed[];
  recommendations: Recommendation[];
  overall: { cutId: string; headline: string; rationale: string };
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Consultation lifecycle & jobs
// ---------------------------------------------------------------------------
export type ConsultationStatus =
  | "draft"
  | "capturing"
  | "queued"
  | "analyzing"
  | "ready"
  | "failed";

export type JobKind = "analysis" | "render";
export type JobStatus = "queued" | "running" | "succeeded" | "failed";

export interface JobProgress {
  step: string;
  stepIndex: number;
  stepCount: number;
  message: string;
}

export type RenderStatus = "queued" | "running" | "succeeded" | "failed";

export interface RenderView {
  angle: Angle;
  imageKey: string | null;
  identityScore: number | null;
  status: RenderStatus;
  error?: string;
}
