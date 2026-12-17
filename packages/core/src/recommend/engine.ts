/**
 * Recommendation engine.
 *
 * 1. Derive the styling strategies this head needs (balance / sharpen / soften / camouflage /
 *    low-maintenance), each with a weight and a plain-English reason.
 * 2. Score every cut in the library with an explainable additive model: face-shape fit
 *    (probability-weighted across hybrid shapes), hair texture/density fit, strategy-effect
 *    alignment, hairline/head constraints and preferences. Each term records a reason.
 * 3. Pick a diverse top set (one strong option per needed strategy, then by score) and a hero.
 *
 * Deterministic and pure, so results are reproducible and unit-testable. An LLM is NOT in the
 * ranking loop; copy could be polished by one later without changing what is recommended.
 */
import type {
  AnalysisResult,
  CutDefinition,
  FeatureReason,
  Preferences,
  Recommendation,
  RecommendationSet,
  Strategy,
  StrategyNeed,
} from "../types";
import { FACE_SHAPES } from "../types";
import { CUT_LIBRARY } from "../library/cuts";
import { shapeName } from "../analysis/faceShape";
import { clamp } from "../geometry";
import { personalizeSpec } from "./spec";

export const RECOMMENDER_VERSION = "2026.12-mvp1";

export const STRATEGY_LABEL: Record<Strategy, string> = {
  balance: "Balance",
  sharpen: "Sharpen",
  soften: "Soften",
  camouflage: "Camouflage",
  low_maintenance: "Low-maintenance",
};

export const STRATEGY_BLURB: Record<Strategy, string> = {
  balance: "Reshape your overall silhouette toward even proportions.",
  sharpen: "Add structure and clean lines to define softer features.",
  soften: "Add texture and movement to offset strong angles.",
  camouflage: "Draw the eye away from areas you'd rather not highlight.",
  low_maintenance: "Looks good with minimal daily effort and fewer barber visits.",
};

interface Targets {
  height: number; // -1 (keep it flat) .. 1 (add height)
  width: number; // -1 (keep sides tight) .. 1 (add side fullness)
  structure: number; // -1 (soft) .. 1 (sharp)
  hairlineCover: number; // 0..1
  crownCover: number; // 0..1
  earCover: number; // 0..1
}

