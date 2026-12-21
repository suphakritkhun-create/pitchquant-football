import { validateRecent } from './hybrid/form';
import type { FormLetter, H2HInput, H2HMatch, MatchInput, Num, TeamStats } from './types';

export const emptyTeam = (): TeamStats => ({
  played: null, wins: null, draws: null, losses: null, gf: null, ga: null,
  venueW: null, venueD: null, venueL: null,
  form: ['', '', '', '', ''],
  cleanSheets: null, failedToScore: null, shots: null, shotsOnTarget: null, xg: null, xga: null,
});

const has = (n: Num): n is number => n !== null && n !== undefined && Number.isFinite(n);
const isCount = (n: number) => Number.isInteger(n) && n >= 0;

/** Returns human-readable problems. Empty array = valid. Blank fields are never errors. */
export function validateTeam(t: TeamStats, label: string): string[] {
  const e: string[] = [];
  const counts: [string, Num][] = [
    ['จำนวนนัดที่เล่น', t.played], ['ชนะ', t.wins], ['เสมอ', t.draws], ['แพ้', t.losses],
    ['ประตูได้', t.gf], ['ประตูเสีย', t.ga], ['ชนะ (ในบ้าน/นอกบ้าน)', t.venueW], ['เสมอ (ในบ้าน/นอกบ้าน)', t.venueD],
    ['แพ้ (ในบ้าน/นอกบ้าน)', t.venueL], ['คลีนชีต', t.cleanSheets], ['ยิงไม่ได้', t.failedToScore],
    ['ยิงทั้งหมด', t.shots], ['ยิงตรงกรอบ', t.shotsOnTarget],
  ];
  for (const [name, v] of counts) if (has(v) && !isCount(v)) e.push(`${label}: ${name} ต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป`);
  if (has(t.xg) && t.xg < 0) e.push(`${label}: xG ต้องไม่ติดลบ`);
  if (has(t.xga) && t.xga < 0) e.push(`${label}: xGA ต้องไม่ติดลบ`);
  if (e.length) return e;
  if (has(t.played) && has(t.wins) && has(t.draws) && has(t.losses) && t.wins + t.draws + t.losses !== t.played)
    e.push(`${label}: ชนะ + เสมอ + แพ้ (${t.wins + t.draws + t.losses}) ต้องเท่ากับจำนวนนัดที่เล่น (${t.played})`);
  if (has(t.played) && has(t.wins) && has(t.draws) && has(t.losses) === false && t.wins + t.draws > t.played)
    e.push(`${label}: ชนะ + เสมอ เกินจำนวนนัดที่เล่น`);
  if (has(t.wins) && has(t.gf) && t.gf < t.wins) e.push(`${label}: ประตูได้ (${t.gf}) ต้องไม่น้อยกว่าจำนวนนัดที่ชนะ (${t.wins})`);
  if (has(t.losses) && has(t.ga) && t.ga < t.losses) e.push(`${label}: ประตูเสีย (${t.ga}) ต้องไม่น้อยกว่าจำนวนนัดที่แพ้ (${t.losses})`);
  if (has(t.venueW) && has(t.wins) && t.venueW > t.wins) e.push(`${label}: ชนะในบ้าน/นอกบ้านเกินชนะรวม`);
  if (has(t.venueD) && has(t.draws) && t.venueD > t.draws) e.push(`${label}: เสมอในบ้าน/นอกบ้านเกินเสมอรวม`);
  if (has(t.venueL) && has(t.losses) && t.venueL > t.losses) e.push(`${label}: แพ้ในบ้าน/นอกบ้านเกินแพ้รวม`);
  const vs = (t.venueW ?? 0) + (t.venueD ?? 0) + (t.venueL ?? 0);
  if (has(t.played) && vs > t.played) e.push(`${label}: ผลงานในบ้าน/นอกบ้าน (${vs}) เกินจำนวนนัดที่เล่น (${t.played})`);
  if (has(t.cleanSheets) && has(t.played) && t.cleanSheets > t.played) e.push(`${label}: คลีนชีตเกินจำนวนนัดที่เล่น`);
  if (has(t.cleanSheets) && has(t.wins) && has(t.draws) && t.cleanSheets > t.wins + t.draws)
    e.push(`${label}: คลีนชีต (${t.cleanSheets}) ต้องไม่เกินชนะ + เสมอ (${t.wins + t.draws})`);
  if (has(t.failedToScore) && has(t.draws) && has(t.losses) && t.failedToScore > t.draws + t.losses)
    e.push(`${label}: ยิงไม่ได้ (${t.failedToScore}) ต้องไม่เกินเสมอ + แพ้ (${t.draws + t.losses})`);
  if (has(t.shots) && has(t.shotsOnTarget) && t.shotsOnTarget > t.shots) e.push(`${label}: ยิงตรงกรอบเกินจำนวนยิงทั้งหมด`);
  if (has(t.shots) && has(t.gf) && t.gf > 0 && t.shots === 0) e.push(`${label}: มีประตูได้แต่ยิงทั้งหมดเป็นศูนย์`);
  return e;
}

