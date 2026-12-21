/**
 * Elo rating system built ONLY from manually entered, completed results.
 *
 * - Ratings start at an explicit INITIAL ESTIMATE (a team with no results is not "rated 1500", it is "unrated");
 * - results are applied in chronological order and only results strictly BEFORE the predicted match date are used
 *   (no future leakage);
 * - results without a valid date are ignored, because their order is unknown.
 */
export interface EloConfig {
  /** Starting rating for an unseen team. Documented as an initial estimate, never as knowledge. */
  initial: number;
  k: number;
  /** Rating points added to the home side's rating when computing the expected score. */
  homeAdvantage: number;
  /** Minimum previous results EACH team needs before the Elo component is considered eligible. */
  minGames: number;
  /** Expected goal difference per unit of (expected score − 0.5). Untuned assumption, exposed for backtesting. */
  goalsPerScore: number;
}
export const DEFAULT_ELO: EloConfig = { initial: 1500, k: 20, homeAdvantage: 65, minGames: 5, goalsPerScore: 2.6 };

export interface ResultRow { date: string; home: string; away: string; hg: number; ag: number; source: 'history' | 'h2h' }
export interface Rating { rating: number; games: number }

export const teamKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const validDate = (d: string) => /^\d{4}-\d{2}-\d{2}/.test(d) && !Number.isNaN(Date.parse(d));

export const expectedScore = (rh: number, ra: number, homeAdv: number) => 1 / (1 + Math.pow(10, -(rh + homeAdv - ra) / 400));
/** World-football-Elo style margin multiplier. */
export const marginMultiplier = (gd: number) => (gd <= 1 ? 1 : gd === 2 ? 1.5 : (11 + gd) / 8);

/** Remove duplicate results (same day, same teams, same score), e.g. a match stored both in history and in H2H. */
export function dedupeResults(rows: ResultRow[]): ResultRow[] {
  const seen = new Set<string>(), out: ResultRow[] = [];
  for (const r of rows) {
    const k = `${r.date.slice(0, 10)}|${teamKey(r.home)}|${teamKey(r.away)}|${r.hg}-${r.ag}`;
    if (!seen.has(k)) { seen.add(k); out.push(r); }
  }
  return out;
}

/** Build ratings from results dated strictly before `before` (exclusive). Returns the ratings map. */
export function buildRatings(rows: ResultRow[], cfg: EloConfig = DEFAULT_ELO, before?: string): Map<string, Rating> {
  const cutoff = before && validDate(before) ? Date.parse(before.slice(0, 10)) : Infinity;
  const used = dedupeResults(rows)
    .filter((r) => validDate(r.date) && Date.parse(r.date.slice(0, 10)) < cutoff && Number.isInteger(r.hg) && Number.isInteger(r.ag) && r.hg >= 0 && r.ag >= 0)
    .sort((a, b) => Date.parse(a.date.slice(0, 10)) - Date.parse(b.date.slice(0, 10)));
  const m = new Map<string, Rating>();
  const get = (t: string) => { const k = teamKey(t); let r = m.get(k); if (!r) { r = { rating: cfg.initial, games: 0 }; m.set(k, r); } return r; };
  for (const r of used) {
    const h = get(r.home), a = get(r.away);
    const e = expectedScore(h.rating, a.rating, cfg.homeAdvantage);
    const s = r.hg > r.ag ? 1 : r.hg === r.ag ? 0.5 : 0;
    const delta = cfg.k * marginMultiplier(Math.abs(r.hg - r.ag)) * (s - e);
    h.rating += delta; a.rating -= delta; h.games++; a.games++;
  }
  return m;
}

export interface EloComponent {
  eligible: boolean;
  reason: string;
  homeRating: number | null; awayRating: number | null;
  homeGames: number; awayGames: number;
  expected: number | null;
  /** Expected goal difference implied by the rating gap (home minus away). */
  supremacy: number | null;
}

export function eloComponent(rows: ResultRow[], home: string, away: string, date: string, cfg: EloConfig = DEFAULT_ELO): EloComponent {
  const none = (reason: string, hg = 0, ag = 0): EloComponent => ({ eligible: false, reason, homeRating: null, awayRating: null, homeGames: hg, awayGames: ag, expected: null, supremacy: null });
  if (!validDate(date)) return none('ไม่ได้ระบุวันที่แข่งขัน จึงเรียงลำดับผลย้อนหลังและป้องกันการใช้ผลในอนาคตไม่ได้');
  const ratings = buildRatings(rows, cfg, date);
  const h = ratings.get(teamKey(home)), a = ratings.get(teamKey(away));
  const hg = h?.games ?? 0, ag = a?.games ?? 0;
  if (hg < cfg.minGames || ag < cfg.minGames) return none(`ผลย้อนหลังไม่พอ (เจ้าบ้าน ${hg} นัด, เยือน ${ag} นัด ต้องมีอย่างน้อยฝั่งละ ${cfg.minGames} นัด)`, hg, ag);
  const e = expectedScore(h!.rating, a!.rating, cfg.homeAdvantage);
  return { eligible: true, reason: '', homeRating: h!.rating, awayRating: a!.rating, homeGames: hg, awayGames: ag, expected: e, supremacy: cfg.goalsPerScore * (e - 0.5) };
}

/** Collect completed results from saved real (non-demo) records and from the H2H panels of the current match. */
export function resultsFromRecords(recs: { isDemo: boolean; input: { info: { home: string; away: string; date: string } }; score: { home: number | null; away: number | null } }[]): ResultRow[] {
  const out: ResultRow[] = [];
  for (const r of recs) {
    if (r.isDemo || r.score.home === null || r.score.away === null || !r.input.info.date) continue;
    out.push({ date: r.input.info.date, home: r.input.info.home, away: r.input.info.away, hg: r.score.home, ag: r.score.away, source: 'history' });
  }
  return out;
}
export function resultsFromH2H(h2h: { played: boolean; matches: { date: string; home: 'home' | 'away'; hg: number | null; ag: number | null }[] }, home: string, away: string): ResultRow[] {
  if (!h2h.played) return [];
  const out: ResultRow[] = [];
  for (const m of h2h.matches) {
    if (m.hg === null || m.ag === null || !m.date) continue;
    out.push(m.home === 'home' ? { date: m.date, home, away, hg: m.hg, ag: m.ag, source: 'h2h' } : { date: m.date, home: away, away: home, hg: m.hg, ag: m.ag, source: 'h2h' });
  }
  return out;
}
