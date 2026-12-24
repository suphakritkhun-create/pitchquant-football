/**
 * Hybrid weighting: Poisson (season statistics) + Elo + recent form + head-to-head + betting market.
 *
 * Rules implemented here:
 *  - each component is evaluated independently and is ELIGIBLE only if it has enough real input;
 *  - weights are transparent, conservative base weights, scaled by the amount of evidence of that component,
 *    then renormalised over the eligible components (the effective weights are recorded with the prediction);
 *  - if only one component is eligible the result is labelled "single model" and confidence is capped;
 *  - H2H is a small supplementary factor and is excluded when the sample is tiny;
 *  - the geometric blend is applied to goal expectations, so every probability still comes from ONE score matrix.
 */
import { outcome1x2, scoreMatrix, totalDistribution } from '../poisson';
import type { H2HSummary } from '../stats';
import type { MarketFit } from '../marketAnalysis';
import type { MatchInput } from '../types';
import { DEFAULT_ELO, eloComponent, type EloConfig, type EloComponent, type ResultRow } from './elo';
import { DEFAULT_FORM, formComponent, type FormComponent, type FormConfig } from './form';

export const MODEL_VERSION_V1 = 'pitchquant-1.0';
export const MODEL_VERSION_HYBRID = 'hybrid-2.0';

export type CompKey = 'poisson' | 'elo' | 'form' | 'h2h' | 'market';
export interface HybridWeights { poisson: number; elo: number; form: number; h2h: number; market: number }
/** Conservative starting weights. NOT tuned on data; see walk-forward evaluation for alternatives. */
export const DEFAULT_HYBRID_WEIGHTS: HybridWeights = { poisson: 0.3, elo: 0.12, form: 0.1, h2h: 0.08, market: 0.4 };
export const WEIGHT_PRESETS: { key: string; label: string; w: HybridWeights }[] = [
  { key: 'default', label: 'ค่าเริ่มต้น (อนุรักษ์นิยม)', w: DEFAULT_HYBRID_WEIGHTS },
  { key: 'market', label: 'เน้นตลาด', w: { poisson: 0.2, elo: 0.08, form: 0.06, h2h: 0.04, market: 0.62 } },
  { key: 'stats', label: 'เน้นสถิติ', w: { poisson: 0.42, elo: 0.18, form: 0.14, h2h: 0.06, market: 0.2 } },
  { key: 'equal', label: 'เท่ากันทุกส่วน', w: { poisson: 0.2, elo: 0.2, form: 0.2, h2h: 0.2, market: 0.2 } },
];

export interface HybridContext {
  /** Completed results the user entered (saved real records; demo data is excluded by the caller). */
  history: ResultRow[];
  weights?: HybridWeights;
  elo?: EloConfig;
  form?: FormConfig;
}

export interface CompReport {
  key: CompKey; name: string; eligible: boolean; reason: string;
  /** Base weight before evidence scaling / renormalisation. */
  baseWeight: number;
  /** Effective (renormalised) weight actually used; 0 when not eligible. */
  weight: number;
  lambdaHome: number | null; lambdaAway: number | null;
  p1x2: { home: number; draw: number; away: number } | null;
  pOver25: number | null;
}
export type DataClass = 'high' | 'medium' | 'low' | 'insufficient';
export interface MissingItem { label: string; impact: string }
export interface HybridMeta {
  modelVersion: string;
  components: CompReport[];
  eligibleCount: number;
  singleModel: boolean;
  dataClass: DataClass;
  /** Share of weighted inputs that were actually entered (0..1). Independent from model confidence. */
  completeness: number;
  confidenceCap: number;
  missing: MissingItem[];
  elo: EloComponent | null;
  eloInitialNote: string;
  form: { kind: FormComponent['kind']; home: FormComponent['home']; away: FormComponent['away'] } | null;
  dixonColes: { applied: boolean; reason: string };
  /** Sum of |model − market| over 1X2 (0 = identical). null when no 1X2 market. */
  marketGap1x2: number | null;
  /** Opponent strengths taken automatically from Elo (when not typed in) and the home advantage actually used. */
  oppStrength?: { home: { filled: number; manual: number; unknown: number }; away: { filled: number; manual: number; unknown: number } };
  homeAdvantage?: { value: number; source: 'data' | 'default'; n: number; raw: number | null; note: string };
}

