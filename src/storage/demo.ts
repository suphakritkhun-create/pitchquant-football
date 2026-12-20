/**
 * Synthetic demo data. Fictional teams, generated numbers – always flagged isDemo and never presented as real.
 * Markets are derived from a hidden "true" goal rate plus noise and a bookmaker margin; actual scores are
 * sampled from that hidden rate (NOT from the model's output), so the sample is not calibrated by construction.
 */
import { analyse } from '../engine/model';
import { emptyInput } from '../engine/defaults';
import { effectiveProb, ahDistribution, ouDistribution } from '../engine/markets';
import { outcome1x2, scoreMatrix } from '../engine/poisson';
import { emptyTeam, validateInput } from '../engine/stats';
import { autoSettle, newBets, type PredictionRecord } from '../engine/settlement';
import type { FormLetter, MatchInput, TeamStats } from '../engine/types';
import { uid } from './index';

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const poisson = (r: () => number, l: number) => { let k = 0, p = 1; const L = Math.exp(-l); do { k++; p *= r(); } while (p > L); return k - 1; };

const TEAMS = ['สโมสรตัวอย่าง เอ', 'สโมสรตัวอย่าง บี', 'สโมสรตัวอย่าง ซี', 'สโมสรตัวอย่าง ดี', 'สโมสรตัวอย่าง อี', 'สโมสรตัวอย่าง เอฟ', 'สโมสรตัวอย่าง จี', 'สโมสรตัวอย่าง เอช', 'สโมสรตัวอย่าง ไอ', 'สโมสรตัวอย่าง เจ', 'สโมสรตัวอย่าง เค', 'สโมสรตัวอย่าง แอล'];
const LEAGUES = ['ลีกตัวอย่าง A', 'ลีกตัวอย่าง B'];

function team(r: () => number, lf: number, la: number, homeSide: boolean, pwin: number): TeamStats {
  const played = 14 + Math.floor(r() * 10);
  const wins = Math.round(played * Math.min(0.75, Math.max(0.12, pwin + (r() - 0.5) * 0.12)));
  const draws = Math.min(played - wins, Math.round(played * (0.2 + r() * 0.1)));
  const losses = played - wins - draws;
  const gf = Math.max(wins, Math.round(lf * played * (0.9 + r() * 0.2)));
  const ga = Math.max(losses, Math.round(la * played * (0.9 + r() * 0.2)));
  const letters: FormLetter[] = [];
  for (let i = 0; i < 5; i++) { const x = r(); letters.push(x < pwin ? 'W' : x < pwin + 0.25 ? 'D' : 'L'); }
  const vw = Math.floor(wins * (homeSide ? 0.6 : 0.4)), vd = Math.floor(draws * 0.5), vl = Math.floor(losses * (homeSide ? 0.4 : 0.6));
  return {
    ...emptyTeam(), played, wins, draws, losses, gf, ga, venueW: vw, venueD: vd, venueL: vl, form: letters,
    cleanSheets: Math.min(wins + draws, Math.round(played * 0.25)), failedToScore: Math.min(draws + losses, Math.round(played * 0.2)),
  };
}

function price(p: number, overround: number, noise: number, r: () => number): number {
  const q = Math.min(0.95, Math.max(0.05, p + (r() - 0.5) * noise));
  return Math.round((1 / (q * overround)) * 100) / 100;
}

