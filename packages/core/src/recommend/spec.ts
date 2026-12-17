/**
 * Barber Talk: turns a library spec into a spec tailored to this head, plus a script the
 * user can read out (or hand over) in the chair.
 */
import type { AnalysisResult, BarberSpec, CutDefinition, PersonalizedSpec, Preferences } from "../types";

export const GUARD_MM: Record<string, string> = {
  skin: "skin",
  "0": "1.5mm",
  "0.5": "2mm",
  "1": "3mm",
  "1.5": "4.5mm",
  "2": "6mm",
  "3": "10mm",
  "4": "13mm",
  "5": "16mm",
  "6": "19mm",
  "8": "25mm",
};

export const guardLabel = (g: string) => (g === "skin" ? "skin (foil)" : `#${g}`);

const TECH: Record<BarberSpec["sides"]["technique"], string> = {
  taper: "taper",
  fade: "fade",
  skin_fade: "skin fade",
  scissor: "scissor cut",
  even_clipper: "single clipper length",
};

const METHOD: Record<BarberSpec["top"]["method"], string> = {
  scissor: "scissor-cut",
  clipper_over_comb: "clipper-over-comb",
  clipper: "clippered",
  scissor_over_comb: "scissor-over-comb",
};

function raiseMin(guards: string[], min: string): string[] {
  const order = Object.keys(GUARD_MM);
  const idx = (g: string) => order.indexOf(g);
  return guards.map((g) => (idx(g) < idx(min) ? min : g)).filter((g, i, a) => a.indexOf(g) === i);
}

export function personalizeSpec(cut: CutDefinition, a: AnalysisResult, prefs: Preferences = {}): PersonalizedSpec {
  const s: BarberSpec = structuredClone(cut.spec);
  const adj: string[] = [];
  const { head, hair } = a;
  const curlyish = hair.texture.value === "curly" || hair.texture.value === "coily";
  const fadeish = s.sides.technique === "fade" || s.sides.technique === "skin_fade";
  const shaved = cut.lengthCategory === "buzz";

  if (head.earProminence.value === "high" && head.earProminence.confidence !== "low" && fadeish && !shaved) {
    s.sides.guards = raiseMin(s.sides.guards, "1");
    s.back.guards = raiseMin(s.back.guards, "1");
    if (s.sides.technique === "skin_fade") s.sides.technique = "fade";
    if (s.sides.fadeHeight === "high") s.sides.fadeHeight = "mid";
    adj.push("Keep at least a #1 around the ears and avoid a high skin fade there — tight sides make ears look more prominent.");
  }

  if (
    (head.occipitalProjection.value === "low" || head.flatSpots.value.includes("occiput")) &&
    head.occipitalProjection.confidence !== "low" &&
    !shaved &&
    s.sides.technique !== "scissor"
  ) {
    s.back.guards = raiseMin(s.back.guards, "2");
    if (s.sides.fadeHeight === "high" || s.sides.fadeHeight === "mid") s.sides.fadeHeight = "drop";
    s.back.notes = `${s.back.notes} Drop the fade below the occipital bone and leave a #3 through the back to build curve.`;
    adj.push("Flatter back of head: drop the fade low at the back and leave weight through the occipital to round out the shape.");
  }

  if (head.crownHeight.value === "low" && cut.effects.height > 0.3) {
    s.top.layering = `${s.top.layering} Leave the crown about 1/2" longer than standard for extra lift.`;
    adj.push("Lower crown: leave extra length at the crown so the top has lift.");
  }

  if (hair.whorl.value !== "unknown" && s.top.lengthIn[1] > 0.5 && s.top.lengthIn[1] < 1.6) {
    adj.push("Crown whorl: keep the crown at 1\"+ or take it right down to a #3 — in between, it will stick up.");
  }

  if (hair.frontCowlick.value && cut.effects.hairlineCover > 0.6) {
    s.top.layering = `${s.top.layering} Leave the fringe 1/4–1/2" longer so its weight sits down over the cowlick.`;
    adj.push("Front cowlick: fringe left slightly longer so it lies flat instead of flipping up.");
  }

  if (hair.norwood.value >= 2 && hair.norwood.confidence !== "low") {
    if (s.lineUp) {
      s.lineUp = "No edge-up at the temples or forehead corners — keep the hairline soft and natural.";
      adj.push("Receding temples: skip the hard line-up at the corners; a crisp line highlights recession.");
    }
    if (cut.effects.hairlineCover > 0.5) s.finish = `${s.finish} Style forward from the crown so the fringe falls over the temples.`;
  }

  if (curlyish && /point-cut|slide-cut|thinning/i.test(s.top.texturizing)) {
    s.top.texturizing = "Cut dry, curl by curl. No thinning shears or slide-cutting — they cause frizz.";
    adj.push(`${hair.texture.value === "coily" ? "Coily" : "Curly"} hair: cut dry, curl by curl, no thinning shears.`);
  }

  if (hair.density.value === "low" && /slide-cut|point-cut throughout|deep point-cut/i.test(s.top.texturizing)) {
    s.top.texturizing = "Minimal texturizing — keep the weight for fullness. Light point-cut on the ends only.";
    adj.push("Finer density: minimal texturizing to keep the top looking full.");
  }

  if (head.neckLength.value === "low" && s.neckline === "blocked") {
    s.neckline = "tapered";
    adj.push("Shorter neck: tapered neckline instead of a blocked one, so the neck reads longer.");
  }

  if (prefs.wearsBeard || hair.facialHair.value === "full" || hair.facialHair.value === "moderate") {
    s.sideburns = "Blend the sideburns into the beard with a gradual taper (#2 → beard length).";
    adj.push("Beard: sideburns tapered to connect into your beard.");
  }

  return { ...s, adjustments: adj, barberScript: barberScript(cut, s) };
}

export function barberScript(cut: CutDefinition, s: BarberSpec): string {
  const guards = s.sides.guards;
  const sides =
    s.sides.technique === "scissor"
      ? "Scissor-cut on the sides, no clippers"
      : guards.length > 1
        ? `${s.sides.fadeHeight ? `${cap(s.sides.fadeHeight)} ` : ""}${TECH[s.sides.technique]} on the sides and back, starting at ${guardLabel(guards[0]!)} and blending up to a ${guardLabel(guards[guards.length - 1]!)}`
        : `${cap(TECH[s.sides.technique])} on the sides and back${guards[0] ? ` with a ${guardLabel(guards[0])}` : ""}`;
  const [lo, hi] = s.top.lengthIn;
  const top = hi === 0 ? "Fully shaved on top." : `Top ${lo === hi ? `${lo}"` : `${lo}–${hi}"`}, ${METHOD[s.top.method]}. ${s.top.layering}`;
  const parts = [
    `I'd like a ${cut.name.toLowerCase()}.`,
    `${sides}. ${s.sides.blending}`,
    top,
    s.top.texturizing !== "None." ? s.top.texturizing : "",
    s.disconnection ? `Disconnection: ${s.disconnection}` : "",
    `${cap(s.neckline)} neckline. Sideburns: ${s.sideburns.charAt(0).toLowerCase()}${s.sideburns.slice(1)}`,
    s.lineUp ? s.lineUp : "No line-up.",
    s.part === "none" ? "" : s.part === "hard" ? "Shaved hard part on my natural side." : `${cap(s.part)} part.`,
  ];
  return parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
