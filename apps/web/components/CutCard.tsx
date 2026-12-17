import { GUARD_MM, STRATEGY_LABEL, guardLabel, type CutDefinition, type Recommendation } from "@chairside/core";
import { HeadDiagram } from "./HeadDiagram";
import { Card, Pill } from "./ui";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

/** The barber-facing card: readable at arm's length on a phone in a busy shop. */
export function CutCard({ cut, rec, big = false }: { cut: CutDefinition; rec: Recommendation; big?: boolean }) {
  const s = rec.spec;
  const rows: [string, string][] = [
    ["Sides", `${cap(s.sides.technique)}${s.sides.fadeHeight ? ` · ${s.sides.fadeHeight}` : ""}`],
    ["Guards", s.sides.guards.length ? s.sides.guards.map(guardLabel).join(" → ") : "Scissor only"],
    ["Blend", s.sides.blending],
    ["Back", `${s.back.guards.length ? s.back.guards.map(guardLabel).join(" → ") + " · " : ""}${s.back.notes}`],
    ["Top", `${s.top.lengthIn[0]}–${s.top.lengthIn[1]}″ · ${cap(s.top.method)}`],
    ["Layering", s.top.layering],
    ["Texture", s.top.texturizing],
    ["Transition", s.transition],
    ["Weight line", s.weightLine],
    ...(s.disconnection ? ([["Disconnection", s.disconnection]] as [string, string][]) : []),
    ["Neckline", cap(s.neckline)],
    ["Sideburns", s.sideburns],
    ["Line-up", s.lineUp ?? "None"],
    ["Part", cap(s.part)],
    ["Finish", s.finish],
  ];
  return (
    <div className="space-y-5">
      <Card className={`p-6 ${big ? "sm:p-10" : ""}`}>
        <p className="eyebrow text-brass">Say this to your barber</p>
        <blockquote className={`mt-3 font-display leading-snug ${big ? "text-3xl sm:text-5xl" : "text-2xl"}`}>&ldquo;{s.barberScript}&rdquo;</blockquote>
      </Card>

      {s.adjustments.length > 0 && (
        <Card className="border-brass/40 p-6">
          <p className="eyebrow text-brass">Tailored to your head</p>
          <ul className="mt-3 space-y-2 text-sm leading-relaxed">
            {s.adjustments.map((a) => (
              <li key={a} className="flex gap-2">
                <span className="text-brass">+</span>
                {a}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-5 md:grid-cols-[1fr_280px]">
        <Card className="p-6">
          <p className="eyebrow mb-1">The spec</p>
          <dl className={`divide-y divide-line/50 ${big ? "text-lg" : "text-sm"}`}>
            {rows.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[110px_1fr] gap-3 py-2.5">
                <dt className="font-mono text-[0.7rem] uppercase tracking-wider text-mute">{k}</dt>
                <dd className="leading-relaxed">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <div className="space-y-5">
          <Card className="p-4">
            <p className="eyebrow mb-2">Side profile</p>
            <HeadDiagram spec={s} className="w-full" />
          </Card>
          <Card className="p-4">
            <p className="eyebrow mb-2">Guard key</p>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-xs text-mute">
              {Object.entries(GUARD_MM)
                .filter(([k]) => k !== "skin")
                .map(([k, v]) => (
                  <li key={k}>
                    <span className="text-bone">#{k}</span> {v}
                  </li>
                ))}
            </ul>
          </Card>
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <Card className="p-6">
          <p className="eyebrow mb-3">Upkeep</p>
          <div className="flex flex-wrap gap-2">
            <Pill tone="brass">{STRATEGY_LABEL[rec.strategy]}</Pill>
            <Pill>Maintenance {rec.maintenance}/5</Pill>
            <Pill>
              Trim every {rec.weeksBetweenCuts[0]}–{rec.weeksBetweenCuts[1]} wks
            </Pill>
            <Pill>{rec.dailyStylingMinutes} min styling</Pill>
          </div>
          <p className="mt-4 text-sm leading-relaxed text-mute">{cut.summary}</p>
        </Card>
        <Card className="p-6">
          <p className="eyebrow mb-3">Products</p>
          <ul className="space-y-3 text-sm">
            {rec.products.map((p) => (
              <li key={p.type + p.why}>
                <p className="capitalize">
                  {p.type.replace(/_/g, " ")}{" "}
                  <span className="text-mute">
                    · {p.hold} hold · {p.finish}
                  </span>
                </p>
                <p className="text-mute">{p.why}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
