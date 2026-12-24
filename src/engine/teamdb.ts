/**
 * Team database: completed matches are stored ONCE (shared by both teams' profiles) and every team summary is
 * derived from them. Nothing here invents data: unknown values stay null.
 */
import type { FormLetter, Num, RecentMatch, Side, TeamStats } from './types';

export const TEAMDB_SCHEMA = 1;

export interface MatchRecord {
  id: string;
  date: string; // YYYY-MM-DD
  home: string;
  away: string;
  hg: number;
  ag: number;
  /** Half-time score, optional. Needed for first-half statistics. */
  htHome: Num;
  htAway: Num;
  competition: string;
  createdAt: string;
}
export interface TeamProfile { id: string; name: string; league: string; updatedAt: string }
export interface TeamDB { schema: number; matches: MatchRecord[]; teams: Record<string, TeamProfile> }

export const emptyDB = (): TeamDB => ({ schema: TEAMDB_SCHEMA, matches: [], teams: {} });
export const teamKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const validDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const isScore = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 30;

export const dupKey = (m: Pick<MatchRecord, 'date' | 'home' | 'away'>) => `${m.date}|${teamKey(m.home)}|${teamKey(m.away)}`;

export interface MatchDraft { date: string; home: string; away: string; hg: Num; ag: Num; htHome?: Num; htAway?: Num; competition?: string }

/** Validation for a completed-match form. `today` is injectable for tests (YYYY-MM-DD). */
export function validateMatch(m: MatchDraft, today = new Date().toISOString().slice(0, 10)): string[] {
  const e: string[] = [];
  if (!m.home.trim() || !m.away.trim()) e.push('กรุณาระบุทีมเจ้าบ้านและทีมเยือน');
  else if (teamKey(m.home) === teamKey(m.away)) e.push('ทีมเจ้าบ้านและทีมเยือนต้องไม่ใช่ทีมเดียวกัน');
  if (!validDate(m.date)) e.push('กรุณาระบุวันที่แข่งขันให้ถูกต้อง');
  else if (m.date > today) e.push('แมตช์ในอนาคตไม่สามารถบันทึกเป็นผลที่แข่งจบแล้ว');
  if (!isScore(m.hg) || !isScore(m.ag)) e.push('สกอร์ต้องเป็นจำนวนเต็มตั้งแต่ 0 ถึง 30 ทั้งสองฝั่ง');
  const ht = (a: Num | undefined, b: Num | undefined) => (a === null || a === undefined) !== (b === null || b === undefined);
  if (ht(m.htHome, m.htAway)) e.push('สกอร์ครึ่งแรกต้องกรอกให้ครบทั้งสองฝั่ง หรือเว้นว่างทั้งสองฝั่ง');
  else if (m.htHome !== null && m.htHome !== undefined) {
    if (!isScore(m.htHome) || !isScore(m.htAway)) e.push('สกอร์ครึ่งแรกต้องเป็นจำนวนเต็มตั้งแต่ 0');
    else if (isScore(m.hg) && isScore(m.ag) && (m.htHome > m.hg || m.htAway! > m.ag)) e.push('สกอร์ครึ่งแรกต้องไม่มากกว่าสกอร์เต็มเวลา');
  }
  return e;
}

const newId = () => 'm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export type AddResult = { db: TeamDB; status: 'added' | 'duplicate' | 'invalid'; errors: string[]; id?: string };

/** Add one match. Never mutates the input DB. A duplicate (same date + same fixture) is reported, not silently added. */
export function addMatch(db: TeamDB, m: MatchDraft, now = new Date(), today?: string): AddResult {
  const errors = validateMatch(m, today);
  if (errors.length) return { db, status: 'invalid', errors };
  const rec: MatchRecord = {
    id: newId(), date: m.date, home: m.home.trim(), away: m.away.trim(), hg: m.hg as number, ag: m.ag as number,
    htHome: m.htHome ?? null, htAway: m.htAway ?? null, competition: (m.competition ?? '').trim(), createdAt: now.toISOString(),
  };
  if (db.matches.some((x) => dupKey(x) === dupKey(rec))) return { db, status: 'duplicate', errors: ['มีผลการแข่งขันนี้ในฐานข้อมูลแล้ว (วันที่และคู่แข่งขันเดียวกัน)'] };
  const teams = { ...db.teams };
  for (const n of [rec.home, rec.away]) { const k = teamKey(n); teams[k] = teams[k] ? { ...teams[k], updatedAt: rec.createdAt } : { id: 't-' + k.replace(/[^a-z0-9ก-๙]+/g, '-'), name: n, league: '', updatedAt: rec.createdAt }; }
  return { db: { ...db, matches: [...db.matches, rec], teams }, status: 'added', errors: [], id: rec.id };
}
export function updateMatch(db: TeamDB, id: string, m: MatchDraft, today?: string): AddResult {
  const errors = validateMatch(m, today);
  if (errors.length) return { db, status: 'invalid', errors };
  const old = db.matches.find((x) => x.id === id);
  if (!old) return { db, status: 'invalid', errors: ['ไม่พบผลการแข่งขันที่ต้องการแก้ไข'] };
  const next: MatchRecord = { ...old, date: m.date, home: m.home.trim(), away: m.away.trim(), hg: m.hg as number, ag: m.ag as number, htHome: m.htHome ?? null, htAway: m.htAway ?? null, competition: (m.competition ?? '').trim() };
  if (db.matches.some((x) => x.id !== id && dupKey(x) === dupKey(next))) return { db, status: 'duplicate', errors: ['มีผลการแข่งขันนี้ในฐานข้อมูลแล้ว'] };
  return { db: { ...db, matches: db.matches.map((x) => (x.id === id ? next : x)) }, status: 'added', errors: [], id };
}
export const removeMatch = (db: TeamDB, id: string): TeamDB => ({ ...db, matches: db.matches.filter((x) => x.id !== id) });