export const classifyData = (completeness: number, eligible: number): DataClass => {
  if (eligible === 0 || completeness < 0.3) return 'insufficient';
  const c: DataClass = completeness >= 0.75 ? 'high' : completeness >= 0.5 ? 'medium' : 'low';
  return c === 'high' && eligible < 2 ? 'medium' : c;
};
export const CONF_CAP: Record<DataClass, number> = { high: 95, medium: 80, low: 60, insufficient: 35 };

interface StatsLike { home: number; away: number }
export interface BuildArgs {
  inp: MatchInput;
  stats: StatsLike | null;
  h2h: H2HSummary | null;
  fit: MarketFit | null;
  qualityScore: number;
  hasX2: boolean;
  homeAdvantage: number; formWeight: number; rho: number; maxGoals: number;
  ctx: HybridContext;
  dcNote: { applied: boolean; reason: string };
}
export interface Built { comps: { name: string; home: number; away: number; weight: number }[]; meta: HybridMeta }

const probsOf = (lh: number, la: number, rho: number, maxGoals: number) => {
  const m = scoreMatrix(lh, la, rho, maxGoals);
  const t = totalDistribution(m, 12);
  return { p1x2: outcome1x2(m), pOver25: t.slice(3).reduce((a, b) => a + b, 0) };
};

