/**
 * First-half Over/Under engine (separate from full-time).
 * Expected first-half goals are NOT simply half of full-time goals:
 *   - with enough stored matches that carry half-time scores, team first-half scoring/conceding rates are used;
 *   - otherwise a clearly labelled conservative estimate (a fixed share of full-time expected goals) is shown,
 *     and the market is marked as insufficient data for recommendations.
 */
import { effectiveProb, expectedValue, fairOdds, ouDistribution } from './markets';
import { scoreMatrix } from './poisson';
import { teamKey, type MatchRecord } from './teamdb';
import type { Dist5, Num } from './types';

/** Assumption (not measured on the user's data): roughly this share of full-time goals is scored in the first half. */
export const FH_SHARE_PRIOR = 0.44;
export const FH_MIN_MATCHES = 3;
export const FH_BLEND_K = 8;
export const FH_LINES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3] as const;

export interface FhInput { line: Num; over: Num; under: Num }
export interface FhRates { n: number; scored: number | null; conceded: number | null; scoredFreq: number | null; over05: number | null; over15: number | null }

/** First-half rates of one team from stored matches that have half-time scores (most recent `limit`). */
export function fhRates(team: string, ms: MatchRecord[], limit = 10): FhRates {
  const k = teamKey(team);
  const rows = ms.filter((m) => m.htHome !== null && m.htAway !== null && (teamKey(m.home) === k || teamKey(m.away) === k)).slice(0, limit);
  if (!rows.length) return { n: 0, scored: null, conceded: null, scoredFreq: null, over05: null, over15: null };
  let f = 0, a = 0, sc = 0, o05 = 0, o15 = 0;
  for (const m of rows) { const h = teamKey(m.home) === k, gf = h ? m.htHome! : m.htAway!, ga = h ? m.htAway! : m.htHome!; f += gf; a += ga; if (gf > 0) sc++; if (gf + ga >= 1) o05++; if (gf + ga >= 2) o15++; }
  const n = rows.length;
  return { n, scored: f / n, conceded: a / n, scoredFreq: sc / n, over05: o05 / n, over15: o15 / n };
}

export interface FhLine { line: number; over: Dist5; under: Dist5; pOver: number; pUnder: number; pPush: number; fairOver: number | null; fairUnder: number | null }
export interface FhAnalysis {
  /** 'data' = from stored half-time results; 'blend' = shrunk toward the prior; 'prior' = assumption only. */
  source: 'data' | 'blend' | 'prior';
  sourceNote: string;
  lambdaHome: number; lambdaAway: number; total: number;
  matches: { home: number; away: number };
  rates: { home: FhRates; away: FhRates };
  lines: FhLine[];
  pick: null | { side: 'over' | 'under'; line: number; odds: number; prob: number; ev: number; tier: 'STRONG VALUE' | 'MODERATE VALUE' | 'LOW VALUE' | 'NO BET' | 'INSUFFICIENT DATA' };
  insufficient: boolean;
}

