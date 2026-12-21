/**
 * Chronological walk-forward comparison on the user's OWN settled records.
 *
 * For each settled record (oldest first) we re-run
 *   (a) the original PITCHQUANT engine and (b) the hybrid engine using ONLY results dated before that match,
 * and compare against the market-implied baseline. Saved records are never modified; this is a read-only evaluation.
 * Demo records are excluded by default because synthetic data cannot say anything about real accuracy.
 */
import { analyse, type Analysis } from '../model';
import { outcomeFor, type PredictionRecord } from '../settlement';
import { OUTCOME_CREDIT, profitFor } from '../markets';
import { resultsFromRecords, type ResultRow } from './elo';
import { DEFAULT_HYBRID_WEIGHTS, type HybridWeights } from './blend';
import { MIN_CALIBRATION } from './calibration';
import type { Outcome5 } from '../types';

export const MIN_COMPARE = 30;
export type EngineKey = 'original' | 'hybrid' | 'market';

export interface EngineStats {
  key: EngineKey; label: string;
  picks: number; settled: number; accuracy: number | null; brier: number | null; logLoss: number | null;
  roi: number | null; net: number; stake: number; maxDrawdown: number;
  /** 1X2 (match result) metrics over the same matches */
  n1x2: number; acc1x2: number | null; brier1x2: number | null;
}
export interface WalkForward {
  matches: number; demoExcluded: number; sufficient: boolean; need: number;
  engines: EngineStats[];
  /** Observations (hybrid picks) in chronological order, for calibration. */
  hybridObs: { p: number; y: number }[];
  note: string;
}

const dateOf = (r: PredictionRecord) => r.input.info.date || r.createdAt.slice(0, 10);
const clip = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));

interface Acc { picks: number; ys: number[]; ps: number[]; net: number; stake: number; equity: number; peak: number; dd: number; b3: number[]; hit: number; n3: number }
const newAcc = (): Acc => ({ picks: 0, ys: [], ps: [], net: 0, stake: 0, equity: 0, peak: 0, dd: 0, b3: [], hit: 0, n3: 0 });

function addPick(acc: Acc, a: Analysis, score: { home: number; away: number }, market: 'ah' | 'ou') {
  const pick = market === 'ah' ? a.ah : a.ou;
  if (!pick || pick.tier === 'NO BET' || pick.tier === 'INSUFFICIENT DATA') return;
  const o = outcomeFor(market, a, score) as Outcome5 | null;
  if (!o) return;
  acc.picks++;
  const credit = OUTCOME_CREDIT[o];
  if (credit !== null) { acc.ys.push(credit); acc.ps.push(clip(pick.effProb)); }
  const pr = profitFor(o, 1, pick.odds);
  acc.net += pr; acc.stake += 1; acc.equity += pr; acc.peak = Math.max(acc.peak, acc.equity); acc.dd = Math.max(acc.dd, acc.peak - acc.equity);
}
function add1x2(acc: Acc, p: { home: number; draw: number; away: number } | null, score: { home: number; away: number }) {
  if (!p) return;
  const y = score.home > score.away ? [1, 0, 0] : score.home === score.away ? [0, 1, 0] : [0, 0, 1];
  const q = [p.home, p.draw, p.away];
  acc.b3.push(q.reduce((s, v, i) => s + (v - y[i]) ** 2, 0));
  acc.n3++;
  if (q.indexOf(Math.max(...q)) === y.indexOf(1)) acc.hit++;
}
const fin = (key: EngineKey, label: string, a: Acc): EngineStats => {
  const n = a.ys.length;
  const mean = (f: (i: number) => number) => (n ? a.ys.reduce((s, _, i) => s + f(i), 0) / n : null);
  return {
    key, label, picks: a.picks, settled: n,
    accuracy: n ? a.ys.reduce((s, y) => s + y, 0) / n : null,
    brier: mean((i) => (a.ps[i] - a.ys[i]) ** 2),
    logLoss: mean((i) => -(a.ys[i] * Math.log(a.ps[i]) + (1 - a.ys[i]) * Math.log(1 - a.ps[i]))),
    roi: a.stake ? a.net / a.stake : null, net: a.net, stake: a.stake, maxDrawdown: a.dd,
    n1x2: a.n3, acc1x2: a.n3 ? a.hit / a.n3 : null, brier1x2: a.b3.length ? a.b3.reduce((s, v) => s + v, 0) / a.b3.length : null,
  };
};

