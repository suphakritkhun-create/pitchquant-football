/**
 * Persistence layer.
 *  - LocalRepo: browser localStorage (demo / offline mode). Data never leaves the browser.
 *  - SupabaseRepo: PostgREST + GoTrue over fetch (no SDK). Row-level security keeps each user's rows private.
 * Only the public anon key is ever shipped to the browser; it is useless without a signed-in user thanks to RLS.
 */
import type { PredictionRecord } from '../engine/settlement';
import type { MatchInput } from '../engine/types';

declare const process: { env: Record<string, string | undefined> };
export const SUPABASE_URL: string = process.env.FAP_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY: string = process.env.FAP_SUPABASE_ANON_KEY || '';
export const SUPABASE_CONFIGURED = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

export interface Repo {
  mode: 'local' | 'supabase';
  list(): Promise<PredictionRecord[]>;
  upsert(r: PredictionRecord): Promise<void>;
  remove(ids: string[]): Promise<void>;
}

// ------------------------------------------------------------ safe key/value
const mem = new Map<string, string>();
export const kv = {
  get(k: string): string | null {
    try { return localStorage.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; }
  },
  set(k: string, v: string) {
    try { localStorage.setItem(k, v); } catch { mem.set(k, v); }
  },
  del(k: string) {
    try { localStorage.removeItem(k); } catch { /* ignore */ }
    mem.delete(k);
  },
};

const NS = 'fap:v1';

export const uid = (): string =>
  (globalThis.crypto && 'randomUUID' in globalThis.crypto ? globalThis.crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

// ------------------------------------------------------------------- local
export function localRepo(userId = 'local'): Repo {
  const key = `${NS}:${userId}:records`;
  const read = (): PredictionRecord[] => {
    try { const v = JSON.parse(kv.get(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
  };
  return {
    mode: 'local',
    async list() { return read(); },
    async upsert(r) {
      const all = read(), i = all.findIndex((x) => x.id === r.id);
      if (i >= 0) all[i] = r; else all.push(r);
      kv.set(key, JSON.stringify(all));
    },
    async remove(ids) { kv.set(key, JSON.stringify(read().filter((x) => !ids.includes(x.id)))); },
  };
}

export interface DraftState { input: MatchInput; editingId: string | null; savedAt: string }
export const draftStore = (userId = 'local') => {
  const key = `${NS}:${userId}:draft`;
  return {
    load(): DraftState | null { try { const v = kv.get(key); return v ? (JSON.parse(v) as DraftState) : null; } catch { return null; } },
    save(d: DraftState) { kv.set(key, JSON.stringify(d)); },
    clear() { kv.del(key); },
  };
};

export const prefs = {
  get<T>(k: string, d: T): T { try { const v = kv.get(`${NS}:pref:${k}`); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } },
  set(k: string, v: unknown) { kv.set(`${NS}:pref:${k}`, JSON.stringify(v)); },
};

// ---------------------------------------------------------------- supabase
export interface SbUser { id: string; email: string }
interface SbSession { access_token: string; refresh_token: string; expires_at: number; user: SbUser }
const SESSION_KEY = `${NS}:sb-session`;

async function sbFetch(path: string, init: RequestInit & { token?: string } = {}): Promise<Response> {
  const headers: Record<string, string> = { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  return fetch(`${SUPABASE_URL}${path}`, { ...init, headers });
}

async function sbError(res: Response): Promise<Error> {
  let msg = `คำขอล้มเหลว (${res.status})`;
  try { const j = await res.json(); msg = j.msg || j.message || j.error_description || j.error || msg; } catch { /* keep default */ }
  return new Error(msg);
}

export const supabaseAuth = {
  session(): SbSession | null { try { const v = kv.get(SESSION_KEY); return v ? (JSON.parse(v) as SbSession) : null; } catch { return null; } },
  async signIn(email: string, password: string): Promise<SbUser> {
    const res = await sbFetch('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (!res.ok) throw await sbError(res);
    return this.store(await res.json());
  },
  async signUp(email: string, password: string): Promise<SbUser | null> {
    const res = await sbFetch('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (!res.ok) throw await sbError(res);
    const j = await res.json();
    if (j.access_token) return this.store(j);
    return null; // email confirmation required
  },
  async signOut() {
    const s = this.session();
    if (s) { try { await sbFetch('/auth/v1/logout', { method: 'POST', token: s.access_token }); } catch { /* offline */ } }
    kv.del(SESSION_KEY);
  },
  store(j: { access_token: string; refresh_token: string; expires_in?: number; expires_at?: number; user: SbUser }): SbUser {
    const s: SbSession = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at ?? Math.floor(Date.now() / 1000) + (j.expires_in ?? 3600), user: { id: j.user.id, email: j.user.email } };
    kv.set(SESSION_KEY, JSON.stringify(s));
    return s.user;
  },
  async token(): Promise<string> {
    let s = this.session();
    if (!s) throw new Error('ยังไม่ได้เข้าสู่ระบบ');
    if (s.expires_at - 60 < Date.now() / 1000) {
      const res = await sbFetch('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: s.refresh_token }) });
      if (!res.ok) { kv.del(SESSION_KEY); throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง'); }
      this.store(await res.json());
      s = this.session()!;
    }
    return s.access_token;
  },
};

export function supabaseRepo(): Repo {
  return {
    mode: 'supabase',
    async list() {
      const res = await sbFetch('/rest/v1/prediction_records?select=data&order=updated_at.desc&limit=5000', { token: await supabaseAuth.token() });
      if (!res.ok) throw await sbError(res);
      return ((await res.json()) as { data: PredictionRecord }[]).map((r) => r.data);
    },
    async upsert(r) {
      const res = await sbFetch('/rest/v1/prediction_records?on_conflict=id', {
        method: 'POST', token: await supabaseAuth.token(), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ id: r.id, data: r, is_demo: r.isDemo, updated_at: new Date().toISOString() }),
      });
      if (!res.ok) throw await sbError(res);
    },
    async remove(ids) {
      if (!ids.length) return;
      const res = await sbFetch(`/rest/v1/prediction_records?id=in.(${ids.map(encodeURIComponent).join(',')})`, { method: 'DELETE', token: await supabaseAuth.token() });
      if (!res.ok) throw await sbError(res);
    },
  };
}

// ------------------------------------------------------------- team database
import { emptyDB, TEAMDB_SCHEMA, type TeamDB } from '../engine/teamdb';
export function loadTeamDB(userId = 'local'): TeamDB {
  try {
    const v = JSON.parse(kv.get(`${NS}:${userId}:teamdb`) || 'null');
    if (v && typeof v.schema === 'number' && Array.isArray(v.matches) && v.teams) return v as TeamDB;
  } catch { /* fall through */ }
  return emptyDB();
}
export function saveTeamDB(db: TeamDB, userId = 'local') { kv.set(`${NS}:${userId}:teamdb`, JSON.stringify({ ...db, schema: TEAMDB_SCHEMA })); }