export interface DerivedTeam {
  played: number | null;
  winPct: number | null; drawPct: number | null; lossPct: number | null;
  gd: number | null;
  gfPm: number | null; gaPm: number | null; goalsPerMatch: number | null;
  ppg: number | null;
  venuePlayed: number; venuePpg: number | null; venueWinPct: number | null;
  formRating: number | null; formPoints: number | null; formCount: number;
  cleanSheetPct: number | null; ftsPct: number | null; shotAccuracy: number | null;
  xg: number | null; xga: number | null;
  /** share of core fields filled in 0..1 */
  completeness: number;
}

const FORM_PTS: Record<Exclude<FormLetter, ''>, number> = { W: 3, D: 1, L: 0 };

/** Recency-weighted form rating 0..1 (most recent result weighs most). */
export function formRating(form: FormLetter[]): { rating: number | null; points: number | null; count: number } {
  let num = 0, den = 0, pts = 0, count = 0;
  form.slice(0, 5).forEach((f, i) => {
    if (!f) return;
    const w = 5 - i;
    num += w * (FORM_PTS[f] / 3);
    den += w;
    pts += FORM_PTS[f];
    count++;
  });
  return { rating: den ? num / den : null, points: count ? pts : null, count };
}

export function deriveTeam(t: TeamStats): DerivedTeam {
  const p = has(t.played) && t.played > 0 ? t.played : null;
  const pct = (n: Num) => (p && has(n) ? n / p : null);
  const pts = has(t.wins) && has(t.draws) && p ? (3 * t.wins + t.draws) / p : null;
  const vp = (t.venueW ?? 0) + (t.venueD ?? 0) + (t.venueL ?? 0);
  const venueAny = has(t.venueW) || has(t.venueD) || has(t.venueL);
  const venuePpg = venueAny && vp > 0 ? (3 * (t.venueW ?? 0) + (t.venueD ?? 0)) / vp : null;
  const f = formRating(t.form);
  const core: Num[] = [t.played, t.wins, t.draws, t.losses, t.gf, t.ga];
  return {
    played: p,
    winPct: pct(t.wins), drawPct: pct(t.draws), lossPct: pct(t.losses),
    gd: has(t.gf) && has(t.ga) ? t.gf - t.ga : null,
    gfPm: p && has(t.gf) ? t.gf / p : null,
    gaPm: p && has(t.ga) ? t.ga / p : null,
    goalsPerMatch: p && has(t.gf) && has(t.ga) ? (t.gf + t.ga) / p : null,
    ppg: pts,
    venuePlayed: vp, venuePpg,
    venueWinPct: venueAny && vp > 0 ? (t.venueW ?? 0) / vp : null,
    formRating: f.rating, formPoints: f.points, formCount: f.count,
    cleanSheetPct: pct(t.cleanSheets), ftsPct: pct(t.failedToScore),
    shotAccuracy: has(t.shots) && t.shots > 0 && has(t.shotsOnTarget) ? t.shotsOnTarget / t.shots : null,
    xg: has(t.xg) ? t.xg : null, xga: has(t.xga) ? t.xga : null,
    completeness: core.filter(has).length / core.length,
  };
}

/** True when a team has enough data (matches, goals for and against) to feed the stats model. */
export const teamUsable = (d: DerivedTeam): boolean => d.played !== null && d.gfPm !== null && d.gaPm !== null;

// ---------------------------------------------------------------------------
// Head to head
// ---------------------------------------------------------------------------

export const emptyH2H = (): H2HInput => ({
  played: false,
  matches: Array.from({ length: 5 }, (): H2HMatch => ({ date: '', home: 'home', hg: null, ag: null })),
});

export interface H2HRow {
  index: number;
  date: string;
  homeSide: 'home' | 'away';
  /** goals of the current fixture's home team / away team in that match */
  goalsHomeTeam: number;
  goalsAwayTeam: number;
  result: 'W' | 'D' | 'L'; // from the current home team's point of view
  total: number;
  weight: number;
  ageYears: number | null;
}

export interface H2HSummary {
  n: number;
  rows: H2HRow[];
  homeWins: number; awayWins: number; draws: number;
  totalGoals: number; avgGoals: number;
  bttsPct: number; over15Pct: number; over25Pct: number; over35Pct: number;
  /** Current home team's record in H2H matches where it was at home / away */
  homeTeamAtHome: { n: number; w: number; d: number; l: number };
  homeTeamAway: { n: number; w: number; d: number; l: number };
  /** Recency-weighted figures (used by the model) */
  weightedHomeWinPct: number; weightedDrawPct: number; weightedAwayWinPct: number;
  weightedGoalsHomeTeam: number; weightedGoalsAwayTeam: number;
  effectiveN: number;
}

