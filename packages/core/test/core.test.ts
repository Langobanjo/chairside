import { describe, expect, it } from "vitest";
import {
  CUT_LIBRARY,
  DEMO_PERSONAS,
  FACE_SHAPES,
  analyze,
  assessQuality,
  can,
  classifyFaceShape,
  computeFaceGeometry,
  consultationCost,
  decodeLabelMap,
  demoCaptures,
  demoLandmarks,
  encodeLabelMap,
  poseCorrection,
  recommend,
  retentionDates,
  buildRenderPrompt,
  getCut,
} from "../src/index";

const analyzePersona = (id: string, prefs = {}) => analyze({ captures: demoCaptures(id), preferences: { selfReportedTexture: "wavy", ...prefs } }).result;

describe("geometry", () => {
  it("round-trips label maps through RLE", () => {
    const data = Uint8Array.from({ length: 64 * 48 }, (_, i) => (i % 7 === 0 ? 1 : i % 13 === 0 ? 3 : 0));
    const map = encodeLabelMap(data, 64, 48);
    expect(Array.from(decodeLabelMap(map))).toEqual(Array.from(data));
    expect(map.rle.length).toBeLessThan(data.length * 2);
  });
});

describe("capture guidance", () => {
  it("tells the subject which way to turn, in degrees, from their point of view", () => {
    expect(poseCorrection("front", { yaw: 11, pitch: 0, roll: 0 })).toEqual({ severity: "warn", prompt: "Turn 10° to your right" });
    expect(poseCorrection("front", { yaw: -20, pitch: 0, roll: 0 }).prompt).toBe("Turn 20° to your left");
    expect(poseCorrection("front", { yaw: 0, pitch: 20, roll: 0 }).prompt).toBe("Lift your chin slightly");
    expect(poseCorrection("front", { yaw: 2, pitch: 2, roll: 1 }).severity).toBe("pass");
    expect(poseCorrection("left", { yaw: -50, pitch: 0, roll: 0 }).prompt).toMatch(/Keep turning — about 40° more to your right/);
    expect(poseCorrection("left", { yaw: 40, pitch: 0, roll: 0 }).prompt).toMatch(/Wrong side/);
  });

  const frame = (w: number, h: number, px: (x: number, y: number) => number) => {
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = px(x, y);
        rgba.set([v, v, v, 255], (y * w + x) * 4);
      }
    return { width: w, height: h, rgba };
  };
  // A head-ish blob: hair cap + face disc on a plain background.
  const labels = (w: number, h: number) => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const d = ((x - w / 2) / (w * 0.16)) ** 2 + ((y - h * 0.4) / (h * 0.12)) ** 2;
        if (d <= 1) out[y * w + x] = y < h * 0.33 ? 1 : 3;
      }
    return out;
  };

  it("passes a well-lit, sharp back-of-head frame and fails a dark, blurry one", () => {
    const w = 120,
      h = 160;
    const lab = labels(w, h);
    const good = frame(w, h, (x, y) => (lab[y * w + x] ? ((x * 7 + y * 13) % 2 ? 60 : 160) : 225));
    const r1 = assessQuality({ angle: "back", frame: good, labels: Array.from(lab).map((v) => (v === 3 ? 1 : v)) });
    expect(r1.checks.find((c) => c.id === "sharpness")?.severity).toBe("pass");
    expect(r1.checks.find((c) => c.id === "pose")?.severity).toBe("pass");
    const bad = frame(w, h, () => 12);
    const r2 = assessQuality({ angle: "back", frame: bad, labels: Array.from(lab).map((v) => (v === 3 ? 1 : v)) });
    expect(r2.ok).toBe(false);
    expect(r2.checks.find((c) => c.id === "exposure")?.prompt).toMatch(/Too dark/);
    expect(r2.checks.find((c) => c.id === "sharpness")?.severity).toBe("fail");
  });

  it("rejects a front capture with no face", () => {
    const r = assessQuality({ angle: "front", frame: frame(40, 40, () => 128) });
    expect(r.ok).toBe(false);
    expect(r.primaryPrompt).toMatch(/can't see your face/);
  });
});

describe("face analysis", () => {
  it("classifies the population-average mesh as oval-family and widened jaws as square-family", () => {
    const avg = DEMO_PERSONAS[0]!;
    const base = { ...avg, jawWiden: 0, faceLength: 1 };
    const g = computeFaceGeometry(demoLandmarks(base), 600, 800);
    expect(classifyFaceShape(g.metrics).primary).toBe("oval");
    const wide = computeFaceGeometry(demoLandmarks({ ...base, jawWiden: 0.14, faceLength: 0.9 }), 600, 800);
    const s = classifyFaceShape(wide.metrics);
    expect(["square", "triangle", "round"]).toContain(s.primary);
    const total = FACE_SHAPES.reduce((a, k) => a + s.scores[k], 0);
    expect(total).toBeCloseTo(1, 2);
  });

  it("reads scale-invariant ratios only (same result at any image size)", () => {
    const lm = demoLandmarks(DEMO_PERSONAS[1]!);
    const a = computeFaceGeometry(lm, 600, 800).metrics;
    const b = computeFaceGeometry(lm, 1200, 1600).metrics;
    expect(a.lengthToWidth).toBeCloseTo(b.lengthToWidth, 3);
    expect(a.jawAngleDeg).toBeCloseTo(b.jawAngleDeg, 1);
  });

  it("detects each demo persona's defining feature", () => {
    const alex = analyzePersona("alex");
    expect(alex.head.occipitalProjection.value).toBe("low");
    expect(alex.head.flatSpots.value).toContain("occiput");
    const sam = analyzePersona("sam");
    expect(sam.hair.norwood.value).toBeGreaterThanOrEqual(3);
    expect(sam.face.shape.scores.oblong).toBeGreaterThan(0.25);
    const jordan = analyzePersona("jordan");
    expect(jordan.head.earProminence.value).toBe("high");
    expect(["round", "square"]).toContain(jordan.face.shape.primary);
  });
});

