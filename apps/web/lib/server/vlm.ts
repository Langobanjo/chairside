import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import sharp from "sharp";
import { z } from "zod";
import type { Angle, HairObservation } from "@chairside/core";
import { env } from "./env";

/**
 * Vision pass for the hair attributes that silhouettes can't measure: curl pattern, strand
 * thickness, crown whorl, cowlicks and growth direction. Returns null (and the engine falls
 * back to heuristics + self-report) when no key is configured or the call fails.
 *
 * Privacy: images are downscaled to 768px, sent only to the configured provider, and not
 * stored by us beyond the consultation. Use a zero-retention arrangement in production.
 */
const conf = z.enum(["low", "medium", "high"]);
const obs = <T extends z.ZodTypeAny>(v: T) => z.object({ value: v, confidence: conf }).nullable();

const Schema = z.object({
  texture: obs(z.enum(["straight", "wavy", "curly", "coily"])),
  density: obs(z.enum(["low", "medium", "high"])),
  thickness: obs(z.enum(["fine", "medium", "coarse"])),
  hairline: obs(z.enum(["straight", "rounded", "widows_peak", "m_shaped", "receding", "uneven"])),
  norwood: obs(z.number().int().min(1).max(7)),
  crownThinning: obs(z.boolean()),
  whorl: obs(z.enum(["crown_center", "crown_left", "crown_right", "double", "unknown"])),
  frontCowlick: obs(z.boolean()),
  growthDirection: obs(z.string()),
  facialHair: obs(z.enum(["none", "patchy", "moderate", "full"])),
  currentLength: obs(z.enum(["buzzed", "short", "medium", "long"])),
  notes: z.array(z.string()).max(3),
});

const SYSTEM = `You are a master barber assessing a client's hair from four photos (front, left profile, right profile, back) to plan a haircut.
Report only what is visible. Use confidence "low" whenever lighting, length or angle makes an attribute hard to judge, and null when it can't be judged at all.
Texture is the natural curl pattern (straight, wavy, curly, coily) — judge it from strand shape, not from styling product.
Norwood stage (1-7) describes hairline recession for haircut planning only; never phrase anything as a medical judgement.
"whorl" is the crown swirl location as seen in the back photo. "growthDirection" is a short phrase like "forward and to the left".
Notes: at most three short, practical observations a barber would want to know (e.g. "strong cowlick at front right"). Do not comment on attractiveness, age, ethnicity or anything other than hair.`;

export async function assessHairWithVlm(photos: Partial<Record<Angle, Buffer>>): Promise<HairObservation | null> {
  if (!env.anthropicKey) return null;
  const client = new Anthropic({ apiKey: env.anthropicKey });
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const angle of ["front", "left", "right", "back"] as Angle[]) {
    const p = photos[angle];
    if (!p) continue;
    const small = await sharp(p).resize({ width: 768, height: 768, fit: "inside" }).jpeg({ quality: 82 }).toBuffer();
    content.push({ type: "text", text: `${angle} view:` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: small.toString("base64") } });
  }
  content.push({ type: "text", text: "Assess this client's hair." });
  try {
    const res = await client.beta.messages.parse({
      model: env.vlmModel,
      max_tokens: 4000,
      system: SYSTEM,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(Schema) },
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) {
      console.warn("[vlm] no structured output", res.stop_reason);
      return null;
    }
    const out = res.parsed_output;
    const pick = <K extends keyof HairObservation>(k: K) => (out[k as keyof typeof out] ?? undefined) as HairObservation[K];
    return {
      texture: pick("texture"),
      density: pick("density"),
      thickness: pick("thickness"),
      hairline: pick("hairline"),
      norwood: pick("norwood"),
      crownThinning: pick("crownThinning"),
      whorl: pick("whorl"),
      frontCowlick: pick("frontCowlick"),
      growthDirection: pick("growthDirection"),
      facialHair: pick("facialHair"),
      currentLength: pick("currentLength"),
      notes: out.notes,
    };
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) console.warn("[vlm] rate limited; continuing without vision pass");
    else if (err instanceof Anthropic.APIError) console.warn("[vlm] API error", err.status, err.message);
    else console.warn("[vlm] failed", err);
    return null;
  }
}
