/**
 * The prediction engine.
 *
 *  1. Stats model   – attack/defence strengths (shrunk toward the mean), home advantage, form, venue, optional xG.
 *  2. H2H model     – recency-weighted average goals of each side in past meetings (small weight, shrunk by sample size).
 *  3. Market model  – ONE (λh, λa) pair fitted jointly to the margin-free AH, O/U and 1X2 prices.
 *  The three goal expectations are blended geometrically with configurable weights, a Dixon-Coles
 *  score matrix is built, and every probability (AH outcome split, O/U, 1X2, BTTS ...) is read from that
 *  single matrix – so all outputs are mutually consistent.
 *
 *  Estimated probability (model output) and Model confidence (data reliability / agreement / precision)
 *  are computed separately and are never interchangeable.
 */
import { DEFAULT_CONFIG, type ModelConfig } from './config';
import { fmtPct, signedLabel } from './odds';
import { TIER_TH } from '../i18n/th';
import {
  analyseAH, analyseOU, analyseX2, fitMarkets,
  type AHMovement, type MarketFit, type MarketTargets, type OUMovement, type X2Movement,
} from './marketAnalysis';
import {
  ahDistribution, effectiveProb, expectedValue, fairOdds, isQuarterLine, isWholeLine, ouDistribution,
} from './markets';
import { estimateHomeAdvantage } from './hybrid/homeadv';
import { fillOpponentStrength } from './hybrid/oppstrength';
import { bttsProb, outcome1x2, scoreMatrix, topScores, totalDistribution } from './poisson';
import { deriveTeam, summarizeH2H, teamUsable, validateInput, type DerivedTeam, type H2HSummary } from './stats';
import type { Dist5, MatchInput, Risk, Side, Tier } from './types';
import { buildHybrid, MODEL_VERSION_V1, type HybridContext, type HybridMeta } from './hybrid/blend';

export interface Explanation { factor: string; text: string }

export interface PickBase {
  odds: number;
  dist: Dist5;
  effProb: number;
  probRange: [number, number];
  ev: number;
  evRange: [number, number];
  confidence: number;
  confidenceLabel: 'High' | 'Medium' | 'Low';
  risk: Risk;
  tier: Tier;
  fairOdds: number | null;
  /** Margin-free market probability of the same selection, when available (for benchmarking). */
  marketProb: number | null;
  movementAgainst: boolean;
  explanation: Explanation[];
}
export interface AHPick extends PickBase {
  side: Side; team: string; hcp: number; hcpLabel: string;
  other: { side: Side; team: string; hcp: number; effProb: number; ev: number; dist: Dist5; odds: number };
}
export interface OUPick extends PickBase {
  side: 'over' | 'under'; line: number; expectedTotal: number; marketTotal: number | null;
  pOver: number; pUnder: number; quarter: boolean; whole: boolean;
  other: { side: 'over' | 'under'; effProb: number; ev: number; dist: Dist5; odds: number };
}

export interface DataQuality {
  score: number; limited: boolean; missing: string[]; warnings: string[];
  components: { label: string; weight: number; have: number }[];
}

export interface Analysis {
  version: 1 | 2;
  /** First-half analysis (separate from full-time), attached by the app after analyse(). */
  fh?: import('./firstHalf').FhAnalysis | null;
  /** 'pitchquant-1.0' (original engine, also when absent) or 'hybrid-2.0'. Stored with every prediction. */
  modelVersion?: string;
  /** Present only for hybrid predictions: component reports, effective weights, data class. */
  hybrid?: HybridMeta;
  generatedAt: string;
  config: ModelConfig;
  teams: { home: DerivedTeam; away: DerivedTeam; mu: number | null; attackHome: number | null; defenceHome: number | null; attackAway: number | null; defenceAway: number | null };
  h2h: H2HSummary | null;
  ahMove: AHMovement; ouMove: OUMovement; x2Move: X2Movement;
  lambda: { home: number; away: number; total: number; supremacy: number; components: { name: string; home: number; away: number; weight: number }[] };
  marketFit: MarketFit | null;
  model1x2: { home: number; draw: number; away: number };
  btts: number;
  totalDist: number[];
  topScores: { home: number; away: number; p: number }[];
  fairLines: { ahHome: number; goals: number };
  quality: DataQuality;
  uncertainty: number;
  agreement: number | null;
  ah: AHPick | null;
  ou: OUPick | null;
  final: { tier: Tier; stronger: 'ah' | 'ou' | 'none'; evAH: number | null; evOU: number | null; reliability: number; reliabilityLabel: string; text: string; warnings: string[] };
}

export class InsufficientDataError extends Error {}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const TIER_RANK: Record<Tier, number> = { 'INSUFFICIENT DATA': -1, 'NO BET': 0, 'LOW VALUE': 1, 'MODERATE VALUE': 2, 'STRONG VALUE': 3 };

// ------------------------------------------------------------------ stats model

export interface StatsComp { home: number; away: number; mu: number; attackHome: number; defenceHome: number; attackAway: number; defenceAway: number; formHome: number; formAway: number }

