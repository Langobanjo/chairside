# Chairside

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/Langobanjo/chairside?quickstart=1)

### Try it in your browser
1. Click the **Open in GitHub Codespaces** button above, then **Create codespace** (sign in to GitHub if asked).
2. Wait about 2 minutes the first time while it sets itself up. You don't need to type anything.
3. The app opens in a new browser tab by itself. If it doesn't, click **Ports** at the bottom of the screen, then the globe icon next to **Chairside app**.
4. Click one of the demo heads (Alex, Sam or Jordan) to see a full consultation.
5. When you're done, go to [github.com/codespaces](https://github.com/codespaces), click **…** next to your codespace, then **Stop codespace**, to save your free hours.

**A stylist-grade haircut consultation for men.** Four guided photos go in. Out come your face
and head shape, the cuts that suit you and why, a barber-ready Cut Card with guards, lengths and
technique, and previews of the cut on your own head.

> "Chairside" is a working name; change it in `apps/web/lib/brand.ts`.

- **Plan** (architecture, data model, flow, vendor decisions, costs, risks): [`docs/PLAN.md`](docs/PLAN.md)
- **Roadmap**: [`docs/ROADMAP.md`](docs/ROADMAP.md)
- **Cut library** (33 cuts): [`docs/CUT_LIBRARY.md`](docs/CUT_LIBRARY.md)

## What's in the MVP

| Feature | Where |
|---|---|
| Guided 4-angle capture: silhouettes, live QA (face, pose/yaw with "Turn 10° to your right" prompts, framing/distance, exposure, backlight, shadows, blur, background, hat), voice prompts, auto-capture countdown, self or helper mode, upload fallback with identical QA, server-side re-check | `apps/web/app/consult/[id]/capture`, `packages/core/src/capture` |
| Face metrics (thirds, L/W, forehead/cheek/jaw, jaw angle, chin projection), 7-class face shape with hybrid probabilities | `packages/core/src/analysis/face.ts`, `faceShape.ts` |
| Head & profile: crown, occipital projection, flat spots, ears, neck, head:face width | `analysis/head.ts` |
| Hair: texture, density, thickness, hairline, Norwood estimate, crown thinning, whorl, cowlick, growth direction, beard (vision model + self-report + geometry) | `analysis/hair.ts`, `apps/web/lib/server/vlm.ts` |
| Strategy-based recommendations with reasons, watch-outs, maintenance, products and a hero pick | `packages/core/src/recommend/engine.ts` |
| Barber Talk: personalised spec, barber script, side-profile guard diagram, mobile "Show my barber" mode, PDF, share link | `recommend/spec.ts`, `components/CutCard.tsx`, `lib/server/pdf.ts` |
| Previews: hair-only edit → identity-lock composite → registration check, front-anchored multi-view, before/after slider | `lib/server/render.ts`, `lib/server/images.ts` |
| Privacy: versioned consent, envelope encryption, retention sweep, export, delete-everything | `lib/server/crypto.ts`, `service.ts`, `/privacy` |
| Paywall-ready entitlements | `packages/core/src/platform.ts` (`can()`) |
| Synthetic demo heads (no photos needed) | `packages/core/src/demo.ts` |

## Quick start

Requires Node 20+ and pnpm 10.

```bash
pnpm install
```

```bash
cp apps/web/.env.example apps/web/.env.local
```

```bash
pnpm dev
```

Open http://localhost:3000. With no keys at all you get:
- the full flow on the **local backend**: JSON DB plus AES-encrypted blobs in `apps/web/.data/`, with a dev key generated there
- **heuristic hair analysis** (no vision model)
- the **demo renderer**, a watermarked tint of the exact edit mask that exercises the whole pipeline

Click a demo head on the landing page to see everything in 10 seconds.

The camera needs HTTPS on phones; `localhost` is fine on desktop. To test on a phone, use
`next dev --experimental-https` or a tunnel. On-device models load from jsDelivr and Google's
model bucket on first use.

### Tests

```bash
pnpm test
```

That runs 17 unit tests in `packages/core`: capture guidance and QA, ratio invariance,
face-shape classification, persona feature detection, library integrity, recommendation
diversity and determinism, hairline constraints, spec personalisation, render prompt,
entitlements, retention and cost.

```bash
pnpm typecheck
```

```bash
pnpm --filter @chairside/web build
```

### Production (Supabase)

