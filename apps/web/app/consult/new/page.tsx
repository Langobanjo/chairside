"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CONSENT_SECTIONS, CONSENT_VERSION, RETENTION } from "@chairside/core";
import { api } from "@/lib/client/api";
import { Button, Spinner } from "@/components/ui";

export default function ConsentPage() {
  const router = useRouter();
  const [agree, setAgree] = useState(false);
  const [train, setTrain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  return (
    <div className="mx-auto max-w-2xl px-5 py-14">
      <p className="eyebrow mb-3">Before we start · consent v{CONSENT_VERSION}</p>
      <h1 className="font-display text-4xl leading-tight sm:text-5xl">Your face, your data.</h1>
      <p className="mt-4 text-mute">
        A consultation needs four photos of your head. Measurements derived from them count as biometric data under laws like
        Illinois BIPA, the GDPR and the CCPA/CPRA. Here&apos;s exactly what happens to them.
      </p>

      <div className="mt-10 divide-y divide-line/70 rounded-2xl border border-line/70 bg-coal">
        {CONSENT_SECTIONS.map((s) => (
          <section key={s.id} className="p-5">
            <h2 className="text-sm font-medium text-bone">{s.title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-mute">{s.body}</p>
          </section>
        ))}
      </div>

      <div className="mt-8 space-y-4">
        <label className="flex cursor-pointer gap-3 rounded-xl border border-line/70 p-4 has-[:checked]:border-brass/60">
          <input type="checkbox" className="mt-1 size-4 accent-[#c8a26b]" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span className="text-sm leading-relaxed">
            <span className="font-medium text-bone">I consent</span> to the collection, storage and use of my photos and the biometric
            measurements derived from them for this consultation, as described above, and to their deletion within{" "}
            {RETENTION.rawPhotosDays} days (photos) and at most 3 years (measurements). I&apos;m 18 or older.
          </span>
        </label>
        <label className="flex cursor-pointer gap-3 rounded-xl border border-line/70 p-4 has-[:checked]:border-brass/60">
          <input type="checkbox" className="mt-1 size-4 accent-[#c8a26b]" checked={train} onChange={(e) => setTrain(e.target.checked)} />
          <span className="text-sm leading-relaxed text-mute">
            <span className="font-medium text-bone">Optional:</span> you may use my de-identified measurements (never photos) to improve
            {" "}recommendation accuracy. Off by default; doesn&apos;t affect your results.
          </span>
        </label>
      </div>

      {err && <p className="mt-4 text-sm text-bad">{err}</p>}
      <div className="mt-8 flex items-center gap-4">
        <Button
          disabled={!agree || busy}
          className="h-12 px-7"
          onClick={async () => {
            setBusy(true);
            setErr(null);
            try {
              const c = await api.create(CONSENT_VERSION, train);
              router.push(`/consult/${c.id}/capture`);
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Something went wrong");
              setBusy(false);
            }
          }}
        >
          {busy && <Spinner />} Agree &amp; continue
        </Button>
        <span className="text-xs text-mute">You can withdraw and delete everything at any time.</span>
      </div>
    </div>
  );
}