function statsComponent(dh: DerivedTeam, da: DerivedTeam, cfg: ModelConfig): StatsComp | null {
  if (!teamUsable(dh) || !teamUsable(da)) return null;
  const blend = (gf: number, xg: number | null) => (xg !== null ? (1 - cfg.xgWeight) * gf + cfg.xgWeight * xg : gf);
  const hF = blend(dh.gfPm!, dh.xg), hA = blend(dh.gaPm!, dh.xga), aF = blend(da.gfPm!, da.xg), aA = blend(da.gaPm!, da.xga);
  const mu = (hF + hA + aF + aA) / 4;
  if (mu <= 0) return null;
  const shrink = (rate: number, n: number) => (rate * n + cfg.shrinkK * mu) / (n + cfg.shrinkK);
  const attackHome = shrink(hF, dh.played!) / mu, defenceHome = shrink(hA, dh.played!) / mu;
  const attackAway = shrink(aF, da.played!) / mu, defenceAway = shrink(aA, da.played!) / mu;
  const venueF = (d: DerivedTeam) =>
    d.venuePlayed >= 3 && d.venuePpg !== null && d.ppg !== null ? 1 + cfg.venueWeight * clamp((d.venuePpg - d.ppg) / 1.5, -1, 1) : 1;
  const formM = (d: DerivedTeam) => (d.formRating !== null ? 1 + cfg.formWeight * (2 * d.formRating - 1) : 1);
  const ha = Math.sqrt(cfg.homeAdvantage);
  const formHome = formM(dh), formAway = formM(da);
  return {
    mu, attackHome, defenceHome, attackAway, defenceAway, formHome, formAway,
    home: mu * attackHome * defenceAway * ha * formHome * venueF(dh),
    away: (mu * attackAway * defenceHome * formAway * venueF(da)) / ha,
  };
}

// --------------------------------------------------------------- data quality

const dataQualityScore = (inp: MatchInput, dh: DerivedTeam, da: DerivedTeam, h2h: H2HSummary | null, flags: { ah: boolean; ou: boolean; x2: boolean; open: number }) => dataQuality(inp, dh, da, h2h, flags).score;

function dataQuality(inp: MatchInput, dh: DerivedTeam, da: DerivedTeam, h2h: H2HSummary | null, flags: { ah: boolean; ou: boolean; x2: boolean; open: number }): DataQuality {
  const comps: DataQuality['components'] = [];
  const add = (label: string, weight: number, have: number, missing?: string) => comps.push({ label, weight, have: clamp(have, 0, 1) }), miss: string[] = [];
  const team = (d: DerivedTeam) => (teamUsable(d) ? (0.5 + 0.5 * Math.min(1, d.played! / 12)) * (0.7 + 0.3 * d.completeness) : 0.3 * d.completeness);
  add('สถิติทีมเจ้าบ้าน', 0.17, team(dh));
  add('สถิติทีมเยือน', 0.17, team(da));
  add('ฟอร์ม 5 นัดหลังสุด', 0.06, (dh.formCount + da.formCount) / 10);
  add('ผลงานในบ้าน/นอกบ้าน', 0.05, (Math.min(1, dh.venuePlayed / 5) + Math.min(1, da.venuePlayed / 5)) / 2);
  add('สถิติการพบกัน', 0.08, h2h ? Math.min(1, h2h.n / 5) : 0);
  add('ราคาต่อรองปัจจุบัน', 0.15, flags.ah ? 1 : 0);
  add('ราคาสูง/ต่ำปัจจุบัน', 0.15, flags.ou ? 1 : 0);
  add('ราคา 1X2 ปัจจุบัน', 0.12, flags.x2 ? 1 : 0);
  add('ราคาเปิด (ใช้ดูการเคลื่อนไหว)', 0.03, flags.open / 3);
  add('ค่าประตูคาดหวัง (xG/xGA)', 0.02, ((dh.xg !== null ? 1 : 0) + (dh.xga !== null ? 1 : 0) + (da.xg !== null ? 1 : 0) + (da.xga !== null ? 1 : 0)) / 4);
  const score = comps.reduce((a, c) => a + c.weight * c.have, 0);
  for (const c of comps) if (c.have < 0.5) miss.push(c.label + (c.have === 0 ? ' – ไม่ได้กรอก' : ' – กรอกไม่ครบ'));
  const warnings: string[] = [];
  if (!teamUsable(dh) || !teamUsable(da)) warnings.push('สถิติทีมไม่ครบ โมเดลสถิติจึงใช้ข้อมูลของทีมใดทีมหนึ่งหรือทั้งสองทีมไม่ได้');
  if (dh.played !== null && dh.played < 8) warnings.push(`ตัวอย่างของทีมเจ้าบ้านน้อย (${dh.played} นัด) ค่าอัตราจึงถูกดึงเข้าหาค่าเฉลี่ย`);
  if (da.played !== null && da.played < 8) warnings.push(`ตัวอย่างของทีมเยือนน้อย (${da.played} นัด) ค่าอัตราจึงถูกดึงเข้าหาค่าเฉลี่ย`);
  if (!flags.ah && !flags.ou && !flags.x2) warnings.push('ไม่ได้กรอกตลาดราคาที่ครบถ้วน จึงไม่มีการเทียบกับตลาดและไม่มีการประเมินความคุ้มค่าจากราคา');
  void inp;
  return { score, limited: score < 0.5, missing: miss, warnings, components: comps };
}

