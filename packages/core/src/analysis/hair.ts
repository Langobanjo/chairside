/**
 * Hair assessment: fuses three evidence sources, strongest first.
 *
 *  1. Vision-language model observations (optional; see apps/web/lib/server/vlm.ts). Texture,
 *     whorl and growth direction are visual-pattern questions that silhouettes can't answer.
 *  2. The user's own answer ("how does your hair dry naturally?"): very reliable for texture.
 *  3. Geometric heuristics from the segmentation masks: coverage, hairline position, beard area.
 *
 * Every field carries a confidence and a plain-English basis. Norwood stage is an estimate
 * for styling purposes only and is labelled as such in the UI; it is not a diagnosis.
 */
import type {
  CaptureMeta,
  Confidence,
  Estimate,
  HairDensity,
  HairMetrics,
  HairTexture,
  HairlineShape,
  Preferences,
  WhorlLocation,
} from "../types";
import { SegClass } from "../types";
import { Grid, round } from "../geometry";
import { findHairlineAbove, type FaceGeometry } from "./face";

type Obs<T> = { value: T; confidence: Confidence } | undefined;

/** Structured observations returned by the VLM pass. All optional. */
export interface HairObservation {
  texture?: Obs<HairTexture>;
  density?: Obs<HairDensity>;
  thickness?: Obs<"fine" | "medium" | "coarse">;
  hairline?: Obs<HairlineShape>;
  norwood?: Obs<number>;
  crownThinning?: Obs<boolean>;
  whorl?: Obs<WhorlLocation>;
  frontCowlick?: Obs<boolean>;
  growthDirection?: Obs<string>;
  facialHair?: Obs<"none" | "patchy" | "moderate" | "full">;
  currentLength?: Obs<"buzzed" | "short" | "medium" | "long">;
  notes?: string[];
}

const est = <T>(value: T, confidence: Confidence, basis: string): Estimate<T> => ({ value, confidence, basis });

function fuse<T>(vlm: Obs<T>, heuristic: Estimate<T>, label = "photo analysis"): Estimate<T> {
  if (!vlm) return heuristic;
  if (vlm.value === heuristic.value) {
    return est(vlm.value, "high", `${label} and geometric measurement agree.`);
  }
  // Disagreement: trust the VLM only when it is confident and the heuristic isn't.
  if (vlm.confidence === "high" || heuristic.confidence === "low")
    return est(vlm.value, vlm.confidence === "high" ? "medium" : "low", `From ${label}; outline measurement suggested ${String(heuristic.value)}.`);
  return { ...heuristic, confidence: "low" };
}

export interface HairHeuristics {
  hairHeightRatio: number;
  topCoverage: number;
  templeRecession: number;
  beardCoverage: number;
  crownSkinFraction: number | null;
  midlineHairFound: boolean;
}