/** Completed matches of a team, newest first, optionally only those strictly before `before`. */
export function matchesOf(db: TeamDB, team: string, n = 10, before?: string): MatchRecord[] {
  const k = teamKey(team);
  return db.matches
    .filter((m) => (teamKey(m.home) === k || teamKey(m.away) === k) && (!before || m.date < before))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, n);
}

// ------------------------------------------------------------------ summary
export interface Split { w: number; d: number; l: number }
export interface TeamSummary {
  team: string; n: number;
  wins: number; draws: number; losses: number;
  home: Split & { n: number }; away: Split & { n: number };
  gf: number; ga: number; avgGf: number | null; avgGa: number | null;
  cleanSheets: number; failedToScore: number;
  btts: number; over15: number; over25: number; over35: number; under25: number; under35: number;
  /** frequencies (0..1), null when n = 0 */
  bttsPct: number | null; over15Pct: number | null; over25Pct: number | null; over35Pct: number | null; under25Pct: number | null; under35Pct: number | null;
  points: number; winPct: number | null; homePerfPct: number | null; awayPerfPct: number | null;
}

const rate = (a: number, n: number) => (n ? a / n : null);

/** Pure aggregation of a team's matches (as given; the caller decides which 10). */
export function summarizeTeam(team: string, ms: MatchRecord[]): TeamSummary {
  const k = teamKey(team);
  const s: TeamSummary = {
    team, n: 0, wins: 0, draws: 0, losses: 0, home: { w: 0, d: 0, l: 0, n: 0 }, away: { w: 0, d: 0, l: 0, n: 0 }, gf: 0, ga: 0, avgGf: null, avgGa: null,
    cleanSheets: 0, failedToScore: 0, btts: 0, over15: 0, over25: 0, over35: 0, under25: 0, under35: 0,
    bttsPct: null, over15Pct: null, over25Pct: null, over35Pct: null, under25Pct: null, under35Pct: null, points: 0, winPct: null, homePerfPct: null, awayPerfPct: null,
  };
  for (const m of ms) {
    const isHome = teamKey(m.home) === k;
    if (!isHome && teamKey(m.away) !== k) continue;
    const f = isHome ? m.hg : m.ag, a = isHome ? m.ag : m.hg, t = m.hg + m.ag;
    s.n++; s.gf += f; s.ga += a;
    const side = isHome ? s.home : s.away; side.n++;
    if (f > a) { s.wins++; side.w++; } else if (f === a) { s.draws++; side.d++; } else { s.losses++; side.l++; }
    if (a === 0) s.cleanSheets++;
    if (f === 0) s.failedToScore++;
    if (f > 0 && a > 0) s.btts++;
    if (t >= 2) s.over15++; if (t >= 3) s.over25++; if (t >= 4) s.over35++; if (t <= 2) s.under25++; if (t <= 3) s.under35++;
  }
  s.points = s.wins * 3 + s.draws;
  s.avgGf = rate(s.gf, s.n); s.avgGa = rate(s.ga, s.n);
  s.bttsPct = rate(s.btts, s.n); s.over15Pct = rate(s.over15, s.n); s.over25Pct = rate(s.over25, s.n); s.over35Pct = rate(s.over35, s.n);
  s.under25Pct = rate(s.under25, s.n); s.under35Pct = rate(s.under35, s.n);
  s.winPct = rate(s.wins, s.n);
  s.homePerfPct = s.home.n ? (s.home.w * 3 + s.home.d) / (3 * s.home.n) : null;
  s.awayPerfPct = s.away.n ? (s.away.w * 3 + s.away.d) / (3 * s.away.n) : null;
  return s;
}