export function demoMatch(i: number, seed = 1): { input: MatchInput; score: [number, number] } {
  const r = rng(seed * 1000 + i * 17 + 3);
  const lh = 0.9 + r() * 1.5, la = 0.6 + r() * 1.1;
  const m = scoreMatrix(lh, la, -0.05, 12), o = outcome1x2(m);
  const inp = emptyInput();
  const h = TEAMS[(i * 2) % TEAMS.length], a = TEAMS[(i * 2 + 1 + Math.floor(i / 6)) % TEAMS.length];
  inp.info = { home: h, away: a === h ? 'สโมสรตัวอย่าง เอ็ม' : a, league: LEAGUES[i % 2], date: '', time: ['15:00', '17:30', '20:00'][i % 3], status: 'upcoming', notes: 'แมตช์สมมติ – ทีมสมมติและตัวเลขที่สร้างขึ้น ไม่ใช่ข้อมูลจริง' };
  inp.homeStats = team(r, lh, la, true, o.home);
  inp.awayStats = team(r, la, lh, false, o.away);
  // Asian handicap
  let best = 0, gap = 9;
  for (let x = -2.5; x <= 2.5; x += 0.25) { const g = Math.abs(effectiveProb(ahDistribution(m, 'home', x)) - 0.5); if (g < gap) { gap = g; best = x; } }
  const favorite = best <= 0 ? 'home' : 'away', line = Math.abs(best);
  const pFav = effectiveProb(ahDistribution(m, favorite, -line));
  inp.ah = {
    format: 'decimal',
    opening: { line: Math.max(0, line + (r() < 0.3 ? 0.25 : 0)), favorite, favOdds: price(pFav, 1.05, 0.03, r), dogOdds: price(1 - pFav, 1.05, 0.03, r) },
    current: { line, favorite, favOdds: price(pFav, 1.05, 0.04, r), dogOdds: price(1 - pFav, 1.05, 0.04, r) },
  };
  let gl = 2.5; gap = 9;
  for (let x = 1.5; x <= 4; x += 0.25) { const g = Math.abs(effectiveProb(ouDistribution(m, 'over', x)) - 0.5); if (g < gap) { gap = g; gl = x; } }
  const pOv = effectiveProb(ouDistribution(m, 'over', gl));
  inp.ou = {
    format: 'decimal',
    opening: { line: gl, over: price(pOv, 1.05, 0.03, r), under: price(1 - pOv, 1.05, 0.03, r) },
    current: { line: gl, over: price(pOv, 1.05, 0.05, r), under: price(1 - pOv, 1.05, 0.05, r) },
  };
  inp.x2 = {
    format: 'decimal',
    opening: { home: price(o.home, 1.06, 0.03, r), draw: price(o.draw, 1.06, 0.02, r), away: price(o.away, 1.06, 0.03, r) },
    current: { home: price(o.home, 1.06, 0.04, r), draw: price(o.draw, 1.06, 0.03, r), away: price(o.away, 1.06, 0.04, r) },
  };
  return { input: inp, score: [poisson(r, lh), poisson(r, la)] };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export function buildDemoRecords(count = 14, pendingCount = 4): PredictionRecord[] {
  const out: PredictionRecord[] = [];
  const now = Date.now();
  for (let i = 0; i < count; i++) {
    const { input, score } = demoMatch(i);
    const pending = i >= count - pendingCount;
    const day = pending ? i - (count - pendingCount) + 1 : -(count - pendingCount - i) * 3;
    input.info.date = ymd(new Date(now + day * 86400000));
    input.info.status = pending ? 'upcoming' : 'finished';
    if (validateInput(input).length) continue;
    const analysis = analyse(input);
    const created = new Date(now + (pending ? -3600000 : day * 86400000 - 86400000)).toISOString();
    out.push(autoSettle({
      id: uid(), createdAt: created, updatedAt: created, isDemo: true, input, analysis,
      score: pending ? { home: null, away: null } : { home: score[0], away: score[1] }, bets: newBets(analysis),
    }));
  }
  return out;
}

/** Fictional filled-in form so users can see the tool working without typing. */
export function exampleInput(): MatchInput {
  const { input } = demoMatch(2, 7);
  input.info.date = ymd(new Date(Date.now() + 86400000));
  input.info.notes = 'ข้อมูลตัวอย่าง – ทีมสมมติและตัวเลขที่สร้างขึ้น';
  input.h2h.played = true;
  const base = new Date();
  input.h2h.matches = [
    { date: ymd(new Date(base.getTime() - 120 * 86400000)), home: 'home', hg: 2, ag: 1 },
    { date: ymd(new Date(base.getTime() - 300 * 86400000)), home: 'away', hg: 1, ag: 1 },
    { date: ymd(new Date(base.getTime() - 520 * 86400000)), home: 'home', hg: 3, ag: 0 },
    { date: ymd(new Date(base.getTime() - 800 * 86400000)), home: 'away', hg: 2, ag: 2 },
    { date: ymd(new Date(base.getTime() - 1100 * 86400000)), home: 'home', hg: 0, ag: 1 },
  ];
  return input;
}
