import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { refreshText } from './engine/relocalize';
import { emptyInput } from './engine/defaults';
import { autoSettle, type PredictionRecord } from './engine/settlement';
import type { MatchInput } from './engine/types';
import { draftStore, loadTeamDB, saveTeamDB, uid, type Repo } from './storage';
import type { TeamDB } from './engine/teamdb';
import { buildDemoRecords } from './storage/demo';
import { useUI } from './ui/kit';

export type View = 'analysis' | 'summary' | 'teams' | 'baccarat';
export type SummaryTab = 'history' | 'performance' | 'validation';

interface Store {
  records: PredictionRecord[];
  teamdb: TeamDB;
  setTeamDB: (db: TeamDB) => void;
  loading: boolean;
  loadError: string | null;
  repoMode: Repo['mode'];
  userLabel: string;
  reload: () => Promise<void>;
  save: (r: PredictionRecord) => Promise<boolean>;
  remove: (ids: string[]) => Promise<boolean>;
  patch: (id: string, fn: (r: PredictionRecord) => PredictionRecord) => Promise<void>;
  form: MatchInput;
  setForm: (fn: (p: MatchInput) => MatchInput) => void;
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  draftSavedAt: string | null;
  loadIntoForm: (input: MatchInput, editingId: string | null) => void;
  resetForm: () => void;
  resultId: string | null;
  setResultId: (id: string | null) => void;
  view: View; setView: (v: View) => void;
  tab: SummaryTab; setTab: (t: SummaryTab) => void;
  detailId: string | null; setDetailId: (id: string | null) => void;
  detailFocus: 'both' | 'ah' | 'ou'; openDetail: (id: string, focus: 'both' | 'ah' | 'ou') => void;
  addDemo: () => Promise<void>;
  clearDemo: () => Promise<void>;
  importRecords: (rs: PredictionRecord[]) => Promise<number>;
  signOut: () => void;
}

const Ctx = createContext<Store>(null as unknown as Store);
export const useApp = () => useContext(Ctx);

function merge<T>(base: T, over: unknown): T {
  if (Array.isArray(base)) return (Array.isArray(over) ? over : base) as unknown as T;
  if (base && typeof base === 'object') {
    const o = (over && typeof over === 'object' ? over : {}) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(base as object)) out[k] = merge((base as Record<string, unknown>)[k], o[k]);
    return out as T;
  }
  return (over === undefined ? base : over) as T;
}
/** Forward-compatible: fills anything missing in stored/imported input with defaults. */
export function normalizeInput(x: unknown): MatchInput {
  const m = merge(emptyInput(), x);
  const rc = emptyInput().recent!;
  m.recent = { home: [...(m.recent?.home ?? []), ...rc.home].slice(0, 10), away: [...(m.recent?.away ?? []), ...rc.away].slice(0, 10) };
  while (m.h2h.matches.length < 5) m.h2h.matches.push({ date: '', home: 'home', hg: null, ag: null });
  m.h2h.matches = m.h2h.matches.slice(0, 5);
  for (const t of [m.homeStats, m.awayStats]) { while (t.form.length < 5) t.form.push(''); t.form = t.form.slice(0, 5); }
  return m;
}

