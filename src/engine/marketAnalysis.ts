/**
 * Market normalisation, movement analysis and market-implied goal expectation.
 * All odds are converted to decimal first, then margin is removed before any probability is used.
 */
import { devig, devig2, toDecimal, type DevigMethod } from './odds';
import type { AHInput, AHSide, OUInput, OUSide, Side, X2Input, X2Side } from './types';
import { ahDistribution, effectiveProb, impliedTotalGoals, ouDistribution } from './markets';
import { outcome1x2, scoreMatrix } from './poisson';

export type Direction = 'home' | 'away' | 'over' | 'under' | 'stable';

// ------------------------------- Asian handicap ---------------------------------

export interface AHSnapshot {
  line: number;
  favorite: Side;
  /** Signed handicap applied to the HOME team (negative = home gives goals). */
  homeHcp: number;
  favDec: number; dogDec: number;
  pFav: number; pDog: number; margin: number;
  /** normalised probability that the home / away side covers (push-adjusted) */
  pHome: number; pAway: number;
}

export function ahSnapshot(s: AHSide, fmt: AHInput['format'], method: DevigMethod): AHSnapshot | null {
  if (s.line === null || s.line === undefined) return null;
  const fav = toDecimal(s.favOdds, fmt), dog = toDecimal(s.dogOdds, fmt);
  if (fav === null || dog === null) return null;
  const { p1, p2, margin } = devig2(fav, dog, method);
  const homeHcp = s.favorite === 'home' ? -s.line : s.line;
  return {
    line: s.line, favorite: s.favorite, homeHcp, favDec: fav, dogDec: dog, pFav: p1, pDog: p2, margin,
    pHome: s.favorite === 'home' ? p1 : p2, pAway: s.favorite === 'home' ? p2 : p1,
  };
}

export interface AHMovement {
  opening: AHSnapshot | null;
  current: AHSnapshot | null;
  /** positive = market now gives home a bigger handicap advantage (moved toward home) */
  lineShiftTowardHome: number | null;
  favoriteSwitched: boolean;
  favOddsMove: number | null; dogOddsMove: number | null;
  favOddsState: 'shortening' | 'drifting' | 'unchanged' | null;
  dogOddsState: 'shortening' | 'drifting' | 'unchanged' | null;
  homeProbChange: number | null; awayProbChange: number | null;
  direction: Direction;
  summary: string;
  /** true when line moved, so price comparison is not like-for-like */
  priceNotComparable: boolean;
}

const state = (open: number, cur: number): 'shortening' | 'drifting' | 'unchanged' =>
  cur < open - 0.004 ? 'shortening' : cur > open + 0.004 ? 'drifting' : 'unchanged';

export function analyseAH(ah: AHInput, home: string, away: string, method: DevigMethod): AHMovement {
  const opening = ahSnapshot(ah.opening, ah.format, method);
  const current = ahSnapshot(ah.current, ah.format, method);
  const out: AHMovement = {
    opening, current, lineShiftTowardHome: null, favoriteSwitched: false, favOddsMove: null, dogOddsMove: null,
    favOddsState: null, dogOddsState: null, homeProbChange: null, awayProbChange: null, direction: 'stable', summary: '', priceNotComparable: false,
  };
  if (!opening || !current) {
    out.summary = current ? 'ไม่ได้กรอกราคาต่อรองตอนเปิด จึงวิเคราะห์การเคลื่อนไหวไม่ได้' : 'ยังไม่ได้กรอกตลาดราคาต่อรองปัจจุบันให้ครบ';
    return out;
  }
  const shift = opening.homeHcp - current.homeHcp;
  out.lineShiftTowardHome = shift;
  out.favoriteSwitched = opening.favorite !== current.favorite;
  out.priceNotComparable = Math.abs(shift) > 1e-9;
  if (!out.favoriteSwitched) {
    out.favOddsMove = current.favDec - opening.favDec;
    out.dogOddsMove = current.dogDec - opening.dogDec;
    out.favOddsState = state(opening.favDec, current.favDec);
    out.dogOddsState = state(opening.dogDec, current.dogDec);
  }
  out.homeProbChange = current.pHome - opening.pHome;
  out.awayProbChange = current.pAway - opening.pAway;
  const name = (s: Side) => (s === 'home' ? home || 'ทีมเจ้าบ้าน' : away || 'ทีมเยือน');
  if (Math.abs(shift) >= 0.25 - 1e-9) {
    out.direction = shift > 0 ? 'home' : 'away';
    out.summary = `ราคาต่อรองขยับ ${Math.abs(shift)} ประตูไปทาง ${name(out.direction as Side)} (ตลาดมอง ${name(out.direction as Side)} แข็งแกร่งขึ้นกว่าตอนเปิด)`;
  } else if (Math.abs(out.homeProbChange) >= 0.015) {
    out.direction = out.homeProbChange > 0 ? 'home' : 'away';
    const d = out.direction as Side;
    out.summary = `เส้นราคาเท่าเดิม แต่ราคาน้ำขยับไปทาง ${name(d)}: ความน่าจะเป็นที่ปรับสมดุลแล้วของ ${name('home')} เปลี่ยน ${out.homeProbChange > 0 ? '+' : ''}${(out.homeProbChange * 100).toFixed(1)} จุดเปอร์เซ็นต์`;
  } else {
    out.summary = 'เส้นราคาต่อรองและราคาน้ำแทบไม่เปลี่ยน';
  }
  out.summary += ' ราคาที่ต่ำลงสะท้อนความเห็นและสภาพคล่องของตลาด ไม่ได้พิสูจน์ผลการแข่งขัน';
  return out;
}

