/**
 * Versioned JSON API (v1). One router file keeps the surface explicit and greppable; every
 * client — this web app, a future Expo app, partner integrations — talks to these routes.
 */
import { z } from "zod";
import { CONSENT_SECTIONS, CONSENT_VERSION, CUT_LIBRARY, DEMO_PERSONAS, getCut, type Angle, type CaptureMeta } from "@chairside/core";
import { env } from "@/lib/server/env";
import { getUserId, clearSession } from "@/lib/server/session";
import { cutCardPdf } from "@/lib/server/pdf";
import {
  HttpError,
  assertCan,
  createConsultation,
  createShare,
  deleteAllUserData,
  deleteConsultation,
  exportUserData,
  getConsultation,
  getJob,
  listCaptures,
  listRenders,
  readImage,
  readResult,
  readShare,
  runRetentionSweep,
  saveCapture,
  savePreferences,
  startAnalysis,
  startRender,
} from "@/lib/server/service";
import { blobs } from "@/lib/server/storage";
import { repo } from "@/lib/server/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ path: string[] }> };
type Handler = (req: Request, m: RegExpMatchArray, uid: () => Promise<string>) => Promise<Response>;

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// --- Validation ---------------------------------------------------------------
const AngleZ = z.enum(["front", "left", "right", "back"]);
const LandmarkZ = z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() });
const MetaZ = z.object({
  angle: AngleZ,
  imageWidth: z.number().int().positive().max(8000),
  imageHeight: z.number().int().positive().max(8000),
  landmarks: z.array(LandmarkZ).min(468).max(478).optional(),
  pose: z.object({ yaw: z.number(), pitch: z.number(), roll: z.number() }).optional(),
  labelMap: z.object({ width: z.number().int().min(16).max(256), height: z.number().int().min(16).max(320), rle: z.array(z.number().int().min(0).max(65535)).max(200_000) }).optional(),
  quality: z.any(),
  source: z.enum(["camera", "upload"]),
  capturedAt: z.string().max(40),
});
const PrefsZ = z.object({
  stylingMinutes: z.union([z.literal(0), z.literal(2), z.literal(5), z.literal(10)]).optional(),
  lengthComfort: z.enum(["short", "medium", "long", "open"]).optional(),
  profession: z.enum(["corporate", "creative", "trades", "active", "student", "other"]).optional(),
  lifestyle: z.array(z.enum(["gym", "outdoors", "helmet", "swims"])).max(4).optional(),
  cutFrequencyWeeks: z.union([z.literal(2), z.literal(4), z.literal(6), z.literal(8)]).optional(),
  selfReportedTexture: z.enum(["straight", "wavy", "curly", "coily"]).optional(),
  wearsBeard: z.boolean().optional(),
});

async function body<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, "Invalid request.", parsed.error.issues.slice(0, 5));
  return parsed.data;
}

