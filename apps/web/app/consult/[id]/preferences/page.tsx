"use client";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import type { Preferences } from "@chairside/core";
import { api } from "@/lib/client/api";
import { Button, Spinner } from "@/components/ui";

type Q<K extends keyof Preferences> = { key: K; q: string; hint?: string; options: [NonNullable<Preferences[K]> extends (infer U)[] ? U : NonNullable<Preferences[K]>, string][]; multi?: boolean };

const QUESTIONS = [
  { key: "selfReportedTexture", q: "How does your hair dry if you do nothing to it?", hint: "The single most useful answer for accuracy.", options: [["straight", "Straight"], ["wavy", "Wavy / bends"], ["curly", "Curly / ringlets"], ["coily", "Coily / tight curls"]] },
  { key: "stylingMinutes", q: "Morning styling time you'll actually spend?", options: [[0, "None"], [2, "~2 min"], [5, "~5 min"], [10, "10+ min"]] },
  { key: "lengthComfort", q: "Length comfort zone?", options: [["short", "Short"], ["medium", "Medium"], ["long", "Longer"], ["open", "Open to anything"]] },
  { key: "cutFrequencyWeeks", q: "How often do you get a cut?", options: [[2, "Every 2 wks"], [4, "Monthly"], [6, "6 wks"], [8, "2 months+"]] },
  { key: "profession", q: "Your work setting?", options: [["corporate", "Corporate"], ["creative", "Creative"], ["trades", "Trades"], ["active", "Active / outdoors"], ["student", "Student"], ["other", "Other"]] },
  { key: "lifestyle", q: "Anything that affects your hair day to day?", multi: true, options: [["gym", "Gym"], ["helmet", "Helmet"], ["swims", "Swimming"], ["outdoors", "Outdoors"]] },
  { key: "wearsBeard", q: "Do you keep a beard?", options: [[true, "Yes"], [false, "No"]] },
] as unknown as Q<keyof Preferences>[];

export default function PreferencesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [prefs, setPrefs] = useState<Preferences>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const go = async (save: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      if (save) await api.preferences(id, prefs);
      const { jobId } = await api.analyze(id);
      router.push(`/consult/${id}/processing?job=${jobId}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong");
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-5 py-14">
      <p className="eyebrow mb-3">Optional · 30 seconds</p>
      <h1 className="font-display text-4xl leading-tight sm:text-5xl">A little about your routine.</h1>
      <p className="mt-3 text-mute">Skip anything. These refine the ranking; your photos do the heavy lifting.</p>
      <div className="mt-10 space-y-8">
        {QUESTIONS.map((q) => {
          const cur = prefs[q.key];
          return (
            <fieldset key={q.key}>
              <legend className="font-medium">{q.q}</legend>
              {q.hint && <p className="text-xs text-brass">{q.hint}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {q.options.map(([v, label]) => {
                  const on = q.multi ? ((cur as unknown[] | undefined) ?? []).includes(v) : cur === v;
                  return (
                    <button
                      key={String(v)}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setPrefs((p) => {
                          if (q.multi) {
                            const arr = ((p[q.key] as unknown[] | undefined) ?? []).slice();
                            const i = arr.indexOf(v);
                            if (i >= 0) arr.splice(i, 1);
                            else arr.push(v);
                            return { ...p, [q.key]: arr };
                          }
                          return { ...p, [q.key]: on ? undefined : v };
                        })
                      }
                      className={`press rounded-full border px-4 py-2 text-sm ${on ? "border-brass bg-brass/15 text-bone" : "border-line text-mute hover:text-bone"}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>
      {err && <p className="mt-6 text-sm text-bad">{err}</p>}
      <div className="mt-12 flex items-center gap-3">
        <Button className="h-12 px-7" disabled={busy} onClick={() => go(true)}>
          {busy && <Spinner />} Reveal my cuts
        </Button>
        <Button variant="quiet" disabled={busy} onClick={() => go(false)}>
          Skip
        </Button>
      </div>
    </div>
  );
}
