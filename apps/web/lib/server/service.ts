import "server-only";
import { after } from "next/server";
import {
  ANALYSIS_STEPS,
  ANGLES,
  CONSENT_VERSION,
  RENDER_ORDER,
  RENDER_STEPS,
  RETENTION,
  analyze,
  can,
  demoCaptures,
  getCut,
  recommend,
  retentionDates,
  type AnalysisResult,
  type Angle,
  type CaptureMeta,
  type Feature,
  type JobKind,
  type Preferences,
  type RecommendationSet,
} from "@chairside/core";
import { createHash } from "node:crypto";
import { decryptJson, encryptJson, newId } from "./crypto";
import { env } from "./env";
import { normalizePhoto, renderDemoImage, serverQualityCheck } from "./images";
import type { CaptureRecord, ConsultationRecord, JobRecord, RenderRecord } from "./model";
import { renderProvider, renderView } from "./render";
import { now, repo } from "./repo";
import { blobs } from "./storage";
import { assessHairWithVlm } from "./vlm";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export interface ConsultationResult {
  analysis: AnalysisResult;
  recommendations: RecommendationSet;
}

const key = (userId: string, consultationId: string, kind: string, name: string) => `${userId}/${consultationId}/${kind}/${name}`;

// ---------------------------------------------------------------------------
// Consent & consultations
// ---------------------------------------------------------------------------
export async function createConsultation(userId: string, input: { consentVersion?: string; trainingOptIn?: boolean; demoPersona?: string; userAgent?: string | null }) {
  const t = now();
  let consentId: string | null = null;
  if (!input.demoPersona) {
    if (input.consentVersion !== CONSENT_VERSION) throw new HttpError(400, "Biometric consent for the current policy version is required.");
    consentId = `cn_${newId()}`;
    await repo().put("consents", {
      id: consentId,
      userId,
      version: CONSENT_VERSION,
      biometric: true,
      trainingOptIn: !!input.trainingOptIn,
      userAgentHash: input.userAgent ? createHash("sha256").update(input.userAgent).digest("hex").slice(0, 16) : null,
      withdrawnAt: null,
      createdAt: t,
      updatedAt: t,
    });
  }
  const c: ConsultationRecord = {
    id: `c_${newId()}`,
    userId,
    vertical: "mens_hair",
    status: "capturing",
    consentId,
    demoPersona: input.demoPersona ?? null,
    // Demo subjects get a plausible self-report so texture isn't a blind guess.
    preferences: input.demoPersona ? { selfReportedTexture: "wavy", stylingMinutes: 5 } : {},
    resultEnc: null,
    heroCutId: null,
    faceShapeLabel: null,
    completedAt: null,
    lastActiveAt: t,
    error: null,
    createdAt: t,
    updatedAt: t,
  };
  c.consultationId = c.id;
  await repo().put("consultations", c);

  if (input.demoPersona) {
    const caps = demoCaptures(input.demoPersona);
    for (const angle of ANGLES) {
      const meta = caps[angle];
      const img = await renderDemoImage(meta);
      await storeCapture(userId, c, angle, img, meta);
    }
  }
  return c;
}

export async function getConsultation(userId: string, id: string): Promise<ConsultationRecord> {
  const c = await repo().get("consultations", id);
  if (!c || c.userId !== userId) throw new HttpError(404, "Consultation not found.");
  return c;
}

export function readResult(c: ConsultationRecord): ConsultationResult | null {
  return c.resultEnc ? decryptJson<ConsultationResult>(c.resultEnc, `result:${c.id}`) : null;
}

async function touch(c: ConsultationRecord, patch: Partial<ConsultationRecord> = {}) {
  const t = now();
  const next = { ...c, ...patch, updatedAt: t, lastActiveAt: t };
  await repo().put("consultations", next);
  return next;
}

export async function listCaptures(consultationId: string) {
  return repo().find("captures", { consultationId });
}

export function captureMeta(cap: CaptureRecord): CaptureMeta {
  return decryptJson<CaptureMeta>(cap.metaEnc, `meta:${cap.id}`);
}

async function storeCapture(userId: string, c: ConsultationRecord, angle: Angle, jpeg: Buffer, meta: CaptureMeta) {
  const id = `${c.id}:${angle}`;
  const imageKey = key(userId, c.id, "captures", `${angle}.jpg`);
  await blobs().put(imageKey, jpeg);
  const t = now();
  await repo().put("captures", { id, userId, consultationId: c.id, angle, imageKey, metaEnc: encryptJson(meta, `meta:${id}`), qualityScore: meta.quality.score, createdAt: t, updatedAt: t });
}

