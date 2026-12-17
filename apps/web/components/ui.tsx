import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variant = "primary" | "ghost" | "quiet";
const variants: Record<Variant, string> = {
  primary: "bg-bone text-ink hover:bg-white",
  ghost: "border border-line text-bone hover:border-brass/70 hover:text-white",
  quiet: "text-mute hover:text-bone",
};
const base = "press inline-flex items-center justify-center gap-2 rounded-full px-5 h-11 text-sm font-medium disabled:opacity-40 disabled:pointer-events-none";

export function Button({ variant = "primary", className = "", ...p }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button {...p} className={`${base} ${variants[variant]} ${className}`} />;
}

export function LinkButton({ variant = "primary", className = "", ...p }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...p} className={`${base} ${variants[variant]} ${className}`} />;
}

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-2xl border border-line/70 bg-coal ${className}`}>{children}</div>;
}

export function Pill({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "brass" | "ok" | "warn" }) {
  const t = { default: "border-line text-mute", brass: "border-brass/50 text-brass", ok: "border-ok/40 text-ok", warn: "border-warn/40 text-warn" }[tone];
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[0.68rem] uppercase tracking-wider ${t}`}>{children}</span>;
}

export function ConfidenceDot({ level }: { level: "low" | "medium" | "high" }) {
  const c = { low: "bg-mute/50", medium: "bg-warn", high: "bg-ok" }[level];
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[0.65rem] uppercase tracking-wider text-mute" title={`${level} confidence`}>
      <span className={`size-1.5 rounded-full ${c}`} />
      {level}
    </span>
  );
}

export function Meter({ value, label }: { value: number; label?: string }) {
  return (
    <div className="flex items-center gap-3">
      {label && <span className="w-20 shrink-0 text-sm text-mute">{label}</span>}
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate">
        <div className="h-full rounded-full bg-brass transition-[width] duration-1000 ease-out" style={{ width: `${Math.round(value * 100)}%` }} />
      </div>
      <span className="w-10 text-right font-mono text-xs text-mute">{Math.round(value * 100)}%</span>
    </div>
  );
}

export function Spinner({ className = "size-4" }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-2 border-current border-r-transparent ${className}`} aria-hidden />;
}

export function SectionTitle({ eyebrow, title, children }: { eyebrow: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6">
      <p className="eyebrow mb-2">{eyebrow}</p>
      <h2 className="font-display text-3xl leading-tight sm:text-4xl">{title}</h2>
      {children && <p className="mt-2 max-w-2xl text-mute">{children}</p>}
    </div>
  );
}
