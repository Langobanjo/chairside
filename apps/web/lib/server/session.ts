import "server-only";
import { cookies } from "next/headers";
import { newId, sign, verify } from "./crypto";

/**
 * Anonymous, cookie-bound identity. No email or password is needed to get a consultation;
 * the user id scopes every record. When accounts arrive (Supabase Auth), an anonymous user
 * is upgraded in place by linking this id — no data migration.
 *
 * Native clients send the same token as `Authorization: Bearer <id>.<sig>` (see readUserId).
 */
const COOKIE = "cs_uid";

export async function getUserId(opts: { create?: boolean; request?: Request } = {}): Promise<string | null> {
  const bearer = opts.request?.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (bearer) return parse(bearer);
  const jar = await cookies();
  const existing = parse(jar.get(COOKIE)?.value);
  if (existing) return existing;
  if (!opts.create) return null;
  const id = `u_${newId()}`;
  jar.set(COOKIE, `${id}.${sign(id)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return id;
}

function parse(token?: string | null): string | null {
  if (!token) return null;
  const i = token.lastIndexOf(".");
  if (i < 0) return null;
  const id = token.slice(0, i);
  return verify(id, token.slice(i + 1)) ? id : null;
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}
