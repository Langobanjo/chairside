"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { getCut } from "@chairside/core";
import { api } from "@/lib/client/api";
import { Card, LinkButton, Pill, Spinner } from "@/components/ui";

type Item = Awaited<ReturnType<typeof api.list>>["consultations"][number];

export default function Consultations() {
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => {
    api.list().then((r) => setItems(r.consultations)).catch(() => setItems([]));
  }, []);
  return (
    <div className="mx-auto max-w-4xl px-5 py-12">
      <p className="eyebrow mb-2">History</p>
      <h1 className="font-display text-5xl">My consultations</h1>
      {!items ? (
        <Spinner className="mt-10 size-6" />
      ) : items.length === 0 ? (
        <div className="mt-10">
          <p className="text-mute">Nothing here yet.</p>
          <LinkButton href="/consult/new" className="mt-6">Start a consultation</LinkButton>
        </div>
      ) : (
        <div className="mt-10 space-y-3">
          {items.map((c) => (
            <Link key={c.id} href={c.status === "ready" ? `/consult/${c.id}` : `/consult/${c.id}/capture`} className="press block">
              <Card className="flex items-center justify-between p-5 hover:border-brass/50">
                <div>
                  <p className="font-display text-2xl">{c.heroCutId ? getCut(c.heroCutId)?.name : "In progress"}</p>
                  <p className="text-sm text-mute">
                    {new Date(c.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
                    {c.faceShape ? ` · ${c.faceShape}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  {c.demo && <Pill>Demo</Pill>}
                  <Pill tone={c.status === "ready" ? "ok" : "warn"}>{c.status}</Pill>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
