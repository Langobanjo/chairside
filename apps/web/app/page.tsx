import { CUT_LIBRARY } from "@chairside/core";
import { DemoButtons } from "@/components/DemoButtons";
import { LinkButton } from "@/components/ui";
import { BRAND } from "@/lib/brand";

const steps = [
  { n: "01", t: "Four photos", d: "Front, both profiles, back. Live coaching on lighting, angle and framing — hands-free voice prompts when you can't see the screen." },
  { n: "02", t: "Your geometry", d: "468 facial landmarks and your head silhouette, read as proportions: face shape, crown, back of head, ears, hairline, hair texture." },
  { n: "03", t: "The right cuts", d: `${CUT_LIBRARY.length} cuts ranked against your features, hair type and routine — each with the reason it suits you.` },
  { n: "04", t: "Barber Talk", d: "Guards, fade height, top length, neckline. A Cut Card you hand over in the chair, and previews on your own head." },
];

export default function Home() {
  return (
    <div className="grain">
      <section className="mx-auto max-w-6xl px-5 pt-20 pb-16 sm:pt-28">
        <p className="eyebrow rise mb-6">Men&apos;s cut consultation · {CUT_LIBRARY.length} cuts · 4 angles</p>
        <h1 className="rise font-display text-5xl leading-[0.95] tracking-tight sm:text-7xl md:text-8xl" style={{ animationDelay: "60ms" }}>
          Stop getting
          <br />
          <span className="italic text-brass">the usual</span>.
        </h1>
        <p className="rise mt-8 max-w-xl text-lg text-mute" style={{ animationDelay: "140ms" }}>
          {BRAND.name} reads your face shape, head shape and hair the way a master barber would, picks the cuts that suit you,
          and writes the exact spec to hand over — so what you get in the chair is what you pictured.
        </p>
        <div className="rise mt-10 flex flex-wrap items-center gap-3" style={{ animationDelay: "220ms" }}>
          <LinkButton href="/consult/new" className="h-12 px-7 text-base">Start your consultation</LinkButton>
          <span className="text-sm text-mute">~4 minutes · free · delete any time</span>
        </div>
        <div className="rise mt-14 max-w-3xl" style={{ animationDelay: "300ms" }}>
          <p className="eyebrow mb-3">Or try it on a synthetic demo head — no photos needed</p>
          <DemoButtons />
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-px overflow-hidden rounded-2xl border border-line/70 bg-line/70 px-0 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s) => (
          <div key={s.n} className="bg-ink p-6">
            <p className="font-mono text-xs text-brass">{s.n}</p>
            <h3 className="mt-6 font-display text-2xl">{s.t}</h3>
            <p className="mt-2 text-sm leading-relaxed text-mute">{s.d}</p>
          </div>
        ))}
      </section>

      <section className="mx-auto mt-20 grid max-w-6xl gap-10 px-5 md:grid-cols-[1.1fr_1fr]">
        <div>
          <p className="eyebrow mb-3">Built like a stylist&apos;s consult</p>
          <h2 className="font-display text-4xl leading-tight">Strategy first. Then the cut.</h2>
          <p className="mt-4 max-w-lg text-mute">
            Every recommendation serves a styling strategy — <em className="text-bone not-italic">balance</em> your proportions,{" "}
            <em className="text-bone not-italic">sharpen</em> a soft jaw, <em className="text-bone not-italic">soften</em> strong angles,{" "}
            <em className="text-bone not-italic">camouflage</em> what you&apos;d rather not highlight, or keep it{" "}
            <em className="text-bone not-italic">low-maintenance</em>. You&apos;ll see which ones your head needs, and why.
          </p>
        </div>
        <div className="rounded-2xl border border-line/70 bg-coal p-6 font-mono text-sm leading-7">
          <p className="eyebrow mb-3">Sample Barber Talk</p>
          <p className="text-bone">
            &quot;Mid skin fade, <span className="text-brass">skin → #0.5 → #1 → #2</span>, flick-out blend. Top{" "}
            <span className="text-brass">1–2″</span>, scissor, point-cut for texture, fringe pushed forward. Tapered neckline.
            No hard line-up at the temples.&quot;
          </p>
        </div>
      </section>

      <section className="mx-auto mt-20 max-w-6xl px-5">
        <div className="rounded-2xl border border-line/70 p-8 sm:p-10">
          <p className="eyebrow mb-3">Your face is biometric data. We treat it that way.</p>
          <ul className="grid gap-4 text-sm text-mute sm:grid-cols-3">
            <li><span className="text-bone">Explicit consent</span> before any photo is taken, versioned and recorded.</li>
            <li><span className="text-bone">Encrypted</span> with per-photo keys; landmarks computed on your device.</li>
            <li><span className="text-bone">Deleted</span> automatically after 30 days, or instantly on request. Never used for training without separate opt-in.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
