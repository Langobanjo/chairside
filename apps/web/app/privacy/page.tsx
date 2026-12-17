import { CONSENT_SECTIONS, CONSENT_VERSION, RETENTION } from "@chairside/core";
import { DataControls } from "@/components/DataControls";
import { Card } from "@/components/ui";

export default function Privacy() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-12">
      <p className="eyebrow mb-2">Biometric privacy notice · v{CONSENT_VERSION}</p>
      <h1 className="font-display text-5xl">Privacy &amp; data</h1>
      <p className="mt-4 text-mute">
        This notice is our publicly available retention schedule and destruction policy for biometric identifiers and information (Illinois BIPA §15(a)),
        and our notice at collection for sensitive personal information (CCPA/CPRA) and special-category data (GDPR Art. 9).
      </p>
      <Card className="mt-8 divide-y divide-line/60">
        {CONSENT_SECTIONS.map((s) => (
          <section key={s.id} className="p-5">
            <h2 className="font-medium">{s.title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-mute">{s.body}</p>
          </section>
        ))}
      </Card>
      <h2 className="mt-12 font-display text-3xl">Retention schedule</h2>
      <table className="mt-4 w-full text-left text-sm">
        <tbody className="divide-y divide-line/60">
          <tr><td className="py-2 pr-4">Raw photos and previews</td><td className="py-2 text-mute">{RETENTION.rawPhotosDays} days after the consultation completes</td></tr>
          <tr><td className="py-2 pr-4">Landmarks, masks, measurements, recommendations</td><td className="py-2 text-mute">{RETENTION.derivedInactivityDays} days after your last visit; never more than 3 years</td></tr>
          <tr><td className="py-2 pr-4">Unfinished consultations</td><td className="py-2 text-mute">{RETENTION.abandonedDraftDays} days</td></tr>
          <tr><td className="py-2 pr-4">Consent records</td><td className="py-2 text-mute">Until you delete your data (kept as proof of consent)</td></tr>
          <tr><td className="py-2 pr-4">Deletion audit log</td><td className="py-2 text-mute">One-way hashed id and counts only — no personal data</td></tr>
        </tbody>
      </table>
      <h2 className="mt-12 font-display text-3xl">Your controls</h2>
      <p className="mt-2 mb-5 text-sm text-mute">Deletion is immediate and covers photos, previews, measurements, share links and consent records tied to this browser.</p>
      <DataControls />
    </div>
  );
}