export function deriveNeeds(a: AnalysisResult, prefs: Preferences = {}): { needs: StrategyNeed[]; targets: Targets } {
  const m = a.face.metrics;
  const sc = a.face.shape.scores;
  const needs: StrategyNeed[] = [];
  const t: Targets = { height: 0, width: 0, structure: 0, hairlineCover: 0, crownCover: 0, earCover: 0 };

  // Balance: proportions. Short/wide faces want height; long faces want width and less height.
  const lw = m.lengthToWidth;
  if (lw < 1.32 || sc.round + sc.square > 0.45) {
    const w = clamp((1.36 - lw) / 0.16, 0.3, 1);
    t.height += w;
    t.width -= w * 0.7;
    needs.push({ strategy: "balance", weight: w, reason: `Your face is ${lw.toFixed(2)}× as long as it is wide. Height on top and tighter sides lengthen it visually.` });
  } else if (lw > 1.5 || sc.oblong > 0.3) {
    const w = clamp((lw - 1.46) / 0.14, 0.3, 1);
    t.height -= w;
    t.width += w * 0.8;
    t.hairlineCover += w * 0.4;
    needs.push({ strategy: "balance", weight: w, reason: `Your face is ${lw.toFixed(2)}× as long as it is wide. Avoiding extra height and keeping some fullness at the sides shortens it visually.` });
  }
  if (sc.triangle > 0.25 || m.jawToCheek - m.foreheadToCheek > 0.06) {
    t.width += 0.3;
    t.height += 0.2;
    needs.push({ strategy: "balance", weight: 0.5, reason: "Your jaw is wider than your forehead; a little fullness up top balances the lower face." });
  }
  if (sc.heart + sc.diamond > 0.4) {
    t.width += 0.3;
    t.hairlineCover += 0.3;
    needs.push({ strategy: "balance", weight: 0.45, reason: "Your face is widest at the forehead or cheekbones; texture at the sides and a softer fringe balance a narrower chin." });
  }

  // Sharpen vs soften: jaw angularity.
  if (m.jawAngleDeg > 138 || sc.round > 0.3) {
    const w = clamp((m.jawAngleDeg - 132) / 10, 0.35, 1);
    t.structure += w;
    needs.push({ strategy: "sharpen", weight: w, reason: `Your jawline is soft (a ~${Math.round(m.jawAngleDeg)}° angle). Clean lines and structure in the cut add definition.` });
  } else if (m.jawAngleDeg < 129 || sc.square + sc.diamond > 0.45) {
    const w = clamp((131 - m.jawAngleDeg) / 8, 0.3, 0.9);
    t.structure -= w;
    needs.push({ strategy: "soften", weight: w, reason: `Your jaw is strongly angular (~${Math.round(m.jawAngleDeg)}°). Texture and movement keep the overall look from reading severe.` });
  }

  // Camouflage.
  const hair = a.hair,
    head = a.head;
  const camo: string[] = [];
  let camoW = 0;
  if (hair.norwood.value >= 2) {
    const w = hair.norwood.value >= 3 ? 1 : 0.55;
    t.hairlineCover += w;
    camoW = Math.max(camoW, w);
    camo.push(hair.norwood.value >= 3 ? "receding temples" : "a mature hairline");
  }
  if (m.thirds[0] > 0.37) {
    t.hairlineCover += 0.4;
    camoW = Math.max(camoW, 0.4);
    camo.push("a taller forehead");
  }
  if (hair.crownThinning.value) {
    t.crownCover += 0.8;
    camoW = Math.max(camoW, 0.7);
    camo.push("lighter density at the crown");
  }
  if (head.earProminence.value === "high") {
    t.earCover += 0.8;
    camoW = Math.max(camoW, 0.6);
    camo.push("ears that stand out");
  }
  if (head.occipitalProjection.value === "low" || head.flatSpots.value.length) {
    t.crownCover += 0.4;
    camoW = Math.max(camoW, 0.5);
    camo.push(head.flatSpots.value.includes("crown") ? "a flatter crown" : "a flatter back of head");
  }
  if (head.crownHeight.value === "low") {
    t.height += 0.3;
    camo.push("a lower crown");
    camoW = Math.max(camoW, 0.35);
  }
  if (camo.length)
    needs.push({ strategy: "camouflage", weight: camoW, reason: `We'll work around ${listify(camo)}.` });

  // Low maintenance.
  const lowEffort = prefs.stylingMinutes !== undefined && prefs.stylingMinutes <= 2;
  const rareCuts = (prefs.cutFrequencyWeeks ?? 0) >= 6;
  if (lowEffort || rareCuts || prefs.lifestyle?.includes("gym") || prefs.lifestyle?.includes("swims"))
    needs.push({
      strategy: "low_maintenance",
      weight: lowEffort && rareCuts ? 1 : 0.6,
      reason: [lowEffort ? `you want to style in ${prefs.stylingMinutes === 0 ? "no time at all" : "two minutes or less"}` : "", rareCuts ? `you see a barber every ${prefs.cutFrequencyWeeks}+ weeks` : "", prefs.lifestyle?.includes("gym") ? "you train often" : ""]
        .filter(Boolean)
        .join(", ")
        .replace(/^./, (c) => c.toUpperCase()) + ".",
    });

  // Merge duplicate strategies (balance can fire more than once).
  const merged = new Map<Strategy, StrategyNeed>();
  for (const n of needs) {
    const ex = merged.get(n.strategy);
    if (!ex) merged.set(n.strategy, { ...n });
    else merged.set(n.strategy, { strategy: n.strategy, weight: Math.min(1, ex.weight + n.weight * 0.5), reason: `${ex.reason} ${n.reason}` });
  }
  return {
    needs: [...merged.values()].sort((x, y) => y.weight - x.weight),
    targets: {
      height: clamp(t.height, -1, 1),
      width: clamp(t.width, -1, 1),
      structure: clamp(t.structure, -1, 1),
      hairlineCover: clamp(t.hairlineCover),
      crownCover: clamp(t.crownCover),
      earCover: clamp(t.earCover),
    },
  };
}

