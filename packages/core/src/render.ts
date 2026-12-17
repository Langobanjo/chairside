/**
 * Render-prompt construction for identity-preserving hair edits.
 *
 * The pipeline (apps/web/lib/server/render) is: hair-region mask → instruction-guided edit of
 * the hair only → composite the edit back through a feathered mask so every non-hair pixel
 * (face, skin, ears, clothes, background) is the user's ORIGINAL pixel → identity check.
 * The front view is rendered first and passed as an "anchor" reference to the other three
 * views for cross-view consistency.
 */
import type { AnalysisResult, Angle, CutDefinition, PersonalizedSpec } from "./types";
import { guardLabel } from "./recommend/spec";

const VIEW: Record<Angle, string> = {
  front: "front view, facing the camera",
  left: "left side profile",
  right: "right side profile",
  back: "back of the head",
};

export interface RenderPromptInput {
  cut: CutDefinition;
  spec: PersonalizedSpec;
  analysis: AnalysisResult;
  angle: Angle;
  /** True when a front render is supplied as a second reference image. */
  hasAnchor: boolean;
}

export function describeCut(spec: PersonalizedSpec, cut: CutDefinition): string {
  const g = spec.sides.guards;
  const sides =
    spec.sides.technique === "scissor"
      ? "sides scissor-cut, natural length"
      : `sides and back ${spec.sides.fadeHeight ? `${spec.sides.fadeHeight} ` : ""}${spec.sides.technique.replace("_", " ")}${g.length ? ` from ${g.map(guardLabel).join(" up to ")}` : ""}`;
  const [lo, hi] = spec.top.lengthIn;
  const top = hi === 0 ? "head fully shaved" : `top ${lo}-${hi} inches, ${spec.top.layering.toLowerCase()}`;
  return `${cut.name}: ${sides}; ${top}; ${spec.neckline} neckline; part: ${spec.part}; styled: ${spec.finish.toLowerCase()}`;
}

export function buildRenderPrompt({ cut, spec, analysis, angle, hasAnchor }: RenderPromptInput): string {
  const h = analysis.hair;
  const recession =
    h.norwood.value >= 2
      ? " Keep the existing hairline position exactly, including the receded temples. Never add hair where none grows."
      : " Keep the existing hairline position and shape.";
  const lines = [
    "Edit this photograph. Change ONLY the hair on the scalp.",
    "Keep everything else pixel-identical: the face, facial features, skin tone and skin texture, expression, eyes, ears, facial hair, neck, clothing, background, lighting, camera angle, lens and framing.",
    `New haircut — ${describeCut(spec, cut)}.`,
    `This person's natural hair is ${h.texture.value}, ${h.density.value} density, ${h.thickness.value} strands, in their current natural colour. Render the new cut realistically for exactly that texture and density: do not make the hair thicker, fuller, straighter or curlier than it naturally is.${recession}`,
    `View: ${VIEW[angle]}.`,
    hasAnchor
      ? `The second image shows the same person with the finished haircut from the front. Match its lengths, texture, colour and styling exactly, as seen from the ${VIEW[angle]}.`
      : "",
    "Photorealistic, same photo quality and grain as the original. No retouching, no beautification, no stylisation.",
  ];
  return lines.filter(Boolean).join("\n");
}

/** Minimum cosine similarity between face embeddings of original and render to accept a front/profile render. */
export const IDENTITY_THRESHOLD = 0.72;

/** Render order: front first, then use it as the consistency anchor for the rest. */
export const RENDER_ORDER: Angle[] = ["front", "left", "right", "back"];
