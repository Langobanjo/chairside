# Chairside — product & technical plan

> Working name **Chairside** (set in `apps/web/lib/brand.ts`). Men's haircut consultation: analyse → recommend → barber spec → preview on your own head. See also [ROADMAP.md](ROADMAP.md) and [CUT_LIBRARY.md](CUT_LIBRARY.md).

## 1. User flow

```mermaid
flowchart LR
  L[Landing] --> C[Consent<br/>BIPA/GDPR/CCPA notice<br/>+ separate training opt-in]
  L --> D[Demo head<br/>synthetic, no photos]
  C --> P[Prep checklist<br/>self+voice or helper mode]
  P --> CAM[Guided camera ×4<br/>front · left · right · back]
  CAM -- live QA fails --> CAM
  CAM -- upload fallback --> Q{Same QA<br/>on device}
  Q -- fail --> CAM
  CAM --> S{Server re-check}
  S -- 422 + prompt --> CAM
  S --> PR[Preferences<br/>optional, 30s]
  PR --> R[Processing reveal<br/>7 steps]
  D --> R
  R --> RES[Results<br/>face shape · strategies · hero · 6 cuts · analysis]
  RES --> CARD[Cut Card<br/>barber script · spec · diagram]
  CARD --> REN[Generate previews<br/>4 views + before/after]
  CARD --> PDF[PDF] & SH[Share link<br/>no photos] & BM[Show my barber<br/>large type]
```

## 2. Architecture

```mermaid
flowchart TB
  subgraph Device["Device (web today, Expo tomorrow)"]
    MP[MediaPipe FaceLandmarker<br/>+ selfie-multiclass segmenter]
    QA["@chairside/core<br/>assessQuality()"]
    UI[Next.js App Router UI]
    MP --> QA --> UI
  end
  subgraph Server["Next.js route handlers · /api/v1 (Node runtime)"]
    API[REST router]
    SVC[Service layer<br/>consent · captures · jobs · entitlements · retention]
    JOB["Jobs (next/server after())<br/>→ durable queue at scale"]
    CORE["@chairside/core<br/>analyze() · recommend() · personalizeSpec() · buildRenderPrompt()"]
    IMG[sharp: normalise · server QA · masks · composite]
    ENC[AES-256-GCM envelope encryption]
  end
  subgraph Vendors
    VLM[Claude vision<br/>hair texture/whorl/growth]
    GEN[fal.ai image-edit model<br/>Nano Banana Pro default]
  end
  subgraph Data["Supabase (or local dev adapter)"]
    PG[(Postgres<br/>doc jsonb + keys, RLS deny-all)]
    ST[(Storage<br/>app-encrypted blobs)]
  end
  UI -- multipart photo + CaptureMeta --> API --> SVC
  SVC --> JOB --> CORE
  JOB --> VLM & GEN
  SVC --> IMG
  SVC --> ENC --> PG & ST
```

**Monorepo** (pnpm + Turborepo)

```
packages/core     Pure TypeScript, no DOM/Node: types, capture QA, face/head/hair analysis,
                  face-shape classifier, 33-cut library, recommender, spec personaliser,
                  render prompts, entitlements, privacy/retention, cost model, demo subject.
apps/web          Next.js 16 (App Router) + Tailwind 4: UI, /api/v1, server adapters.
supabase/         Migration + generated seed.
docs/             This plan, roadmap, cut library table.
```

Why this shape: everything that decides *what to recommend* lives in `core` and is unit-tested.
The web app is a thin shell: on-device vision, a REST API and adapters. An Expo app reuses
`core` unchanged, produces the same `CaptureMeta` with MediaPipe's native SDKs in a VisionCamera
frame processor, and calls the same `/api/v1`.

## 3. Data model

```mermaid
erDiagram
  CONSENT ||--o{ CONSULTATION : authorises
  CONSULTATION ||--|{ CAPTURE : "4 angles"
  CONSULTATION ||--o{ JOB : runs
  CONSULTATION ||--o{ RENDER : "cut x angle"
  CONSULTATION ||--o{ SHARE : "cut card links"
  CONSENT { text id; text user_id; text version; bool trainingOptIn; ts withdrawnAt }
  CONSULTATION { text id; text user_id; enum vertical; enum status; json preferences; sealed resultEnc; text heroCutId; ts completedAt; ts lastActiveAt }
  CAPTURE { text id; enum angle; text imageKey; sealed metaEnc; float qualityScore }
  JOB { text id; enum kind; enum status; json progress; text error }
  RENDER { text id; text cutId; enum angle; enum status; text imageKey; float identityScore; text provider }
  SHARE { text token; text cutId; ts revokedAt }
```

- `sealed` = AES-256-GCM with a per-record data key wrapped by a master key, and the record id as
  AAD. Landmarks, label maps and analysis results never exist in plaintext at rest.
- `vertical` (`mens_hair` | `womens_hair` | `beard` | `hair_color` | `skincare`) is on every
  consultation and cut, so expansion verticals reuse the same tables, analysis record and engine.