export function analyseFirstHalf(opts: { ftLambdaHome: number; ftLambdaAway: number; homeMs: MatchRecord[]; awayMs: MatchRecord[]; home: string; away: string; market?: FhInput | null }): FhAnalysis {
  const rh = fhRates(opts.home, opts.homeMs), ra = fhRates(opts.away, opts.awayMs);
  const priorH = opts.ftLambdaHome * FH_SHARE_PRIOR, priorA = opts.ftLambdaAway * FH_SHARE_PRIOR;
  const nMin = Math.min(rh.n, ra.n);
  let lh = priorH, la = priorA, source: FhAnalysis['source'] = 'prior', note = `ไม่มีผลครึ่งแรกจริงเพียงพอ (ต้องมีทีมละ ${FH_MIN_MATCHES} นัดขึ้นไป) จึงใช้ค่าประมาณแบบอนุรักษ์ = ${Math.round(FH_SHARE_PRIOR * 100)}% ของประตูเต็มเวลาที่คาด ซึ่งเป็นข้อสมมติ ไม่ใช่ข้อมูลของคุณ`;
  if (nMin >= FH_MIN_MATCHES) {
    const dataH = (rh.scored! + ra.conceded!) / 2, dataA = (ra.scored! + rh.conceded!) / 2;
    const w = nMin / (nMin + FH_BLEND_K);
    lh = w * dataH + (1 - w) * priorH; la = w * dataA + (1 - w) * priorA;
    source = nMin >= 10 ? 'data' : 'blend';
    note = `ใช้สถิติครึ่งแรกจริง เจ้าบ้าน ${rh.n} นัด / ทีมเยือน ${ra.n} นัด ถ่วงน้ำหนัก ${(w * 100).toFixed(0)}% กับค่าประมาณ ${Math.round(FH_SHARE_PRIOR * 100)}% ของประตูเต็มเวลา`;
  }
  lh = Math.max(0.05, lh); la = Math.max(0.05, la);
  const m = scoreMatrix(lh, la, 0, 10);
  const lines: FhLine[] = FH_LINES.map((line) => {
    const over = ouDistribution(m, 'over', line), under = ouDistribution(m, 'under', line);
    return { line, over, under, pOver: effectiveProb(over), pUnder: effectiveProb(under), pPush: over.push, fairOver: fairOdds(over), fairUnder: fairOdds(under) };
  });
  const insufficient = source === 'prior';
  let pick: FhAnalysis['pick'] = null;
  const mk = opts.market;
  if (mk && mk.line !== null && mk.over !== null && mk.under !== null && mk.over > 1 && mk.under > 1) {
    const ov = ouDistribution(m, 'over', mk.line), un = ouDistribution(m, 'under', mk.line);
    const evO = expectedValue(ov, mk.over), evU = expectedValue(un, mk.under);
    const side = evO >= evU ? 'over' : 'under';
    const ev = Math.max(evO, evU), d = side === 'over' ? ov : un, odds = side === 'over' ? mk.over : mk.under;
    let tier: NonNullable<FhAnalysis['pick']>['tier'] = ev >= 0.09 ? 'STRONG VALUE' : ev >= 0.05 ? 'MODERATE VALUE' : ev >= 0.03 ? 'LOW VALUE' : 'NO BET';
    // conservative caps: shrunk estimates and a plain Poisson FH model never earn the top tier
    if (source === 'blend' && (tier === 'STRONG VALUE')) tier = 'MODERATE VALUE';
    if (insufficient) tier = 'INSUFFICIENT DATA';
    pick = { side, line: mk.line, odds, prob: effectiveProb(d), ev, tier };
  }
  return { source, sourceNote: note, lambdaHome: lh, lambdaAway: la, total: lh + la, matches: { home: rh.n, away: ra.n }, rates: { home: rh, away: ra }, lines, pick, insufficient };
}

/** Outcome-based settlement of a first-half total pick from the half-time score. */
import { ouOutcome } from './markets';
import type { Outcome5 } from './types';
export function fhOutcome(side: 'over' | 'under', line: number, ht: { home: Num; away: Num }): Outcome5 | null {
  if (ht.home === null || ht.away === null) return null;
  return ouOutcome(side, line, ht.home + ht.away);
}

import { OUTCOME_CREDIT, profitFor } from './markets';
import type { PredictionRecord } from './settlement';
export interface FhPerf { picks: number; settled: number; accuracy: number | null; roi: number | null; net: number }
/** First-half pick performance over saved records that have a recommended pick and a half-time score. Demo data excluded by default. */
export function fhPerformance(records: PredictionRecord[], includeDemo = false): FhPerf {
  let picks = 0, settled = 0, credit = 0, creditN = 0, net = 0;
  for (const r of records) {
    if (!includeDemo && r.isDemo) continue;
    const p = r.analysis?.fh?.pick; if (!p || p.tier === 'INSUFFICIENT DATA' || p.tier === 'NO BET') continue;
    picks++;
    const o = fhOutcome(p.side, p.line, { home: r.ht?.home ?? null, away: r.ht?.away ?? null }); if (!o) continue;
    settled++; net += profitFor(o, 1, p.odds);
    const c = OUTCOME_CREDIT[o]; if (c !== null) { credit += c; creditN++; }
  }
  return { picks, settled, accuracy: creditN ? credit / creditN : null, roi: settled ? net / settled : null, net };
}