export function hairHeuristics(front: CaptureMeta, face: FaceGeometry, back?: CaptureMeta): HairHeuristics {
  const out: HairHeuristics = {
    hairHeightRatio: 0.15,
    topCoverage: 0.95,
    templeRecession: 0,
    beardCoverage: 0,
    crownSkinFraction: null,
    midlineHairFound: true,
  };
  if (!front.labelMap) return out;
  const grid = Grid.from(front.labelMap);
  const W = front.imageWidth,
    H = front.imageHeight;
  const sx = grid.w / W,
    sy = grid.h / H;
  const { ref } = face;
  const box = grid.bbox(SegClass.Hair, SegClass.FaceSkin);
  if (box) out.hairHeightRatio = round(Math.max(0, ref.trichion.y - box.minY / sy) / ref.faceLength);

  // Coverage of the scalp region well above the hairline (so temple recession doesn't count).
  let hair = 0,
    skin = 0;
  const half = ((ref.templeR.x - ref.templeL.x) / 2) * 0.7;
  const x0 = Math.round((ref.trichion.x - half) * sx),
    x1 = Math.round((ref.trichion.x + half) * sx);
  const y1 = Math.round((ref.trichion.y - ref.faceLength * 0.1) * sy);
  const y0 = box ? box.minY : Math.max(0, y1 - 20);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x <= x1; x++) {
      const c = grid.at(x, y);
      if (c === SegClass.Hair) hair++;
      else if (c === SegClass.FaceSkin) skin++;
    }
  out.topCoverage = hair + skin ? round(hair / (hair + skin)) : 0;

  // Temple recession: how much higher the hairline sits above each temple than on the midline.
  const mid = findHairlineAbove(grid, ref.foreheadTop, ref.faceLength * 0.35, W, H);
  out.midlineHairFound = !!mid;
  // Walk up from the lateral brows (always skin) to find the hairline at each temple corner.
  const tl = findHairlineAbove(grid, ref.browOuterL, ref.faceLength * 0.6, W, H);
  const tr = findHairlineAbove(grid, ref.browOuterR, ref.faceLength * 0.6, W, H);
  const midY = mid?.y ?? ref.trichion.y;
  const templeYs = [tl, tr].map((t) => (t ? t.y : midY - ref.faceLength * 0.25));
  const temple = templeYs.reduce((a, b) => a + b, 0) / templeYs.length;
  out.templeRecession = round((midY - temple) / ref.faceLength);

  // Beard: hair pixels in the lower face (below the nose, inside the cheek line).
  let bh = 0,
    bt = 0;
  for (let y = Math.round(ref.subnasale.y * sy); y <= Math.round(ref.menton.y * sy); y++)
    for (let x = Math.round(ref.cheekL.x * sx); x <= Math.round(ref.cheekR.x * sx); x++) {
      const c = grid.at(x, y);
      if (c === SegClass.Hair || c === SegClass.FaceSkin) {
        bt++;
        if (c === SegClass.Hair) bh++;
      }
    }
  out.beardCoverage = bt ? round(bh / bt) : 0;

  // Crown: skin showing through in the upper-central part of the back view.
  if (back?.labelMap) {
    const g = Grid.from(back.labelMap);
    const b = g.bbox(SegClass.Hair, SegClass.FaceSkin);
    if (b) {
      let s = 0,
        t = 0;
      const bw = b.maxX - b.minX,
        bh2 = b.maxY - b.minY;
      for (let y = b.minY; y < b.minY + bh2 * 0.4; y++)
        for (let x = Math.round(b.minX + bw * 0.25); x <= b.maxX - bw * 0.25; x++) {
          const c = g.at(x, y);
          if (c === SegClass.Hair || c === SegClass.FaceSkin) {
            t++;
            if (c === SegClass.FaceSkin) s++;
          }
        }
      out.crownSkinFraction = t ? round(s / t) : null;
    }
  }
  return out;
}