function listify(xs: string[]) {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

const LENGTH_RANK = { buzz: 0, short: 1, medium: 2, long: 3 } as const;

export interface ScoredCut {
  cut: CutDefinition;
  score: number;
  reasons: FeatureReason[];
  watchOuts: string[];
  strategy: Strategy;
}

export function scoreCut(cut: CutDefinition, a: AnalysisResult, prefs: Preferences, needs: StrategyNeed[], t: Targets): ScoredCut {
  const reasons: FeatureReason[] = [];
  const watch: string[] = [];
  let raw = 0;
  const add = (feature: string, weight: number, text: string) => {
    raw += weight;
    if (Math.abs(weight) >= 2.5 && text) {
      if (weight > 0) reasons.push({ feature, weight, text });
      else watch.push(text);
    }
  };
  const shape = a.face.shape;

  // Face shape, weighted across the probability distribution (handles hybrids naturally).
  let fit = 0;
  for (const s of FACE_SHAPES) fit += shape.scores[s] * cut.faceShapeFit[s];
  add("faceShape", fit * 22, fit > 0.4 ? `A proven match for ${shape.label.toLowerCase()} faces.` : fit < 0 ? `Not usually flattering on ${shapeName(shape.primary).toLowerCase()} faces.` : "");

  // Texture & density. Low-confidence texture: hedge toward the cut's average texture fit.
  const tex = a.hair.texture;
  const tf = cut.textureFit[tex.value];
  const avgTf = (cut.textureFit.straight + cut.textureFit.wavy + cut.textureFit.curly + cut.textureFit.coily) / 4;
  const texFit = tex.confidence === "low" ? (tf + avgTf) / 2 : tf;
  add("texture", texFit * 18, texFit > 0.7 ? `Works with your ${tex.value} hair instead of fighting it.` : texFit < 0 ? `Hard to achieve with ${tex.value} hair without daily effort.` : "");
  const df = cut.densityFit[a.hair.density.value];
  add("density", df * 8, df < 0 ? `Needs denser hair than you have to look full.` : a.hair.density.value === "low" && df > 0.6 ? "Looks full even with finer density." : "");

  // Strategy-effect alignment.
  const e = cut.effects;
  add("height", t.height * (e.height - 0.4) * 16, t.height > 0.3 && e.height > 0.55 ? "Builds height on top to lengthen your face." : t.height < -0.3 && e.height > 0.6 ? "Adds height your face shape doesn't need." : t.height < -0.3 && e.height < 0.35 ? "Keeps the top low so your face doesn't look longer." : "");
  add("width", t.width * (e.width - 0.25) * 12, t.width > 0.3 && e.width > 0.4 ? "Adds fullness at the sides for balance." : t.width < -0.3 && e.width < 0.2 ? "Keeps the sides tight to slim the face." : "");
  add("structure", t.structure * (e.structure - 0.5) * 14, t.structure > 0.3 && e.structure > 0.65 ? "Sharp lines add definition to a softer jawline." : t.structure < -0.3 && e.structure < 0.35 ? "Soft texture offsets your strong angles." : "");
  add("hairlineCover", t.hairlineCover * (e.hairlineCover - 0.35) * 16, t.hairlineCover > 0.4 && e.hairlineCover > 0.7 ? "Forward texture draws the eye away from the temples." : t.hairlineCover > 0.5 && e.hairlineCover < 0.15 ? "Exposes the hairline completely." : "");
  add("crownCover", t.crownCover * (e.crownCover - 0.4) * 10, t.crownCover > 0.4 && e.crownCover > 0.6 ? "Leaves weight at the crown and back to even out the shape." : "");
  add("earCover", t.earCover * (e.earCover - 0.2) * 12, t.earCover > 0.4 && e.earCover > 0.4 ? "Length around the ears makes them less prominent." : "");

  // Hard-ish constraints.
  const nw = a.hair.norwood.value;
  if (cut.requiresFullHairline && nw >= 3) add("hairline", -16, "Relies on a full front hairline — it would expose the temples.");
  else if (cut.requiresFullHairline && nw === 2) add("hairline", -5, "");
  if (nw >= 5 || (a.hair.density.value === "low" && a.hair.crownThinning.value)) {
    if (cut.lengthCategory === "buzz") add("thinning", 14, "Short all over is the most flattering move with advanced thinning.");
    else if (cut.lengthCategory !== "short") add("thinning", -10, "Longer lengths would make thinning more visible.");
  }
  if (a.head.earProminence.value === "high" && cut.spec.sides.technique === "skin_fade" && cut.spec.sides.fadeHeight === "high")
    add("ears", -6, "A high skin fade would make your ears stand out.");
  if ((a.head.occipitalProjection.value === "low" || a.head.flatSpots.value.includes("occiput")) && cut.spec.sides.fadeHeight === "high")
    add("occiput", -5, "A high fade exposes a flatter back of head.");
  if (a.hair.whorl.value === "double" && cut.lengthCategory === "short" && cut.effects.crownCover < 0.4) add("whorl", -3, "");

  // Preferences.
  if (prefs.stylingMinutes !== undefined) {
    const over = cut.dailyStylingMinutes - prefs.stylingMinutes;
    if (over > 1) add("styling", -Math.min(12, over * 2), `Needs about ${cut.dailyStylingMinutes} minutes of styling a day.`);
    else if (cut.dailyStylingMinutes <= prefs.stylingMinutes) add("styling", 3, `Fits your ${prefs.stylingMinutes}-minute routine.`);
  }
  if (prefs.lengthComfort && prefs.lengthComfort !== "open") {
    const gap = Math.abs(LENGTH_RANK[cut.lengthCategory] - LENGTH_RANK[prefs.lengthComfort]);
    if (gap >= 2) add("length", -12, `Much ${LENGTH_RANK[cut.lengthCategory] > LENGTH_RANK[prefs.lengthComfort] ? "longer" : "shorter"} than you're comfortable with.`);
    else if (gap === 1) add("length", -4, "");
    else add("length", 3, "Right in your comfort zone for length.");
  }
  if (prefs.cutFrequencyWeeks && prefs.cutFrequencyWeeks > cut.weeksBetweenCuts[1] + 1)
    add("frequency", -Math.min(10, (prefs.cutFrequencyWeeks - cut.weeksBetweenCuts[1]) * 2.5), `Loses its shape after ~${cut.weeksBetweenCuts[1]} weeks; you go ${prefs.cutFrequencyWeeks}.`);
  if (prefs.profession === "corporate") add("formality", (cut.formality - 0.5) * 10, cut.formality >= 0.8 ? "Polished enough for a conservative office." : cut.formality <= 0.2 ? "May read too casual for a conservative office." : "");
  if (prefs.profession === "creative") add("formality", (0.6 - cut.formality) * 4, "");
  if (prefs.lifestyle?.includes("helmet") && cut.effects.height > 0.6) add("helmet", -6, "Height won't survive a helmet.");
  if (prefs.lifestyle?.includes("gym") || prefs.lifestyle?.includes("swims")) add("active", (3 - cut.maintenance) * 1.5, cut.maintenance <= 2 ? "Bounces back after workouts and showers." : "");

  // Strategy bonus: reward serving the strongest needs.
  let best: Strategy = cut.strategies[0]!;
  let bestW = -1;
  for (const n of needs) {
    if (cut.strategies.includes(n.strategy)) {
      raw += n.weight * 4;
      if (n.weight > bestW) {
        bestW = n.weight;
        best = n.strategy;
      }
    }
  }

  // Map raw (~-40..+75) to 0..100 with a soft curve; a typical good match lands in the 70s–80s.
  const score = Math.round(100 / (1 + Math.exp(-(raw - 26) / 13)));
  reasons.sort((x, y) => y.weight - x.weight);
  return { cut, score, reasons: reasons.slice(0, 4), watchOuts: watch.slice(0, 3), strategy: best };
}

export function recommend(
  a: AnalysisResult,
  prefs: Preferences = {},
  opts: { count?: number; library?: CutDefinition[]; now?: Date } = {},
): RecommendationSet {
  const { count = 6, library = CUT_LIBRARY, now = new Date() } = opts;
  const { needs, targets } = deriveNeeds(a, prefs);
  const scored = library
    .filter((c) => c.vertical === a.vertical)
    .map((c) => scoreCut(c, a, prefs, needs, targets))
    .sort((x, y) => y.score - x.score);

  // Diversity: best cut per needed strategy first, then fill by score.
  const picked: ScoredCut[] = [];
  for (const n of needs) {
    const c = scored.find((s) => s.cut.strategies.includes(n.strategy) && !picked.some((p) => p.cut.id === s.cut.id) && s.score >= 45);
    if (c) picked.push({ ...c, strategy: n.strategy });
  }
  for (const s of scored) {
    if (picked.length >= count) break;
    if (!picked.some((p) => p.cut.id === s.cut.id)) picked.push(s);
  }
  const final = picked.slice(0, count).sort((x, y) => y.score - x.score);

  const recommendations: Recommendation[] = final.map((s, i) => ({
    cutId: s.cut.id,
    cutName: s.cut.name,
    rank: i + 1,
    score: s.score,
    strategy: s.strategy,
    strategies: s.cut.strategies,
    why: explain(s, a),
    reasons: s.reasons,
    watchOuts: s.watchOuts,
    maintenance: s.cut.maintenance,
    weeksBetweenCuts: s.cut.weeksBetweenCuts,
    dailyStylingMinutes: s.cut.dailyStylingMinutes,
    products: s.cut.products,
    spec: personalizeSpec(s.cut, a, prefs),
  }));

  const hero = final[0]!;
  return {
    version: RECOMMENDER_VERSION,
    strategiesNeeded: needs,
    recommendations,
    overall: {
      cutId: hero.cut.id,
      headline: `Your cut: the ${hero.cut.name}.`,
      rationale: heroRationale(hero, a, needs),
    },
    createdAt: now.toISOString(),
  };
}

function explain(s: ScoredCut, a: AnalysisResult): string {
  const lead = s.cut.summary;
  const r = s.reasons.slice(0, 2).map((x) => x.text);
  if (!r.length) return `${lead} A solid all-rounder for your ${a.face.shape.label.toLowerCase()} face.`;
  return `${lead} ${r.join(" ")}`;
}

function heroRationale(s: ScoredCut, a: AnalysisResult, needs: StrategyNeed[]): string {
  const top = needs[0];
  const serves = needs.filter((n) => s.cut.strategies.includes(n.strategy)).map((n) => STRATEGY_LABEL[n.strategy].toLowerCase());
  const parts = [
    `With a${/^[aeiou]/i.test(a.face.shape.label) ? "n" : ""} ${a.face.shape.label.toLowerCase()} face and ${a.hair.density.value}-density ${a.hair.texture.value} hair, the ${s.cut.name} is the strongest overall fit.`,
    serves.length ? `It does the most important jobs for you at once: ${listify(serves)}.` : "",
    top && s.cut.strategies.includes(top.strategy) ? top.reason : "",
    `Expect about ${s.cut.dailyStylingMinutes === 0 ? "zero" : `${s.cut.dailyStylingMinutes} minute${s.cut.dailyStylingMinutes === 1 ? "" : "s"} of`} styling a day and a trim every ${s.cut.weeksBetweenCuts[0]}–${s.cut.weeksBetweenCuts[1]} weeks.`,
  ];
  return parts.filter(Boolean).join(" ");
}
