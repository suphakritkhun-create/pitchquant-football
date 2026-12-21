# PITCHQUANT Hybrid Engine 2.0 — Audit and Design

## Audit of the original engine (pitchquant-1.0)
Sound and kept as the baseline (22 tests): odds conversion, margin removal, Dixon-Coles Poisson score matrix, AH/OU quarter-line settlement, EV, joint market fit, uncertainty by lambda perturbation, backtest with minimum sample.

Gaps found:
- No Elo component. Form was only W/D/L letters blended inside the stats lambda.
- No last-10 input, no opponent strength, no competition type, rotation or unavailable players.
- Dixon-Coles always on regardless of sample size.
- Model version not stored on analyses; no "insufficient data" outcome.
- No walk-forward comparison, no max drawdown, no calibration (Platt/Isotonic).

## Implemented in 2.0 (`src/engine/hybrid/`)
| Module | Purpose |
|---|---|
| `elo.ts` | Ratings from the user's own saved REAL results (demo excluded), chronological, strictly before the match date, K=20, home advantage 65, margin multiplier. Initial rating 1500 is flagged as an estimate. Needs >= 5 games per team, otherwise ineligible. |
| `form.ts` | Last-10 goals with recency half-life 4, same-venue weight 1 / other 0.6, opponent strength 1-5 adjusts +/-10% per point; letters-only fallback. Poisson component is evaluated without form to avoid double counting. |
| `blend.ts` | Base weights poisson .30 / elo .12 / form .10 / h2h .08 / market .40, scaled by evidence and renormalised over ELIGIBLE components. Effective weights are stored in the analysis. H2H excluded when n < 2. Data class high/medium/low/insufficient with separate completeness; confidence cap per class (95/80/60/35), single-model results capped. Dixon-Coles only when both teams have >= 10 matches. |
| `calibration.ts` | Platt and isotonic, only when >= 100 settled observations; chronological 70/30 evaluation. Never applied automatically. |
| `walkforward.ts` | Original vs hybrid vs market baseline, chronological, hybrid sees only earlier results. Needs >= 30 matches before any conclusion. Weight presets are evaluated and suggested only. |

Missing data is never treated as zero, "no injuries" or neutral odds. Unfilled injuries/suspensions are always listed as missing.
Old saved analyses are never rewritten; each stores `version` and `modelVersion`.

## Known limitations
- Initial weights are conservative defaults, NOT fitted to data.
- No real out-of-sample result exists until the user has >= 30 settled real records.
- Demo data is synthetic and excluded from Elo and from comparisons by default.
- Supabase adapter untested.
