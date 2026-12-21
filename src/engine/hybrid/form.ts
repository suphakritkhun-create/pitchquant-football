/**
 * Recent-form model (last 5 / last 10 matches, manually entered).
 *
 * Differences from the season-statistics (Poisson) component, to avoid double counting:
 *  - only the recent window is used, with exponential recency weights (newest counts most);
 *  - same-venue matches count fully, other-venue matches count 0.6 (home/away differences);
 *  - goals are adjusted by the manually entered opponent strength (1–5); unknown strength = no adjustment;
 *  - the Poisson component is evaluated with its own form adjustment switched OFF in hybrid mode.
 * Missing values are skipped – never treated as zero.
 */
import type { FormLetter, RecentMatch, Side } from '../types';

export interface FormConfig {
  /** Recency half-life in matches. */
  halfLife: number;
  otherVenueWeight: number;
  /** Strength of the opponent adjustment per rating point away from 3. */
  oppAdjust: number;
  /** Pseudo-matches pulling form rates toward the (form-window) mean. */
  shrinkK: number;
  minMatches: number;
}
export const DEFAULT_FORM: FormConfig = { halfLife: 4, otherVenueWeight: 0.6, oppAdjust: 0.1, shrinkK: 4, minMatches: 3 };

export interface TeamForm {
  n: number;
  /** Weighted goals scored / conceded per match (opponent-adjusted); null when not enough matches. */
  attack: number | null; defence: number | null;
  last5: { w: number; d: number; l: number; n: number };
  last10: { w: number; d: number; l: number; n: number };
  gf5: number; ga5: number; gf10: number; ga10: number;
  /** Weighted points rating 0..1 (win 1, draw .5, loss 0) – used for the letters-only fallback. */
  rating: number | null;
  usedOpp: number;
}

const has = (x: number | null | undefined): x is number => x !== null && x !== undefined && Number.isFinite(x);
export const validRecent = (m: RecentMatch) => has(m.gf) && has(m.ga) && Number.isInteger(m.gf) && Number.isInteger(m.ga) && m.gf >= 0 && m.ga >= 0;

export function validateRecent(list: RecentMatch[] | undefined, label: string): string[] {
  const e: string[] = [];
  (list ?? []).forEach((m, i) => {
    const any = has(m.gf) || has(m.ga) || has(m.opp) || m.date;
    if (!any) return;
    if (has(m.gf) !== has(m.ga)) e.push(`${label}: ผลล่าสุดนัดที่ ${i + 1} กรุณากรอกประตูได้และประตูเสียให้ครบทั้งสองช่อง`);
    if ((has(m.gf) && (!Number.isInteger(m.gf) || m.gf < 0)) || (has(m.ga) && (!Number.isInteger(m.ga) || m.ga < 0))) e.push(`${label}: ผลล่าสุดนัดที่ ${i + 1} ประตูต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป`);
    if (has(m.opp) && (m.opp < 1 || m.opp > 5)) e.push(`${label}: ผลล่าสุดนัดที่ ${i + 1} ความแข็งแกร่งคู่แข่งต้องอยู่ระหว่าง 1 ถึง 5`);
  });
  return e;
}

export function teamForm(list: RecentMatch[] | undefined, side: Side, cfg: FormConfig = DEFAULT_FORM): TeamForm {
  const ms = (list ?? []).filter(validRecent);
  const rec = (k: number) => { let w = 0, d = 0, l = 0, gf = 0, ga = 0; for (const m of ms.slice(0, k)) { if (m.gf! > m.ga!) w++; else if (m.gf === m.ga) d++; else l++; gf += m.gf!; ga += m.ga!; } return { w, d, l, n: Math.min(k, ms.length), gf, ga }; };
  const r5 = rec(5), r10 = rec(10);
  let sw = 0, sa = 0, sd = 0, sp = 0, usedOpp = 0;
  ms.forEach((m, i) => {
    const w = Math.pow(0.5, i / cfg.halfLife) * (m.venue === '' || m.venue === side ? 1 : cfg.otherVenueWeight);
    const adj = has(m.opp) ? 1 + cfg.oppAdjust * (m.opp - 3) : 1;
    if (has(m.opp)) usedOpp++;
    sw += w; sa += w * m.gf! * adj; sd += w * m.ga! * Math.max(0.5, 2 - adj); sp += w * (m.gf! > m.ga! ? 1 : m.gf === m.ga ? 0.5 : 0);
  });
  const ok = ms.length >= cfg.minMatches && sw > 0;
  return {
    n: ms.length, attack: ok ? sa / sw : null, defence: ok ? sd / sw : null,
    last5: { w: r5.w, d: r5.d, l: r5.l, n: r5.n }, last10: { w: r10.w, d: r10.d, l: r10.l, n: r10.n },
    gf5: r5.gf, ga5: r5.ga, gf10: r10.gf, ga10: r10.ga, rating: ok ? sp / sw : null, usedOpp,
  };
}