export function summarizeH2H(h: H2HInput, refDate: string | null, halfLifeYears: number): H2HSummary | null {
  if (!h.played) return null;
  const ref = refDate ? Date.parse(refDate) : Date.now();
  const rows: H2HRow[] = [];
  h.matches.forEach((m, index) => {
    if (!has(m.hg) || !has(m.ag) || !isCount(m.hg) || !isCount(m.ag)) return;
    const gh = m.home === 'home' ? m.hg : m.ag;
    const ga = m.home === 'home' ? m.ag : m.hg;
    const t = m.date ? Date.parse(m.date) : NaN;
    // unknown date → treated as 3 years old (neither fresh nor discarded)
    const age = Number.isFinite(t) && Number.isFinite(ref) ? Math.max(0, (ref - t) / (365.25 * 86400000)) : null;
    const weight = Math.pow(0.5, (age ?? 3) / halfLifeYears);
    rows.push({ index, date: m.date, homeSide: m.home, goalsHomeTeam: gh, goalsAwayTeam: ga, result: gh > ga ? 'W' : gh === ga ? 'D' : 'L', total: gh + ga, weight, ageYears: age });
  });
  const n = rows.length;
  if (!n) return null;
  const sumW = rows.reduce((a, r) => a + r.weight, 0);
  const cnt = (f: (r: H2HRow) => boolean) => rows.filter(f).length;
  const wsh = (f: (r: H2HRow) => boolean) => rows.filter(f).reduce((a, r) => a + r.weight, 0) / sumW;
  const rec = (side: 'home' | 'away') => {
    const rs = rows.filter((r) => r.homeSide === side);
    return { n: rs.length, w: rs.filter((r) => r.result === 'W').length, d: rs.filter((r) => r.result === 'D').length, l: rs.filter((r) => r.result === 'L').length };
  };
  const totalGoals = rows.reduce((a, r) => a + r.total, 0);
  return {
    n, rows,
    homeWins: cnt((r) => r.result === 'W'), awayWins: cnt((r) => r.result === 'L'), draws: cnt((r) => r.result === 'D'),
    totalGoals, avgGoals: totalGoals / n,
    bttsPct: cnt((r) => r.goalsHomeTeam > 0 && r.goalsAwayTeam > 0) / n,
    over15Pct: cnt((r) => r.total > 1.5) / n, over25Pct: cnt((r) => r.total > 2.5) / n, over35Pct: cnt((r) => r.total > 3.5) / n,
    homeTeamAtHome: rec('home'), homeTeamAway: rec('away'),
    weightedHomeWinPct: wsh((r) => r.result === 'W'), weightedDrawPct: wsh((r) => r.result === 'D'), weightedAwayWinPct: wsh((r) => r.result === 'L'),
    weightedGoalsHomeTeam: rows.reduce((a, r) => a + r.weight * r.goalsHomeTeam, 0) / sumW,
    weightedGoalsAwayTeam: rows.reduce((a, r) => a + r.weight * r.goalsAwayTeam, 0) / sumW,
    effectiveN: sumW,
  };
}

export function validateH2H(h: H2HInput): string[] {
  if (!h.played) return [];
  const e: string[] = [];
  h.matches.forEach((m, i) => {
    const any = has(m.hg) || has(m.ag) || !!m.date;
    if (!any) return;
    if (has(m.hg) !== has(m.ag)) e.push(`การพบกันนัดที่ ${i + 1}: กรุณากรอกประตูของทั้งสองฝั่ง`);
    if ((has(m.hg) && !isCount(m.hg)) || (has(m.ag) && !isCount(m.ag))) e.push(`การพบกันนัดที่ ${i + 1}: ประตูต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป`);
    if (m.date && Number.isNaN(Date.parse(m.date))) e.push(`การพบกันนัดที่ ${i + 1}: วันที่ไม่ถูกต้อง`);
  });
  return e;
}

export function validateInput(inp: MatchInput): string[] {
  const e: string[] = [];
  if (!inp.info.home.trim()) e.push('กรุณากรอกชื่อทีมเจ้าบ้าน');
  if (!inp.info.away.trim()) e.push('กรุณากรอกชื่อทีมเยือน');
  if (inp.info.home.trim() && inp.info.home.trim().toLowerCase() === inp.info.away.trim().toLowerCase()) e.push('ทีมเจ้าบ้านและทีมเยือนต้องไม่ใช่ทีมเดียวกัน');
  e.push(...validateTeam(inp.homeStats, 'ทีมเจ้าบ้าน'), ...validateTeam(inp.awayStats, 'ทีมเยือน'), ...validateH2H(inp.h2h));
  if (inp.recent) e.push(...validateRecent(inp.recent.home, 'ทีมเจ้าบ้าน'), ...validateRecent(inp.recent.away, 'ทีมเยือน'));
  return e;
}
