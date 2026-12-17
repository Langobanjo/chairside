/**
 * Head-shape and profile analysis from on-device segmentation silhouettes.
 *
 * Caveat that drives every confidence value here: a silhouette is skull + hair. Thick or
 * long hair inflates crown height and hides flat spots; we lower confidence accordingly and
 * say so. Values are ratios and coarse levels (low / average / high), never measurements.
 */
import type { CaptureMeta, Confidence, Estimate, HeadMetrics, Level } from "../types";
import { SegClass } from "../types";
import { Grid, round } from "../geometry";
import type { FaceGeometry } from "./face";
import { facingFromLabels } from "../capture/quality";

const HEAD = [SegClass.Hair, SegClass.FaceSkin] as const;

const est = <T>(value: T, confidence: Confidence, basis: string): Estimate<T> => ({ value, confidence, basis });
const level = (v: number, lo: number, hi: number): Level => (v < lo ? "low" : v > hi ? "high" : "average");
const downgrade = (c: Confidence): Confidence => (c === "high" ? "medium" : "low");

export interface ProfileSilhouette {
  occipitalProjection: number; // fraction of head depth the occiput bulges past the crown–nape line
  crownFlatness: number; // fraction of head depth within 3% of the head's top
  depthToHeight: number;
}

/** Analyse one profile label map. Returns null if the silhouette is unusable. */
export function profileSilhouette(meta: CaptureMeta): ProfileSilhouette | null {
  if (!meta.labelMap) return null;
  const grid = Grid.from(meta.labelMap);
  const box = grid.bbox(...HEAD);
  if (!box) return null;
  const facing = facingFromLabels(grid);
  if (facing.facing !== "left" && facing.facing !== "right") return null;
  // Nose toward image-left ⇒ the back of the head is toward image-right.
  const backIsRight = facing.facing === "left";
  const H = box.maxY - box.minY + 1;
  const frontRef = backIsRight ? box.minX : box.maxX;
  const backDepth = (y: number): number | null => {
    const e = grid.rowExtent(y, ...HEAD);
    if (!e) return null;
    return backIsRight ? e.hi - frontRef : frontRef - e.lo;
  };
  const rowAt = (f: number) => Math.min(box.maxY, box.minY + Math.round(H * f));
  const crownY = rowAt(0.18);
  const napeY = rowAt(0.8);
  const bc = backDepth(crownY);
  const bn = backDepth(napeY);
  if (bc === null || bn === null) return null;
  let maxDepth = 0;
  let bulge = 0;
  for (let y = box.minY; y <= rowAt(0.85); y++) {
    const b = backDepth(y);
    if (b === null) continue;
    maxDepth = Math.max(maxDepth, b);
    if (y >= rowAt(0.35) && y <= rowAt(0.72)) {
      const t = (y - crownY) / Math.max(1, napeY - crownY);
      const line = bc + (bn - bc) * t;
      bulge = Math.max(bulge, b - line);
    }
  }
  // Crown flatness: how much of the head's depth sits within 3% of H of the very top.
  let flatCols = 0,
    cols = 0;
  for (let x = box.minX; x <= box.maxX; x++) {
    let top = -1;
    for (let y = box.minY; y <= box.maxY; y++)
      if (HEAD.includes(grid.at(x, y))) {
        top = y;
        break;
      }
    if (top < 0) continue;
    cols++;
    if (top - box.minY <= H * 0.03) flatCols++;
  }
  return {
    occipitalProjection: round(bulge / Math.max(1, maxDepth)),
    crownFlatness: round(flatCols / Math.max(1, cols)),
    depthToHeight: round(maxDepth / H),
  };
}

