import type { Angle } from "@chairside/core";

/**
 * Framing guide drawn over the live camera. The head outline sits where a head should be at
 * ~5 ft with a phone camera; the outline turns green when every check passes. Profiles are
 * drawn in raw-camera orientation (left profile = nose toward image-left) and flipped with
 * the preview when the front camera is mirrored.
 */
export function Silhouette({ angle, ok, mirrored }: { angle: Angle; ok: boolean; mirrored: boolean }) {
  const stroke = ok ? "#7fb08a" : "#ede8df";
  const flip = (angle === "right") !== mirrored; // base drawing faces image-left
  const head =
    angle === "front" ? (
      <path d="M150 70 C 112 70, 98 104, 100 140 C 102 182, 124 214, 150 214 C 176 214, 198 182, 200 140 C 202 104, 188 70, 150 70 Z" />
    ) : angle === "back" ? (
      <path d="M150 68 C 108 68, 96 106, 98 142 C 100 178, 118 208, 132 214 L 168 214 C 182 208, 200 178, 202 142 C 204 106, 192 68, 150 68 Z" />
    ) : (
      <path d="M164 70 C 130 68, 108 92, 104 116 C 101 132, 98 140, 92 150 C 98 154, 102 156, 102 162 C 102 172, 108 178, 110 186 C 112 200, 124 210, 140 212 L 158 214 C 168 196, 192 186, 198 160 C 204 132, 202 76, 164 70 Z" />
    );
  return (
    <svg viewBox="0 0 300 400" className="pointer-events-none absolute inset-0 size-full" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <mask id="vignette">
          <rect width="300" height="400" fill="white" />
          <g fill="black" transform={flip ? "translate(300 0) scale(-1 1)" : undefined}>{head}</g>
        </mask>
      </defs>
      <rect width="300" height="400" fill="#0b0b0c" fillOpacity="0.35" mask="url(#vignette)" />
      <g fill="none" stroke={stroke} strokeWidth="1.5" strokeDasharray={ok ? undefined : "5 5"} transform={flip ? "translate(300 0) scale(-1 1)" : undefined} style={{ transition: "stroke 0.3s" }}>
        {head}
        <path d="M60 330 C 80 270, 120 252, 150 252 C 180 252, 220 270, 240 330" strokeOpacity="0.5" />
      </g>
      <line x1="150" y1="40" x2="150" y2="52" stroke={stroke} strokeOpacity="0.6" />
    </svg>
  );
}
