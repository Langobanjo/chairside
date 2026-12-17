"use client";
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ANGLE_LABEL, RENDER_ORDER, RENDER_STEPS, STRATEGY_LABEL, getCut, type Angle } from "@chairside/core";
import { ApiError, api, imageUrl, type ConsultationView, type RenderView } from "@/lib/client/api";
import { BeforeAfter } from "@/components/BeforeAfter";
import { CutCard } from "@/components/CutCard";
import { Button, Card, Pill, Spinner } from "@/components/ui";

export default function CutPage({ params }: { params: Promise<{ id: string; cutId: string }> }) {
  const { id, cutId } = use(params);
  const [c, setC] = useState<ConsultationView | null>(null);
  const [renders, setRenders] = useState<RenderView[]>([]);
  const [jobStep, setJobStep] = useState<number | null>(null);
  const [view, setView] = useState<Angle>("front");
  const [err, setErr] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [barberMode, setBarberMode] = useState(false);

  const loadRenders = useCallback(async () => {
    const r = await api.renders(id);
    const mine = r.renders.filter((x) => x.cutId === cutId);
    setRenders(mine);
    return mine;
  }, [id, cutId]);

  useEffect(() => {
    api.get(id).then(setC).catch((e) => setErr(e.message));
    void loadRenders();
  }, [id, loadRenders]);

  // Keep polling while any view is still in flight (e.g. after a reload mid-render).
  useEffect(() => {
    if (jobStep !== null || !renders.some((r) => r.status === "queued" || r.status === "running")) return;
    const t = setTimeout(() => void loadRenders(), 1500);
    return () => clearTimeout(t);
  }, [renders, loadRenders, jobStep]);

  const generate = async () => {
    setErr(null);
    try {
      const { jobId } = await api.render(id, cutId);
      setJobStep(0);
      const poll = async () => {
        const j = await api.job(jobId);
        setJobStep(j.progress.stepIndex);
        await loadRenders();
        if (j.status === "succeeded" || j.status === "failed") {
          setJobStep(null);
          if (j.status === "failed") setErr(j.error ?? "Rendering failed");
          return;
        }
        setTimeout(poll, 1200);
      };
      void poll();
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 402 ? `${e.message} Upgrade to preview more cuts.` : e instanceof Error ? e.message : "Couldn't start rendering");
    }
  };

  const rec = c?.result?.recommendations.recommendations.find((r) => r.cutId === cutId);
  const cut = getCut(cutId);
  if (err && !c) return <p className="mx-auto max-w-3xl px-5 py-20 text-bad">{err}</p>;
  if (!c || !rec || !cut)
    return (
      <div className="grid min-h-[60dvh] place-items-center text-mute">
        <Spinner className="size-6" />
      </div>
    );

  if (barberMode)
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto bg-ink px-5 py-8">
        <div className="mx-auto max-w-4xl">
          <div className="mb-6 flex items-center justify-between">
            <p className="font-display text-4xl">{cut.name}</p>
            <Button variant="ghost" onClick={() => setBarberMode(false)}>
              Close
            </Button>
          </div>
          <CutCard cut={cut} rec={rec} big />
        </div>
      </div>
    );

  const current = renders.find((r) => r.angle === view);
  const capture = c.captures[view];
  const busy = jobStep !== null || renders.some((r) => r.status === "running" || r.status === "queued");
  const anyDone = renders.some((r) => r.status === "succeeded");
  const provider = renders[0]?.provider;
  const step = jobStep !== null ? RENDER_STEPS[Math.min(jobStep, RENDER_STEPS.length - 1)]! : null;

  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <Link href={`/consult/${id}`} className="text-sm text-mute hover:text-bone">
        ← All recommendations
      </Link>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="eyebrow">
            Cut Card · #{rec.rank} · match {rec.score}
          </p>
          <h1 className="mt-2 font-display text-5xl leading-none sm:text-7xl">{cut.name}</h1>
          <div className="mt-4 flex flex-wrap gap-2">
            {rec.strategies.map((s) => (
              <Pill key={s} tone={s === rec.strategy ? "brass" : "default"}>
                {STRATEGY_LABEL[s]}
              </Pill>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setBarberMode(true)}>Show my barber</Button>
          <a className="press inline-flex h-11 items-center rounded-full border border-line px-5 text-sm hover:border-brass/70" href={`/api/v1/consultations/${id}/cuts/${cutId}/pdf${anyDone ? "?photo=1" : ""}`}>
            PDF
          </a>
          <Button
            variant="ghost"
            onClick={async () => {
              try {
                const s = await api.share(id, cutId);
                setShareUrl(s.url);
                await navigator.clipboard?.writeText(s.url).catch(() => {});
              } catch (e) {
                setErr(e instanceof Error ? e.message : "Couldn't create link");
              }
            }}
          >
            Share link
          </Button>
        </div>
      </div>
      {shareUrl && (
        <p className="mt-3 text-sm text-mute">
          Link copied: <span className="font-mono text-bone">{shareUrl}</span> — shows the spec only, never your photos or measurements.
        </p>
      )}

      <p className="mt-8 max-w-3xl text-lg leading-relaxed text-bone/85">{rec.why}</p>
      {rec.watchOuts.length > 0 && <p className="mt-2 text-sm text-warn">Heads-up: {rec.watchOuts.join(" ")}</p>}

      <div className="mt-10 grid gap-8 lg:grid-cols-[400px_1fr]">
        {/* Previews ----------------------------------------------------------- */}
        <div className="lg:sticky lg:top-20 lg:self-start">
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="eyebrow">On your head</p>
              {provider === "mock" && <Pill tone="warn">Demo renderer</Pill>}
            </div>
            {current?.status === "succeeded" && current.imageKey && capture ? (
              <BeforeAfter before={imageUrl(capture.imageKey)} after={imageUrl(current.imageKey)} alt={`${cut.name}, ${view}`} />
            ) : (
              <div className="relative grid aspect-[3/4] place-items-center overflow-hidden rounded-xl bg-slate">
                {capture && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={imageUrl(capture.imageKey)} alt="" className="absolute inset-0 size-full object-cover opacity-40" />
                )}
                <div className="relative px-6 text-center">
                  {busy ? (
                    <>
                      <Spinner className="size-6 text-brass" />
                      <p className="mt-3 text-sm">{step?.label ?? "Rendering…"}</p>
                      <p className="mt-1 text-xs text-mute">{step?.detail ?? ""}</p>
                    </>
                  ) : current?.status === "failed" ? (
                    <p className="text-sm text-bad">{current.error}</p>
                  ) : (
                    <>
                      <p className="font-display text-2xl">See it before you sit down.</p>
                      <p className="mt-2 text-sm text-mute">Four views of this cut on your own head. Your face stays untouched — only the hair changes.</p>
                      <Button className="mt-5" onClick={generate}>
                        Generate previews
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
            <div className="mt-3 grid grid-cols-4 gap-1.5">
              {RENDER_ORDER.map((a) => {
                const r = renders.find((x) => x.angle === a);
                return (
                  <button key={a} onClick={() => setView(a)} className={`press rounded-lg border px-2 py-1.5 text-xs ${view === a ? "border-brass text-bone" : "border-line text-mute"}`}>
                    {ANGLE_LABEL[a]}
                    {r?.status === "running" && <span className="ml-1">…</span>}
                  </button>
                );
              })}
            </div>
            {current?.identityScore != null && <p className="mt-2 text-right font-mono text-[0.65rem] text-mute">face match {Math.round(current.identityScore * 100)}%</p>}
            {err && <p className="mt-3 text-sm text-bad">{err}</p>}
          </Card>
        </div>

        {/* Card --------------------------------------------------------------- */}
        <CutCard cut={cut} rec={rec} />
      </div>
    </div>
  );
}