export function analyzeHead(
  front: CaptureMeta,
  face: FaceGeometry,
  profiles: CaptureMeta[],
  hairLength: "buzzed" | "short" | "medium" | "long",
): { head: HeadMetrics; caveats: string[] } {
  const caveats: string[] = [];
  const hairPenalty = hairLength === "medium" || hairLength === "long";
  const baseConf: Confidence = hairPenalty ? "low" : "medium";
  if (hairPenalty)
    caveats.push("Your current hair length hides some of your head shape, so crown and back-of-head readings are rough.");

  // --- Front-view metrics -------------------------------------------------------
  let headToFace = est(1.15, "low", "Head outline not available; using a population average.");
  let crown = est<Level>("average", "low", "Not enough data; assuming average crown height.");
  let ears = est<Level>("average", "low", "Ears weren't clearly visible.");
  let neck = est<Level>("average", "low", "Neck/collar line not visible.");
  if (front.labelMap) {
    const grid = Grid.from(front.labelMap);
    const sx = grid.w / front.imageWidth;
    const sy = grid.h / front.imageHeight;
    const box = grid.bbox(...HEAD);
    const { ref } = face;
    if (box) {
      // Widest head row between the hairline and the eyes.
      let maxW = 0;
      for (let y = Math.round(ref.trichion.y * sy); y <= Math.round(ref.eyeMid.y * sy); y++) {
        const e = grid.rowExtent(y, ...HEAD);
        if (e) maxW = Math.max(maxW, e.hi - e.lo + 1);
      }
      const ratio = maxW / sx / ref.faceWidth;
      headToFace = est(round(ratio, 2), baseConf, "Widest point of your head outline divided by cheekbone width (front photo).");

      const topToEye = ref.eyeMid.y - box.minY / sy;
      const eyeToChin = ref.menton.y - ref.eyeMid.y;
      const cr = topToEye / eyeToChin;
      crown = est(level(cr, 1.02, 1.3), baseConf, `Top of head to eye line is ${round(cr, 2)}× eye line to chin (front photo).`);

      // Ears: skin that extends sideways beyond the cheek contour, between eye line and nose base.
      let protrusion = 0,
        rows = 0,
        hairCovered = 0;
      for (let y = Math.round(ref.eyeMid.y * sy); y <= Math.round(ref.subnasale.y * sy); y++) {
        const skin = grid.rowExtent(y, SegClass.FaceSkin, SegClass.BodySkin);
        const all = grid.rowExtent(y, SegClass.FaceSkin, SegClass.BodySkin, SegClass.Hair);
        if (!skin || !all) continue;
        rows++;
        const w = (skin.hi - skin.lo + 1) / sx;
        protrusion = Math.max(protrusion, (w - ref.faceWidth) / ref.faceWidth);
        if (all.hi - all.lo > skin.hi - skin.lo + 2) hairCovered++;
      }
      if (rows) {
        const covered = hairCovered / rows > 0.5;
        ears = est(
          level(protrusion, 0.12, 0.28),
          covered ? "low" : "medium",
          covered
            ? "Hair partly covers your ears, so this is approximate."
            : `Ears extend ${Math.round(protrusion * 100)}% beyond your cheek line (front photo).`,
        );
      }

      // Neck: chin to collar on the midline.
      const cx = Math.round(ref.menton.x * sx);
      let collar = -1;
      for (let y = Math.round(ref.menton.y * sy) + 1; y < grid.h; y++)
        if (grid.at(cx, y) === SegClass.Clothes) {
          collar = y / sy;
          break;
        }
      if (collar > 0) {
        const nl = (collar - ref.menton.y) / ref.faceLength;
        neck = est(level(nl, 0.22, 0.42), "low", "Chin-to-collar distance relative to face length. Collars vary, so treat as rough.");
      }
    }
  }

  // --- Profile metrics -----------------------------------------------------------
  const sil = profiles.map(profileSilhouette).filter((s): s is ProfileSilhouette => !!s);
  let occ = est<Level>("average", "low", "Profile photos couldn't be read; assuming average.");
  let flat = est<("crown" | "occiput")[]>([], "low", "Profile photos couldn't be read.");
  if (sil.length) {
    const avg = (k: keyof ProfileSilhouette) => sil.reduce((a, s) => a + s[k], 0) / sil.length;
    const o = avg("occipitalProjection");
    const f = avg("crownFlatness");
    const agree =
      sil.length === 2 && Math.abs(sil[0]!.occipitalProjection - sil[1]!.occipitalProjection) < 0.04;
    const conf: Confidence = agree ? baseConf : downgrade(baseConf);
    occ = est(
      level(o, 0.055, 0.12),
      conf,
      `The back of your head curves out ${Math.round(o * 100)}% of head depth past a straight crown-to-nape line (${sil.length} profile${sil.length > 1 ? "s" : ""}).`,
    );
    const spots: ("crown" | "occiput")[] = [];
    if (o < 0.045) spots.push("occiput");
    if (f > 0.42) spots.push("crown");
    flat = est(spots, conf, spots.length ? "From the top and back curves of your profile outline." : "Your profile outline is evenly rounded.");
  } else {
    caveats.push("We couldn't read the side profiles clearly; back-of-head advice is generic.");
  }

  return {
    head: {
      crownHeight: crown,
      occipitalProjection: occ,
      flatSpots: flat,
      headToFaceWidth: headToFace,
      earProminence: ears,
      neckLength: neck,
    },
    caveats,
  };
}
