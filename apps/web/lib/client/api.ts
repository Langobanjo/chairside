import type { AnalysisResult, Angle, CaptureMeta, JobProgress, JobStatus, Preferences, QualityReport, RecommendationSet } from "@chairside/core";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1/${path}`, { credentials: "same-origin", ...init });
  const ct = res.headers.get("content-type") ?? "";
  const data = ct.includes("json") ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? res.statusText, data?.details);
  return data as T;
}
const jsonInit = (method: string, body?: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

export interface ConsultationView {
  id: string;
  status: string;
  error: string | null;
  demo: boolean;
  preferences: Preferences;
  createdAt: string;
  captures: Partial<Record<Angle, { imageKey: string; qualityScore: number }>>;
  activeJobId: string | null;
  result: { analysis: AnalysisResult; recommendations: RecommendationSet } | null;
}

export interface RenderView {
  cutId: string;
  angle: Angle;
  status: "queued" | "running" | "succeeded" | "failed";
  imageKey: string | null;
  identityScore: number | null;
  error: string | null;
  provider: string;
}

export const api = {
  policy: () => call<{ version: string; sections: { id: string; title: string; body: string }[] }>("policy"),
  create: (consentVersion: string, trainingOptIn: boolean) => call<{ id: string }>("consultations", jsonInit("POST", { consentVersion, biometricConsent: true, trainingOptIn })),
  demo: (persona: string) => call<{ id: string; jobId: string }>("demo", jsonInit("POST", { persona })),
  list: () => call<{ consultations: { id: string; status: string; createdAt: string; heroCutId: string | null; faceShape: string | null; demo: boolean }[] }>("consultations"),
  get: (id: string) => call<ConsultationView>(`consultations/${id}`),
  remove: (id: string) => call(`consultations/${id}`, { method: "DELETE" }),
  upload: (id: string, angle: Angle, image: Blob, meta: CaptureMeta) => {
    const fd = new FormData();
    fd.set("image", image, `${angle}.jpg`);
    fd.set("meta", JSON.stringify(meta));
    return call<{ ok: true; quality: QualityReport }>(`consultations/${id}/captures/${angle}`, { method: "PUT", body: fd });
  },
  preferences: (id: string, prefs: Preferences) => call(`consultations/${id}/preferences`, jsonInit("PATCH", prefs)),
  analyze: (id: string) => call<{ jobId: string }>(`consultations/${id}/analyze`, jsonInit("POST")),
  job: (id: string) => call<{ id: string; status: JobStatus; progress: JobProgress; error: string | null }>(`jobs/${id}`),
  render: (id: string, cutId: string) => call<{ jobId: string }>(`consultations/${id}/renders`, jsonInit("POST", { cutId })),
  renders: (id: string) => call<{ renders: RenderView[] }>(`consultations/${id}/renders`),
  share: (id: string, cutId: string) => call<{ url: string }>(`consultations/${id}/shares`, jsonInit("POST", { cutId })),
  deleteAll: () => call<{ deleted: true; objects: number }>("me", { method: "DELETE" }),
};

export const imageUrl = (key: string) => `/api/v1/images?key=${encodeURIComponent(key)}`;
