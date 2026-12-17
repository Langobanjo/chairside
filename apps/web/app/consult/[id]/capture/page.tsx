"use client";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ANGLES, ANGLE_SPECS, CAPTURE_CHECKLIST, type Angle, type CaptureMeta, type QualityCheck, type QualityReport } from "@chairside/core";
import { ApiError, api, imageUrl } from "@/lib/client/api";
import { analyzeCanvas, buildCapture, fileToCanvas, loadVision, speak, type Vision } from "@/lib/client/vision";
import { Button, Pill, Spinner } from "@/components/ui";
import { Silhouette } from "@/components/Silhouette";

type Mode = "self" | "helper";
type Pending = { blob: Blob; meta: CaptureMeta; url: string };

const CHECK_LABEL: Partial<Record<QualityCheck["id"], string>> = {
  face_detected: "Subject",
  framing: "Framing",
  pose: "Angle",
  exposure: "Light",
  lighting_balance: "Shadows",
  sharpness: "Focus",
  background: "Background",
  obstruction: "No hat",
};

export default function CapturePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [phase, setPhase] = useState<"prep" | "camera">("prep");
  const [mode, setMode] = useState<Mode>("self");
  const [voice, setVoice] = useState(true);
  const [done, setDone] = useState<Partial<Record<Angle, string>>>({});
  const [angle, setAngle] = useState<Angle>("front");
  const [vision, setVision] = useState<Vision | null>(null);
  const [visionErr, setVisionErr] = useState<string | null>(null);
  const [report, setReport] = useState<QualityReport | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stableSince = useRef<number | null>(null);
  const capturing = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Resume: show angles already uploaded.
  useEffect(() => {
    api
      .get(id)
      .then((c) => {
        const d: Partial<Record<Angle, string>> = {};
        for (const a of ANGLES) if (c.captures[a]) d[a] = imageUrl(c.captures[a]!.imageKey);
        setDone(d);
        const next = ANGLES.find((a) => !d[a]);
        if (next) setAngle(next);
      })
      .catch(() => router.replace("/"));
  }, [id, router]);

  useEffect(() => {
    loadVision().then(setVision).catch(() => setVisionErr("Couldn't load the on-device vision models. Check your connection and reload."));
  }, []);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);
  useEffect(() => stopCamera, [stopCamera]);

  const startCamera = async (m: Mode) => {
    setMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: m === "self" ? "user" : "environment", width: { ideal: 1440 }, height: { ideal: 1920 }, aspectRatio: { ideal: 3 / 4 } },
        audio: false,
      });
      streamRef.current = stream;
      setPhase("camera");
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
      if (voice) speak(ANGLE_SPECS[angle].instruction, true);
    } catch {
      setMsg("Camera access was blocked. Allow camera access, or upload photos instead.");
    }
  };

  const grab = useCallback((maxW?: number) => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const s = maxW ? Math.min(1, maxW / v.videoWidth) : 1;
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * s);
    c.height = Math.round(v.videoHeight * s);
    c.getContext("2d", { willReadFrequently: true })!.drawImage(v, 0, 0, c.width, c.height);
    return c;
  }, []);

  const takePhoto = useCallback(async () => {
    if (!vision || capturing.current) return;
    capturing.current = true;
    try {
      const full = grab();
      if (!full) return;
      const r = await buildCapture(vision, full, angle, "camera");
      if (!r.report.ok) {
        setReport(r.report);
        if (voice) speak(r.report.primaryPrompt ?? "Let's try that again", true);
        return;
      }
      if (voice) speak("Got it.", true);
      setPending({ blob: r.blob, meta: r.meta, url: URL.createObjectURL(r.blob) });
    } finally {
      capturing.current = false;
      stableSince.current = null;
      setCountdown(null);
    }
  }, [vision, grab, angle, voice]);

  // Live coaching loop (~5 fps): checks → spoken prompt → auto-capture after a steady 3-2-1.
  useEffect(() => {
    if (phase !== "camera" || !vision || pending) return;
    let stop = false;
    let last = 0;
    let cd: number | null = null;
    let raf = 0;
    const tick = (t: number) => {
      if (stop) return;
      if (t - last > 200 && !capturing.current) {
        last = t;
        const c = grab(256);
        if (c) {
          const a = analyzeCanvas(vision, c, angle);
          setReport(a.report);
          if (voice && a.report.primaryPrompt && (angle !== "front" || !a.report.ok)) speak(a.report.primaryPrompt);
          if (a.report.ok) {
            stableSince.current ??= t;
            const held = t - stableSince.current;
            if (held > 900) {
              const remaining = 3 - Math.floor((held - 900) / 1000);
              if (remaining !== cd) {
                cd = remaining;
                setCountdown(remaining > 0 ? remaining : null);
                if (voice && remaining > 0) speak(remaining === 3 ? "Hold still. 3" : String(remaining), true);
              }
              if (remaining <= 0) void takePhoto();
            }
          } else {
            stableSince.current = null;
            if (cd !== null) {
              cd = null;
              setCountdown(null);
            }
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
    };
  }, [phase, vision, angle, pending, grab, takePhoto, voice]);

  const onFile = async (file: File) => {
    if (!vision) return;
    setMsg(null);
    try {
      const canvas = await fileToCanvas(file);
      const r = await buildCapture(vision, canvas, angle, "upload");
      setReport(r.report);
      if (!r.report.ok) {
        setMsg(`That photo didn't pass: ${r.report.primaryPrompt}`);
        return;
      }
      setPending({ blob: r.blob, meta: r.meta, url: URL.createObjectURL(r.blob) });
    } catch {
      setMsg("Couldn't read that image. Try a JPEG or PNG.");
    }
  };

  const accept = async () => {
    if (!pending) return;
    setUploading(true);
    setMsg(null);
    try {
      await api.upload(id, angle, pending.blob, pending.meta);
      const nextDone = { ...done, [angle]: pending.url };
      setDone(nextDone);
      setPending(null);
      const next = ANGLES.find((a) => !nextDone[a]);
      if (next) {
        setAngle(next);
        setReport(null);
        if (voice && phase === "camera") speak(ANGLE_SPECS[next].instruction, true);
      } else {
        stopCamera();
        router.push(`/consult/${id}/preferences`);
      }
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : "Upload failed — try again.");
    } finally {
      setUploading(false);
    }
  };

  const spec = ANGLE_SPECS[angle];
  const allDone = ANGLES.every((a) => done[a]);

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <AngleStrip
        done={done}
        current={angle}
        onPick={(a) => {
          setAngle(a);
          setPending(null);
          setReport(null);
        }}
      />

      {phase === "prep" && (
        <div className="mx-auto mt-10 max-w-2xl">
          <p className="eyebrow mb-3">Set up · 1 minute</p>
          <h1 className="font-display text-4xl leading-tight sm:text-5xl">Good photos, good advice.</h1>
          <ul className="mt-8 space-y-3">
            {CAPTURE_CHECKLIST.map((c, i) => (
              <li key={c} className="flex gap-3 text-mute">
                <span className="font-mono text-xs text-brass">{String(i + 1).padStart(2, "0")}</span>
                <span>{c}</span>
              </li>
            ))}
          </ul>
          <div className="mt-10 grid gap-3 sm:grid-cols-2">
            {(
              [
                ["self", "On my own", "Prop the phone at head height and use the front camera. Voice prompts guide you through the profile and back shots."],
                ["helper", "With a helper", "Someone holds the phone 5 ft away with the rear camera and follows the on-screen prompts."],
              ] as const
            ).map(([m, t, d]) => (
              <button key={m} onClick={() => setMode(m)} className={`press rounded-2xl border p-5 text-left ${mode === m ? "border-brass/70 bg-coal" : "border-line/70 hover:border-line"}`}>
                <p className="font-medium">{t}</p>
                <p className="mt-1 text-sm text-mute">{d}</p>
              </button>
            ))}
          </div>
          <label className="mt-5 flex items-center gap-2 text-sm text-mute">
            <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} className="accent-[#c8a26b]" /> Spoken prompts
          </label>
          {msg && <p className="mt-4 text-sm text-bad">{msg}</p>}
          {visionErr && <p className="mt-4 text-sm text-bad">{visionErr}</p>}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button className="h-12 px-7" disabled={!vision} onClick={() => startCamera(mode)}>
              {!vision && !visionErr && <Spinner />} {vision ? "Open camera" : "Loading vision models…"}
            </Button>
            <Button variant="ghost" disabled={!vision} onClick={() => fileRef.current?.click()}>
              Upload {spec.title.toLowerCase()} photo instead
            </Button>
            {allDone && (
              <Button variant="quiet" onClick={() => router.push(`/consult/${id}/preferences`)}>
                All photos in — continue →
              </Button>
            )}
          </div>
          {pending && <Review pending={pending} uploading={uploading} onRetake={() => setPending(null)} onAccept={accept} angle={angle} />}
        </div>
      )}

      {phase === "camera" && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,460px)_1fr]">
          <div className="relative mx-auto aspect-[3/4] w-full max-w-[460px] overflow-hidden rounded-2xl bg-slate">
            <video ref={videoRef} playsInline muted className={`absolute inset-0 size-full object-cover ${mode === "self" ? "-scale-x-100" : ""}`} />
            <Silhouette angle={angle} ok={!!report?.ok} mirrored={mode === "self"} />
            {countdown !== null && (
              <div className="absolute inset-0 grid place-items-center">
                <span key={countdown} className="rise font-display text-8xl text-bone drop-shadow-lg">
                  {countdown}
                </span>
              </div>
            )}
            {pending && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={pending.url} alt="Captured" className="absolute inset-0 size-full object-cover" />
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/90 to-transparent p-4 pt-16">
              <p className={`text-center text-lg font-medium ${report?.ok ? "text-ok" : "text-bone"}`} aria-live="polite">
                {pending ? "Looks good?" : report ? (report.ok ? (report.primaryPrompt ?? "Perfect — hold still") : report.primaryPrompt) : vision ? "Finding you…" : "Loading…"}
              </p>
            </div>
          </div>

          <div>
            <p className="eyebrow">Angle {ANGLES.indexOf(angle) + 1} of 4</p>
            <h2 className="mt-2 font-display text-4xl">{spec.title}</h2>
            <p className="mt-2 max-w-md text-mute">{spec.instruction}</p>
            <div className="mt-6 flex flex-wrap gap-2">
              {(report?.checks ?? []).map((c) => (
                <Pill key={c.id} tone={c.severity === "pass" ? "ok" : c.severity === "warn" ? "warn" : "default"}>
                  {c.severity === "pass" ? "✓" : c.severity === "warn" ? "!" : "×"} {CHECK_LABEL[c.id] ?? c.id}
                </Pill>
              ))}
            </div>
            {msg && <p className="mt-4 text-sm text-bad">{msg}</p>}
            <div className="mt-8 flex flex-wrap gap-3">
              {pending ? (
                <>
                  <Button onClick={accept} disabled={uploading}>
                    {uploading && <Spinner />} Use this photo
                  </Button>
                  <Button variant="ghost" onClick={() => setPending(null)} disabled={uploading}>
                    Retake
                  </Button>
                </>
              ) : (
                <>
                  <Button onClick={() => void takePhoto()} disabled={!vision}>
                    Take photo now
                  </Button>
                  <Button variant="ghost" onClick={() => fileRef.current?.click()}>
                    Upload instead
                  </Button>
                  <Button variant="quiet" onClick={() => setVoice((v) => !v)}>
                    {voice ? "Mute voice" : "Unmute voice"}
                  </Button>
                </>
              )}
            </div>
            <p className="mt-8 max-w-md text-xs leading-relaxed text-mute">
              Hold still when everything is green — we&apos;ll capture automatically. Photos that fail a check are rejected before upload, and checked
              again on our side.
            </p>
          </div>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function Review({ pending, uploading, onRetake, onAccept, angle }: { pending: Pending; uploading: boolean; onRetake: () => void; onAccept: () => void; angle: Angle }) {
  return (
    <div className="mt-8 flex gap-5 rounded-2xl border border-line/70 bg-coal p-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={pending.url} alt={`${angle} photo`} className="h-40 w-30 rounded-lg object-cover" />
      <div>
        <p className="font-medium">{ANGLE_SPECS[angle].title} looks good.</p>
        <p className="mt-1 text-sm text-mute">Quality score {Math.round(pending.meta.quality.score * 100)}%</p>
        <div className="mt-4 flex gap-2">
          <Button onClick={onAccept} disabled={uploading}>
            {uploading && <Spinner />} Use photo
          </Button>
          <Button variant="ghost" onClick={onRetake}>
            Choose another
          </Button>
        </div>
      </div>
    </div>
  );
}

function AngleStrip({ done, current, onPick }: { done: Partial<Record<Angle, string>>; current: Angle; onPick: (a: Angle) => void }) {
  return (
    <ol className="grid grid-cols-4 gap-2 sm:gap-3">
      {ANGLES.map((a, i) => (
        <li key={a}>
          <button onClick={() => onPick(a)} className={`press w-full rounded-xl border p-2 text-left ${a === current ? "border-brass/70" : "border-line/60"}`}>
            <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-slate">
              {done[a] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={done[a]} alt="" className="size-full object-cover" />
              ) : (
                <span className="absolute inset-0 grid place-items-center font-mono text-xs text-mute">{String(i + 1).padStart(2, "0")}</span>
              )}
              {done[a] && <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-ok text-[10px] text-ink">✓</span>}
            </div>
            <p className="mt-1.5 truncate text-xs text-mute">{ANGLE_SPECS[a].title}</p>
          </button>
        </li>
      ))}
    </ol>
  );
}