// ------------------------------- Over / Under -----------------------------------

export interface OUSnapshot {
  line: number; overDec: number; underDec: number; pOver: number; pUnder: number; margin: number;
  rawOver: number; rawUnder: number; expectedTotal: number;
}

export function totalGoalsFromProb(line: number, pOver: number): number {
  return impliedTotalGoals(line, pOver, (T) => {
    const m = scoreMatrix(T / 2, T / 2, 0, 14);
    return effectiveProb(ouDistribution(m, 'over', line));
  });
}

export function ouSnapshot(s: OUSide, fmt: OUInput['format'], method: DevigMethod): OUSnapshot | null {
  if (s.line === null || s.line === undefined) return null;
  const o = toDecimal(s.over, fmt), u = toDecimal(s.under, fmt);
  if (o === null || u === null) return null;
  const { p1, p2, margin } = devig2(o, u, method);
  return { line: s.line, overDec: o, underDec: u, pOver: p1, pUnder: p2, margin, rawOver: 1 / o, rawUnder: 1 / u, expectedTotal: totalGoalsFromProb(s.line, p1) };
}

export interface OUMovement {
  opening: OUSnapshot | null; current: OUSnapshot | null;
  lineMove: number | null; overOddsMove: number | null; underOddsMove: number | null;
  overState: 'shortening' | 'drifting' | 'unchanged' | null; underState: 'shortening' | 'drifting' | 'unchanged' | null;
  pOverChange: number | null; totalChange: number | null;
  direction: Direction; summary: string;
}

export function analyseOU(ou: OUInput, method: DevigMethod): OUMovement {
  const opening = ouSnapshot(ou.opening, ou.format, method);
  const current = ouSnapshot(ou.current, ou.format, method);
  const out: OUMovement = { opening, current, lineMove: null, overOddsMove: null, underOddsMove: null, overState: null, underState: null, pOverChange: null, totalChange: null, direction: 'stable', summary: '' };
  if (!current) { out.summary = 'ยังไม่ได้กรอกตลาดสูง/ต่ำปัจจุบันให้ครบ'; return out; }
  if (!opening) { out.summary = 'ไม่ได้กรอกราคาสูง/ต่ำตอนเปิด จึงวิเคราะห์การเคลื่อนไหวไม่ได้'; return out; }
  out.lineMove = current.line - opening.line;
  out.overOddsMove = current.overDec - opening.overDec;
  out.underOddsMove = current.underDec - opening.underDec;
  out.overState = state(opening.overDec, current.overDec);
  out.underState = state(opening.underDec, current.underDec);
  out.pOverChange = current.pOver - opening.pOver;
  out.totalChange = current.expectedTotal - opening.expectedTotal;
  if (Math.abs(out.totalChange) >= 0.08) {
    out.direction = out.totalChange > 0 ? 'over' : 'under';
    out.summary = `ประตูรวมที่ตลาดบ่งชี้${out.totalChange > 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${Math.abs(out.totalChange).toFixed(2)} ประตู (${opening.expectedTotal.toFixed(2)} → ${current.expectedTotal.toFixed(2)}) เอนไปทาง${out.direction === 'over' ? 'สูง' : 'ต่ำ'}`;
  } else {
    out.summary = 'เส้นประตูและราคาน้ำแทบไม่เปลี่ยนเมื่อดูจากประตูรวมที่บ่งชี้';
  }
  return out;
}

// ----------------------------------- 1X2 ----------------------------------------

export interface X2Snapshot { dec: [number, number, number]; raw: [number, number, number]; probs: [number, number, number]; margin: number; overround: number }

export function x2Snapshot(s: X2Side, fmt: X2Input['format'], method: DevigMethod): X2Snapshot | null {
  const d = [toDecimal(s.home, fmt), toDecimal(s.draw, fmt), toDecimal(s.away, fmt)];
  if (d.some((x) => x === null)) return null;
  const dec = d as [number, number, number];
  const r = devig(dec, method);
  return { dec, raw: r.raw as [number, number, number], probs: r.probs as [number, number, number], margin: r.margin, overround: 1 + r.margin };
}

export interface X2Movement {
  opening: X2Snapshot | null; current: X2Snapshot | null;
  change: [number, number, number] | null; direction: Direction; summary: string;
}

