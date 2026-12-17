/**
 * Cross-cutting platform policy: pipeline steps, entitlements (paywall-ready), privacy &
 * retention, and the cost model. Pure data + functions, shared by web, server and native.
 */
import type { Angle } from "./types";

// ---------------------------------------------------------------------------
// Pipeline steps (drive the loading "reveal" screen)
// ---------------------------------------------------------------------------
export const ANALYSIS_STEPS = [
  { id: "secure", label: "Encrypting your photos", detail: "AES-256 at rest. Only you can see them." },
  { id: "landmarks", label: "Mapping 468 facial landmarks", detail: "Reading proportions as ratios — no absolute measurements." },
  { id: "face_shape", label: "Classifying face shape", detail: "Scoring all seven shapes; most faces are hybrids." },
  { id: "head", label: "Reading head shape & profile", detail: "Crown, back of head, ears and neckline from your silhouettes." },
  { id: "hair", label: "Assessing your hair", detail: "Texture, density, hairline and growth pattern." },
  { id: "recommend", label: "Matching 33 cuts to your features", detail: "Ranking by strategy, hair type and your routine." },
  { id: "spec", label: "Writing your barber specs", detail: "Guards, lengths and technique — tailored to your head." },
] as const;

export const RENDER_STEPS = [
  { id: "mask", label: "Isolating your hair", detail: "Face and skin are locked; only hair is edited." },
  { id: "front", label: "Rendering the front view", detail: "This view becomes the reference for the others." },
  { id: "sides", label: "Rendering both profiles", detail: "Matched to the front for consistency." },
  { id: "back", label: "Rendering the back", detail: "Neckline and crown." },
  { id: "verify", label: "Verifying it's still you", detail: "Identity check against your original photos." },
] as const;

// ---------------------------------------------------------------------------
// Entitlements: every gated capability goes through can(). Flip PAYWALL_ENABLED to monetise.
// ---------------------------------------------------------------------------
export type Feature = "analysis" | "recommendations" | "cut_card" | "cut_card_pdf" | "share_link" | "render_hero" | "render_any";
export type Plan = "free" | "premium";

export const PLAN_FEATURES: Record<Plan, Feature[]> = {
  free: ["analysis", "recommendations", "cut_card", "render_hero"],
  premium: ["analysis", "recommendations", "cut_card", "cut_card_pdf", "share_link", "render_hero", "render_any"],
};

/** Max distinct cuts rendered (4 views each) per consultation. */
export const RENDER_QUOTA: Record<Plan, number> = { free: 1, premium: 6 };

export interface EntitlementContext {
  plan: Plan;
  paywallEnabled: boolean;
  cutsRendered?: number;
}

export type Decision = { allowed: true } | { allowed: false; reason: "upgrade_required" | "quota_exhausted" };

export function can(feature: Feature, ctx: EntitlementContext): Decision {
  const plan: Plan = ctx.paywallEnabled ? ctx.plan : "premium";
  if (!PLAN_FEATURES[plan].includes(feature)) return { allowed: false, reason: "upgrade_required" };
  if ((feature === "render_hero" || feature === "render_any") && (ctx.cutsRendered ?? 0) >= RENDER_QUOTA[plan])
    return { allowed: false, reason: "quota_exhausted" };
  return { allowed: true };
}

// ---------------------------------------------------------------------------
// Privacy & retention (GDPR Art. 9, CCPA/CPRA sensitive PI, Illinois BIPA §15)
// ---------------------------------------------------------------------------
export const CONSENT_VERSION = "2026-12-17.v1";

export const RETENTION = {
  /** Raw photos are deleted this many days after the consultation completes. */
  rawPhotosDays: 30,
  /** Renders follow raw photos (they're derived from them). */
  rendersDays: 30,
  /** Derived geometry (landmarks, masks, analysis) is deleted after this much inactivity. */
  derivedInactivityDays: 365,
  /** Absolute cap (BIPA: purpose satisfied or 3 years after last interaction, whichever first). */
  hardCapDays: 3 * 365,
  /** Anonymous sessions that never finish a consultation. */
  abandonedDraftDays: 2,
} as const;

export const CONSENT_SECTIONS = [
  {
    id: "what",
    title: "What we collect",
    body: "Four photos of your head (front, left, right, back) and measurements derived from them: facial landmark positions, face and head proportions, and hair characteristics. Under Illinois BIPA, GDPR and CCPA/CPRA these derived measurements are biometric or sensitive personal information.",
  },
  {
    id: "why",
    title: "Why",
    body: "Only to analyse your features, recommend haircuts, write your barber spec and generate previews of cuts on you. We never use it to identify you, never sell or share it for advertising, and never use it to train AI models unless you separately opt in below.",
  },
  {
    id: "processors",
    title: "Who processes it",
    body: "Face landmarks and segmentation run on your device. Photos are encrypted and stored with our cloud database provider. To create previews and read hair texture, photos are sent to our AI image and vision providers under contracts that prohibit them from retaining or training on your data.",
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: `Raw photos and previews: deleted ${RETENTION.rawPhotosDays} days after your consultation. Measurements and recommendations: deleted after ${RETENTION.derivedInactivityDays} days of inactivity, and never kept longer than 3 years. You can delete everything instantly at any time from Privacy & data.`,
  },
  {
    id: "rights",
    title: "Your rights",
    body: "Access, export and delete your data at any time. Withdrawing consent deletes all photos and derived data. Contact privacy@[your-domain] for anything else.",
  },
] as const;

export interface RetentionDates {
  rawPhotosDeleteAt: Date;
  derivedDeleteAt: Date;
}

export function retentionDates(completedAt: Date, lastActiveAt: Date, createdAt: Date): RetentionDates {
  const day = 86_400_000;
  const hardCap = createdAt.getTime() + RETENTION.hardCapDays * day;
  return {
    rawPhotosDeleteAt: new Date(Math.min(completedAt.getTime() + RETENTION.rawPhotosDays * day, hardCap)),
    derivedDeleteAt: new Date(Math.min(lastActiveAt.getTime() + RETENTION.derivedInactivityDays * day, hardCap)),
  };
}

// ---------------------------------------------------------------------------
// Cost model (USD). Prices are list prices as of Dec 2026 — verify before budgeting.
// ---------------------------------------------------------------------------
export interface CostAssumptions {
  vlmCallUsd: number; // one multi-image hair-assessment call
  renderPerViewUsd: number;
  viewsPerCut: number;
  cutsRendered: number;
  retryRate: number; // fraction of views re-rendered after failing the identity check
  storageAndComputeUsd: number; // storage (30 days), egress, serverless
}

export const RENDER_TIERS = {
  premium: { label: "Gemini 3 Pro Image (Nano Banana Pro) edit", renderPerViewUsd: 0.15 },
  balanced: { label: "Nano Banana 2 edit", renderPerViewUsd: 0.08 },
  budget: { label: "Seedream 4.5 edit", renderPerViewUsd: 0.04 },
} as const;

export function consultationCost(a: CostAssumptions) {
  const renders = a.renderPerViewUsd * a.viewsPerCut * a.cutsRendered * (1 + a.retryRate);
  const total = a.vlmCallUsd + renders + a.storageAndComputeUsd;
  return {
    analysis: round2(a.vlmCallUsd),
    renders: round2(renders),
    infra: round2(a.storageAndComputeUsd),
    total: round2(total),
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const ANGLE_LABEL: Record<Angle, string> = { front: "Front", left: "Left", right: "Right", back: "Back" };
