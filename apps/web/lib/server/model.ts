import type { Angle, ConsultationStatus, JobKind, JobProgress, JobStatus, Preferences, RenderStatus, Vertical } from "@chairside/core";

/** Every persisted record has an id plus the two scoping keys the repo indexes on. */
export interface BaseRecord {
  id: string;
  userId: string;
  consultationId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConsentRecord extends BaseRecord {
  version: string;
  biometric: true;
  trainingOptIn: boolean;
  userAgentHash: string | null;
  withdrawnAt: string | null;
}

export interface ConsultationRecord extends BaseRecord {
  vertical: Vertical;
  status: ConsultationStatus;
  consentId: string | null;
  demoPersona: string | null;
  preferences: Preferences;
  /** AES-GCM sealed {analysis, recommendations}: derived biometric data never sits in plaintext. */
  resultEnc: string | null;
  heroCutId: string | null;
  faceShapeLabel: string | null;
  completedAt: string | null;
  lastActiveAt: string;
  error: string | null;
}

export interface CaptureRecord extends BaseRecord {
  consultationId: string;
  angle: Angle;
  imageKey: string;
  /** Sealed CaptureMeta (landmarks, label map, quality report). */
  metaEnc: string;
  qualityScore: number;
}

export interface JobRecord extends BaseRecord {
  consultationId: string;
  kind: JobKind;
  status: JobStatus;
  progress: JobProgress;
  payload: Record<string, unknown>;
  error: string | null;
}

export interface RenderRecord extends BaseRecord {
  consultationId: string;
  cutId: string;
  angle: Angle;
  status: RenderStatus;
  imageKey: string | null;
  provider: string;
  /** 0..1 similarity of the face region to the original (registration/identity check). */
  identityScore: number | null;
  error: string | null;
}

export interface ShareRecord extends BaseRecord {
  consultationId: string;
  cutId: string;
  revokedAt: string | null;
}

/** Audit trail of deletions: proves erasure without retaining the erased data. */
export interface DeletionRecord extends BaseRecord {
  reason: "user_request" | "retention" | "consent_withdrawn";
  objectCount: number;
}

export type Tables = {
  consents: ConsentRecord;
  consultations: ConsultationRecord;
  captures: CaptureRecord;
  jobs: JobRecord;
  renders: RenderRecord;
  shares: ShareRecord;
  deletions: DeletionRecord;
};
export type TableName = keyof Tables;