// -------------------------------------------------------------------- helpers

function tierFor(ev: number, conf: number, evLow: number, dq: number, cfg: ModelConfig): Tier {
  const t = cfg.tiers;
  let tier: Tier = 'NO BET';
  if (ev >= t.strongEv && conf >= t.strongConf) tier = 'STRONG VALUE';
  else if (ev >= t.moderateEv && conf >= t.moderateConf) tier = 'MODERATE VALUE';
  else if (ev >= t.lowEv) tier = 'LOW VALUE';
  if (dq < 0.4 && TIER_RANK[tier] > 1) tier = 'LOW VALUE';
  if (evLow < 0 && tier === 'STRONG VALUE') tier = 'MODERATE VALUE';
  if (evLow < -0.1 && tier === 'MODERATE VALUE') tier = 'LOW VALUE';
  return tier;
}
const riskFor = (conf: number, p: number): Risk => (conf >= 70 && p >= 0.55 ? 'Low' : conf >= 50 && p >= 0.46 ? 'Medium' : 'High');
const confLabel = (c: number): 'High' | 'Medium' | 'Low' => (c >= 70 ? 'High' : c >= 50 ? 'Medium' : 'Low');

function scan<T>(lh: number, la: number, sigma: number, cfg: ModelConfig, f: (m: number[][]) => T[]): T[][] {
  const out: T[][] = [];
  for (const a of [1 - sigma, 1, 1 + sigma])
    for (const b of [1 - sigma, 1, 1 + sigma]) out.push(f(scoreMatrix(lh * a, la * b, cfg.rho, cfg.maxGoals)));
  return out;
}

// ------------------------------------------------------------------- analyse