export interface FormComponent { eligible: boolean; reason: string; home: TeamForm; away: TeamForm; lambdaHome: number | null; lambdaAway: number | null; kind: 'goals' | 'letters' | 'none'; multHome: number; multAway: number }

/** Letters-only form (W/D/L of last 5) -> points rating 0..1 (newest first, recency weighted). */
export function lettersRating(f: FormLetter[], cfg: FormConfig = DEFAULT_FORM): { rating: number | null; n: number } {
  let sw = 0, sp = 0, n = 0;
  f.forEach((x, i) => { if (!x) return; n++; const w = Math.pow(0.5, i / cfg.halfLife); sw += w; sp += w * (x === 'W' ? 1 : x === 'D' ? 0.5 : 0); });
  return { rating: n >= cfg.minMatches ? sp / sw : null, n };
}

/**
 * Form component. With recent goals for both teams: a small Poisson model on the recent window.
 * With only W/D/L letters: a bounded multiplier applied to the season-statistics expectation (needs `base`).
 */
export function formComponent(
  recent: { home: RecentMatch[]; away: RecentMatch[] } | undefined,
  letters: { home: FormLetter[]; away: FormLetter[] },
  base: { home: number; away: number } | null,
  homeAdvantage: number, maxAdjust: number, cfg: FormConfig = DEFAULT_FORM,
): FormComponent {
  const home = teamForm(recent?.home, 'home', cfg), away = teamForm(recent?.away, 'away', cfg);
  if (home.attack !== null && away.attack !== null) {
    const mu = (home.attack + home.defence! + away.attack + away.defence!) / 4;
    if (mu > 0) {
      const sh = (x: number, n: number) => (x * n + cfg.shrinkK * mu) / (n + cfg.shrinkK);
      const aH = sh(home.attack, home.n) / mu, dH = sh(home.defence!, home.n) / mu, aA = sh(away.attack, away.n) / mu, dA = sh(away.defence!, away.n) / mu;
      const ha = Math.sqrt(homeAdvantage);
      return { eligible: true, reason: '', home, away, lambdaHome: Math.max(0.15, mu * aH * dA * ha), lambdaAway: Math.max(0.15, (mu * aA * dH) / ha), kind: 'goals', multHome: 1, multAway: 1 };
    }
  }
  const lh = lettersRating(letters.home, cfg), la = lettersRating(letters.away, cfg);
  if (lh.rating !== null && la.rating !== null && base) {
    const mh = 1 + maxAdjust * (2 * lh.rating - 1), ma = 1 + maxAdjust * (2 * la.rating - 1);
    return { eligible: true, reason: '', home, away, lambdaHome: base.home * mh, lambdaAway: base.away * ma, kind: 'letters', multHome: mh, multAway: ma };
  }
  const why = `ไม่มีผลล่าสุดที่ใช้ได้ (ต้องมีอย่างน้อยทีมละ ${cfg.minMatches} นัดพร้อมประตูได้/เสีย หรืออย่างน้อย ${cfg.minMatches} นัดแบบ ช/ส/พ ร่วมกับสถิติทีม)`;
  return { eligible: false, reason: why, home, away, lambdaHome: null, lambdaAway: null, kind: 'none', multHome: 1, multAway: 1 };
}