export function AppProvider({ repo, userId, userLabel, onSignOut, children }: { repo: Repo; userId: string; userLabel: string; onSignOut: () => void; children: ReactNode }) {
  const { toast, confirm } = useUI();
  const drafts = useMemo(() => draftStore(userId), [userId]);
  const [records, setRecords] = useState<PredictionRecord[]>([]);
  const [teamdb, setTeamDBState] = useState<TeamDB>(() => loadTeamDB(userId));
  const setTeamDB = useCallback((db: TeamDB) => { setTeamDBState(db); saveTeamDB(db, userId); }, [userId]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setFormState] = useState<MatchInput>(() => { const d = drafts.load(); return d ? normalizeInput(d.input) : emptyInput(); });
  const [editingId, setEditingId] = useState<string | null>(() => drafts.load()?.editingId ?? null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(() => drafts.load()?.savedAt ?? null);
  const [resultId, setResultId] = useState<string | null>(null);
  const [view, setView] = useState<View>('analysis');
  const [tab, setTab] = useState<SummaryTab>('history');
  const [detailId, setDetailIdRaw] = useState<string | null>(null);
  const [detailFocus, setDetailFocus] = useState<'both' | 'ah' | 'ou'>('both');
  const setDetailId = useCallback((id: string | null) => { setDetailIdRaw(id); setDetailFocus('both'); }, []);
  const openDetail = useCallback((id: string, focus: 'both' | 'ah' | 'ou') => { setDetailIdRaw(id); setDetailFocus(focus); }, []);
  const restored = useRef(false);

  const reload = useCallback(async () => {
    setLoading(true); setLoadError(null);
    try {
      const rs = await repo.list();
      setRecords(rs.map((r) => refreshText({ ...r, input: normalizeInput(r.input) })));
    } catch (e) { setLoadError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }, [repo]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    if (restored.current) return; restored.current = true;
    if (drafts.load()) toast('กู้คืนฉบับร่างที่ยังไม่ได้บันทึกแล้ว', 'info');
  }, [drafts, toast]);

  // auto-save the in-progress form
  useEffect(() => {
    const t = setTimeout(() => {
      const saved = new Date().toISOString();
      drafts.save({ input: form, editingId, savedAt: saved });
      setDraftSavedAt(saved);
    }, 600);
    return () => clearTimeout(t);
  }, [form, editingId, drafts]);

  const setForm = useCallback((fn: (p: MatchInput) => MatchInput) => setFormState((p) => fn(p)), []);

  const save = useCallback(async (r: PredictionRecord) => {
    try {
      await repo.upsert(r);
      setRecords((rs) => (rs.some((x) => x.id === r.id) ? rs.map((x) => (x.id === r.id ? r : x)) : [r, ...rs]));
      return true;
    } catch (e) { toast(`บันทึกไม่สำเร็จ: ${e instanceof Error ? e.message : e}`, 'bad'); return false; }
  }, [repo, toast]);

  const patch = useCallback(async (id: string, fn: (r: PredictionRecord) => PredictionRecord) => {
    const cur = records.find((r) => r.id === id); if (!cur) return;
    const next = { ...autoSettle(fn(cur)), updatedAt: new Date().toISOString() };
    await save(next);
  }, [records, save]);

  const remove = useCallback(async (ids: string[]) => {
    try { await repo.remove(ids); setRecords((rs) => rs.filter((r) => !ids.includes(r.id))); return true; }
    catch (e) { toast(`ลบไม่สำเร็จ: ${e instanceof Error ? e.message : e}`, 'bad'); return false; }
  }, [repo, toast]);

  const loadIntoForm = useCallback((input: MatchInput, id: string | null) => {
    setFormState(normalizeInput(input)); setEditingId(id); setResultId(null); setView('analysis');
  }, []);
  const resetForm = useCallback(() => { setFormState(emptyInput()); setEditingId(null); setResultId(null); drafts.clear(); setDraftSavedAt(null); }, [drafts]);

  const addDemo = useCallback(async () => {
    const ok = await confirm({ title: 'เพิ่มข้อมูลตัวอย่างหรือไม่?', message: 'ระบบจะเพิ่มแมตช์ตัวอย่างที่สร้างขึ้น (ทีมสมมติ ตัวเลขที่สุ่มสร้าง) เพื่อให้ลองใช้แดชบอร์ดได้ ข้อมูลเหล่านี้ติดป้ายว่าเป็นข้อมูลตัวอย่าง และลบออกได้ทุกเมื่อ ไม่ใช่ข้อมูลจริง', confirmLabel: 'เพิ่มข้อมูลตัวอย่าง' });
    if (!ok) return;
    const demo = buildDemoRecords();
    for (const r of demo) await repo.upsert(r);
    await reload(); toast(`เพิ่มแมตช์ตัวอย่าง ${demo.length} รายการแล้ว`, 'good');
  }, [confirm, repo, reload, toast]);

  const clearDemo = useCallback(async () => {
    const ids = records.filter((r) => r.isDemo).map((r) => r.id);
    if (!ids.length) { toast('ไม่มีข้อมูลตัวอย่างให้ลบ', 'info'); return; }
    const ok = await confirm({ title: 'ลบข้อมูลตัวอย่างหรือไม่?', message: `ระบบจะลบข้อมูลตัวอย่าง ${ids.length} รายการ ข้อมูลของคุณเองจะไม่ถูกแตะต้อง`, confirmLabel: 'ลบข้อมูลตัวอย่าง', danger: true });
    if (ok && (await remove(ids))) toast('ลบข้อมูลตัวอย่างแล้ว', 'good');
  }, [records, confirm, remove, toast]);

  const importRecords = useCallback(async (rs: PredictionRecord[]) => {
    let n = 0;
    for (const r of rs) {
      if (!r || typeof r !== 'object' || !r.input || !r.id) continue;
      await repo.upsert({ ...r, id: records.some((x) => x.id === r.id) ? uid() : r.id, input: normalizeInput(r.input) }); n++;
    }
    await reload(); return n;
  }, [repo, records, reload]);

  const value: Store = {
    records, teamdb, setTeamDB, loading, loadError, repoMode: repo.mode, userLabel, reload, save, remove, patch,
    form, setForm, editingId, setEditingId, draftSavedAt, loadIntoForm, resetForm,
    resultId, setResultId, view, setView, tab, setTab, detailId, setDetailId, detailFocus, openDetail, addDemo, clearDemo, importRecords, signOut: onSignOut,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
