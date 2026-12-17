import "server-only";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const DATA_DIR = path.join(process.cwd(), ".data");

function devKey(): Buffer {
  mkdirSync(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, "dev.key");
  if (!existsSync(file)) {
    writeFileSync(file, randomBytes(32).toString("base64"), { mode: 0o600 });
    console.warn("[chairside] ENCRYPTION_KEY not set — generated a development key at .data/dev.key. Never use this in production.");
  }
  return Buffer.from(readFileSync(file, "utf8").trim(), "base64");
}

const isProd = process.env.NODE_ENV === "production";

let _key: Buffer | null = null;

export const env = {
  appUrl: process.env.APP_URL ?? "http://localhost:3000",
  get sessionSecret(): string {
    const v = process.env.SESSION_SECRET;
    if (v) return v;
    if (isProd && process.env.DATA_BACKEND === "supabase") throw new Error("SESSION_SECRET is required in production");
    return "dev-only-session-secret";
  },
  get masterKey(): Buffer {
    if (_key) return _key;
    const v = process.env.ENCRYPTION_KEY;
    if (v) {
      const k = Buffer.from(v, "base64");
      if (k.length !== 32) throw new Error("ENCRYPTION_KEY must be 32 bytes, base64-encoded");
      _key = k;
    } else if (isProd && process.env.DATA_BACKEND === "supabase") {
      throw new Error("ENCRYPTION_KEY is required in production");
    } else _key = devKey();
    return _key;
  },
  dataBackend: (process.env.DATA_BACKEND ?? "local") as "local" | "supabase",
  supabase: {
    url: process.env.SUPABASE_URL ?? "",
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
    bucket: process.env.SUPABASE_BUCKET ?? "consultations",
  },
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
  vlmModel: process.env.VLM_MODEL ?? "claude-opus-5-5",
  renderProvider: (process.env.RENDER_PROVIDER ?? "mock") as "mock" | "fal",
  falKey: process.env.FAL_KEY ?? "",
  falModel: process.env.FAL_RENDER_MODEL ?? "fal-ai/nano-banana-pro/edit",
  paywallEnabled: process.env.PAYWALL_ENABLED === "true",
  cronSecret: process.env.CRON_SECRET ?? "",
};
