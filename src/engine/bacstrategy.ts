import { derivedRoad, type Res } from './baccarat';

/**
 * Pick-per-hand techniques. IMPORTANT: baccarat hands are independent, so none of these can be a real
 * predictor. They exist so the user can SEE their measured hit rate (on their own shoes and on simulated shoes)
 * next to the ~50% chance baseline. Every technique is deterministic and uses only hands before the one it picks.
 */
export type Tech = 'banker' | 'follow' | 'chop' | 'majority' | 'antidragon' | 'bigeye' | 'small' | 'cockroach' | 'cards';
export const TECHS: Tech[] = ['banker', 'follow', 'chop', 'majority', 'antidragon', 'bigeye', 'small', 'cockroach', 'cards'];
export const TECH_TH: Record<Tech, string> = {
  banker: 'เจ้ามือล้วน (ฐานทฤษฎี)', follow: 'ตามมังกร (ซ้ำตาก่อน)', chop: 'สลับสี (ปิงปอง)', majority: 'ข้างที่ออกบ่อยใน 10 ตา',
  antidragon: 'สวนมังกร (ออกซ้ำ ≥3 ตา แล้วสวน)', bigeye: 'Big Eye Boy (หาสีแดง)', small: 'Small Road (หาสีแดง)', cockroach: 'Cockroach (หาสีแดง)', cards: 'เค้าไพ่ที่เหลือ',
};
type BP = 'B' | 'P';
const nb = (seq: Res[]) => seq.filter((x) => x === 'B' || x === 'P') as BP[];
const marks = (seq: Res[], k: 1 | 2 | 3) => { const r = derivedRoad(seq, k); const n = r.cols.reduce((s, c) => s + c.length, 0); const last = r.cols.length ? r.cols[r.cols.length - 1][r.cols[r.cols.length - 1].length - 1] : null; return { n, last }; };

/** Road techniques: choose the side whose result would add a RED mark (the pattern "continuing"). Abstains when neither/both do. */
function roadPick(seq: Res[], k: 1 | 2 | 3): BP | null {
  const b = marks([...seq, 'B'], k), p = marks([...seq, 'P'], k), cur = marks(seq, k);
  const bRed = b.n > cur.n && b.last === 'R', pRed = p.n > cur.n && p.last === 'R';
  return bRed && !pRed ? 'B' : pRed && !bRed ? 'P' : null;
}

/** `pBanker` (Banker share among Banker+Player, from the remaining cards) only feeds the 'cards' technique. */
export function techPick(seq: Res[], t: Tech, pBanker: number | null = null): BP | null {
  const h = nb(seq), last = h[h.length - 1];
  switch (t) {
    case 'banker': return 'B';
    case 'cards': return pBanker === null ? 'B' : pBanker >= 0.5 ? 'B' : 'P';
    case 'follow': return last ?? null;
    case 'chop': return last ? (last === 'B' ? 'P' : 'B') : null;
    case 'majority': { if (!h.length) return null; const w = h.slice(-10); const b = w.filter((x) => x === 'B').length; return b * 2 === w.length ? last! : b * 2 > w.length ? 'B' : 'P'; }
    case 'antidragon': { if (!last) return null; let run = 0; for (let i = h.length - 1; i >= 0 && h[i] === last; i--) run++; return run >= 3 ? (last === 'B' ? 'P' : 'B') : last; }
    case 'bigeye': return roadPick(seq, 1);
    case 'small': return roadPick(seq, 2);
    case 'cockroach': return roadPick(seq, 3);
  }
}

export interface TechScore { hits: number; misses: number; abstain: number; rate: number | null }
/** Walk-forward replay over one or more shoes (each shoe is replayed separately). Ties are pushes. A technique that abstains is not scored. */
export function scoreTech(shoes: Res[][], t: Tech): TechScore {
  let hits = 0, misses = 0, abstain = 0;
  for (const seq of shoes) for (let i = 0; i < seq.length; i++) {
    const r = seq[i]; if (r === 'T') continue;
    const p = techPick(seq.slice(0, i), t); if (p === null) { abstain++; continue; }
    if (p === r) hits++; else misses++;
  }
  return { hits, misses, abstain, rate: hits + misses ? hits / (hits + misses) : null };
}

