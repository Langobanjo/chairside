"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client/api";
import { Button } from "./ui";

export function DataControls() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <a href="/api/v1/me/export" className="press inline-flex h-11 items-center rounded-full border border-line px-5 text-sm hover:border-brass/70">
        Export my data (JSON)
      </a>
      <Button
        variant="ghost"
        className="border-bad/50 text-bad hover:border-bad"
        onClick={async () => {
          if (!confirm("Permanently delete every photo, preview, measurement and consent record we hold for you?")) return;
          try {
            const r = await api.deleteAll();
            setMsg(`Deleted ${r.objects} records and files. Your session has been cleared.`);
            router.refresh();
          } catch {
            setMsg("Nothing to delete — there's no data tied to this browser.");
          }
        }}
      >
        Delete everything
      </Button>
      {msg && <p className="w-full text-sm text-mute">{msg}</p>}
    </div>
  );
}