- A `deletions` audit table holds only a hashed user id, a reason and counts.
- Marketplace tables (barbers, portfolio, cut_requests, quotes, bookings, reviews) and
  `subscriptions` are specified in `supabase/migrations/0001_init.sql`: designed, not built. A
  `cut_request` points at a consultation and a cut id, which is exactly what a barber needs to quote.

## 4. Analysis engine

| Signal | Source | Method | Honest confidence |
|---|---|---|---|
| Face metrics: L/W, thirds, forehead/cheek/jaw ratios, gonial angle, chin projection | Front landmarks + hair mask (hairline) | Ratios only. Trichion found by walking up the midline to the first hair pixel; otherwise estimated (and flagged) | Medium–high; chin projection low (mesh depth) |
| Face shape (7 classes) | Face metrics | Soft prototype matching → temperature-scaled softmax. "Oval" anchored on MediaPipe's canonical mean face. Hybrid label when 2nd ≥ 0.6 × 1st | Reported per consultation |
| Crown height, head:face width, ears, neck | Front segmentation silhouette | Silhouette geometry relative to landmarks | Low–medium; lowered when hair is long |
| Occipital projection, flat spots | Left + right profile silhouettes | Back-contour bulge vs crown–nape line; agreement between sides raises confidence | Low–medium |
| Density, hairline, Norwood (est.), crown thinning, beard | Front/back segmentation | Coverage and temple-vs-midline hairline height | Medium |
| Texture, thickness, whorl, cowlick, growth direction | Claude vision (optional) + self-report | Structured output with per-field confidence; self-report wins on texture | Fused; disagreements lower confidence |

No absolute dimensions are computed or shown. Norwood is labelled as a styling estimate,
not a diagnosis.

## 5. Recommendation engine

`deriveNeeds()` turns analysis + preferences into weighted strategies (balance / sharpen / soften /
camouflage / low-maintenance), each with a plain-English reason.

`scoreCut()` is an additive, explainable model:
- face fit, probability-weighted across shapes (handles hybrids)
- texture and density fit, hedged when texture confidence is low
- effect alignment: height, width, structure, hairline/crown/ear cover
- constraints: a cut that needs a full hairline when Norwood ≥ 3, a high fade on a flat occiput, or a high skin fade with prominent ears
- preferences: styling minutes, length comfort, cut frequency, workplace, helmet, gym

Every term can emit a reason or a watch-out. Selection is diversity-aware: the best cut for each
needed strategy first, then the rest by score. The hero is the top score, with a rationale that
names the jobs it does.

`personalizeSpec()` then edits the library spec for this head. It keeps guards long around
prominent ears, drops the fade and leaves weight at the back for a flat occiput, adds crown length
for a low crown, handles whorls and cowlicks, skips the temple line-up when temples recede, cuts
curly hair dry with no thinning shears, tapers sideburns into a beard, and writes the barber script.

The engine is deterministic and LLM-free by design: same input, same output, cheap and testable,
and no hallucinated guard numbers.

## 6. Visual previews

**Pipeline** (`apps/web/lib/server/render.ts`):
1. **Edit mask** from the on-device label map: hair (dilated), plus background above the eye line near the head so taller cuts have room. Face skin, ears, body and clothes are locked.
2. **Front view first**, with an instruction-guided edit model. The prompt (`core/render.ts`) names the exact spec, the user's real texture and density, and adds "never add hair where none grows" when the hairline recedes.
3. **Registration check**: compare the generated face region with the original. Retry once below 0.72; discard below ~0.61 rather than show a stranger.
4. **Identity-lock composite**: `out = generated·mask + original·(1−mask)`, feathered. Every non-hair pixel in the result is the user's own, which makes identity preservation guaranteed rather than hoped for.
5. **Cross-view consistency**: left, right and back are rendered with the finished front image as a second reference.

### Model evaluation (Dec 2026, list prices on fal.ai; not yet benchmarked by us)

| Model | Price / view | Fit for this job |
|---|---|---|
| **Gemini 3 Pro Image ("Nano Banana Pro") edit** | ~$0.15 (1K) | Strongest identity preservation and multi-image reference conditioning in public reports, which is what cross-view consistency needs. **Default for the hero cut.** |
| Nano Banana 2 edit | ~$0.08 | Same family, cheaper. **Balanced tier**; A/B against Pro. |
| Seedream 4.5 / 5.0 Pro edit | ~$0.04 / ~$0.07 | Good multi-reference editing at low cost. **Budget tier** for "render all cuts". |
| FLUX.1 Kontext [pro] · FLUX.2 [pro] edit | ~$0.04 · ~$0.03/MP | Solid instruction edits; open-weight siblings allow self-hosting at scale. |
| GPT Image 1.5 edit | reported ~$0.01 | Very cheap; historically more identity drift, which the identity lock and check would catch. Benchmark it. |
| Stable-Hair / HairFastGAN (research) | GPU self-host | Best at transferring a *specific reference hairstyle* with identity kept, but single-view and needs a reference image per cut. Roadmap: hybrid. |