export function analyse(inp: MatchInput, cfg0: ModelConfig = DEFAULT_CONFIG, now: Date = new Date(), hybrid?: HybridContext): Analysis {
  let cfg = cfg0;
  const errs = validateInput(inp);
  if (errs.length) throw new InsufficientDataError(errs.join(' '));
  const home = inp.info.home.trim(), away = inp.info.away.trim();
  const dh = deriveTeam(inp.homeStats), da = deriveTeam(inp.awayStats);
  const h2h = summarizeH2H(inp.h2h, inp.info.date || null, cfg.h2hHalfLifeYears);
  const ahMove = analyseAH(inp.ah, home, away, cfg.devig);
  const ouMove = analyseOU(inp.ou, cfg.devig);
  const x2Move = analyseX2(inp.x2, home, away, cfg.devig);
  const ahC = ahMove.current, ouC = ouMove.current, x2C = x2Move.current;

  // Hybrid mode: form is a separate component (no double counting) and Dixon-Coles is used only with enough matches.
  let haInfo: ReturnType<typeof estimateHomeAdvantage> | undefined;
  let oppInfo: { home: ReturnType<typeof fillOpponentStrength>; away: ReturnType<typeof fillOpponentStrength> } | undefined;
  let inpH = inp;
  let dcNote = { applied: cfg.rho !== 0, reason: 'ใช้ค่าปรับ Dixon-Coles ตามค่าตั้งต้น' };
  if (hybrid) {
    const enough = (dh.played ?? 0) >= 10 && (da.played ?? 0) >= 10;
    dcNote = enough ? { applied: cfg.rho !== 0, reason: 'ทั้งสองทีมมีข้อมูลตั้งแต่ 10 นัด จึงใช้ค่าปรับ Dixon-Coles' } : { applied: false, reason: 'ข้อมูลไม่ถึง 10 นัดต่อทีม จึงไม่ใช้ค่าปรับ Dixon-Coles (ใช้ Poisson อิสระ)' };
    cfg = { ...cfg, formWeight: 0, rho: enough ? cfg.rho : 0 };
    // Data-driven upgrades (only from the user's own results, shrunk toward defaults):
    haInfo = estimateHomeAdvantage(hybrid.history, inp.info.date || '', cfg.homeAdvantage);
    cfg = { ...cfg, homeAdvantage: haInfo.value };
    const fh = fillOpponentStrength(inp.recent?.home, hybrid.history, inp.info.date || ''), fa = fillOpponentStrength(inp.recent?.away, hybrid.history, inp.info.date || '');
    oppInfo = { home: fh, away: fa };
    if (inp.recent && (fh.filled || fa.filled)) inpH = { ...inp, recent: { home: fh.recent, away: fa.recent } };
  }
  const stats = statsComponent(dh, da, cfg);
  if (!stats && !ahC && !ouC && !x2C)
    throw new InsufficientDataError('ข้อมูลไม่เพียงพอสำหรับการวิเคราะห์: กรุณากรอกสถิติทีม (จำนวนนัด ประตูได้/เสีย) ของทั้งสองทีม และ/หรือราคาตลาดปัจจุบันที่ครบอย่างน้อยหนึ่งตลาด');

  const targets: MarketTargets = {};
  if (ahC) targets.ah = { homeHcp: ahC.homeHcp, pHome: ahC.pHome };
  if (ouC) targets.ou = { line: ouC.line, pOver: ouC.pOver };
  if (x2C) targets.x2 = { probs: x2C.probs };
  const prior = stats ? { total: stats.home + stats.away, sup: stats.home - stats.away } : { total: 2.6, sup: 0.3 };
  const fit = fitMarkets(targets, cfg.marketFit, cfg.rho, cfg.maxGoals, prior);

  // ---- blend goal expectations (geometric, weights renormalised over available sources)
  const comps: { name: string; home: number; away: number; weight: number }[] = [];
  if (stats) comps.push({ name: 'สถิติทีม', home: stats.home, away: stats.away, weight: cfg.weights.stats });
  if (h2h) comps.push({ name: 'สถิติการพบกัน', home: Math.max(0.15, h2h.weightedGoalsHomeTeam), away: Math.max(0.15, h2h.weightedGoalsAwayTeam), weight: cfg.weights.h2h * (h2h.effectiveN / (h2h.effectiveN + 3)) });
  if (fit) comps.push({ name: 'ราคาตลาด', home: fit.lambdaHome, away: fit.lambdaAway, weight: cfg.weights.market });
  let hyb: HybridMeta | undefined;
  if (hybrid) {
    const b = buildHybrid({ inp: inpH, stats, h2h, fit, qualityScore: dataQualityScore(inp, dh, da, h2h, { ah: !!ahC, ou: !!ouC, x2: !!x2C, open: [ahMove.opening, ouMove.opening, x2Move.opening].filter(Boolean).length }), hasX2: !!x2C, homeAdvantage: cfg.homeAdvantage, formWeight: cfg0.formWeight, rho: cfg.rho, maxGoals: cfg.maxGoals, ctx: hybrid, dcNote });
    comps.length = 0; comps.push(...b.comps); hyb = b.meta;
    hyb.homeAdvantage = haInfo; if (oppInfo) hyb.oppStrength = { home: { filled: oppInfo.home.filled, manual: oppInfo.home.manual, unknown: oppInfo.home.unknown }, away: { filled: oppInfo.away.filled, manual: oppInfo.away.manual, unknown: oppInfo.away.unknown } };
    if (!comps.length) throw new InsufficientDataError('ข้อมูลไม่เพียงพอสำหรับโมเดลใด ๆ');
  }
  const wsum = comps.reduce((a, c) => a + c.weight, 0);
  for (const c of comps) c.weight /= wsum;
  const lh = Math.exp(comps.reduce((a, c) => a + c.weight * Math.log(c.home), 0));
  const la = Math.exp(comps.reduce((a, c) => a + c.weight * Math.log(c.away), 0));

  const matrix = scoreMatrix(lh, la, cfg.rho, cfg.maxGoals);
  const model1x2 = outcome1x2(matrix);

  // ---- agreement between independent sources (stats vs market)
  let agreement: number | null = null, disagree = 0;
  if (stats && fit) {
    const dTotal = Math.abs(Math.log((stats.home + stats.away) / (fit.lambdaHome + fit.lambdaAway)));
    const dSup = Math.abs(stats.home - stats.away - (fit.lambdaHome - fit.lambdaAway)) / Math.max(1, fit.lambdaHome + fit.lambdaAway);
    disagree = 2 * dTotal + 1.5 * dSup;
    agreement = Math.exp(-disagree);
  }

  const quality = dataQuality(inp, dh, da, h2h, {
    ah: !!ahC, ou: !!ouC, x2: !!x2C, open: [ahMove.opening, ouMove.opening, x2Move.opening].filter(Boolean).length,
  });
  const warnings = [...quality.warnings];
  if (fit && fit.rmse > 0.05) warnings.push(`ราคาตลาดที่กรอกไม่สอดคล้องกันทั้งหมด (ความคลาดเคลื่อน ${(fit.rmse * 100).toFixed(1)} จุดเปอร์เซ็นต์) กรุณาตรวจสอบราคาและเส้นราคา`);
  if (agreement !== null && agreement < 0.4) warnings.push('สถิติทีมและราคาตลาดให้ค่าประตูคาดหมายต่างกันมาก กรุณาตรวจสอบข้อมูลที่กรอกก่อนนำผลนี้ไปใช้');

  const confCap = hyb ? hyb.confidenceCap : 95;
  const sigma = clamp(0.06 + 0.14 * (1 - quality.score) + 0.3 * Math.min(0.2, disagree), 0.06, 0.28);

  // ---- Asian handicap pick
  let ah: AHPick | null = null;
  if (ahC) {
    const sides: Side[] = ['home', 'away'];
    const ev = sides.map((s) => {
      const hcp = s === 'home' ? ahC.homeHcp : -ahC.homeHcp;
      const odds = s === 'home' ? (ahC.favorite === 'home' ? ahC.favDec : ahC.dogDec) : ahC.favorite === 'away' ? ahC.favDec : ahC.dogDec;
      const dist = ahDistribution(matrix, s, hcp);
      return { s, hcp, odds, dist, p: effectiveProb(dist), ev: expectedValue(dist, odds) };
    });
    const best = ev[0].ev >= ev[1].ev ? ev[0] : ev[1], other = best === ev[0] ? ev[1] : ev[0];
    const grid = scan(lh, la, sigma, cfg, (m) => { const d = ahDistribution(m, best.s, best.hcp); return [effectiveProb(d), expectedValue(d, best.odds)]; });
    const ps = grid.map((g) => g[0]), evs = grid.map((g) => g[1]);
    const range: [number, number] = [Math.min(...ps), Math.max(...ps)];
    const evRange: [number, number] = [Math.min(...evs), Math.max(...evs)];
    const againstDir: 'home' | 'away' = best.s === 'home' ? 'away' : 'home';
    const movementAgainst = ahMove.direction === againstDir && Math.abs(ahMove.lineShiftTowardHome ?? 0) >= 0.25 - 1e-9;
    const conf = clamp(100 * (0.45 * quality.score + 0.3 * (agreement ?? 0.5) + 0.25 * (1 - Math.min(1, (range[1] - range[0]) / 0.3))) - (movementAgainst ? 5 : 0), 5, confCap);
    const tier = tierFor(best.ev, conf, evRange[0], quality.score, cfg);
    const team = best.s === 'home' ? home : away;
    ah = {
      side: best.s, team, hcp: best.hcp, hcpLabel: signedLabel(best.hcp), odds: best.odds, dist: best.dist, effProb: best.p,
      probRange: range, ev: best.ev, evRange, confidence: conf, confidenceLabel: confLabel(conf), risk: riskFor(conf, best.p), tier,
      fairOdds: fairOdds(best.dist), marketProb: best.s === 'home' ? ahC.pHome : ahC.pAway, movementAgainst, explanation: [],
      other: { side: other.s, team: other.s === 'home' ? home : away, hcp: other.hcp, effProb: other.p, ev: other.ev, dist: other.dist, odds: other.odds },
    };
  }

  // ---- Over/Under pick
  let ou: OUPick | null = null;
  if (ouC) {
    const mk = (s: 'over' | 'under') => {
      const dist = ouDistribution(matrix, s, ouC.line), odds = s === 'over' ? ouC.overDec : ouC.underDec;
      return { s, dist, odds, p: effectiveProb(dist), ev: expectedValue(dist, odds) };
    };
    const o = mk('over'), u = mk('under');
    const best = o.ev >= u.ev ? o : u, other = best === o ? u : o;
    const grid = scan(lh, la, sigma, cfg, (m) => { const d = ouDistribution(m, best.s, ouC.line); return [effectiveProb(d), expectedValue(d, best.odds)]; });
    const ps = grid.map((g) => g[0]), evs = grid.map((g) => g[1]);
    const range: [number, number] = [Math.min(...ps), Math.max(...ps)];
    const evRange: [number, number] = [Math.min(...evs), Math.max(...evs)];
    const againstDir = best.s === 'over' ? 'under' : 'over';
    const movementAgainst = ouMove.direction === againstDir;
    const conf = clamp(100 * (0.45 * quality.score + 0.3 * (agreement ?? 0.5) + 0.25 * (1 - Math.min(1, (range[1] - range[0]) / 0.3))) - (movementAgainst ? 5 : 0), 5, confCap);
    const tier = tierFor(best.ev, conf, evRange[0], quality.score, cfg);
    ou = {
      side: best.s, line: ouC.line, odds: best.odds, dist: best.dist, effProb: best.p, probRange: range, ev: best.ev, evRange,
      confidence: conf, confidenceLabel: confLabel(conf), risk: riskFor(conf, best.p), tier, fairOdds: fairOdds(best.dist),
      marketProb: best.s === 'over' ? ouC.pOver : ouC.pUnder, movementAgainst, expectedTotal: lh + la, marketTotal: ouC.expectedTotal,
      pOver: o.p, pUnder: u.p, quarter: isQuarterLine(ouC.line), whole: isWholeLine(ouC.line), explanation: [],
      other: { side: other.s, effProb: other.p, ev: other.ev, dist: other.dist, odds: other.odds },
    };
  }

  // ---- model-fair lines (informational)
  let fairAh = 0, bestGap = 9;
  for (let h = -4; h <= 4.001; h += 0.25) {
    const g = Math.abs(effectiveProb(ahDistribution(matrix, 'home', h)) - 0.5);
    if (g < bestGap - 1e-12) { bestGap = g; fairAh = h; }
  }
  let fairGoals = 2.5; bestGap = 9;
  for (let l = 0.5; l <= 5.001; l += 0.25) {
    const g = Math.abs(effectiveProb(ouDistribution(matrix, 'over', l)) - 0.5);
    if (g < bestGap - 1e-12) { bestGap = g; fairGoals = l; }
  }

  const analysis: Analysis = {
    version: hyb ? 2 : 1, modelVersion: hyb ? hyb.modelVersion : MODEL_VERSION_V1, hybrid: hyb, generatedAt: now.toISOString(), config: cfg,
    teams: stats
      ? { home: dh, away: da, mu: stats.mu, attackHome: stats.attackHome, defenceHome: stats.defenceHome, attackAway: stats.attackAway, defenceAway: stats.defenceAway }
      : { home: dh, away: da, mu: null, attackHome: null, defenceHome: null, attackAway: null, defenceAway: null },
    h2h, ahMove, ouMove, x2Move,
    lambda: { home: lh, away: la, total: lh + la, supremacy: lh - la, components: comps },
    marketFit: fit, model1x2, btts: bttsProb(matrix), totalDist: totalDistribution(matrix, 7), topScores: topScores(matrix, 5),
    fairLines: { ahHome: fairAh, goals: fairGoals },
    quality, uncertainty: sigma, agreement, ah, ou,
    final: { tier: 'NO BET', stronger: 'none', evAH: ah?.ev ?? null, evOU: ou?.ev ?? null, reliability: quality.score, reliabilityLabel: '', text: '', warnings },
  };

  // ---- explanations + final recommendation
  if (ah) ah.explanation = explainAH(analysis, inp);
  if (ou) ou.explanation = explainOU(analysis, inp);
  finalise(analysis);
  if (hyb?.dataClass === 'insufficient') {
    // The system is allowed (and expected) to reject a match when the evidence is too thin.
    for (const p of [analysis.ah, analysis.ou]) if (p) p.tier = 'INSUFFICIENT DATA';
    analysis.final.tier = 'INSUFFICIENT DATA'; analysis.final.stronger = 'none';
    analysis.final.text = 'ข้อมูลไม่เพียงพอสำหรับการประเมินที่เชื่อถือได้ ระบบจึงไม่ให้คำแนะนำสำหรับแมตช์นี้ กรุณาเพิ่มข้อมูลที่ขาด';
  }
  return analysis;
}

