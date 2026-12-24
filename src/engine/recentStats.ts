/**
 * Single source of truth for team statistics: the "last 10 matches" rows.
 * Everything here is derived. Rows without a valid completed score are ignored (never read as 0-0).
 * Venue splits use each row's own venue field (the team's venue in that match).
 */
import type { FormLetter, MatchInput, RecentMatch, Side, TeamStats } from './types';

export const RECENT_MAX = 10;

const isGoal = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;
/** A row counts only when both goals are valid non-negative integers. */
export const isValidRow = (m: RecentMatch): boolean => isGoal(m.gf) && isGoal(m.ga);

/** Valid rows, newest first. Sorted by date only when every valid row has a date; otherwise the entered order is kept. */
export function validRows(list: RecentMatch[] | undefined): RecentMatch[] {
  const rows = (list ?? []).slice(0, RECENT_MAX).filter(isValidRow);
  if (rows.length > 1 && rows.every((m) => /^\d{4}-\d{2}-\d{2}$/.test(m.date))) return [...rows].sort((a, b) => b.date.localeCompare(a.date));
  return rows;
}

export interface Split { n: number; w: number; d: number; l: number }
export interface RecentSummary {
  entered: number; // rows with any content
  valid: number; // rows counted
  max: number;
  wins: number; draws: number; losses: number;
  home: Split; away: Split; unknownVenue: number;
  gf: number; ga: number; avgGf: number | null; avgGa: number | null;
  cleanSheets: number; failedToScore: number; btts: number;
  over15: number; over25: number; under25: number;
  bttsPct: number | null; over15Pct: number | null; over25Pct: number | null; under25Pct: number | null;
  points: number; winPct: number | null;
  letters: FormLetter[];
}

const rate = (a: number, n: number) => (n ? a / n : null);
const hasContent = (m: RecentMatch) => m.gf !== null || m.ga !== null || !!(m.opponent ?? '').trim() || !!m.date || m.venue !== '';

export function summarizeRecent(list: RecentMatch[] | undefined): RecentSummary {
  const rows = validRows(list);
  const s: RecentSummary = {
    entered: (list ?? []).slice(0, RECENT_MAX).filter(hasContent).length, valid: rows.length, max: RECENT_MAX,
    wins: 0, draws: 0, losses: 0, home: { n: 0, w: 0, d: 0, l: 0 }, away: { n: 0, w: 0, d: 0, l: 0 }, unknownVenue: 0,
    gf: 0, ga: 0, avgGf: null, avgGa: null, cleanSheets: 0, failedToScore: 0, btts: 0, over15: 0, over25: 0, under25: 0,
    bttsPct: null, over15Pct: null, over25Pct: null, under25Pct: null, points: 0, winPct: null, letters: [],
  };
  for (const m of rows) {
    const f = m.gf as number, a = m.ga as number, t = f + a;
    s.gf += f; s.ga += a;
    const res: 'w' | 'd' | 'l' = f > a ? 'w' : f === a ? 'd' : 'l';
    if (res === 'w') s.wins++; else if (res === 'd') s.draws++; else s.losses++;
    const v = m.venue === 'home' ? s.home : m.venue === 'away' ? s.away : null;
    if (v) { v.n++; v[res]++; } else s.unknownVenue++;
    if (a === 0) s.cleanSheets++;
    if (f === 0) s.failedToScore++;
    if (f > 0 && a > 0) s.btts++;
    if (t >= 2) s.over15++;
    if (t >= 3) s.over25++; else s.under25++;
  }
  s.points = s.wins * 3 + s.draws;
  s.avgGf = rate(s.gf, s.valid); s.avgGa = rate(s.ga, s.valid);
  s.bttsPct = rate(s.btts, s.valid); s.over15Pct = rate(s.over15, s.valid); s.over25Pct = rate(s.over25, s.valid); s.under25Pct = rate(s.under25, s.valid);
  s.winPct = rate(s.wins, s.valid);
  s.letters = rows.slice(0, 5).map((m) => ((m.gf as number) > (m.ga as number) ? 'W' : m.gf === m.ga ? 'D' : 'L')) as FormLetter[];
  return s;
}

/**
 * TeamStats for the prediction engine, derived from the rows. `side` is the team's venue in the fixture being analysed.
 * With no valid rows the base (legacy/saved) stats are returned untouched, so old data is preserved.
 * Fields that cannot be derived (shots, xG) are carried over from base.
 */
export function deriveTeamStats(list: RecentMatch[] | undefined, side: Side, base: TeamStats): TeamStats {
  const s = summarizeRecent(list);
  if (!s.valid) return base;
  const v = side === 'home' ? s.home : s.away;
  const form: FormLetter[] = [...s.letters, '', '', '', '', ''].slice(0, 5) as FormLetter[];
  return {
    ...base, played: s.valid, wins: s.wins, draws: s.draws, losses: s.losses, gf: s.gf, ga: s.ga,
    venueW: v.n ? v.w : null, venueD: v.n ? v.d : null, venueL: v.n ? v.l : null,
    form, cleanSheets: s.cleanSheets, failedToScore: s.failedToScore,
  };
}

/** The input actually sent to the engine: statistics come ONLY from the last-10 rows (when present). */
export function withDerivedStats(inp: MatchInput): MatchInput {
  if (!inp.recent) return inp;
  return {
    ...inp,
    homeStats: deriveTeamStats(inp.recent.home, 'home', inp.homeStats),
    awayStats: deriveTeamStats(inp.recent.away, 'away', inp.awayStats),
  };
}
