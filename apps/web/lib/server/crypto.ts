import "server-only";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "./env";

/**
 * Envelope encryption for biometric data at rest (AES-256-GCM).
 *
 * Each object gets its own random data key (DEK); the DEK is wrapped with the master key
 * (KEK). Rotating the KEK only requires re-wrapping DEKs, and a leaked object key exposes
 * one object. Layout: "CS1" | wrappedDekIv(12) | wrappedDekTag(16) | wrappedDek(32) | iv(12) | tag(16) | ciphertext
 * In production, swap the KEK for a cloud KMS key (see README).
 */
const MAGIC = Buffer.from("CS1");

function gcm(key: Buffer, data: Buffer, aad?: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  if (aad) c.setAAD(aad);
  const ct = Buffer.concat([c.update(data), c.final()]);
  return { iv, tag: c.getAuthTag(), ct };
}

function ungcm(key: Buffer, iv: Buffer, tag: Buffer, ct: Buffer, aad?: Buffer) {
  const d = createDecipheriv("aes-256-gcm", key, iv);
  if (aad) d.setAAD(aad);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

/** `context` (e.g. the object key) is bound as AAD so ciphertexts can't be swapped between objects. */
export function encrypt(plain: Buffer, context: string): Buffer {
  const dek = randomBytes(32);
  const aad = Buffer.from(context);
  const w = gcm(env.masterKey, dek, aad);
  const b = gcm(dek, plain, aad);
  return Buffer.concat([MAGIC, w.iv, w.tag, w.ct, b.iv, b.tag, b.ct]);
}

export function decrypt(blob: Buffer, context: string): Buffer {
  if (!blob.subarray(0, 3).equals(MAGIC)) throw new Error("Unknown ciphertext format");
  const aad = Buffer.from(context);
  let o = 3;
  const take = (n: number) => blob.subarray(o, (o += n));
  const wIv = take(12),
    wTag = take(16),
    wCt = take(32);
  const dek = ungcm(env.masterKey, wIv, wTag, wCt, aad);
  const iv = take(12),
    tag = take(16);
  return ungcm(dek, iv, tag, blob.subarray(o), aad);
}

export function encryptJson(v: unknown, context: string): string {
  return encrypt(Buffer.from(JSON.stringify(v)), context).toString("base64");
}

export function decryptJson<T>(s: string, context: string): T {
  return JSON.parse(decrypt(Buffer.from(s, "base64"), context).toString("utf8")) as T;
}

export function sign(value: string): string {
  return createHmac("sha256", env.sessionSecret).update(value).digest("base64url");
}

export function verify(value: string, sig: string): boolean {
  const a = Buffer.from(sign(value));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const newId = (bytes = 12) => randomBytes(bytes).toString("base64url");
