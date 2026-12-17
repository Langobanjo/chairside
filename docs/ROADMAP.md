# Post-MVP roadmap (prioritised)

## P0: before public launch
1. **Evaluation set and fairness audit.** About 200 consenting subjects, stratified by skin tone (Monk scale), hair texture (straight → coily) and Norwood stage, with barber-labelled face shape, head shape and texture. Report per-group QA pass rate and the accuracy of shape, Norwood and texture. Fit the face-shape classifier and the thresholds to this data, replacing the hand-set priors.
2. **Render model bake-off** on the same set, measuring:
   - identity similarity (ArcFace)
   - texture realism (blind barber rating)
   - cross-view agreement
   - p95 latency and $/consultation

   Then lock the default and budget tiers.
3. **True identity check.** Face embeddings (ArcFace/InsightFace via ONNX on a GPU worker) to replace the pixel-registration proxy.
4. **Durable job queue** (Inngest or Trigger.dev) with retries, idempotency and timeouts; cache renders per (consultation, cut).
5. **KMS-backed keys** with rotation, plus production Supabase with point-in-time recovery and locked-down bucket policies.
6. **Legal review:** the BIPA written release, zero-retention DPAs with the vision and image vendors, age gate, EU/UK representative.
7. **Observability:** log QA check values (never images) so thresholds can be recalibrated; track capture drop-off by angle.

## P1: retention & monetisation
8. **Accounts** (Supabase Auth: email OTP, Apple, Google), upgrading the anonymous id in place.
9. **Paywall on** with Stripe, using the existing `can()` gates.
10. **"After the cut" loop:** a photo of the result, a rating, and what the barber changed. These are labelled outcomes for tuning ranking and specs.
11. **Grow-out planner:** interim cuts from the current length to the target.
12. **Guard systems and units by locale** (Wahl, Andis, mm-only), plus i18n.

## P2: platform expansion (schema reserved)
13. **Barber marketplace:** cut requests (consultation + cut + location), quotes, bookings, reviews and portfolios, with Stripe Connect payouts. Tables are sketched in `0001_init.sql`.
14. **Native iOS/Android (Expo):** reuse `@chairside/core` and `/api/v1`. VisionCamera frame processors with native MediaPipe, haptics on auto-capture, offline capture queue.
15. **AR live try-on:** a real-time on-device approximation, with the server render as the final look.
16. **Beard design** (`beard` vertical): cheek line, neckline and fade spec from the same landmarks.
17. **Women's cuts and hair colour** (`womens_hair`, `hair_color`): a new library on the same engine. Colour adds undertone analysis with strict lighting QA.
18. **Skincare and facial aesthetics:** a separate consent scope, possibly with health-data handling.

## P3: scale & cost
19. **Self-hosted open-weight edit model** on serverless GPUs once volume beats API pricing. Fine-tune only on opted-in data.
20. **Hybrid hair transfer:** a canonical reference per cut, Stable-Hair-style transfer for texture fidelity, and an edit model for multi-view.
