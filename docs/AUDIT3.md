# PITCHQUANT 3.0 — Audit and Change Log

## Investigation: "5 wrong out of 6"
- Six outcomes cannot separate a bad model from bad luck. If the true hit rate were 55%, getting at most 1 of 6 right happens about 7% of the time; at 50% about 11%. This is NOT evidence of a broken formula, and it is also not evidence the model is good.
- Verified correct by independent tests: odds conversion, margin removal, quarter-line AH/OU settlement, EV with half win/half loss, handicap sign normalisation (home perspective), line-vs-price movement logic.
- Plausible real causes that remain (cannot be confirmed without the six inputs): wrong favourite side or line entered, odds-format mismatch, stale/opening vs current odds mixed up, thin team data (few matches), and low value thresholds that turned tiny EV into a recommendation.
- Change made on reasoning, NOT backtested: value thresholds raised (low 1.5%→3%, moderate 4%→5%, strong 8%→9%) because an EV of 1.5% is smaller than the model's own uncertainty.

## Added in 3.0
| Area | Files | Status |
|---|---|---|
| Team database (match stored once, shared by both teams), last-10 live summary (26 stats), duplicate/future/invalid-score checks, edit/delete, reuse in analysis form, JSON backup/restore with schema version | `engine/teamdb.ts`, `features/Teams.tsx`, `storage/index.ts` | implemented + tested |
| Market Movement Engine (home-normalised signs, line vs price, evidence per signal, model-market disagreement, no sharp-money claims) | `engine/movement.ts`, Results panel | implemented + tested |
| First-half O/U (data-driven from stored half-time scores, explicit prior fallback = insufficient, quarter lines, settlement, performance card) | `engine/firstHalf.ts` | implemented + tested |
| Baccarat (separate): bead plate, Big Road, Big Eye Boy, Small Road, Cockroach Pig, exact probabilities, house edge with payout settings, shoe tracking with validation | `engine/baccarat.ts`, `features/Baccarat.tsx` | implemented + tested |

## Not done / limitations
- First-half picks are tracked in their own card (not in the main settlement/CSV pipeline).
- Opponent strength in team-database matches is not entered (stays unknown, never invented).
- No real out-of-sample backtest exists; needs >= 30 real settled matches.
- Visual redesign was limited to the existing navy/purple/cyan system plus new pages; no full redesign.
- Supabase adapter and cloud sync are still untested.

## Update: statistics sync + Baccarat analysis
**Football.** `engine/recentStats.ts` makes the two "last 10 matches" lists (home team / away team, independent) the only source of team statistics. `withDerivedStats()` is applied both for display and immediately before `analyse()`, so Poisson, Elo (through the stored results), Form, H2H and the market blend all receive the derived numbers. Rows without both goals are ignored (never 0-0). With no valid rows the legacy saved statistics are kept and labelled as legacy.

**Baccarat root cause.** The 3.0 page only showed theoretical tables and history. There was no Analyze action, no result state and no recommendation logic, so nothing could appear. This was a missing feature, not a broken handler. Added: `analyseBaccarat()` (exact enumeration, composition-adjusted when the card list is confirmed complete and consistent, otherwise theoretical baseline with an explicit limitation), configurable decks / commission / payouts / tie rule / bet amount, EV per unit and per bet amount, No Bet rule (needs composition basis and EV >= 1%), a descriptive z-score marked experimental, the Analyze button and result card, per-card entry with undo.

**Not verified / limits.** Baccarat outcomes are independent of past results: no model here predicts the next hand better than the theoretical probabilities, and under standard rules every bet has negative expectation, so the expected result is usually No Bet. No out-of-sample football backtest exists yet.

## Upgrade 3.1 (theme, football calculation, baccarat auto-summary)
- Theme: new default "matrix" (black + neon green) and "noir" (pure black); older themes kept. Preference key `theme2`.
- Baccarat: once 10 hands are entered the "ควรแทงอะไรต่อไป" card appears automatically (No Bet under negative EV; separately names the lowest house-edge bet, labelled not a prediction).
- Football: opponent strength auto-filled from Elo (only when blank; manual values win; only results before the match date), home advantage estimated from stored results (>=30 matches, shrunk toward the default, 1.0-1.8), and an "extra markets" panel read from the same score matrix.
- NOT backtested: no claim of improved accuracy. Needs >=30 real settled matches for out-of-sample evidence. PWA icons not recoloured.
- Baccarat floating pick window (BacFloat): a P/B pick every hand, selectable techniques, scoreboard vs ~50% chance, green fireworks on a hit. Entertainment only; roads/streaks do not predict.
- 3.3: consensus of 9 techniques using all prior hands + card composition; real-dealing simulator backtest shows every technique ~50% (no edge). Float window made compact.