export function buildHybrid(a: BuildArgs): Built {
  const W = a.ctx.weights ?? DEFAULT_HYBRID_WEIGHTS;
  const ecfg = a.ctx.elo ?? DEFAULT_ELO, fcfg = a.ctx.form ?? DEFAULT_FORM;
  const raw: { key: CompKey; name: string; eligible: boolean; reason: string; base: number; scale: number; home: number | null; away: number | null }[] = [];

  raw.push({ key: 'poisson', name: 'Poisson (สถิติทีม)', eligible: !!a.stats, reason: a.stats ? '' : 'สถิติทีมไม่ครบ (ต้องมีจำนวนนัด ประตูได้และเสียของทั้งสองทีม)', base: W.poisson, scale: 1, home: a.stats?.home ?? null, away: a.stats?.away ?? null });

  const hasH2H = !!a.h2h && a.h2h.n >= 2;
  raw.push({
    key: 'h2h', name: 'สถิติการพบกัน', eligible: hasH2H,
    reason: !a.h2h ? 'ไม่ได้กรอกสถิติการพบกัน' : a.h2h.n < 2 ? 'ตัวอย่างน้อยเกินไป (น้อยกว่า 2 นัด) จึงไม่นำมาคิด' : '',
    base: W.h2h, scale: a.h2h ? a.h2h.effectiveN / (a.h2h.effectiveN + 3) : 0,
    home: a.h2h ? Math.max(0.15, a.h2h.weightedGoalsHomeTeam) : null, away: a.h2h ? Math.max(0.15, a.h2h.weightedGoalsAwayTeam) : null,
  });

  raw.push({ key: 'market', name: 'ราคาตลาด', eligible: !!a.fit, reason: a.fit ? '' : 'ไม่ได้กรอกตลาดปัจจุบันที่ครบอย่างน้อยหนึ่งตลาด', base: W.market, scale: 1, home: a.fit?.lambdaHome ?? null, away: a.fit?.lambdaAway ?? null });

  const form = formComponent(a.inp.recent, { home: a.inp.homeStats.form, away: a.inp.awayStats.form }, a.stats, a.homeAdvantage, a.formWeight || 0.08, fcfg);
  const formN = Math.min(form.home.n, form.away.n) || Math.min(a.inp.homeStats.form.filter(Boolean).length, a.inp.awayStats.form.filter(Boolean).length);
  raw.push({ key: 'form', name: 'ฟอร์มล่าสุด', eligible: form.eligible, reason: form.reason, base: W.form, scale: Math.min(1, formN / 8), home: form.lambdaHome, away: form.lambdaAway });

  // Elo needs a TOTAL from another independent source (it only provides a rating gap).
  const totals = raw.filter((r) => r.eligible && r.key !== 'h2h' && r.home !== null).map((r) => r.home! + r.away!);
  // Only the user's own saved results feed Elo. H2H panels are NOT added here: they are already a separate component
  // and only describe one pairing, so using them for ratings would count the same information twice.
  const rows: ResultRow[] = [...a.ctx.history];
  const elo = eloComponent(rows, a.inp.info.home.trim(), a.inp.info.away.trim(), a.inp.info.date, ecfg);
  let eloHome: number | null = null, eloAway: number | null = null, eloReason = elo.reason, eloOk = elo.eligible;
  if (eloOk && !totals.length) { eloOk = false; eloReason = 'ไม่มีแหล่งอื่นที่ให้ประตูรวมเพื่อแปลงส่วนต่างเรตติ้ง Elo เป็นค่าประตู'; }
  if (eloOk) {
    const T = totals.reduce((x, y) => x + y, 0) / totals.length, sup = elo.supremacy!;
    eloHome = Math.max(0.15, (T + sup) / 2); eloAway = Math.max(0.15, (T - sup) / 2);
  }
  raw.push({ key: 'elo', name: 'Elo', eligible: eloOk, reason: eloReason, base: W.elo, scale: Math.min(1, Math.min(elo.homeGames, elo.awayGames) / 15), home: eloHome, away: eloAway });

  const eff = raw.map((r) => (r.eligible ? r.base * r.scale : 0));
  const sum = eff.reduce((x, y) => x + y, 0);
  const comps: Built['comps'] = [];
  const reports: CompReport[] = raw.map((r, i) => {
    const weight = sum > 0 ? eff[i] / sum : 0;
    const pr = r.eligible && r.home !== null ? probsOf(r.home, r.away!, a.rho, a.maxGoals) : null;
    if (r.eligible && weight > 0) comps.push({ name: r.name, home: r.home!, away: r.away!, weight });
    return { key: r.key, name: r.name, eligible: r.eligible, reason: r.reason, baseWeight: r.base, weight, lambdaHome: r.home, lambdaAway: r.away, p1x2: pr?.p1x2 ?? null, pOver25: pr?.pOver25 ?? null };
  });
  const eligibleCount = reports.filter((r) => r.eligible && r.weight > 0).length;
  const completeness = a.qualityScore;
  const dataClass = classifyData(completeness, eligibleCount);

  const missing: MissingItem[] = [];
  for (const r of reports) if (!r.eligible) missing.push({ label: r.name, impact: `ไม่ใช้โมเดลนี้: ${r.reason}` });
  const ex = a.inp.extra;
  const unfilled = [ex.injuries, ex.suspensions, ex.unavailable ?? '', ex.rotation ?? ''].some((s) => !s.trim());
  if (unfilled) missing.push({ label: 'ผู้เล่นบาดเจ็บ/โดนแบน/พักผ่อนตัว', impact: 'ไม่ได้กรอก ไม่ได้แปลว่าไม่มี ระบบไม่ได้นำข้อมูลส่วนนี้มาคิดเป็นตัวเลข จึงควรประเมินเองเพิ่มเติม' });
  if (!a.fit) missing.push({ label: 'ตลาดราคา', impact: 'ไม่มีราคาให้เทียบ จึงไม่มีค่า EV และไม่มีการเทียบความขัดแย้งกับตลาด' });

  let gap: number | null = null;
  const mk = reports.find((r) => r.key === 'market');
  const blended = comps.length ? (() => { const lh = Math.exp(comps.reduce((s, c) => s + c.weight * Math.log(c.home), 0)), la = Math.exp(comps.reduce((s, c) => s + c.weight * Math.log(c.away), 0)); return outcome1x2(scoreMatrix(lh, la, a.rho, a.maxGoals)); })() : null;
  if (a.hasX2 && mk?.p1x2 && blended) gap = Math.abs(blended.home - mk.p1x2.home) + Math.abs(blended.draw - mk.p1x2.draw) + Math.abs(blended.away - mk.p1x2.away);

  return {
    comps,
    meta: {
      modelVersion: MODEL_VERSION_HYBRID, components: reports, eligibleCount, singleModel: eligibleCount === 1, dataClass, completeness,
      confidenceCap: eligibleCount === 1 ? Math.min(55, CONF_CAP[dataClass]) : CONF_CAP[dataClass], missing,
      elo: elo, eloInitialNote: `เรตติ้งเริ่มต้นทุกทีมถูกตั้งเป็นค่าประมาณเริ่มต้น ${ecfg.initial} (ไม่ใช่ความรู้จริง) แล้วปรับตามผลย้อนหลังที่คุณบันทึกไว้เท่านั้น`,
      form: form.kind === 'none' ? null : { kind: form.kind, home: form.home, away: form.away },
      dixonColes: a.dcNote, marketGap1x2: gap,
    },
  };
}
