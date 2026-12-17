import { GUARD_MM, guardLabel, type BarberSpec } from "@chairside/core";

/**
 * Technical side-profile reference for the barber: shows where each guard sits, the fade
 * height, weight line and top length. Drawn from the spec, so it always matches the card.
 */
const FADE_TOP: Record<string, number> = { low: 0.78, mid: 0.62, high: 0.47, drop: 0.62, burst: 0.66 };

export function HeadDiagram({ spec, className = "" }: { spec: BarberSpec; className?: string }) {
  const guards = spec.sides.guards.length ? spec.sides.guards : ["scissor"];
  const scissor = spec.sides.technique === "scissor" || !spec.sides.guards.length;
  const topOfSides = scissor ? 0.5 : (FADE_TOP[spec.sides.fadeHeight ?? "mid"] ?? 0.6) - (spec.sides.technique === "even_clipper" ? 0.12 : 0);
  // Zones run from the neckline (y=0.92) up to topOfSides, darkest (shortest) at the bottom.
  const n = guards.length;
  const zones = guards.map((g, i) => {
    const y1 = 0.92 - ((0.92 - topOfSides) * i) / n;
    const y0 = 0.92 - ((0.92 - topOfSides) * (i + 1)) / n;
    const shade = scissor ? 0.55 : 0.18 + (0.5 * (i + 1)) / n;
    return { g, y0, y1, shade };
  });
  const topLen = spec.top.lengthIn[1];
  const hairH = Math.min(0.16, 0.025 + topLen * 0.025);
  const W = 320,
    H = 340;
  const X = (v: number) => v * W,
    Y = (v: number) => v * H;
  // Skull outline (side view, facing left).
  const skull = `M ${X(0.3)} ${Y(0.5)} C ${X(0.28)} ${Y(0.2)}, ${X(0.55)} ${Y(0.1)}, ${X(0.68)} ${Y(0.16)} C ${X(0.86)} ${Y(0.22)}, ${X(0.9)} ${Y(0.45)}, ${X(0.84)} ${Y(0.62)} C ${X(0.8)} ${Y(0.74)}, ${X(0.74)} ${Y(0.8)}, ${X(0.72)} ${Y(0.92)} L ${X(0.5)} ${Y(0.98)} C ${X(0.46)} ${Y(0.86)}, ${X(0.36)} ${Y(0.84)}, ${X(0.3)} ${Y(0.8)} C ${X(0.24)} ${Y(0.76)}, ${X(0.22)} ${Y(0.66)}, ${X(0.2)} ${Y(0.58)} L ${X(0.24)} ${Y(0.55)} Z`;
  const topHair = `M ${X(0.3)} ${Y(0.36)} C ${X(0.3)} ${Y(0.16 - hairH)}, ${X(0.56)} ${Y(0.06 - hairH)}, ${X(0.7)} ${Y(0.12 - hairH * 0.7)} C ${X(0.88)} ${Y(0.18)}, ${X(0.92)} ${Y(0.4)}, ${X(0.87)} ${Y(topOfSides)} L ${X(0.4)} ${Y(topOfSides)} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} role="img" aria-label="Side-profile cut diagram">
      <defs>
        <clipPath id="skull">
          <path d={skull} />
        </clipPath>
        <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="#c8a26b" strokeOpacity="0.35" strokeWidth="1" />
        </pattern>
      </defs>
      <path d={skull} fill="#1a1a1d" stroke="#3a3a3f" />
      <g clipPath="url(#skull)">
        {zones.map((z) => (
          <rect key={z.g + z.y0} x={X(0.38)} y={Y(z.y0)} width={X(0.6)} height={Y(z.y1 - z.y0) + 0.5} fill="#c8a26b" fillOpacity={z.shade} />
        ))}
      </g>
      {spec.top.lengthIn[1] > 0 && <path d={topHair} fill="url(#hatch)" stroke="#c8a26b" strokeOpacity="0.6" />}
      {/* ear */}
      <ellipse cx={X(0.56)} cy={Y(0.58)} rx={X(0.035)} ry={Y(0.06)} fill="#0b0b0c" stroke="#55555b" />
      {/* weight line */}
      <line x1={X(0.38)} x2={X(0.95)} y1={Y(topOfSides)} y2={Y(topOfSides)} stroke="#ede8df" strokeDasharray="3 4" strokeOpacity="0.6" />
      <text x={X(0.96)} y={Y(topOfSides) - 4} fill="#8c8a86" fontSize="9" textAnchor="end" fontFamily="var(--font-mono)">
        {scissor ? "SCISSOR" : `${(spec.sides.fadeHeight ?? "").toUpperCase()} ${spec.disconnection ? "DISCONNECT" : "BLEND"}`}
      </text>
      {zones.map((z) => (
        <g key={`l${z.g}${z.y0}`}>
          <line x1={X(0.9)} x2={X(0.99)} y1={Y((z.y0 + z.y1) / 2)} y2={Y((z.y0 + z.y1) / 2)} stroke="#55555b" />
          <text x={X(0.99)} y={Y((z.y0 + z.y1) / 2) + 3} fill="#ede8df" fontSize="10" textAnchor="end" fontFamily="var(--font-mono)" dx="-26">
            {z.g === "scissor" ? "✂" : guardLabel(z.g).replace(" (foil)", "")}
          </text>
          <text x={X(0.99)} y={Y((z.y0 + z.y1) / 2) + 3} fill="#8c8a86" fontSize="8" textAnchor="end" fontFamily="var(--font-mono)">
            {GUARD_MM[z.g] && z.g !== "skin" ? GUARD_MM[z.g] : ""}
          </text>
        </g>
      ))}
      <text x={X(0.5)} y={Y(0.05)} fill="#c8a26b" fontSize="10" textAnchor="middle" fontFamily="var(--font-mono)">
        TOP {spec.top.lengthIn[0]}–{spec.top.lengthIn[1]}″
      </text>
      <text x={X(0.6)} y={Y(0.995)} fill="#8c8a86" fontSize="9" textAnchor="middle" fontFamily="var(--font-mono)">
        {spec.neckline.toUpperCase()} NECKLINE
      </text>
    </svg>
  );
}