The model is one env var (`FAL_RENDER_MODEL`); the adapter works with any `{prompt, image_urls}`
edit endpoint. Before locking the default, run the eval harness (roadmap P0).

### Cost per consultation (USD, from `consultationCost()` in core)

| Scenario | Vision | Renders | Infra | **Total** |
|---|---|---|---|---|
| Analysis + Cut Cards only | 0.03 | 0 | 0.02 | **≈ $0.05** |
| + hero cut, 4 views, premium model, 25% retries | 0.03 | 0.75 | 0.02 | **≈ $0.80** |
| + hero cut, budget model | 0.03 | 0.20 | 0.02 | **≈ $0.25** |
| All 6 cuts × 4 views, premium | 0.03 | 4.50 | 0.02 | **≈ $4.55** |
| All 6 cuts × 4 views, budget | 0.03 | 1.20 | 0.02 | **≈ $1.25** |

Vision estimate: one Claude Opus 5.5 call with four 768 px images (~3.5k input, ~0.6k output tokens at $4/$20 per MTok).

## 7. Async pipeline

Analysis and renders are jobs with `{step, stepIndex, stepCount, message}` progress. The UI polls
and drives the "reveal" screens. The MVP runs jobs with Next's `after()`, so no extra infrastructure
is needed. At scale, swap in a durable queue (Inngest, Trigger.dev or Supabase Queues); the job
record and progress contract stay the same.

## 8. Privacy & compliance

- **Consent**: versioned, explicit, and separate from the training opt-in (off by default). The API refuses a consultation without the current consent version.
- **Minimisation**: landmarks and segmentation run on the device. EXIF and GPS are stripped on upload. The vision model sees 768 px copies only. Share links never include photos or measurements.
- **Encryption**: TLS in transit (HSTS). At rest, app-level AES-256-GCM envelope encryption for every photo, render and biometric record, on top of storage-level encryption. Production should move the master key to KMS.
- **Retention** (public on `/privacy`): photos and renders 30 days after completion; derived data after 365 days inactive, with a hard 3-year cap (BIPA); abandoned drafts after 2 days. Enforced by `POST /api/v1/cron/retention`.
- **Rights**: one-click JSON export and delete-everything, with a hashed-id audit log.
- **Access**: owner-scoped everywhere, RLS deny-all, service role server-side only.

**Needs counsel review before launch**: the BIPA written release via e-sign checkbox, vendor DPAs
with zero-retention terms, age gating, and the EU/UK representative.

## 9. Monetization readiness

Every gated action goes through `can(feature, ctx)` in core, with per-plan render quotas. With
`PAYWALL_ENABLED=true`, the free tier is analysis + recommendations + Cut Card + hero preview, and
premium adds PDF, share links and previews of every cut. The server returns `402 {reason}`, and the
UI already handles it. Billing is additive: a `subscriptions` table and a Stripe webhook.

## 10. Decisions & deviations from the suggested stack

| Decision | Why |
|---|---|
| Anonymous signed-cookie identity (Bearer token for native) instead of Supabase Auth in the MVP | Zero-friction first consultation; the id upgrades in place when accounts ship. |
| Generic `doc jsonb` tables | One repo port with two adapters (local JSON, Supabase) and no ORM. Promote hot fields to columns when analytics needs them. |
| Local dev backend (file + encrypted blobs) | `pnpm dev` works with zero accounts or keys; Supabase is one env flag. |
| Deterministic recommender; LLM only for perception | Accuracy, cost and reproducibility. An LLM choosing guard numbers is a liability. |
| Single catch-all API router | The whole v1 surface is in one auditable file. |
| `after()` jobs, not a queue | Enough for MVP traffic; the contract is queue-ready. |

## 11. Technical risks (flagged early)

1. **Cross-view render consistency.** Mitigated by front-anchored conditioning and the identity lock. Still the biggest quality risk: the back view has no face to verify against, and colour and length can drift between views.
2. **Accuracy across skin tones and hair types.** Low-light segmentation on deep skin tones and coily-hair outlines are known weak spots of selfie-trained models. The exposure floor is already relaxed so deep skin tones aren't nagged. Shape prototypes and thresholds are hand-set priors; a stratified evaluation with per-group error reporting is required before broad launch.
3. **Inference cost per user.** ~$0.80 for a free consultation with a premium hero render is CAC-level. Gate "render all cuts", cache per cut, and use the budget tier beyond the hero.
4. **Profile capture UX.** Landmarks fail at full profile, so QA switches to segmentation-based facing. Self-capture without seeing the screen relies on voice and auto-capture and needs real-world testing.
5. **Silhouette ≠ skull.** Hair inflates the crown and hides flat spots. Confidence drops with hair length, and the UI says so.
6. **Regulatory.** BIPA damages are per violation. Consent UX, retention enforcement and vendor contracts must be audited.
