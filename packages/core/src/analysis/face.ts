/**
 * Facial proportions from MediaPipe FaceLandmarker's 468/478-point mesh (front photo).
 *
 * Everything is a ratio: a single uncalibrated 2D photo cannot give absolute dimensions,
 * and we never claim it does. Landmark indices refer to the canonical MediaPipe topology.
 */
import type { FaceMetrics, LabelMap, Landmark } from "../types";
import { SegClass } from "../types";
import { Grid, angleAt, clamp, dist, mid, px, round, type Vec2 } from "../geometry";

export const LM = {
  foreheadTop: 10, // top of the mesh: ~2/3 of the way up the forehead, NOT the hairline
  glabella: 9,
  noseTip: 1,
  subnasale: 2,
  menton: 152,
  cheekL: 234, // image-left face contour at cheekbone height (near zygion)
  cheekR: 454,
  templeL: 54, // forehead width points
  templeR: 284,
  jawL: 172, // gonial angle region
  jawR: 397,
  ramusL: 93, // above the jaw angle on the contour
  ramusR: 323,
  chinL: 176, // chin width points
  chinR: 400,
  browOuterL: 63,
  browOuterR: 293,
  eyeOuterL: 33,
  eyeOuterR: 263,
  lipUpper: 13,
} as const;

export interface FaceGeometry {
  metrics: FaceMetrics;
  /** Pixel-space reference points reused by hair/head analysis. */
  ref: {
    trichion: Vec2;
    foreheadTop: Vec2;
    glabella: Vec2;
    subnasale: Vec2;
    menton: Vec2;
    cheekL: Vec2;
    cheekR: Vec2;
    templeL: Vec2;
    templeR: Vec2;
    browOuterL: Vec2;
    browOuterR: Vec2;
    eyeMid: Vec2;
    faceLength: number;
    faceWidth: number;
  };
}

/**
 * Locate the hairline (trichion) on the facial midline by walking up from the forehead
 * mesh top until the label map switches from face skin to hair. Returns null if the
 * person is bald at the midline or the walk leaves the head.
 */
export function findHairlineAbove(
  grid: Grid,
  start: Vec2,
  maxWalkPx: number,
  imgW: number,
  imgH: number,
): Vec2 | null {
  const sx = grid.w / imgW;
  const sy = grid.h / imgH;
  const x = Math.round(start.x * sx);
  let y = Math.round(start.y * sy);
  const maxWalk = Math.round(maxWalkPx * sy);
  for (let i = 0; i < maxWalk && y > 0; i++, y--) {
    let hair = 0;
    for (let dx = -1; dx <= 1; dx++) if (grid.at(x + dx, y) === SegClass.Hair) hair++;
    if (hair >= 2) return { x: start.x, y: (y + 1) / sy };
    if (grid.at(x, y) === SegClass.Background) return null;
  }
  return null;
}

export function computeFaceGeometry(
  landmarks: Landmark[],
  imgW: number,
  imgH: number,
  labelMap?: LabelMap,
): FaceGeometry {
  const g = (i: number) => px(landmarks[i]!, imgW, imgH);
  const glabella = g(LM.glabella);
  const subnasale = g(LM.subnasale);
  const menton = g(LM.menton);
  const foreheadTop = g(LM.foreheadTop);
  const cheekL = g(LM.cheekL),
    cheekR = g(LM.cheekR);
  const templeL = g(LM.templeL),
    templeR = g(LM.templeR);
  const middleThird = Math.max(1, subnasale.y - glabella.y);

  let trichion: Vec2 | null = null;
  if (labelMap)
    trichion = findHairlineAbove(Grid.from(labelMap), foreheadTop, middleThird * 1.6, imgW, imgH);
  const hairlineMeasured = !!trichion;
  // Anthropometric fallback: the upper third roughly equals the middle third.
  if (!trichion) trichion = { x: glabella.x, y: glabella.y - middleThird };

  const upper = Math.max(1, glabella.y - trichion.y);
  const lower = Math.max(1, menton.y - subnasale.y);
  const total = upper + middleThird + lower;

  const faceWidth = dist(cheekL, cheekR);
  const faceLength = dist(trichion, menton);
  const foreheadW = dist(templeL, templeR);
  const jawW = dist(g(LM.jawL), g(LM.jawR));
  const chinW = dist(g(LM.chinL), g(LM.chinR));

  const jawAngle =
    (angleAt(g(LM.ramusL), g(LM.jawL), menton) + angleAt(g(LM.ramusR), g(LM.jawR), menton)) / 2;

  // Chin projection proxy: depth of menton relative to the upper lip, normalised by face width.
  // MediaPipe z is relative depth (more negative = closer to camera) on the x scale. The
  // canonical (average) face sits at -0.062, which we map to 0.5.
  const zChin = landmarks[LM.menton]!.z;
  const zLip = landmarks[LM.lipUpper]!.z;
  const proj = clamp(0.5 + (((zLip - zChin) * imgW) / faceWidth + 0.062) * 4, 0, 1);

  return {
    metrics: {
      lengthToWidth: round(faceLength / faceWidth),
      foreheadToCheek: round(foreheadW / faceWidth),
      jawToCheek: round(jawW / faceWidth),
      chinToJaw: round(chinW / jawW),
      jawAngleDeg: round(jawAngle, 1),
      thirds: [round(upper / total), round(middleThird / total), round(lower / total)],
      chinProjection: round(proj, 2),
      hairlineMeasured,
    },
    ref: {
      trichion,
      foreheadTop,
      glabella,
      subnasale,
      menton,
      cheekL,
      cheekR,
      templeL,
      templeR,
      browOuterL: g(LM.browOuterL),
      browOuterR: g(LM.browOuterR),
      eyeMid: mid(g(LM.eyeOuterL), g(LM.eyeOuterR)),
      faceLength,
      faceWidth,
    },
  };
}
