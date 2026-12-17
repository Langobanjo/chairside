import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // Camera is needed for guided capture on our own origin only.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
];

const config: NextConfig = {
  transpilePackages: ["@chairside/core"],
  serverExternalPackages: ["sharp"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

/**
 * GitHub Codespaces serves the dev server from https://<name>-3000.app.github.dev. Next.js
 * blocks dev-only resources (the /_next/hmr websocket, /__nextjs endpoints) from any origin
 * other than localhost, so allow the forwarding domain — only for `next dev`, and only inside
 * a codespace. Production builds and local `pnpm dev` get exactly `config` above.
 */
export default function nextConfig(phase: string): NextConfig {
  if (phase === PHASE_DEVELOPMENT_SERVER && process.env.CODESPACES === "true") {
    const domain = process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || "app.github.dev";
    return { ...config, allowedDevOrigins: [`*.${domain}`] };
  }
  return config;
}
