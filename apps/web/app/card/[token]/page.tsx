import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CutCard } from "@/components/CutCard";
import { readShare } from "@/lib/server/service";
import { BRAND } from "@/lib/brand";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Public, image-free Cut Card a user can text to their barber. */
export default async function SharedCard({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await readShare(token).catch(() => null);
  if (!data) notFound();
  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <p className="eyebrow">Cut Card · shared from {BRAND.name}</p>
      <h1 className="mt-2 font-display text-5xl leading-none sm:text-7xl">{data.cut.name}</h1>
      <p className="mt-4 max-w-2xl text-mute">{data.cut.summary}</p>
      <div className="mt-8">
        <CutCard cut={data.cut} rec={data.recommendation} big />
      </div>
    </div>
  );
}
