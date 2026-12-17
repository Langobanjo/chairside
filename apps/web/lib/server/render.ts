import "server-only";
import { IDENTITY_THRESHOLD, buildRenderPrompt, type AnalysisResult, type Angle, type CutDefinition, type PersonalizedSpec } from "@chairside/core";
import { env } from "./env";
import { compositeThroughMask, faceRegionSimilarity, hairEditMask, mockHairEdit } from "./images";
import type { CaptureMeta } from "@chairside/core";

export interface EditRequest {
  image: Buffer; // original photo (JPEG)
  anchor?: Buffer; // finished front render, for cross-view consistency
  prompt: string;
  label: string;
  seed: number;
  width: number;
  height: number;
  mask: Buffer;
}

export interface RenderProvider {
  id: string;
  edit(req: EditRequest): Promise<Buffer>;
}

const mockProvider: RenderProvider = {
  id: "mock",
  edit: (r) => mockHairEdit(r.image, r.mask, r.width, r.height, r.label, r.seed),
};

/**
 * fal.ai queue API — model-agnostic: any edit endpoint that takes {prompt, image_urls}.
 * Photos are sent as data URIs (never as public URLs) so private images aren't exposed.
 */
const falProvider: RenderProvider = {
  id: "fal",
  async edit(r) {
    const toUri = (b: Buffer) => `data:image/jpeg;base64,${b.toString("base64")}`;
    const headers = { Authorization: `Key ${env.falKey}`, "Content-Type": "application/json" };
    const submit = await fetch(`https://queue.fal.run/${env.falModel}`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        prompt: r.prompt,
        image_urls: [toUri(r.image), ...(r.anchor ? [toUri(r.anchor)] : [])],
        num_images: 1,
        output_format: "jpeg",
      }),
    });
    if (!submit.ok) throw new Error(`fal submit ${submit.status}: ${(await submit.text()).slice(0, 200)}`);
    const { status_url, response_url } = (await submit.json()) as { status_url: string; response_url: string };
    const deadline = Date.now() + 180_000;
    for (;;) {
      if (Date.now() > deadline) throw new Error("fal render timed out");
      await new Promise((res) => setTimeout(res, 1500));
      const s = (await (await fetch(status_url, { headers })).json()) as { status: string };
      if (s.status === "COMPLETED") break;
      if (s.status === "FAILED" || s.status === "ERROR") throw new Error("fal render failed");
    }
    const out = (await (await fetch(response_url, { headers })).json()) as { images?: { url: string }[] };
    const url = out.images?.[0]?.url;
    if (!url) throw new Error("fal returned no image");
    return Buffer.from(await (await fetch(url)).arrayBuffer());
  },
};

export function renderProvider(): RenderProvider {
  if (env.renderProvider === "fal" && env.falKey) return falProvider;
  return mockProvider;
}

export interface ViewResult {
  angle: Angle;
  image: Buffer;
  raw: Buffer;
  identityScore: number | null;
}

/** Render one view: edit → registration check (retry once) → composite through the identity-lock mask. */
export async function renderView(opts: {
  provider: RenderProvider;
  angle: Angle;
  photo: Buffer;
  meta: CaptureMeta;
  cut: CutDefinition;
  spec: PersonalizedSpec;
  analysis: AnalysisResult;
  anchor?: Buffer;
  seed: number;
}): Promise<ViewResult> {
  const { meta } = opts;
  const width = meta.imageWidth,
    height = meta.imageHeight;
  const mask = meta.labelMap ? await hairEditMask(meta.labelMap, width, height) : Buffer.alloc(width * height, 255);
  const prompt = buildRenderPrompt({ cut: opts.cut, spec: opts.spec, analysis: opts.analysis, angle: opts.angle, hasAnchor: !!opts.anchor });
  let best: { raw: Buffer; score: number | null } | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await opts.provider.edit({ image: opts.photo, anchor: opts.anchor, prompt, label: opts.cut.name, seed: opts.seed + attempt, width, height, mask });
    const score = meta.labelMap && opts.angle !== "back" ? await faceRegionSimilarity(opts.photo, raw, meta.labelMap, width, height) : null;
    if (!best || (score ?? 1) > (best.score ?? 1)) best = { raw, score };
    if (score === null || score >= IDENTITY_THRESHOLD) break;
  }
  if (best!.score !== null && best!.score < IDENTITY_THRESHOLD * 0.85)
    throw new Error("The preview drifted from your real face, so we discarded it. Try again or retake this angle.");
  const image = await compositeThroughMask(opts.photo, best!.raw, mask, width, height);
  return { angle: opts.angle, image, raw: best!.raw, identityScore: best!.score };
}
