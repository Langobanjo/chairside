"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DEMO_PERSONAS } from "@chairside/core";
import { api } from "@/lib/client/api";
import { Spinner } from "./ui";

export function DemoButtons() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {DEMO_PERSONAS.map((p) => (
          <button
            key={p.id}
            disabled={!!busy}
            onClick={async () => {
              setBusy(p.id);
              setErr(null);
              try {
                const r = await api.demo(p.id);
                router.push(`/consult/${r.id}/processing?job=${r.jobId}`);
              } catch (e) {
                setErr(e instanceof Error ? e.message : "Couldn't start the demo");
                setBusy(null);
              }
            }}
            className="press group flex items-center gap-2 rounded-full border border-line px-4 py-2 text-left text-sm text-mute hover:border-brass/60 hover:text-bone disabled:opacity-50"
          >
            {busy === p.id ? <Spinner className="size-3" /> : <span className="size-1.5 rounded-full bg-brass/70 group-hover:bg-brass" />}
            {p.name}
          </button>
        ))}
      </div>
      {err && <p className="mt-2 text-sm text-bad">{err}</p>}
    </div>
  );
}
