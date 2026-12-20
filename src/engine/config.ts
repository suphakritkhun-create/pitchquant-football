import type { DevigMethod } from './odds';

/** Every tunable assumption of the model. Stored with each analysis so results are reproducible. */
export interface ModelConfig {
  /** Weights of the three goal-expectation sources (renormalised over the sources that have data). */
  weights: { stats: number; h2h: number; market: number };
  /** Multiplicative home advantage; home λ is scaled by √x and away λ by 1/√x. */
  homeAdvantage: number;
  /** Max ± adjustment of λ from recent form (fraction). */
  formWeight: number;
  /** Max ± adjustment of attack from venue-specific points per game (fraction). */
  venueWeight: number;
  /** Share of xG used when xG data is entered (remaining share is actual goals). */
  xgWeight: number;
  /** Shrinkage pseudo-matches pulling team rates toward the league mean. */
  shrinkK: number;
  /** H2H weight half-life in years (older matches count less). */
  h2hHalfLifeYears: number;
  /** Dixon-Coles low-score correlation parameter. */
  rho: number;
  maxGoals: number;
  devig: DevigMethod;
  /** Relative weight of each market when fitting market-implied expected goals. */
  marketFit: { ah: number; ou: number; x2: number };
  /** Value thresholds: expected value per unit staked + minimum model confidence. */
  tiers: { strongEv: number; strongConf: number; moderateEv: number; moderateConf: number; lowEv: number };
  /** EV above this is flagged as suspiciously large (usually an input error). */
  suspiciousEv: number;
}

export const DEFAULT_CONFIG: ModelConfig = {
  weights: { stats: 0.35, h2h: 0.1, market: 0.55 },
  homeAdvantage: 1.25,
  formWeight: 0.08,
  venueWeight: 0.1,
  xgWeight: 0.4,
  shrinkK: 6,
  h2hHalfLifeYears: 3,
  rho: -0.05,
  maxGoals: 12,
  devig: 'proportional',
  marketFit: { ah: 1, ou: 1, x2: 0.5 },
  tiers: { strongEv: 0.08, strongConf: 60, moderateEv: 0.04, moderateConf: 45, lowEv: 0.015 },
  suspiciousEv: 0.3,
};
