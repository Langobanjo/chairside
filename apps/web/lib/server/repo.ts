import "server-only";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DATA_DIR, env } from "./env";
import type { TableName, Tables } from "./model";

type Where = { userId?: string; consultationId?: string };

/**
 * Minimal persistence port. Every record is stored whole (`doc`) with its scoping keys
 * indexed. Two adapters: a local JSON file for development and Supabase Postgres for
 * production. The interface is what a future native backend-for-frontend would also use.
 */
export interface Repo {
  put<T extends TableName>(table: T, rec: Tables[T]): Promise<void>;
  get<T extends TableName>(table: T, id: string): Promise<Tables[T] | null>;
  find<T extends TableName>(table: T, where: Where): Promise<Tables[T][]>;
  remove(table: TableName, ids: string[]): Promise<void>;
  all<T extends TableName>(table: T): Promise<Tables[T][]>;
}

class LocalRepo implements Repo {
  private file = path.join(DATA_DIR, "db.json");
  private db: Record<string, Record<string, unknown>>;
  constructor() {
    mkdirSync(DATA_DIR, { recursive: true });
    this.db = existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8")) : {};
  }
  private flush() {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.db));
    renameSync(tmp, this.file);
  }
  private t(table: string) {
    return (this.db[table] ??= {});
  }
  async put<T extends TableName>(table: T, rec: Tables[T]) {
    this.t(table)[rec.id] = structuredClone(rec);
    this.flush();
  }
  async get<T extends TableName>(table: T, id: string) {
    const r = this.t(table)[id];
    return r ? (structuredClone(r) as Tables[T]) : null;
  }
  async find<T extends TableName>(table: T, where: Where) {
    return Object.values(this.t(table)).filter((r) => {
      const rec = r as Tables[T];
      return (!where.userId || rec.userId === where.userId) && (!where.consultationId || rec.consultationId === where.consultationId);
    }) as Tables[T][];
  }
  async remove(table: TableName, ids: string[]) {
    for (const id of ids) delete this.t(table)[id];
    this.flush();
  }
  async all<T extends TableName>(table: T) {
    return Object.values(this.t(table)) as Tables[T][];
  }
}

class SupabaseRepo implements Repo {
  constructor(private sb: SupabaseClient) {}
  private row(rec: Tables[TableName]) {
    return {
      id: rec.id,
      user_id: rec.userId,
      consultation_id: rec.consultationId ?? null,
      doc: rec,
      created_at: rec.createdAt,
      updated_at: rec.updatedAt,
    };
  }
  async put<T extends TableName>(table: T, rec: Tables[T]) {
    const { error } = await this.sb.from(table).upsert(this.row(rec));
    if (error) throw error;
  }
  async get<T extends TableName>(table: T, id: string) {
    const { data, error } = await this.sb.from(table).select("doc").eq("id", id).maybeSingle();
    if (error) throw error;
    return (data?.doc as Tables[T]) ?? null;
  }
  async find<T extends TableName>(table: T, where: Where) {
    let q = this.sb.from(table).select("doc");
    if (where.userId) q = q.eq("user_id", where.userId);
    if (where.consultationId) q = q.eq("consultation_id", where.consultationId);
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []).map((d) => d.doc as Tables[T]);
  }
  async remove(table: TableName, ids: string[]) {
    if (!ids.length) return;
    const { error } = await this.sb.from(table).delete().in("id", ids);
    if (error) throw error;
  }
  async all<T extends TableName>(table: T) {
    const { data, error } = await this.sb.from(table).select("doc");
    if (error) throw error;
    return (data ?? []).map((d) => d.doc as Tables[T]);
  }
}

const g = globalThis as unknown as { __csRepo?: Repo; __csSb?: SupabaseClient };

export function supabase(): SupabaseClient {
  return (g.__csSb ??= createClient(env.supabase.url, env.supabase.serviceRoleKey, { auth: { persistSession: false } }));
}

export function repo(): Repo {
  if (!g.__csRepo) g.__csRepo = env.dataBackend === "supabase" ? new SupabaseRepo(supabase()) : new LocalRepo();
  return g.__csRepo;
}

export const now = () => new Date().toISOString();