export function analyzeHair(
  front: CaptureMeta,
  face: FaceGeometry,
  back: CaptureMeta | undefined,
  prefs: Preferences,
  vlm?: HairObservation,
): { hair: HairMetrics; heuristics: HairHeuristics; caveats: string[] } {
  const h = hairHeuristics(front, face, back);
  const caveats: string[] = [];

  const lengthH = est(
    (h.hairHeightRatio < 0.2 ? "buzzed" : h.hairHeightRatio < 0.29 ? "short" : h.hairHeightRatio < 0.42 ? "medium" : "long") as HairMetrics["currentLength"]["value"],
    "medium",
    `The top of your head sits ${Math.round(h.hairHeightRatio * 100)}% of your face length above the hairline (skull plus hair).`,
  );

  const densityH = est<HairDensity>(
    h.topCoverage > 0.985 ? "high" : h.topCoverage > 0.93 ? "medium" : "low",
    lengthH.value === "buzzed" ? "low" : "medium",
    `${Math.round(h.topCoverage * 100)}% of the top-of-head area reads as hair rather than scalp.`,
  );

  // Norwood estimate from temple recession + whether the midline hairline exists at all.
  let nw = 1;
  if (!h.midlineHairFound && h.topCoverage < 0.7) nw = 5;
  else if (h.templeRecession > 0.14) nw = 4;
  else if (h.templeRecession > 0.09) nw = 3;
  else if (h.templeRecession > 0.045 || face.metrics.thirds[0] > 0.38) nw = 2;
  const norwoodH = est(nw, face.metrics.hairlineMeasured ? "medium" : "low", `Temples sit ${Math.round(h.templeRecession * 100)}% of face length higher than the centre of your hairline.`);

  const hairlineH = est<HairlineShape>(
    nw >= 3 ? "receding" : h.templeRecession > 0.03 ? "m_shaped" : face.metrics.thirds[0] > 0.36 ? "rounded" : "straight",
    face.metrics.hairlineMeasured ? "medium" : "low",
    "Traced from where forehead skin meets hair in your front photo.",
  );

  const crownH =
    h.crownSkinFraction === null
      ? est(false, "low", "Back photo couldn't be read.")
      : est(h.crownSkinFraction > 0.08, "medium", `${Math.round(h.crownSkinFraction * 100)}% of the crown area shows scalp in the back photo.`);

  const beardH = est<HairMetrics["facialHair"]["value"]>(
    h.beardCoverage < 0.05 ? "none" : h.beardCoverage < 0.2 ? "patchy" : h.beardCoverage < 0.45 ? "moderate" : "full",
    "medium",
    `Facial hair covers ${Math.round(h.beardCoverage * 100)}% of your lower face.`,
  );

  // Texture: self-report beats silhouettes; VLM corroborates.
  let texture: Estimate<HairTexture>;
  if (prefs.selfReportedTexture) {
    const agree = vlm?.texture?.value === prefs.selfReportedTexture;
    texture = est(prefs.selfReportedTexture, agree || !vlm?.texture ? "high" : "medium", agree ? "You told us, and the photos agree." : vlm?.texture ? `You told us ${prefs.selfReportedTexture}; photos suggested ${vlm.texture.value}. We went with you.` : "You told us how your hair dries naturally.");
  } else if (vlm?.texture) texture = est(vlm.texture.value, vlm.texture.confidence, "From the pattern of your hair in the photos.");
  else {
    texture = est("straight", "low", "Couldn't determine from photos — tell us in preferences for better results.");
    caveats.push("Hair texture is a guess. Answer 'How does your hair dry?' to sharpen recommendations.");
  }

  const unknown = <T>(value: T, what: string) => est(value, "low", `${what} needs a closer look; ask your barber to check.`);

  const hair: HairMetrics = {
    texture,
    density: fuse(vlm?.density, densityH),
    thickness: vlm?.thickness ? est(vlm.thickness.value, vlm.thickness.confidence, "From strand appearance in the photos.") : unknown("medium", "Strand thickness"),
    hairline: fuse(vlm?.hairline, hairlineH),
    norwood: vlm?.norwood && Math.abs(vlm.norwood.value - nw) <= 1 ? est(Math.max(nw, vlm.norwood.value), "medium", norwoodH.basis) : norwoodH,
    crownThinning: fuse(vlm?.crownThinning, crownH),
    whorl: vlm?.whorl ? est(vlm.whorl.value, vlm.whorl.confidence, "Spotted in your back photo.") : unknown<WhorlLocation>("unknown", "Crown whorl position"),
    frontCowlick: vlm?.frontCowlick ? est(vlm.frontCowlick.value, vlm.frontCowlick.confidence, "From the direction of hair at your hairline.") : unknown(false, "A front cowlick"),
    growthDirection: vlm?.growthDirection ? est(vlm.growthDirection.value, vlm.growthDirection.confidence, "From how your hair falls in the photos.") : unknown("forward and slightly to one side", "Growth direction"),
    facialHair: fuse(vlm?.facialHair, beardH),
    currentLength: fuse(vlm?.currentLength, lengthH),
  };
  if (hair.norwood.value >= 3)
    caveats.push("Hairline estimates are for choosing a flattering cut, not a medical assessment.");
  return { hair, heuristics: h, caveats };
}
