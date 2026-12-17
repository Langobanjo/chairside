"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FACE_SHAPES, STRATEGY_BLURB, STRATEGY_LABEL, shapeName, type AnalysisResult, type Estimate } from "@chairside/core";
import { api, imageUrl, type ConsultationView } from "@/lib/client/api";
import { Button, Card, ConfidenceDot, LinkButton, Meter, Pill, SectionTitle, Spinner } from "@/components/ui";

const LEVEL: Record<string, string> = { low: "Low", average: "Average", high: "High" };

export default function Results({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [c, setC] = useState<ConsultationView | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .get(id)
      .then((v) => {
        if (!v.result) {
          if (v.activeJobId) router.replace(`/consult/${id}/processing?job=${v.activeJobId}`);
          else router.replace(`/consult/${id}/capture`);
          return;
        }
        setC(v);
      })
      .catch((e) => setErr(e.message));
  }, [id, router]);

  if (err) return <p className="mx-auto max-w-3xl px-5 py-20 text-bad">{err}</p>;
  if (!c?.result)
    return (
      <div className="grid min-h-[60dvh] place-items-center text-mute">
        <Spinner className="size-6" />
      </div>
    );

  const { analysis: a, recommendations: r } = c.result;
  const hero = r.recommendations.find((x) => x.cutId === r.overall.cutId)!;
  const topShapes = [...FACE_SHAPES].sort((x, y) => a.face.shape.scores[y] - a.face.shape.scores[x]).slice(0, 4);
  const front = c.captures.front?.imageKey;

  return (
    <div className="mx-auto max-w-6xl px-5 py-12">
      {/* Reveal ------------------------------------------------------------- */}
      <section className="grid items-end gap-10 md:grid-cols-[1fr_320px]">
        <div>
          <p className="eyebrow rise mb-4">{c.demo ? "Demo consultation · synthetic subject" : "Your consultation"}</p>
          <p className="rise text-mute" style={{ animationDelay: "80ms" }}>
            Your face shape
          </p>
          <h1 className="rise font-display text-6xl leading-none tracking-tight sm:text-8xl" style={{ animationDelay: "160ms" }}>
            {a.face.shape.label}
          </h1>
          <div className="rise mt-4 flex items-center gap-3" style={{ animationDelay: "240ms" }}>
            <ConfidenceDot level={a.face.shape.confidence} />
            <span className="text-sm text-mute">Most faces are a blend — here&apos;s yours.</span>
          </div>
          <div className="rise mt-8 max-w-md space-y-2.5" style={{ animationDelay: "320ms" }}>
            {topShapes.map((s) => (
              <Meter key={s} label={shapeName(s)} value={a.face.shape.scores[s]} />
            ))}
          </div>
        </div>
        {front && (
          <div className="rise relative aspect-[3/4] overflow-hidden rounded-2xl border border-line/70" style={{ animationDelay: "200ms" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl(front)} alt="Your front photo" className="size-full object-cover" />
          </div>
        )}
      </section>

      {/* Hero pick -------------------------------------------------------------- */}
      <section className="rise mt-16" style={{ animationDelay: "420ms" }}>
        <Card className="relative overflow-hidden p-7 sm:p-10">
          <div className="absolute -top-24 -right-24 size-72 rounded-full bg-brass/10 blur-3xl" />
          <p className="eyebrow text-brass">Overall recommendation</p>
          <h2 className="mt-3 font-display text-5xl leading-tight sm:text-6xl">{hero.cutName}</h2>
          <p className="mt-4 max-w-3xl text-lg leading-relaxed text-bone/85">{r.overall.rationale}</p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Pill tone="brass">{STRATEGY_LABEL[hero.strategy]}</Pill>
            <Pill>Maintenance {hero.maintenance}/5</Pill>
            <Pill>
              Cut every {hero.weeksBetweenCuts[0]}–{hero.weeksBetweenCuts[1]} wks
            </Pill>
            <Pill>{hero.dailyStylingMinutes} min/day</Pill>
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <LinkButton href={`/consult/${id}/cut/${hero.cutId}`} className="h-12 px-7">
              Open Cut Card &amp; preview
            </LinkButton>
          </div>
        </Card>
      </section>

      {/* Strategies ------------------------------------------------------------- */}
      <section className="mt-20">
        <SectionTitle eyebrow="What your head needs" title="Your styling strategy">
          Every cut we recommend serves at least one of these.
        </SectionTitle>
        <div className="grid gap-3 md:grid-cols-2">
          {r.strategiesNeeded.map((n) => (
            <Card key={n.strategy} className="p-5">
              <div className="flex items-center justify-between">
                <p className="font-display text-2xl">{STRATEGY_LABEL[n.strategy]}</p>
                <span className="font-mono text-xs text-mute">priority {Math.round(n.weight * 100)}</span>
              </div>
              <p className="mt-1 text-sm text-mute">{STRATEGY_BLURB[n.strategy]}</p>
              <p className="mt-3 text-sm leading-relaxed">{n.reason}</p>
            </Card>
          ))}
          {!r.strategiesNeeded.length && <p className="text-mute">Your proportions are well balanced — you can wear most cuts. We ranked by hair type and routine.</p>}
        </div>
      </section>

      {/* Recommendations -------------------------------------------------------- */}
      <section className="mt-20">
        <SectionTitle eyebrow={`${r.recommendations.length} cuts, ranked`} title="Cuts that suit you" />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {r.recommendations.map((rec) => (
            <Link key={rec.cutId} href={`/consult/${id}/cut/${rec.cutId}`} className="press group">
              <Card className="flex h-full flex-col p-6 transition-colors group-hover:border-brass/50">
                <div className="flex items-start justify-between">
                  <span className="font-mono text-xs text-mute">#{rec.rank}</span>
                  <span className="font-mono text-xs text-brass" title="Match score">
                    {rec.score}
                  </span>
                </div>
                <h3 className="mt-3 font-display text-3xl leading-tight">{rec.cutName}</h3>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Pill tone="brass">{STRATEGY_LABEL[rec.strategy]}</Pill>
                  <Pill>Maint. {rec.maintenance}/5</Pill>
                </div>
                <p className="mt-4 flex-1 text-sm leading-relaxed text-mute">{rec.why}</p>
                {rec.watchOuts[0] && <p className="mt-3 text-xs text-warn">Heads-up: {rec.watchOuts[0]}</p>}
                <p className="mt-5 text-sm text-bone/80 group-hover:text-bone">Cut Card →</p>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <Analysis a={a} />

      <section className="mt-16 flex flex-wrap items-center gap-3 border-t border-line/60 pt-8 text-sm">
        <Button
          variant="ghost"
          onClick={async () => {
            if (!confirm("Delete this consultation, its photos and all measurements? This can't be undone.")) return;
            await api.remove(id);
            router.replace("/");
          }}
        >
          Delete this consultation
        </Button>
        <span className="text-mute">Photos auto-delete 30 days after your consultation.</span>
      </section>
    </div>
  );
}

function Row<T>({ label, e, fmt }: { label: string; e: Estimate<T>; fmt?: (v: T) => string }) {
  const v = fmt ? fmt(e.value) : String(e.value);
  return (
    <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t border-line/50 py-3 first:border-0">
      <p className="text-sm">{label}</p>
      <p className="text-right text-sm capitalize">{v.replace(/_/g, " ")}</p>
      <p className="text-xs leading-relaxed text-mute">{e.basis}</p>
      <div className="text-right">
        <ConfidenceDot level={e.confidence} />
      </div>
    </div>
  );
}

function Analysis({ a }: { a: AnalysisResult }) {
  const m = a.face.metrics;
  const ratio = (label: string, v: string, hint: string) => (
    <div className="rounded-xl border border-line/60 p-4">
      <p className="font-mono text-2xl text-bone">{v}</p>
      <p className="mt-1 text-sm">{label}</p>
      <p className="text-xs text-mute">{hint}</p>
    </div>
  );
  return (
    <section className="mt-20">
      <SectionTitle eyebrow="How we got here" title="Your analysis">
        All values are proportions measured from your photos. A single photo can&apos;t give absolute sizes, so we never report them.
      </SectionTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {ratio("Length : width", `${m.lengthToWidth.toFixed(2)}`, "Face length over cheekbone width")}
        {ratio("Facial thirds", m.thirds.map((t) => Math.round(t * 100)).join(" · "), "Forehead · mid-face · lower face (%)")}
        {ratio("Jaw angle", `${Math.round(m.jawAngleDeg)}°`, "Lower = more angular")}
        {ratio("Forehead · jaw", `${m.foreheadToCheek.toFixed(2)} · ${m.jawToCheek.toFixed(2)}`, "Each relative to cheekbones")}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <p className="eyebrow mb-2">Head & profile</p>
          <Row label="Crown height" e={a.head.crownHeight} fmt={(v) => LEVEL[v] ?? v} />
          <Row label="Back of head (occipital)" e={a.head.occipitalProjection} fmt={(v) => LEVEL[v] ?? v} />
          <Row label="Flat spots" e={a.head.flatSpots} fmt={(v) => (v.length ? v.join(", ") : "None")} />
          <Row label="Ear prominence" e={a.head.earProminence} fmt={(v) => LEVEL[v] ?? v} />
          <Row label="Neck length" e={a.head.neckLength} fmt={(v) => LEVEL[v] ?? v} />
          <Row label="Head-to-face width" e={a.head.headToFaceWidth} fmt={(v) => `${v.toFixed(2)}×`} />
        </Card>
        <Card className="p-6">
          <p className="eyebrow mb-2">Hair</p>
          <Row label="Texture" e={a.hair.texture} />
          <Row label="Density" e={a.hair.density} />
          <Row label="Hairline" e={a.hair.hairline} />
          <Row label="Recession (Norwood, est.)" e={a.hair.norwood} fmt={(v) => (v <= 1 ? "None" : `Stage ${v}`)} />
          <Row label="Crown whorl" e={a.hair.whorl} />
          <Row label="Crown density" e={a.hair.crownThinning} fmt={(v) => (v ? "Lighter at crown" : "Even")} />
          <Row label="Facial hair" e={a.hair.facialHair} />
        </Card>
      </div>
      {a.caveats.length > 0 && (
        <div className="mt-6 rounded-xl border border-line/60 p-5">
          <p className="eyebrow mb-2">Caveats</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-mute">
            {a.caveats.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