export function analyseX2(x: X2Input, home: string, away: string, method: DevigMethod): X2Movement {
  const opening = x2Snapshot(x.opening, x.format, method);
  const current = x2Snapshot(x.current, x.format, method);
  const out: X2Movement = { opening, current, change: null, direction: 'stable', summary: '' };
  if (!current) { out.summary = 'ยังไม่ได้กรอกตลาด 1X2 ปัจจุบันให้ครบ'; return out; }
  if (!opening) { out.summary = 'ไม่ได้กรอกราคา 1X2 ตอนเปิด จึงวิเคราะห์การเคลื่อนไหวไม่ได้'; return out; }
  const c = [0, 1, 2].map((i) => current.probs[i] - opening.probs[i]) as [number, number, number];
  out.change = c;
  const hv = c[0] - c[2];
  if (Math.abs(hv) >= 0.015) {
    out.direction = hv > 0 ? 'home' : 'away';
    out.summary = `ความน่าจะเป็นที่ปรับสมดุลแล้วขยับไปทาง ${hv > 0 ? home || 'ทีมเจ้าบ้าน' : away || 'ทีมเยือน'} (เจ้าบ้าน ${(c[0] * 100).toFixed(1)}, เสมอ ${(c[1] * 100).toFixed(1)}, เยือน ${(c[2] * 100).toFixed(1)} จุดเปอร์เซ็นต์)`;
  } else out.summary = 'ความน่าจะเป็น 1X2 ที่ปรับสมดุลแล้วแทบไม่เปลี่ยน';
  return out;
}

// ------------------- Market-implied expected goals (joint fit) -------------------

export interface MarketTargets {
  ah?: { homeHcp: number; pHome: number };
  ou?: { line: number; pOver: number };
  x2?: { probs: [number, number, number] };
}

export interface MarketFit { lambdaHome: number; lambdaAway: number; rmse: number; cost: number; used: string[] }

/**
 * Fit ONE pair of expected goals (λh, λa) to all available current markets simultaneously.
 * Because every market is explained by the same two parameters, correlated markets are not
 * double-counted: they are cross-checks on the same underlying belief, not independent votes.
 * A very weak prior (priorTotal / priorSup) only resolves ties when a market cannot identify both parameters.
 */
export function fitMarkets(
  t: MarketTargets,
  weights: { ah: number; ou: number; x2: number },
  rho: number,
  maxGoals: number,
  prior: { total: number; sup: number },
): MarketFit | null {
  const used: string[] = [];
  if (t.ah) used.push('ราคาต่อรอง');
  if (t.ou) used.push('สูง/ต่ำ');
  if (t.x2) used.push('1X2');
  if (!used.length) return null;

  const evalAt = (T: number, S: number): { cost: number; sq: number; n: number } => {
    const lh = (T + S) / 2, la = (T - S) / 2;
    if (lh < 0.05 || la < 0.05) return { cost: Infinity, sq: 0, n: 0 };
    const m = scoreMatrix(lh, la, rho, maxGoals);
    let cost = 1e-4 * ((T - prior.total) ** 2 + (S - prior.sup) ** 2), sq = 0, n = 0;
    if (t.ah) { const e = effectiveProb(ahDistribution(m, 'home', t.ah.homeHcp)) - t.ah.pHome; cost += weights.ah * e * e; sq += e * e; n++; }
    if (t.ou) { const e = effectiveProb(ouDistribution(m, 'over', t.ou.line)) - t.ou.pOver; cost += weights.ou * e * e; sq += e * e; n++; }
    if (t.x2) {
      const o = outcome1x2(m);
      const es = [o.home - t.x2.probs[0], o.draw - t.x2.probs[1], o.away - t.x2.probs[2]];
      for (const e of es) { cost += (weights.x2 / 3) * e * e; sq += e * e; n++; }
    }
    return { cost, sq, n };
  };

  let best = { T: prior.total, S: prior.sup, c: Infinity };
  for (let T = 0.6; T <= 6.6; T += 0.1)
    for (let S = -3.6; S <= 3.6; S += 0.2) {
      const r = evalAt(T, S);
      if (r.cost < best.c) best = { T, S, c: r.cost };
    }
  for (const [stepT, span] of [[0.02, 0.1], [0.004, 0.02], [0.001, 0.004]] as const) {
    const cT = best.T, cS = best.S;
    for (let T = cT - span; T <= cT + span + 1e-9; T += stepT)
      for (let S = cS - span * 2; S <= cS + span * 2 + 1e-9; S += stepT * 2) {
        const r = evalAt(T, S);
        if (r.cost < best.c) best = { T, S, c: r.cost };
      }
  }
  const fin = evalAt(best.T, best.S);
  return {
    lambdaHome: (best.T + best.S) / 2, lambdaAway: (best.T - best.S) / 2,
    rmse: fin.n ? Math.sqrt(fin.sq / fin.n) : 0, cost: fin.cost, used,
  };
}