function finalise(a: Analysis) {
  const f = a.final;
  const ahT = a.ah?.tier ?? 'NO BET', ouT = a.ou?.tier ?? 'NO BET';
  f.tier = TIER_RANK[ahT] >= TIER_RANK[ouT] ? ahT : ouT;
  if (a.ah && a.ou) f.stronger = a.ah.ev === a.ou.ev ? 'none' : a.ah.ev > a.ou.ev ? 'ah' : 'ou';
  else f.stronger = a.ah ? 'ah' : a.ou ? 'ou' : 'none';
  if (f.tier === 'NO BET') f.stronger = 'none';
  f.reliabilityLabel = a.quality.score >= 0.75 ? 'ดี' : a.quality.score >= 0.5 ? 'ปานกลาง' : 'จำกัด';
  const sus = [a.ah, a.ou].some((p) => p && p.ev > a.config.suspiciousEv);
  if (sus) f.warnings.push(`ค่าคาดหวัง (EV) ที่เกิน ${(a.config.suspiciousEv * 100).toFixed(0)}% ผิดปกติ มักบ่งชี้ว่ากรอกข้อมูลผิดหรือราคาล้าสมัย มากกว่าจะเป็นความได้เปรียบจริง`);
  if (a.quality.limited) f.warnings.push('การวิเคราะห์นี้ใช้ข้อมูลจำกัด โปรดมองตัวเลขทั้งหมดเป็นเพียงค่าประมาณคร่าว ๆ');
  if (!a.ah && !a.ou) f.text = 'ไม่ได้กรอกตลาดราคา จึงให้คำแนะนำจากราคาไม่ได้ เส้นราคาที่เหมาะสมและความน่าจะเป็นด้านบนใช้เพื่อประกอบข้อมูลเท่านั้น';
  else if (f.tier === 'NO BET') f.text = 'โมเดลไม่พบค่าคาดหวังเชิงบวกที่เพียงพอที่ราคาปัจจุบัน จึงไม่แนะนำให้เล่น';
  else {
    const best = f.stronger === 'ou' ? 'สูง/ต่ำ' : 'ราคาต่อรอง';
    f.text = `${TIER_TH[f.tier]}: ตลาด${best}มีความได้เปรียบเชิงสถิติมากกว่า นี่คือการประเมินความน่าจะเป็น ไม่ใช่ผลที่รับประกันได้`;
  }
}