export async function saveCapture(userId: string, consultationId: string, angle: Angle, file: Buffer, meta: CaptureMeta) {
  const c = await getConsultation(userId, consultationId);
  if (c.status === "analyzing") throw new HttpError(409, "Analysis is already running.");
  const photo = await normalizePhoto(file);
  // Landmarks are normalised to the image, so they survive resizing; record the stored size.
  const stored: CaptureMeta = { ...meta, angle, imageWidth: photo.width, imageHeight: photo.height };
  const report = await serverQualityCheck(photo.bytes, stored);
  if (!report.ok) throw new HttpError(422, report.primaryPrompt ?? "Photo didn't pass quality checks.", report);
  stored.quality = report;
  await storeCapture(userId, c, angle, photo.bytes, stored);
  await touch(c, { status: "capturing" });
  return report;
}

export async function savePreferences(userId: string, consultationId: string, prefs: Preferences) {
  const c = await getConsultation(userId, consultationId);
  await touch(c, { preferences: prefs });
}

// ---------------------------------------------------------------------------
// Jobs (run after the response via next/server `after`; swap for a durable queue at scale)
// ---------------------------------------------------------------------------
async function createJob(userId: string, consultationId: string, kind: JobKind, payload: Record<string, unknown>, steps: number): Promise<JobRecord> {
  const t = now();
  const job: JobRecord = { id: `j_${newId()}`, userId, consultationId, kind, status: "queued", progress: { step: "queued", stepIndex: 0, stepCount: steps, message: "Queued" }, payload, error: null, createdAt: t, updatedAt: t };
  await repo().put("jobs", job);
  return job;
}

async function progress(job: JobRecord, stepIndex: number, step: string, message: string) {
  job.status = "running";
  job.progress = { step, stepIndex, stepCount: job.progress.stepCount, message };
  job.updatedAt = now();
  await repo().put("jobs", job);
}