// ------------------------------------------------------- bridge to the engine
/** Recent-match rows (newest first) as the hybrid form model expects them. Opponent strength is never invented. */
export function toRecent(team: string, ms: MatchRecord[]): RecentMatch[] {
  const k = teamKey(team);
  return ms.map((m) => {
    const isHome = teamKey(m.home) === k;
    return { date: m.date, opponent: isHome ? m.away : m.home, venue: (isHome ? 'home' : 'away') as Side, gf: isHome ? m.hg : m.ag, ga: isHome ? m.ag : m.hg, opp: null };
  });
}
/** Letters (newest first) for the last 5 matches. */
export function toLetters(team: string, ms: MatchRecord[]): FormLetter[] {
  const k = teamKey(team);
  return ms.slice(0, 5).map((m) => { const h = teamKey(m.home) === k, f = h ? m.hg : m.ag, a = h ? m.ag : m.hg; return f > a ? 'W' : f === a ? 'D' : 'L'; });
}
/** Derive the TeamStats block from stored matches. `side` = venue of the team in the fixture being analysed. */
export function toTeamStats(team: string, ms: MatchRecord[], side: Side, base: TeamStats): TeamStats {
  const s = summarizeTeam(team, ms);
  if (!s.n) return base;
  const v = side === 'home' ? s.home : s.away;
  return { ...base, played: s.n, wins: s.wins, draws: s.draws, losses: s.losses, gf: s.gf, ga: s.ga, venueW: v.n ? v.w : null, venueD: v.n ? v.d : null, venueL: v.n ? v.l : null, form: toLetters(team, ms), cleanSheets: s.cleanSheets, failedToScore: s.failedToScore };
}
/** Rows for the Elo model, from every stored match (chronological handling is done by the Elo module). */
export const eloRowsFromDB = (db: TeamDB) => db.matches.map((m) => ({ date: m.date, home: m.home, away: m.away, hg: m.hg, ag: m.ag, source: 'history' as const }));

// -------------------------------------------------------------- backup / restore
export interface BackupFile { app: 'pitchquant'; kind: 'backup'; schema: number; exportedAt: string; teamdb: TeamDB; records: unknown[] }

export function exportBackup(db: TeamDB, records: unknown[], now = new Date()): string {
  const b: BackupFile = { app: 'pitchquant', kind: 'backup', schema: TEAMDB_SCHEMA, exportedAt: now.toISOString(), teamdb: db, records };
  return JSON.stringify(b, null, 2);
}

export interface ImportResult { ok: boolean; error?: string; db: TeamDB; records: unknown[]; addedMatches: number; skippedDuplicates: number; skippedInvalid: number }

/** Merge a backup into the current DB. Existing data is never deleted; duplicates and invalid rows are skipped and counted. */
export function importBackup(text: string, current: TeamDB): ImportResult {
  const fail = (error: string): ImportResult => ({ ok: false, error, db: current, records: [], addedMatches: 0, skippedDuplicates: 0, skippedInvalid: 0 });
  let j: any;
  try { j = JSON.parse(text); } catch { return fail('ไฟล์ไม่ใช่ JSON ที่อ่านได้'); }
  if (!j || j.app !== 'pitchquant' || typeof j.schema !== 'number') return fail('ไม่ใช่ไฟล์สำรองของ PITCHQUANT');
  if (j.schema > TEAMDB_SCHEMA) return fail('ไฟล์สำรองมาจากเวอร์ชันที่ใหม่กว่า กรุณาอัปเดตแอปก่อนนำเข้า');
  let db = current, added = 0, dup = 0, bad = 0;
  const ms: any[] = Array.isArray(j.teamdb?.matches) ? j.teamdb.matches : [];
  for (const m of ms) {
    const r = addMatch(db, { date: m?.date, home: String(m?.home ?? ''), away: String(m?.away ?? ''), hg: m?.hg, ag: m?.ag, htHome: m?.htHome ?? null, htAway: m?.htAway ?? null, competition: m?.competition }, new Date(), '9999-12-31');
    if (r.status === 'added') { db = r.db; added++; } else if (r.status === 'duplicate') dup++; else bad++;
  }
  // keep league labels from the backup for teams that have none locally
  const teams = { ...db.teams };
  for (const [k, p] of Object.entries<any>(j.teamdb?.teams ?? {})) if (teams[k] && !teams[k].league && typeof p?.league === 'string') teams[k] = { ...teams[k], league: p.league };
  return { ok: true, db: { ...db, teams }, records: Array.isArray(j.records) ? j.records : [], addedMatches: added, skippedDuplicates: dup, skippedInvalid: bad };
}
