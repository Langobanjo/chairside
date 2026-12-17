"use client";
import { Suspense, use, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ANALYSIS_STEPS } from "@chairside/core";
import { api } from "@/lib/client/api";
import { Button } from "@/components/ui";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense>
      <Processing id={id} />
    </Suspense>
  );
}

function Processing({ id }: { id: string }) {
  const jobId = useSearchParams().get("job");
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    const poll = async () => {
      try {
        const j = await api.job(jobId);
        if (!alive) return;
        setStep(j.progress.stepIndex);
        if (j.status === "succeeded") {
          setStep(ANALYSIS_STEPS.length);
          setTimeout(() => router.replace(`/consult/${id}`), 700);
          return;
        }
        if (j.status === "failed") {
          setErr(j.error ?? "Analysis failed");
          return;
        }
      } catch {
        /* transient */
      }
      if (alive) setTimeout(poll, 600);
    };
    void poll();
    return () => {
      alive = false;
    };
  }, [jobId, id, router]);

  return (
    <div className="mx-auto grid min-h-[70dvh] max-w-5xl items-center gap-12 px-5 py-14 md:grid-cols-2">
      <div className="relative mx-auto aspect-[3/4] w-full max-w-xs overflow-hidden rounded-3xl border border-line/70 bg-coal">
        <svg viewBox="0 0 300 400" className="absolute inset-0 size-full">
          <g fill="none" stroke="#c8a26b" strokeOpacity="0.5">
            <ellipse cx="150" cy="170" rx="72" ry="96" />
            <ellipse cx="150" cy="170" rx="52" ry="96" strokeOpacity="0.25" />
            <ellipse cx="150" cy="170" rx="22" ry="96" strokeOpacity="0.15" />
            {[110, 140, 170, 200, 230].map((y) => (
              <line key={y} x1="78" x2="222" y1={y} y2={y} strokeOpacity="0.12" />
            ))}
          </g>
          {Array.from({ length: 60 }).map((_, i) => {
            const a = (i / 60) * Math.PI * 2;
            return <circle key={i} cx={150 + Math.cos(a) * (60 + (i % 3) * 6)} cy={170 + Math.sin(a) * (84 + (i % 4) * 4)} r="1.3" fill="#ede8df" fillOpacity={i <= step * 9 ? 0.8 : 0.15} style={{ transition: "fill-opacity .6s" }} />;
          })}
        </svg>
        <div className="scanline absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-transparent via-brass/15 to-transparent" />
      </div>
      <div>
        <p className="eyebrow mb-3">Your consultation</p>
        <h1 className="font-display text-4xl leading-tight">Reading your features…</h1>
        <ol className="mt-8 space-y-4">
          {ANALYSIS_STEPS.map((s, i) => {
            const state = i < step ? "done" : i === step ? "active" : "todo";
            return (
              <li key={s.id} className={`flex gap-4 transition-opacity duration-500 ${state === "todo" ? "opacity-35" : "opacity-100"}`}>
                <span className={`mt-1.5 grid size-4 shrink-0 place-items-center rounded-full border text-[9px] ${state === "done" ? "border-ok bg-ok text-ink" : state === "active" ? "border-brass" : "border-line"}`}>
                  {state === "done" ? "✓" : state === "active" ? <span className="size-1.5 animate-pulse rounded-full bg-brass" /> : null}
                </span>
                <div>
                  <p className={state === "active" ? "text-bone" : "text-bone/80"}>{s.label}</p>
                  <p className="text-sm text-mute">{s.detail}</p>
                </div>
              </li>
            );
          })}
        </ol>
        {err && (
          <div className="mt-8 rounded-xl border border-bad/40 p-4 text-sm">
            <p className="text-bad">{err}</p>
            <Button variant="ghost" className="mt-3" onClick={() => router.push(`/consult/${id}/capture`)}>
              Retake photos
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