export async function getJob(userId: string, id: string) {
  const j = await repo().get("jobs", id);
  if (!j || j.userId !== userId) throw new HttpError(404, "Job not found.");
  return j;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function startAnalysis(userId: string, consultationId: string) {
  const c = await getConsultation(userId, consultationId);
  const caps = await listCaptures(c.id);
  const missing = ANGLES.filter((a) => !caps.some((x) => x.angle === a));
  if (missing.length) throw new HttpError(400, `Missing photos: ${missing.join(", ")}.`);
  const job = await createJob(userId, c.id, "analysis", {}, ANALYSIS_STEPS.length);
  await touch(c, { status: "analyzing", error: null });
  after(() => runAnalysis(job));
  return job;
}

async function runAnalysis(job: JobRecord) {
  let c = await repo().get("consultations", job.consultationId);
  if (!c) return;
  try {
    const step = async (i: number, minMs = 650) => {
      const s = ANALYSIS_STEPS[i]!;
      await progress(job, i, s.id, s.label);
      // A short floor per step keeps the reveal legible; real work usually takes longer.
      await pause(c!.demoPersona ? minMs : 150);
    };
    await step(0);
    const caps = await listCaptures(c.id);
    const metas = Object.fromEntries(caps.map((x) => [x.angle, captureMeta(x)])) as Record<Angle, CaptureMeta>;
    await step(1);
    await step(2);
    await step(3);
    await step(4, 400);
    let vlm = null;
    if (!c.demoPersona) {
      const photos: Partial<Record<Angle, Buffer>> = {};
      for (const cap of caps) photos[cap.angle] = (await blobs().get(cap.imageKey)) ?? undefined;
      vlm = await assessHairWithVlm(photos);
    }
    const { result } = analyze({ captures: metas, preferences: c.preferences, vlm: vlm ?? undefined });
    if (!vlm && !c.demoPersona && env.anthropicKey === "") result.caveats.push("Vision analysis is off on this server, so texture and crown details rely on your answers and outline measurements.");
    await step(5);
    const recs = recommend(result, c.preferences);
    await step(6, 500);
    c = await repo().get("consultations", job.consultationId);
    if (!c) return;
    const t = now();
    await repo().put("consultations", {
      ...c,
      status: "ready",
      resultEnc: encryptJson({ analysis: result, recommendations: recs } satisfies ConsultationResult, `result:${c.id}`),
      heroCutId: recs.overall.cutId,
      faceShapeLabel: result.face.shape.label,
      completedAt: t,
      lastActiveAt: t,
      updatedAt: t,
    });
    job.status = "succeeded";
    job.progress = { ...job.progress, stepIndex: ANALYSIS_STEPS.length, message: "Done" };
    job.updatedAt = t;
    await repo().put("jobs", job);
  } catch (err) {
    console.error("[analysis] failed", err);
    const msg = err instanceof Error ? err.message : "Analysis failed";
    job.status = "failed";
    job.error = msg;
    job.updatedAt = now();
    await repo().put("jobs", job);
    if (c) await repo().put("consultations", { ...c, status: "failed", error: msg, updatedAt: now() });
  }
}

// ---------------------------------------------------------------------------
// Entitlements
// ---------------------------------------------------------------------------
export async function assertCan(userId: string, feature: Feature, consultationId?: string) {
  let cutsRendered = 0;
  if (consultationId && (feature === "render_hero" || feature === "render_any")) {
    const r = await repo().find("renders", { consultationId });
    cutsRendered = new Set(r.filter((x) => x.status !== "failed").map((x) => x.cutId)).size;
  }
  const d = can(feature, { plan: "free", paywallEnabled: env.paywallEnabled, cutsRendered });
  if (!d.allowed) throw new HttpError(402, d.reason === "quota_exhausted" ? "You've used your preview renders for this consultation." : "This is a premium feature.", { reason: d.reason, feature });
}

// ---------------------------------------------------------------------------
// Renders
// ---------------------------------------------------------------------------
export async function startRender(userId: string, consultationId: string, cutId: string) {
  const c = await getConsultation(userId, consultationId);
  const result = readResult(c);
  if (!result) throw new HttpError(409, "Run the analysis first.");
  const rec = result.recommendations.recommendations.find((r) => r.cutId === cutId);
  if (!rec || !getCut(cutId)) throw new HttpError(404, "That cut isn't in your recommendations.");
  const existing = (await repo().find("renders", { consultationId })).filter((r) => r.cutId === cutId);
  if (existing.some((r) => r.status === "running" || r.status === "queued")) throw new HttpError(409, "Already rendering.");
  if (!existing.length) await assertCan(userId, cutId === c.heroCutId ? "render_hero" : "render_any", consultationId);
  const job = await createJob(userId, c.id, "render", { cutId }, RENDER_STEPS.length);
  const t = now();
  for (const angle of RENDER_ORDER)
    await repo().put("renders", { id: `${c.id}:${cutId}:${angle}`, userId, consultationId: c.id, cutId, angle, status: "queued", imageKey: null, provider: renderProvider().id, identityScore: null, error: null, createdAt: t, updatedAt: t });
  after(() => runRender(job, cutId));
  return job;
}

async function runRender(job: JobRecord, cutId: string) {
  const c = await repo().get("consultations", job.consultationId);
  if (!c) return;
  const result = readResult(c)!;
  const rec = result.recommendations.recommendations.find((r) => r.cutId === cutId)!;
  const cut = getCut(cutId)!;
  const provider = renderProvider();
  const caps = await listCaptures(c.id);
  let anchor: Buffer | undefined;
  let failures = 0;
  const stepFor: Record<Angle, number> = { front: 1, left: 2, right: 2, back: 3 };
  await progress(job, 0, RENDER_STEPS[0].id, RENDER_STEPS[0].label);
  for (const [i, angle] of RENDER_ORDER.entries()) {
    const s = RENDER_STEPS[stepFor[angle]]!;
    await progress(job, stepFor[angle], s.id, s.label);
    const id = `${c.id}:${cutId}:${angle}`;
    const rec0 = (await repo().get("renders", id))!;
    await repo().put("renders", { ...rec0, status: "running", updatedAt: now() });
    try {
      const cap = caps.find((x) => x.angle === angle)!;
      const photo = (await blobs().get(cap.imageKey))!;
      const view = await renderView({ provider, angle, photo, meta: captureMeta(cap), cut, spec: rec.spec, analysis: result.analysis, anchor, seed: i });
      if (angle === "front") anchor = view.raw;
      const imageKey = key(c.userId, c.id, "renders", `${cutId}-${angle}.jpg`);
      await blobs().put(imageKey, view.image);
      await repo().put("renders", { ...rec0, status: "succeeded", imageKey, identityScore: view.identityScore, updatedAt: now() });
    } catch (err) {
      failures++;
      console.error("[render] view failed", angle, err);
      await repo().put("renders", { ...rec0, status: "failed", error: err instanceof Error ? err.message : "Render failed", updatedAt: now() });
    }
  }
  await progress(job, 4, RENDER_STEPS[4].id, RENDER_STEPS[4].label);
  job.status = failures === RENDER_ORDER.length ? "failed" : "succeeded";
  job.error = failures ? `${failures} view(s) failed` : null;
  job.progress = { ...job.progress, stepIndex: RENDER_STEPS.length, message: "Done" };
  job.updatedAt = now();
  await repo().put("jobs", job);
}

export async function listRenders(userId: string, consultationId: string): Promise<RenderRecord[]> {
  await getConsultation(userId, consultationId);
  return repo().find("renders", { consultationId });
}

// ---------------------------------------------------------------------------
// Sharing
// ---------------------------------------------------------------------------
export async function createShare(userId: string, consultationId: string, cutId: string) {
  const c = await getConsultation(userId, consultationId);
  await assertCan(userId, "share_link");
  const existing = (await repo().find("shares", { consultationId: c.id })).find((s) => s.cutId === cutId && !s.revokedAt);
  if (existing) return existing;
  const t = now();
  const share = { id: newId(16), userId, consultationId: c.id, cutId, revokedAt: null, createdAt: t, updatedAt: t };
  await repo().put("shares", share);
  return share;
}

/** Public, image-free view of a Cut Card. Biometric measurements are never included. */
export async function readShare(token: string) {
  const s = await repo().get("shares", token);
  if (!s || s.revokedAt) throw new HttpError(404, "This link has expired or was revoked.");
  const c = await repo().get("consultations", s.consultationId);
  const result = c && readResult(c);
  const rec = result?.recommendations.recommendations.find((r) => r.cutId === s.cutId);
  if (!rec) throw new HttpError(404, "This link has expired or was revoked.");
  return { cut: getCut(s.cutId)!, recommendation: rec, createdAt: s.createdAt };
}

// ---------------------------------------------------------------------------
// Deletion, export, retention
// ---------------------------------------------------------------------------
async function purgeConsultation(c: ConsultationRecord, rawOnly = false) {
  const caps = await repo().find("captures", { consultationId: c.id });
  const renders = await repo().find("renders", { consultationId: c.id });
  const keys = [...caps.map((x) => x.imageKey), ...renders.map((r) => r.imageKey).filter((k): k is string => !!k)];
  await blobs().remove(keys);
  await repo().remove("captures", caps.map((x) => x.id));
  await repo().remove("renders", renders.map((r) => r.id));
  if (rawOnly) return keys.length;
  const jobs = await repo().find("jobs", { consultationId: c.id });
  const shares = await repo().find("shares", { consultationId: c.id });
  await repo().remove("jobs", jobs.map((j) => j.id));
  await repo().remove("shares", shares.map((s) => s.id));
  await repo().remove("consultations", [c.id]);
  return keys.length + caps.length + renders.length + jobs.length + shares.length + 1;
}

export async function deleteConsultation(userId: string, id: string) {
  const c = await getConsultation(userId, id);
  const n = await purgeConsultation(c);
  await logDeletion(userId, "user_request", n);
}

export async function deleteAllUserData(userId: string) {
  let n = 0;
  for (const c of await repo().find("consultations", { userId })) n += await purgeConsultation(c);
  const consents = await repo().find("consents", { userId });
  await repo().remove("consents", consents.map((x) => x.id));
  n += consents.length;
  await logDeletion(userId, "user_request", n);
  return n;
}

async function logDeletion(userId: string, reason: "user_request" | "retention" | "consent_withdrawn", objectCount: number) {
  const t = now();
  // Store a one-way hash, not the user id, so the audit log itself isn't personal data.
  const hashed = createHash("sha256").update(userId).digest("hex").slice(0, 24);
  await repo().put("deletions", { id: `d_${newId()}`, userId: hashed, reason, objectCount, createdAt: t, updatedAt: t });
}

export async function exportUserData(userId: string) {
  const consultations = await repo().find("consultations", { userId });
  return {
    exportedAt: now(),
    consents: (await repo().find("consents", { userId })).map(({ userAgentHash: _u, ...c }) => c),
    consultations: consultations.map((c) => ({
      id: c.id,
      createdAt: c.createdAt,
      status: c.status,
      preferences: c.preferences,
      result: readResult(c),
    })),
    note: "Photos are available individually from your consultation pages and are not embedded here.",
  };
}

export async function runRetentionSweep(at = new Date()) {
  let purged = 0;
  for (const c of await repo().all("consultations")) {
    const created = new Date(c.createdAt);
    if (!c.completedAt) {
      if (at.getTime() - new Date(c.lastActiveAt).getTime() > RETENTION.abandonedDraftDays * 86_400_000) {
        purged += await purgeConsultation(c);
        await logDeletion(c.userId, "retention", 1);
      }
      continue;
    }
    const d = retentionDates(new Date(c.completedAt), new Date(c.lastActiveAt), created);
    if (at >= d.derivedDeleteAt) {
      purged += await purgeConsultation(c);
      await logDeletion(c.userId, "retention", 1);
    } else if (at >= d.rawPhotosDeleteAt) {
      const n = await purgeConsultation(c, true);
      if (n) await logDeletion(c.userId, "retention", n);
      purged += n;
    }
  }
  return { purged };
}

/** Owner-only image read. */
export async function readImage(userId: string, imageKey: string) {
  if (!imageKey.startsWith(`${userId}/`)) throw new HttpError(404, "Not found.");
  const bytes = await blobs().get(imageKey);
  if (!bytes) throw new HttpError(404, "Not found.");
  return bytes;
}