describe("library", () => {
  it("has 25–40 well-formed cuts", () => {
    expect(CUT_LIBRARY.length).toBeGreaterThanOrEqual(25);
    expect(CUT_LIBRARY.length).toBeLessThanOrEqual(40);
    expect(new Set(CUT_LIBRARY.map((c) => c.id)).size).toBe(CUT_LIBRARY.length);
    for (const c of CUT_LIBRARY) {
      for (const v of [...Object.values(c.faceShapeFit), ...Object.values(c.textureFit), ...Object.values(c.densityFit)]) {
        expect(v).toBeGreaterThanOrEqual(-1);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(c.strategies.length).toBeGreaterThan(0);
      expect(c.spec.top.lengthIn[0]).toBeLessThanOrEqual(c.spec.top.lengthIn[1]);
    }
  });
});

describe("recommendations", () => {
  it("returns a diverse, explained, ranked set with a hero pick", () => {
    const a = analyzePersona("jordan");
    const r = recommend(a, { stylingMinutes: 5 });
    expect(r.recommendations).toHaveLength(6);
    expect(new Set(r.recommendations.map((x) => x.cutId)).size).toBe(6);
    expect(r.overall.cutId).toBe(r.recommendations[0]!.cutId);
    expect(r.recommendations.map((x) => x.score)).toEqual([...r.recommendations.map((x) => x.score)].sort((p, q) => q - p));
    for (const rec of r.recommendations) {
      expect(rec.why.length).toBeGreaterThan(20);
      expect(rec.spec.barberScript).toMatch(/^I'd like a /);
    }
    expect(r.strategiesNeeded[0]!.strategy).toBe("balance");
  });

  it("steers a receding hairline away from cuts that need a full front hairline", () => {
    const r = recommend(analyzePersona("sam"));
    const top3 = r.recommendations.slice(0, 3).map((x) => getCut(x.cutId)!);
    expect(top3.every((c) => !c.requiresFullHairline)).toBe(true);
    expect(r.strategiesNeeded.map((n) => n.strategy)).toContain("camouflage");
  });

  it("personalises specs: prominent ears keep guard length around the ears", () => {
    const a = analyzePersona("jordan");
    const r = recommend(a, {}, { count: 12 });
    const faded = r.recommendations.find((x) => x.spec.sides.technique.includes("fade"));
    expect(faded?.spec.adjustments.join(" ")).toMatch(/ears/);
    expect(faded?.spec.sides.guards).not.toContain("skin");
  });

  it("respects preferences: zero styling time and short length", () => {
    const r = recommend(analyzePersona("alex"), { stylingMinutes: 0, lengthComfort: "short", cutFrequencyWeeks: 4 });
    for (const rec of r.recommendations.slice(0, 3)) expect(getCut(rec.cutId)!.dailyStylingMinutes).toBeLessThanOrEqual(3);
  });

  it("is deterministic", () => {
    const now = new Date("2026-12-17T00:00:00Z");
    const a = analyze({ captures: demoCaptures("alex", now), now }).result;
    expect(recommend(a, {}, { now })).toEqual(recommend(a, {}, { now }));
  });
});

describe("render prompt", () => {
  it("locks identity and respects real texture and hairline", () => {
    const a = analyzePersona("sam");
    const rec = recommend(a).recommendations[0]!;
    const p = buildRenderPrompt({ cut: getCut(rec.cutId)!, spec: rec.spec, analysis: a, angle: "left", hasAnchor: true });
    expect(p).toMatch(/Change ONLY the hair/);
    expect(p).toMatch(/wavy/);
    expect(p).toMatch(/receded temples/);
    expect(p).toMatch(/second image/);
  });
});

describe("platform policy", () => {
  it("everything is unlocked while the paywall is off; gated when on", () => {
    expect(can("render_any", { plan: "free", paywallEnabled: false })).toEqual({ allowed: true });
    expect(can("render_any", { plan: "free", paywallEnabled: true })).toEqual({ allowed: false, reason: "upgrade_required" });
    expect(can("render_hero", { plan: "free", paywallEnabled: true, cutsRendered: 1 })).toEqual({ allowed: false, reason: "quota_exhausted" });
  });
  it("caps retention at 3 years", () => {
    const created = new Date("2026-01-01T00:00:00Z");
    const d = retentionDates(created, new Date("2028-12-01T00:00:00Z"), created);
    expect(d.derivedDeleteAt.getTime()).toBeLessThanOrEqual(created.getTime() + 3 * 365 * 86_400_000);
    expect(d.rawPhotosDeleteAt.toISOString()).toBe("2026-01-31T00:00:00.000Z");
  });
  it("computes consultation cost", () => {
    expect(consultationCost({ vlmCallUsd: 0.04, renderPerViewUsd: 0.15, viewsPerCut: 4, cutsRendered: 1, retryRate: 0.25, storageAndComputeUsd: 0.02 }).total).toBe(0.81);
  });
});
