/**
 * Opponent strength from the user's OWN results (Elo), used when the 1-5 strength of a recent opponent was not typed in.
 * Only opponents with enough chronological history before the fixture date get a value; others stay unknown (no guessing).
 */
import type { RecentMatch } from '../types';
import { buildRatings, DEFAULT_ELO, teamKey, type EloConfig, type ResultRow } from './elo';

/** Elo points per strength step (3 = average, 1500). */
export const ELO_PER_STEP = 120;
export const strengthFromElo = (rating: number) => Math.min(5, Math.max(1, 3 + (rating - 1500) / ELO_PER_STEP));

export interface OppFill { recent: RecentMatch[]; filled: number; manual: number; unknown: number }

export function fillOpponentStrength(recent: RecentMatch[] | undefined, history: ResultRow[], matchDate: string, cfg: EloConfig = DEFAULT_ELO): OppFill {
  const list = recent ?? [];
  if (!list.length) return { recent: list, filled: 0, manual: 0, unknown: 0 };
  const ratings = matchDate ? buildRatings(history, cfg, matchDate) : new Map();
  let filled = 0, manual = 0, unknown = 0;
  const out = list.map((m) => {
    if (m.gf === null || m.ga === null) return m;
    if (typeof m.opp === 'number') { manual++; return m; }
    const name = (m.opponent ?? '').trim();
    const r = name ? ratings.get(teamKey(name)) : undefined;
    if (!r || r.games < cfg.minGames) { unknown++; return m; }
    filled++;
    return { ...m, opp: strengthFromElo(r.rating) };
  });
  return { recent: out, filled, manual, unknown };
}