// -------------------------------------------------------------- explanations

const pp = (x: number) => `${(x * 100).toFixed(1)}%`;

function explainAH(a: Analysis, inp: MatchInput): Explanation[] {
  const home = inp.info.home, away = inp.info.away, p = a.ah!;
  const t = a.teams, e: Explanation[] = [];
  const na = 'ไม่มีข้อมูล';
  const fr = (d: DerivedTeam) => (d.formRating === null ? na : `${(d.formRating * 100).toFixed(0)}/100`);
  e.push({ factor: 'ฟอร์มล่าสุดของทีม', text: `คะแนนฟอร์มที่ให้น้ำหนักกับผลล่าสุด: ${home} ${fr(t.home)}, ${away} ${fr(t.away)} ฟอร์มปรับค่าประตูคาดหมายได้ไม่เกิน ±${(a.config.formWeight * 100).toFixed(0)}%` });
  const vp = (d: DerivedTeam) => (d.venuePpg === null ? na : d.venuePpg.toFixed(2));
  e.push({ factor: 'ผลงานเหย้า/เยือน', text: `${home} ได้ ${vp(t.home)} คะแนนต่อนัดเมื่อเล่นในบ้าน (เฉลี่ยรวม ${t.home.ppg?.toFixed(2) ?? na}) ส่วน ${away} ได้ ${vp(t.away)} คะแนนต่อนัดเมื่อเล่นเยือน (เฉลี่ยรวม ${t.away.ppg?.toFixed(2) ?? na}) ค่าความได้เปรียบเจ้าบ้าน ${a.config.homeAdvantage}` });
  e.push({ factor: 'สถิติการพบกัน', text: a.h2h ? `พบกัน ${a.h2h.n} นัด: ${home} ชนะ ${a.h2h.homeWins} เสมอ ${a.h2h.draws} ${away} ชนะ ${a.h2h.awayWins} นัดที่เก่าถูกลดน้ำหนัก (ครึ่งชีวิต ${a.config.h2hHalfLifeYears} ปี) จำนวนตัวอย่างที่มีผลจริง ${a.h2h.effectiveN.toFixed(1)} จึงมีสัดส่วนในการผสมค่าเพียงเล็กน้อย` : 'ไม่มีข้อมูลสถิติการพบกันที่ใช้ได้ จึงไม่นำมาคิด' });
  e.push({ factor: 'ผลต่างประตู', text: `ผลต่างประตูต่อนัด: ${home} ${t.home.gd !== null && t.home.played ? (t.home.gd / t.home.played).toFixed(2) : na}, ${away} ${t.away.gd !== null && t.away.played ? (t.away.gd / t.away.played).toFixed(2) : na}` });
  e.push({ factor: 'พลังบุกและพลังรับ', text: t.mu ? `ดัชนีการบุก (1.00 = ค่าเฉลี่ย): ${home} ${t.attackHome!.toFixed(2)}, ${away} ${t.attackAway!.toFixed(2)} ดัชนีการเสียประตู (ยิ่งต่ำยิ่งดี): ${home} ${t.defenceHome!.toFixed(2)}, ${away} ${t.defenceAway!.toFixed(2)} ค่าถูกดึงเข้าหาค่าเฉลี่ยด้วยตัวอย่างสมมติ ${a.config.shrinkK} นัด` : 'สถิติทีมไม่ครบ จึงประเมินพลังบุกและพลังรับไม่ได้' });
  e.push({ factor: 'การเคลื่อนไหวของราคาต่อรอง', text: a.ahMove.summary });
  const x = a.x2Move.current;
  e.push({ factor: 'ตลาด 1X2', text: x ? `ความน่าจะเป็นจากตลาดที่หักค่าน้ำแล้ว: เจ้าบ้านชนะ ${pp(x.probs[0])}, เสมอ ${pp(x.probs[1])}, เยือนชนะ ${pp(x.probs[2])} (ค่าน้ำ ${pp(x.margin)}) โมเดล: เจ้าบ้านชนะ ${pp(a.model1x2.home)}, เสมอ ${pp(a.model1x2.draw)}, เยือนชนะ ${pp(a.model1x2.away)}` : 'ไม่ได้กรอกตลาด 1X2 ค่า 1X2 จากโมเดลคือ ' + `เจ้าบ้านชนะ ${pp(a.model1x2.home)}, เสมอ ${pp(a.model1x2.draw)}, เยือนชนะ ${pp(a.model1x2.away)}` });
  e.push({ factor: 'โมเดลประตูเชิงสถิติ', text: `ค่าประตูคาดหมายที่ผสมแล้ว ${home} ${a.lambda.home.toFixed(2)} – ${a.lambda.away.toFixed(2)} ${away} (${a.lambda.components.map((c) => `${c.name} ${(c.weight * 100).toFixed(0)}%`).join(', ')}) ความน่าจะเป็นของสกอร์มาจากตาราง Poisson ที่ปรับแบบ Dixon-Coles` });
  e.push({ factor: 'ตัวเลือกที่เลือก', text: `${p.team} ${p.hcpLabel} ที่ราคา ${p.odds.toFixed(3)} (เดซิมัล): ชนะเต็ม ${pp(p.dist.win)}, ชนะครึ่ง ${pp(p.dist.halfWin)}, เสมอ (คืนทุน) ${pp(p.dist.push)}, แพ้ครึ่ง ${pp(p.dist.halfLoss)}, แพ้เต็ม ${pp(p.dist.loss)} ค่าคาดหวัง (EV) ${p.ev >= 0 ? '+' : ''}${(p.ev * 100).toFixed(1)}% ต่อหนึ่งหน่วย ราคาคุ้มทุน ${p.fairOdds ? p.fairOdds.toFixed(2) : na} ส่วนอีกฝั่ง (${p.other.team} ${signedLabel(p.other.hcp)}) มี EV ${(p.other.ev * 100).toFixed(1)}%` });
  if (p.marketProb !== null) e.push({ factor: 'โมเดลเทียบกับตลาด', text: `ความน่าจะเป็นจากตลาดที่หักค่าน้ำแล้วของฝั่งนี้คือ ${pp(p.marketProb)} เทียบกับโมเดล ${pp(p.effProb)} (ต่างกัน ${((p.effProb - p.marketProb) * 100).toFixed(1)} จุดเปอร์เซ็นต์) ตลาดเป็นข้อมูลนำเข้าที่มีน้ำหนักสูงสุด ส่วนต่างที่มากจึงควรระวัง` });
  if (p.movementAgainst) e.push({ factor: 'ข้อควรระวัง', text: 'ราคาต่อรองขยับสวนทางกับตัวเลือกนี้ จึงลดความมั่นใจลง' });
  return e;
}