export function walkForward(records: PredictionRecord[], opts: { includeDemo?: boolean; weights?: HybridWeights } = {}): WalkForward {
  const real = records.filter((r) => opts.includeDemo || !r.isDemo);
  const demoExcluded = records.length - real.length;
  const settled = real
    .filter((r) => r.analysis && r.score.home !== null && r.score.away !== null)
    .sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || a.createdAt.localeCompare(b.createdAt));
  const orig = newAcc(), hyb = newAcc(), mkt = newAcc();
  const hybridObs: { p: number; y: number }[] = [];
  let matches = 0;
  const hist: ResultRow[] = [];
  for (const r of settled) {
    const score = { home: r.score.home!, away: r.score.away! };
    const date = r.input.info.date;
    try {
      // History visible to this prediction = results from records strictly before this match date.
      const visible = date ? hist.filter((h) => h.date < date) : [];
      const a1 = analyse(r.input);
      const a2 = analyse(r.input, undefined, new Date(r.createdAt), { history: visible, weights: opts.weights ?? DEFAULT_HYBRID_WEIGHTS });
      matches++;
      for (const m of ['ah', 'ou'] as const) {
        addPick(orig, a1, score, m);
        const before = hyb.ys.length;
        addPick(hyb, a2, score, m);
        if (hyb.ys.length > before) hybridObs.push({ p: hyb.ps[hyb.ps.length - 1], y: hyb.ys[hyb.ys.length - 1] });
      }
      add1x2(orig, a1.model1x2, score); add1x2(hyb, a2.model1x2, score);
      const mk = a1.x2Move.current;
      add1x2(mkt, mk ? { home: mk.probs[0], draw: mk.probs[1], away: mk.probs[2] } : null, score);
      // market baseline on the AH / OU pick the original engine considered: margin-free market probability of that same selection
      for (const m of ['ah', 'ou'] as const) {
        const p = (m === 'ah' ? a1.ah : a1.ou);
        if (!p || p.marketProb === null) continue;
        const o = outcomeFor(m, a1, score);
        const c = o ? OUTCOME_CREDIT[o] : null;
        if (c !== null && c !== undefined) { mkt.ys.push(c); mkt.ps.push(clip(p.marketProb)); mkt.picks++; }
      }
    } catch { /* record that cannot be re-analysed is skipped */ }
    if (date) hist.push({ date, home: r.input.info.home, away: r.input.info.away, hg: score.home, ag: score.away, source: 'history' });
  }
  const engines = [fin('original', 'PITCHQUANT เดิม (v1)', orig), fin('hybrid', 'Hybrid 2.0', hyb), fin('market', 'ราคาตลาด (หักค่าน้ำ)', mkt)];
  const sufficient = matches >= MIN_COMPARE;
  return {
    matches, demoExcluded, sufficient, need: MIN_COMPARE, engines, hybridObs,
    note: sufficient
      ? `เปรียบเทียบ ${matches} แมตช์ตามลำดับเวลา (ใช้เฉพาะผลก่อนวันแข่งนั้น) ผลนี้เป็นหลักฐานนอกตัวอย่างระดับเริ่มต้นเท่านั้น ยังไม่ใช่การรับประกันความแม่นยำในอนาคต`
      : `มีแมตช์จริงที่ตัดสินผลแล้ว ${matches} นัด ต้องมีอย่างน้อย ${MIN_COMPARE} นัดจึงจะเปรียบเทียบได้อย่างมีความหมาย (ยังไม่สรุปว่าเอนจินใดดีกว่า)`,
  };
}

export { MIN_CALIBRATION };

/** Compare alternative weight sets by 1X2 Brier (lower is better). Only meaningful once enough matches exist. */
export function evaluateWeightSets(records: PredictionRecord[], presets: { key: string; label: string; w: HybridWeights }[]) {
  return presets.map((p) => {
    const r = walkForward(records, { weights: p.w });
    const h = r.engines.find((e) => e.key === 'hybrid')!;
    return { key: p.key, label: p.label, matches: r.matches, brier1x2: h.brier1x2, brierPick: h.brier, sufficient: r.sufficient };
  });
}