1. Create a Supabase project, then run `supabase/migrations/0001_init.sql` and `supabase/seed.sql`. Regenerate the seed after editing the library with `pnpm seed:sql`.
2. Set `DATA_BACKEND=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ENCRYPTION_KEY`, `SESSION_SECRET` and `APP_URL`.
3. Deploy `apps/web` (Vercel or any Node host). Schedule `POST /api/v1/cron/retention` daily with `Authorization: Bearer $CRON_SECRET`.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `APP_URL` | prod | Base URL for share links and PDF footer |
| `SESSION_SECRET` | prod | HMAC key for the anonymous session token (`openssl rand -base64 32`) |
| `ENCRYPTION_KEY` | prod | 32-byte base64 master key for AES-256-GCM envelope encryption. Use KMS in production |
| `DATA_BACKEND` | – | `local` (default) or `supabase` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET` | with supabase | Server-side only; never exposed to the browser |
| `ANTHROPIC_API_KEY` | optional | Enables the hair vision pass (texture, whorl, cowlick, growth direction) |
| `VLM_MODEL` | optional | Default `claude-opus-5-5`. Refusals fall back server-side (`fallbacks: "default"`), and any failure falls back to heuristics |
| `RENDER_PROVIDER` | optional | `mock` (default) or `fal` |
| `FAL_KEY`, `FAL_RENDER_MODEL` | with fal | Any fal edit endpoint taking `{prompt, image_urls}`; default `fal-ai/nano-banana-pro/edit` |
| `PAYWALL_ENABLED` | optional | `true` turns on plan gating (402 responses) |
| `CRON_SECRET` | prod | Protects the retention sweep endpoint |

## Cost per consultation (estimates, Dec 2026 list prices)

| Scenario | Total |
|---|---|
| Analysis + recommendations + Cut Cards | **≈ $0.05** |
| + hero cut previewed in 4 views, premium model (Nano Banana Pro) | **≈ $0.80** |
| + hero cut, budget model (Seedream 4.5) | **≈ $0.25** |
| All 6 cuts × 4 views, premium / budget | **≈ $4.55 / $1.25** |

These assume a 25% re-render rate from the identity check. The breakdown and model comparison
are in `docs/PLAN.md` §6, and the formula is `consultationCost()` in core. Verify vendor prices
before budgeting; fal changed some edit prices in October 2026.

## API (v1)

Every client, web or native, uses `/api/v1`. Auth is the session cookie, or `Authorization: Bearer <token>` for native apps.

```
GET    policy | library | demo
POST   consultations                       {consentVersion, biometricConsent:true, trainingOptIn}
POST   demo                                {persona}
GET    consultations | consultations/:id
DELETE consultations/:id
PUT    consultations/:id/captures/:angle   multipart: image, meta (CaptureMeta JSON) → 422 + prompt if QA fails
PATCH  consultations/:id/preferences
POST   consultations/:id/analyze           → {jobId}
POST   consultations/:id/renders           {cutId} → {jobId}   (402 when gated)
GET    consultations/:id/renders
POST   consultations/:id/shares            {cutId} → {url}
GET    consultations/:id/cuts/:cutId/pdf
GET    jobs/:id                            → {status, progress}
GET    images?key=…                        owner-only, decrypted stream
GET    share/:token                        public, no photos or measurements
GET    me/export     DELETE me             data portability & erasure
POST   cron/retention                      Bearer CRON_SECRET
```

## Known limitations

- **Calibration is unvalidated.** Face-shape prototypes, head and hair thresholds and QA thresholds are expert-set priors, checked against MediaPipe's canonical face and synthetic subjects, not a labelled population. They need the P0 evaluation set, including per-group results across skin tones and hair textures, before broad launch.
- **Head shape comes from silhouettes.** Hair volume hides the skull; confidence drops with hair length and the UI says so.
- **Profiles at a full 90°** lose face landmarks, so QA switches to segmentation-based facing, which is coarser.
- **The identity score is a pixel-registration proxy**, not a face-embedding match. The composite guarantees non-hair pixels are original, but the back view has no face to verify against.
- **The demo renderer is not a hairstyle model.** Real previews need `RENDER_PROVIDER=fal`. The real-provider path is implemented but was not exercised end to end here (no key in this environment).
- **The vision pass was not exercised here** (no key). It is typechecked against the SDK and degrades gracefully.
- **Live camera capture was not tested here.** It needs a camera and a real face. The capture page, model loading path and upload QA run on-device; the server-side re-check and upload pipeline are covered by API tests.
- **Jobs run in-process** (`after()`); long renders on serverless need `maxDuration` headroom or a durable queue (roadmap P0).
- **Auth is anonymous** and device-bound until accounts ship. Clearing cookies orphans data, which the retention sweep then deletes.
- **Compliance copy needs counsel review** (BIPA written release, vendor DPAs, age gating) before launch.