// --- Routes ---------------------------------------------------------------------
const routes: [string, RegExp, Handler][] = [
  ["GET", /^policy$/, async () => json({ version: CONSENT_VERSION, sections: CONSENT_SECTIONS })],
  ["GET", /^library$/, async () => json({ cuts: CUT_LIBRARY })],
  ["GET", /^demo$/, async () => json({ personas: DEMO_PERSONAS.map(({ id, name }) => ({ id, name })) })],

  ["POST", /^consultations$/, async (req) => {
    const b = await body(req, z.object({ consentVersion: z.string(), biometricConsent: z.literal(true), trainingOptIn: z.boolean().default(false) }));
    const userId = (await getUserId({ create: true, request: req }))!;
    const c = await createConsultation(userId, { consentVersion: b.consentVersion, trainingOptIn: b.trainingOptIn, userAgent: req.headers.get("user-agent") });
    return json({ id: c.id, status: c.status }, 201);
  }],
  ["POST", /^demo$/, async (req) => {
    const b = await body(req, z.object({ persona: z.string().max(20) }));
    if (!DEMO_PERSONAS.some((p) => p.id === b.persona)) throw new HttpError(400, "Unknown demo persona.");
    const userId = (await getUserId({ create: true, request: req }))!;
    const c = await createConsultation(userId, { demoPersona: b.persona });
    const job = await startAnalysis(userId, c.id);
    return json({ id: c.id, jobId: job.id }, 201);
  }],
  ["GET", /^consultations$/, async (_req, _m, uid) => {
    const list = await repo().find("consultations", { userId: await uid() });
    return json({ consultations: list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((c) => ({ id: c.id, status: c.status, createdAt: c.createdAt, heroCutId: c.heroCutId, faceShape: c.faceShapeLabel, demo: !!c.demoPersona })) });
  }],
  ["GET", /^consultations\/([\w-]+)$/, async (_req, m, uid) => {
    const userId = await uid();
    const c = await getConsultation(userId, m[1]!);
    const caps = await listCaptures(c.id);
    const jobs = (await repo().find("jobs", { consultationId: c.id })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return json({
      id: c.id,
      status: c.status,
      error: c.error,
      demo: !!c.demoPersona,
      preferences: c.preferences,
      createdAt: c.createdAt,
      captures: Object.fromEntries(caps.map((x) => [x.angle, { imageKey: x.imageKey, qualityScore: x.qualityScore }])),
      activeJobId: jobs.find((j) => j.kind === "analysis" && (j.status === "running" || j.status === "queued"))?.id ?? null,
      result: readResult(c),
    });
  }],
  ["DELETE", /^consultations\/([\w-]+)$/, async (_req, m, uid) => {
    await deleteConsultation(await uid(), m[1]!);
    return json({ deleted: true });
  }],
  ["PUT", /^consultations\/([\w-]+)\/captures\/(front|left|right|back)$/, async (req, m, uid) => {
    const form = await req.formData().catch(() => null);
    const file = form?.get("image");
    const metaRaw = form?.get("meta");
    if (!(file instanceof Blob) || typeof metaRaw !== "string") throw new HttpError(400, "Expected multipart fields 'image' and 'meta'.");
    if (file.size > 12 * 1024 * 1024) throw new HttpError(413, "Photo is too large (12 MB max).");
    let rawMeta: unknown;
    try {
      rawMeta = JSON.parse(metaRaw);
    } catch {
      throw new HttpError(400, "Invalid capture metadata.");
    }
    const meta = MetaZ.safeParse(rawMeta);
    if (!meta.success) throw new HttpError(400, "Invalid capture metadata.", meta.error.issues.slice(0, 5));
    const angle = m[2] as Angle;
    if (angle === "front" && !meta.data.landmarks) throw new HttpError(422, "We couldn't find a face in the front photo.");
    const report = await saveCapture(await uid(), m[1]!, angle, Buffer.from(await file.arrayBuffer()), meta.data as CaptureMeta);
    return json({ ok: true, quality: report });
  }],
  ["PATCH", /^consultations\/([\w-]+)\/preferences$/, async (req, m, uid) => {
    await savePreferences(await uid(), m[1]!, await body(req, PrefsZ));
    return json({ ok: true });
  }],
  ["POST", /^consultations\/([\w-]+)\/analyze$/, async (_req, m, uid) => {
    const job = await startAnalysis(await uid(), m[1]!);
    return json({ jobId: job.id }, 202);
  }],
  ["POST", /^consultations\/([\w-]+)\/renders$/, async (req, m, uid) => {
    const b = await body(req, z.object({ cutId: z.string().max(60) }));
    const job = await startRender(await uid(), m[1]!, b.cutId);
    return json({ jobId: job.id }, 202);
  }],
  ["GET", /^consultations\/([\w-]+)\/renders$/, async (_req, m, uid) => {
    const r = await listRenders(await uid(), m[1]!);
    return json({ renders: r.map(({ cutId, angle, status, imageKey, identityScore, error, provider }) => ({ cutId, angle, status, imageKey, identityScore, error, provider })) });
  }],
  ["POST", /^consultations\/([\w-]+)\/shares$/, async (req, m, uid) => {
    const b = await body(req, z.object({ cutId: z.string().max(60) }));
    const s = await createShare(await uid(), m[1]!, b.cutId);
    return json({ token: s.id, url: `${env.appUrl}/card/${s.id}` }, 201);
  }],
  ["GET", /^consultations\/([\w-]+)\/cuts\/([\w-]+)\/pdf$/, async (req, m, uid) => {
    const userId = await uid();
    await assertCan(userId, "cut_card_pdf");
    const c = await getConsultation(userId, m[1]!);
    const rec = readResult(c)?.recommendations.recommendations.find((r) => r.cutId === m[2]);
    const cut = getCut(m[2]!);
    if (!rec || !cut) throw new HttpError(404, "Cut not found.");
    let front: Buffer | undefined;
    if (new URL(req.url).searchParams.get("photo") === "1") {
      const r = (await listRenders(userId, c.id)).find((x) => x.cutId === cut.id && x.angle === "front" && x.imageKey);
      if (r?.imageKey) front = (await blobs().get(r.imageKey)) ?? undefined;
    }
    const pdf = await cutCardPdf(cut, rec, env.appUrl, front);
    return new Response(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="cut-card-${cut.id}.pdf"`, "Cache-Control": "no-store" } });
  }],
  ["GET", /^jobs\/([\w-]+)$/, async (_req, m, uid) => {
    const j = await getJob(await uid(), m[1]!);
    return json({ id: j.id, kind: j.kind, status: j.status, progress: j.progress, error: j.error });
  }],
  ["GET", /^images$/, async (req, _m, uid) => {
    const k = new URL(req.url).searchParams.get("key") ?? "";
    const bytes = await readImage(await uid(), k);
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" } });
  }],
  ["GET", /^share\/([\w-]+)$/, async (_req, m) => json(await readShare(m[1]!))],
  ["GET", /^me\/export$/, async (_req, _m, uid) => {
    const data = await exportUserData(await uid());
    return new Response(JSON.stringify(data, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="chairside-export.json"', "Cache-Control": "no-store" } });
  }],
  ["DELETE", /^me$/, async (_req, _m, uid) => {
    const n = await deleteAllUserData(await uid());
    await clearSession();
    return json({ deleted: true, objects: n });
  }],
  ["POST", /^cron\/retention$/, async (req) => {
    if (!env.cronSecret || req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) throw new HttpError(401, "Unauthorized");
    return json(await runRetentionSweep());
  }],
];

async function dispatch(req: Request, ctx: Ctx) {
  const path = (await ctx.params).path.join("/");
  try {
    const hit = routes.find(([method, re]) => method === req.method && re.test(path));
    if (!hit) return json({ error: "Not found" }, 404);
    const m = path.match(hit[1])!;
    const uid = async () => {
      const id = await getUserId({ request: req });
      if (!id) throw new HttpError(401, "No session.");
      return id;
    };
    return await hit[2](req, m, uid);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message, details: err.details }, err.status);
    console.error("[api]", req.method, path, err);
    return json({ error: "Something went wrong." }, 500);
  }
}

export { dispatch as GET, dispatch as POST, dispatch as PUT, dispatch as PATCH, dispatch as DELETE };