function explainOU(a: Analysis, inp: MatchInput): Explanation[] {
  const p = a.ou!, home = inp.info.home, away = inp.info.away, e: Explanation[] = [];
  const na = 'ไม่มีข้อมูล';
  const dist = a.totalDist.map((x, i) => `${i === a.totalDist.length - 1 ? i + '+' : i}: ${pp(x)}`).join(' · ');
  e.push({ factor: 'ประตูรวมที่คาดหมาย', text: `โมเดลคาด ${p.expectedTotal.toFixed(2)} ประตู${p.marketTotal !== null ? ` ตลาดบ่งชี้ ${p.marketTotal.toFixed(2)}` : ''} เทียบกับราคาสูง/ต่ำ ${p.line} เส้นประตูที่เหมาะสมตามโมเดลอยู่ราว ${a.fairLines.goals}` });
  e.push({ factor: 'การกระจายของประตู', text: `ความน่าจะเป็นของประตูรวม – ${dist} สกอร์ที่เป็นไปได้มากที่สุด: ${a.topScores.slice(0, 3).map((s) => `${s.home}-${s.away} (${pp(s.p)})`).join(', ')} ทั้งสองทีมยิงได้ (BTTS) ${pp(a.btts)}` });
  e.push({ factor: 'สถิติประตูในการพบกัน', text: a.h2h ? `การพบกันเฉลี่ย ${a.h2h.avgGoals.toFixed(2)} ประตู; สูง 1.5 ${pp(a.h2h.over15Pct)}, สูง 2.5 ${pp(a.h2h.over25Pct)}, สูง 3.5 ${pp(a.h2h.over35Pct)}, ทั้งสองทีมยิงได้ ${pp(a.h2h.bttsPct)} (n=${a.h2h.n})` : 'ไม่ได้กรอกสถิติประตูจากการพบกัน' });
  const t = a.teams;
  e.push({ factor: 'ประตูได้-เสียของทีม', text: `${home}: ทำได้ ${t.home.gfPm?.toFixed(2) ?? na} / เสีย ${t.home.gaPm?.toFixed(2) ?? na} ต่อนัด ${away}: ${t.away.gfPm?.toFixed(2) ?? na} / ${t.away.gaPm?.toFixed(2) ?? na} คลีนชีต ${fmtPct(t.home.cleanSheetPct, 0)} / ${fmtPct(t.away.cleanSheetPct, 0)}; ยิงไม่ได้ ${fmtPct(t.home.ftsPct, 0)} / ${fmtPct(t.away.ftsPct, 0)}` });
  e.push({ factor: 'การเคลื่อนไหวของตลาด', text: a.ouMove.summary });
  e.push({ factor: 'กติกาการตัดสินผล', text: p.quarter ? `ราคาแบบเสี้ยว ${p.line}: เงินเดิมพันถูกแบ่งครึ่งระหว่าง ${p.line - 0.25} และ ${p.line + 0.25} จึงมีโอกาสชนะครึ่งหรือแพ้ครึ่ง` : p.whole ? `ราคาประตูเต็ม ${p.line}: ถ้าจบที่ ${p.line} ประตูพอดีจะเสมอ (คืนทุน)` : `ราคาครึ่งประตู ${p.line}: ไม่มีโอกาสเสมอ` });
  e.push({ factor: 'ตัวเลือกที่เลือก', text: `${p.side === 'over' ? 'สูง' : 'ต่ำ'} ${p.line} ที่ราคา ${p.odds.toFixed(3)}: ชนะเต็ม ${pp(p.dist.win)}, ชนะครึ่ง ${pp(p.dist.halfWin)}, เสมอ (คืนทุน) ${pp(p.dist.push)}, แพ้ครึ่ง ${pp(p.dist.halfLoss)}, แพ้เต็ม ${pp(p.dist.loss)} EV ${p.ev >= 0 ? '+' : ''}${(p.ev * 100).toFixed(1)}% ต่อหนึ่งหน่วย ราคาคุ้มทุน ${p.fairOdds ? p.fairOdds.toFixed(2) : na}` });
  if (p.movementAgainst) e.push({ factor: 'ข้อควรระวัง', text: 'ประตูรวมที่ตลาดบ่งชี้ขยับสวนทางกับตัวเลือกนี้ จึงลดความมั่นใจลง' });
  return e;
}
