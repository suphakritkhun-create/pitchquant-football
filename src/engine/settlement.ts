/** Saved-record model, automatic settlement and portfolio aggregates. */
import type { Analysis, AHPick, OUPick } from './model';
import { ahOutcome, OUTCOME_CREDIT, OUTCOME_TO_STATUS, ouOutcome, profitFor, STATUS_TO_OUTCOME } from './markets';
import type { MatchInput, Outcome5, SettleStatus } from './types';

export interface Bet { status: SettleStatus; stake: number; odds: number; manual: boolean }
export interface PredictionRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Synthetic sample data is always flagged so it is never confused with the user's own records. */
  isDemo: boolean;
  input: MatchInput;
  /** null = incomplete draft saved without running the engine */
  analysis: Analysis | null;
  score: { home: number | null; away: number | null };
  /** Optional half-time score, used only to settle the first-half pick. */
  ht?: { home: number | null; away: number | null };
  bets: { ah: Bet | null; ou: Bet | null };
}

export type Market = 'ah' | 'ou';

export function newBets(a: Analysis | null): PredictionRecord['bets'] {
  return {
    ah: a?.ah ? { status: 'PENDING', stake: 1, odds: a.ah.odds, manual: false } : null,
    ou: a?.ou ? { status: 'PENDING', stake: 1, odds: a.ou.odds, manual: false } : null,
  };
}

/** Outcome of a pick given a final score, or null when the score is incomplete. */
export function outcomeFor(market: Market, a: Analysis, score: PredictionRecord['score']): Outcome5 | null {
  if (score.home === null || score.away === null) return null;
  if (market === 'ah' && a.ah) {
    const p = a.ah;
    return p.side === 'home' ? ahOutcome(p.hcp, score.home, score.away) : ahOutcome(p.hcp, score.away, score.home);
  }
  if (market === 'ou' && a.ou) return ouOutcome(a.ou.side, a.ou.line, score.home + score.away);
  return null;
}

/** Apply automatic settlement from the entered score to every non-manual bet. */
export function autoSettle(r: PredictionRecord): PredictionRecord {
  if (!r.analysis) return r;
  const bets = { ...r.bets };
  for (const m of ['ah', 'ou'] as Market[]) {
    const b = bets[m];
    if (!b || b.manual) continue;
    const o = outcomeFor(m, r.analysis, r.score);
    bets[m] = { ...b, status: o ? OUTCOME_TO_STATUS[o] : 'PENDING' };
  }
  return { ...r, bets };
}

export function betProfit(b: Bet | null): number {
  if (!b || b.status === 'PENDING') return 0;
  return profitFor(STATUS_TO_OUTCOME[b.status], b.stake, b.odds);
}

export const pickOf = (r: PredictionRecord, m: Market): AHPick | OUPick | null => (r.analysis ? (m === 'ah' ? r.analysis.ah : r.analysis.ou) : null);

// ---------------------------------------------------------------- aggregates

export interface Entry { rec: PredictionRecord; market: Market; pick: AHPick | OUPick; bet: Bet; date: string }

export interface EntryFilter { from?: string; to?: string; market?: Market | 'all'; onlyRecommended?: boolean }

export function entriesOf(records: PredictionRecord[], f: EntryFilter = {}): Entry[] {
  const out: Entry[] = [];
  for (const rec of records) {
    if (!rec.analysis) continue;
    const date = rec.input.info.date || rec.createdAt.slice(0, 10);
    if (f.from && date < f.from) continue;
    if (f.to && date > f.to) continue;
    for (const m of ['ah', 'ou'] as Market[]) {
      if (f.market && f.market !== 'all' && f.market !== m) continue;
      const pick = pickOf(rec, m), bet = rec.bets[m];
      if (!pick || !bet) continue;
      if (f.onlyRecommended && (pick.tier === 'NO BET' || pick.tier === 'INSUFFICIENT DATA')) continue;
      out.push({ rec, market: m, pick, bet, date });
    }
  }
  return out;
}

export interface Summary {
  total: number; settled: number; pending: number;
  win: number; halfWin: number; push: number; halfLoss: number; loss: number;
  stake: number; net: number; roi: number | null;
  /** credit-weighted accuracy excluding pushes (win 1, half win .75, half loss .25, loss 0) */
  accuracy: number | null; avgConfidence: number | null; avgProb: number | null;
}

export function summarize(entries: Entry[]): Summary {
  const s: Summary = { total: entries.length, settled: 0, pending: 0, win: 0, halfWin: 0, push: 0, halfLoss: 0, loss: 0, stake: 0, net: 0, roi: null, accuracy: null, avgConfidence: null, avgProb: null };
  let credit = 0, nonPush = 0, conf = 0;
  for (const e of entries) {
    conf += e.pick.confidence;
    if (e.bet.status === 'PENDING') { s.pending++; continue; }
    s.settled++;
    const o = STATUS_TO_OUTCOME[e.bet.status];
    s[o]++;
    s.stake += e.bet.stake;
    s.net += betProfit(e.bet);
    const c = OUTCOME_CREDIT[o];
    if (c !== null) { credit += c; nonPush++; }
  }
  s.roi = s.stake > 0 ? s.net / s.stake : null;
  s.accuracy = nonPush ? credit / nonPush : null;
  s.avgConfidence = entries.length ? conf / entries.length : null;
  s.avgProb = entries.length ? entries.reduce((a, e) => a + e.pick.effProb, 0) / entries.length : null;
  return s;
}

export const settledEntries = (e: Entry[]) => e.filter((x) => x.bet.status !== 'PENDING');

/** Cumulative profit by match date (settled only). */
export function profitSeries(entries: Entry[]): { date: string; net: number; cum: number; n: number }[] {
  const sorted = settledEntries(entries).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let cum = 0;
  return sorted.map((e, i) => { const net = betProfit(e.bet); cum += net; return { date: e.date, net, cum, n: i + 1 }; });
}

export function monthly(entries: Entry[]): { month: string; n: number; net: number; stake: number; roi: number | null; accuracy: number | null }[] {
  const by = new Map<string, Entry[]>();
  for (const e of settledEntries(entries)) {
    const k = e.date.slice(0, 7);
    by.set(k, [...(by.get(k) ?? []), e]);
  }
  return [...by.entries()].sort().map(([month, es]) => { const s = summarize(es); return { month, n: s.settled, net: s.net, stake: s.stake, roi: s.roi, accuracy: s.accuracy }; });
}

export function dedupeKey(i: MatchInput): string {
  return [i.info.home.trim().toLowerCase(), i.info.away.trim().toLowerCase(), i.info.date].join('|');
}