export interface Consensus { pick: BP; votesB: number; votesP: number; voters: number; agree: number; picks: Record<Tech, BP | null>; scores: Record<Tech, TechScore>; weights: Record<Tech, number>; note: string }
/**
 * Weighted vote: every technique votes with weight = its smoothed walk-forward hit rate on the user's own shoes
 * (Laplace-smoothed toward 0.5, so with little data every weight is ~0.5 and it is a plain majority vote).
 * Exact ties fall back to Banker (lowest house edge).
 */
export function consensus(history: Res[][], current: Res[], pBanker: number | null): Consensus {
  const shoes = [...history, current];
  const picks = {} as Record<Tech, BP | null>, scores = {} as Record<Tech, TechScore>, weights = {} as Record<Tech, number>;
  let vb = 0, vp = 0, voters = 0;
  for (const t of TECHS) {
    picks[t] = techPick(current, t, pBanker); scores[t] = scoreTech(shoes, t);
    const s = scores[t]; weights[t] = (s.hits + 5) / (s.hits + s.misses + 10);
    if (picks[t] === 'B') { vb += weights[t]; voters++; } else if (picks[t] === 'P') { vp += weights[t]; voters++; }
  }
  const pick: BP = vb >= vp ? 'B' : 'P';
  const agree = TECHS.filter((t) => picks[t] === pick).length;
  return { pick, votesB: vb, votesP: vp, voters, agree, picks, scores, weights,
    note: 'ฉันทามติคือการโหวตถ่วงน้ำหนักตามความแม่นย้อนหลังของแต่ละเทคนิคบนข้อมูลของคุณเอง ไม่ใช่ความน่าจะเป็นของตาถัดไป' };
}

// ------------------------------------------------------------------ real dealing simulator (for honest backtests)
export function mulberry32(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const val = (rank: number) => (rank >= 10 ? 0 : rank); // rank 1..13 -> A=1 .. 9, 10/J/Q/K = 0 (rank 10..13)
/** Standard punto banco tableau. Returns B/P/T. */
export function dealHand(next: () => number): Res {
  const p = [next(), next()], b = [next(), next()];
  const tot = (c: number[]) => c.reduce((s, x) => s + x, 0) % 10;
  let pt = tot(p), bt = tot(b);
  if (pt >= 8 || bt >= 8) return pt > bt ? 'P' : bt > pt ? 'B' : 'T';
  let p3: number | null = null;
  if (pt <= 5) { p3 = next(); p.push(p3); pt = tot(p); }
  if (p3 === null) { if (bt <= 5) { b.push(next()); bt = tot(b); } }
  else {
    const d = p3;
    const draw = bt <= 2 || (bt === 3 && d !== 8) || (bt === 4 && d >= 2 && d <= 7) || (bt === 5 && d >= 4 && d <= 7) || (bt === 6 && (d === 6 || d === 7));
    if (draw) { b.push(next()); bt = tot(b); }
  }
  return pt > bt ? 'P' : bt > pt ? 'B' : 'T';
}
export function simulateShoe(rng: () => number, decks = 8): Res[] {
  const cards: number[] = []; for (let d = 0; d < decks * 4; d++) for (let r = 1; r <= 13; r++) cards.push(val(r));
  for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
  const cut = 16 + Math.floor(rng() * 8); let pos = 0; const out: Res[] = [];
  const next = () => cards[pos++];
  while (cards.length - pos > cut) out.push(dealHand(next));
  return out;
}
export function backtestSimulated(nShoes: number, seed = 12345, decks = 8) {
  const rng = mulberry32(seed); const shoes: Res[][] = []; for (let i = 0; i < nShoes; i++) shoes.push(simulateShoe(rng, decks));
  const all = shoes.flat(); const n = all.length;
  const freq = { B: all.filter((x) => x === 'B').length / n, P: all.filter((x) => x === 'P').length / n, T: all.filter((x) => x === 'T').length / n };
  const scores = {} as Record<Tech, TechScore>; for (const t of TECHS) scores[t] = scoreTech(shoes, t);
  return { shoes: nShoes, hands: n, freq, scores };
}
