import "server-only";
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { DATA_DIR, env } from "./env";
import { decrypt, encrypt } from "./crypto";
import { supabase } from "./repo";

/**
 * Encrypted blob storage. Objects are AES-256-GCM encrypted by the app BEFORE they reach
 * disk or Supabase Storage (which additionally encrypts at rest), so a leaked bucket or
 * backup contains no viewable photos. Keys: `<userId>/<consultationId>/<kind>/<name>`.
 */
export interface BlobStore {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  remove(keys: string[]): Promise<void>;
}

class LocalBlobs implements BlobStore {
  private root = path.join(DATA_DIR, "blobs");
  private p(key: string) {
    const safe = key.replace(/\.\./g, "").replace(/^\/+/, "");
    return path.join(this.root, safe);
  }
  async put(key: string, bytes: Buffer) {
    const f = this.p(key);
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, encrypt(bytes, key));
  }
  async get(key: string) {
    const f = this.p(key);
    if (!existsSync(f)) return null;
    return decrypt(readFileSync(f), key);
  }
  async remove(keys: string[]) {
    for (const k of keys) rmSync(this.p(k), { force: true });
  }
}

class SupabaseBlobs implements BlobStore {
  private bucket = () => supabase().storage.from(env.supabase.bucket);
  async put(key: string, bytes: Buffer) {
    const { error } = await this.bucket().upload(key, encrypt(bytes, key), { contentType: "application/octet-stream", upsert: true });
    if (error) throw error;
  }
  async get(key: string) {
    const { data, error } = await this.bucket().download(key);
    if (error || !data) return null;
    return decrypt(Buffer.from(await data.arrayBuffer()), key);
  }
  async remove(keys: string[]) {
    for (let i = 0; i < keys.length; i += 100) {
      const { error } = await this.bucket().remove(keys.slice(i, i + 100));
      if (error) throw error;
    }
  }
}

const g = globalThis as unknown as { __csBlobs?: BlobStore };
export function blobs(): BlobStore {
  return (g.__csBlobs ??= env.dataBackend === "supabase" ? new SupabaseBlobs() : new LocalBlobs());
}
