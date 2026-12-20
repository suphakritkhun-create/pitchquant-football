/**
 * Asian Handicap and Over/Under: settlement rules and probability distributions.
 *
 * Whole / half lines settle on a single line. Quarter lines (x.25, x.75) split the stake in two
 * equal halves placed on the adjacent half-step lines (e.g. -0.25 = half on 0 and half on -0.5).
 */
import type { Dist5, Outcome5, Side, SettleStatus } from './types';
import { bttsProb } from './poisson';

/** The sub-lines a stake is split across. */
export function splitLine(line: number): number[] {
  const q = Math.round(line * 4);
  if (q % 2 === 0) return [q / 4];
  return [(q - 1) / 4, (q + 1) / 4];
}
export const isQuarterLine = (line: number): boolean => Math.round(line * 4) % 2 !== 0;
export const isWholeLine = (line: number): boolean => Math.round(line * 4) % 4 === 0;

const sub = (margin: number): 1 | 0 | -1 => (margin > 1e-9 ? 1 : margin < -1e-9 ? -1 : 0);

function classify(subs: number[]): Outcome5 {
  if (subs.length === 1) return subs[0] === 1 ? 'win' : subs[0] === 0 ? 'push' : 'loss';
  const s = subs[0] + subs[1];
  if (s === 2) return 'win';
  if (s === 1) return 'halfWin';
  if (s === -1) return 'halfLoss';
  if (s === -2) return 'loss';
  return 'push';
}

/** Result of a bet on a team receiving signed handicap `hcp` (negative = giving goals). */
export function ahOutcome(hcp: number, goalsFor: number, goalsAgainst: number): Outcome5 {
  return classify(splitLine(hcp).map((h) => sub(goalsFor - goalsAgainst + h)));
}

/** Over/Under bet result. */
export function ouOutcome(side: 'over' | 'under', line: number, totalGoals: number): Outcome5 {
  return classify(splitLine(line).map((l) => sub(side === 'over' ? totalGoals - l : l - totalGoals)));
}

/** Profit for a stake at decimal odds. */
export function profitFor(outcome: Outcome5, stake: number, decimalOdds: number): number {
  switch (outcome) {
    case 'win': return stake * (decimalOdds - 1);
    case 'halfWin': return (stake * (decimalOdds - 1)) / 2;
    case 'push': return 0;
    case 'halfLoss': return -stake / 2;
    case 'loss': return -stake;
  }
}

export const OUTCOME_TO_STATUS: Record<Outcome5, SettleStatus> = {
  win: 'WIN', halfWin: 'HALF_WIN', push: 'PUSH', halfLoss: 'HALF_LOSS', loss: 'LOSS',
};
export const STATUS_TO_OUTCOME: Record<Exclude<SettleStatus, 'PENDING'>, Outcome5> = {
  WIN: 'win', HALF_WIN: 'halfWin', PUSH: 'push', HALF_LOSS: 'halfLoss', LOSS: 'loss',
};
export const STATUS_LABEL: Record<SettleStatus, string> = {
  PENDING: 'รอผล', WIN: 'ชนะ', HALF_WIN: 'ชนะครึ่ง', PUSH: 'เสมอ (คืนทุน)', HALF_LOSS: 'แพ้ครึ่ง', LOSS: 'แพ้',
};

const zero = (): Dist5 => ({ win: 0, halfWin: 0, push: 0, halfLoss: 0, loss: 0 });

/** Outcome distribution of an Asian handicap bet given a score matrix m[home][away]. */
export function ahDistribution(m: number[][], side: Side, hcp: number): Dist5 {
  const d = zero();
  for (let i = 0; i < m.length; i++)
    for (let j = 0; j < m[i].length; j++) {
      const o = side === 'home' ? ahOutcome(hcp, i, j) : ahOutcome(hcp, j, i);
      d[o] += m[i][j];
    }
  return d;
}

export function ouDistribution(m: number[][], side: 'over' | 'under', line: number): Dist5 {
  const d = zero();
  for (let i = 0; i < m.length; i++)
    for (let j = 0; j < m[i].length; j++) d[ouOutcome(side, line, i + j)] += m[i][j];
  return d;
}

/** Credit used to compare outcomes with probabilities. Pushes are excluded (neutral). */
export const OUTCOME_CREDIT: Record<Outcome5, number | null> = { win: 1, halfWin: 0.75, push: null, halfLoss: 0.25, loss: 0 };

/** Push-adjusted effective win probability (win=1, half win=.75, half loss=.25, loss=0). */
export function effectiveProb(d: Dist5): number {
  const denom = 1 - d.push;
  if (denom < 1e-9) return 0.5;
  return (d.win + 0.75 * d.halfWin + 0.25 * d.halfLoss) / denom;
}

/** Expected profit per 1 unit staked at decimal odds. */
export function expectedValue(d: Dist5, decimalOdds: number): number {
  const w = decimalOdds - 1;
  return d.win * w + d.halfWin * (w / 2) - d.halfLoss * 0.5 - d.loss;
}

/** Break-even decimal odds for a distribution (EV = 0). */
export function fairOdds(d: Dist5): number | null {
  const denom = d.win + d.halfWin / 2;
  if (denom < 1e-9) return null;
  // EV = (win + hw/2)(o-1) - hl/2 - loss = 0
  return 1 + (d.halfLoss / 2 + d.loss) / denom;
}

/** Solve the total-goals mean that makes P(over) match a target (independent Poisson total). */
export function impliedTotalGoals(line: number, pOver: number, ou: (T: number) => number): number {
  let lo = 0.05, hi = 12;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (ou(mid) < pOver) lo = mid; else hi = mid;
  }
  void line;
  return (lo + hi) / 2;
}

export { bttsProb };
