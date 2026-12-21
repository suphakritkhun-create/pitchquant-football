import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRatings, eloComponent, expectedScore, dedupeResults, resultsFromRecords, type ResultRow } from '../src/engine/hybrid/elo';
import { teamForm, validateRecent, lettersRating } from '../src/engine/hybrid/form';
import { classifyData, CONF_CAP, DEFAULT_HYBRID_WEIGHTS } from '../src/engine/hybrid/blend';
import { fitPlatt, applyPlatt, fitIsotonic, applyIsotonic, evaluateCalibration, MIN_CALIBRATION } from '../src/engine/hybrid/calibration';
import { walkForward } from '../src/engine/hybrid/walkforward';
import { analyse } from '../src/engine/model';
import { exampleInput } from '../src/storage/demo';
import { validateInput } from '../src/engine/stats';
import { emptyInput } from '../src/engine/defaults';
import { ahOutcome, ouOutcome, expectedValue, effectiveProb, ahDistribution, ouDistribution } from '../src/engine/markets';
import { scoreMatrix } from '../src/engine/poisson';
import { devig } from '../src/engine/odds';
import { autoSettle, newBets, type PredictionRecord } from '../src/engine/settlement';

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} !≈ ${b}`);
const row = (date: string, home: string, away: string, hg: number, ag: number): ResultRow => ({ date, home, away, hg, ag, source: 'history' });

test('Elo: equal teams, home advantage gives home > 50%', () => {
  assert.ok(expectedScore(1500, 1500, 65) > 0.5);
  near(expectedScore(1500, 1500, 0), 0.5);
});
test('Elo: update is zero-sum and chronological', () => {
  const r = buildRatings([row('2026-01-01', 'A', 'B', 2, 0)]);
  near(r.get('a')!.rating + r.get('b')!.rating, 3000);
  assert.ok(r.get('a')!.rating > 1500);
  // order of input rows must not matter (sorted by date)
  const r1 = buildRatings([row('2026-01-01', 'A', 'B', 2, 0), row('2026-02-01', 'B', 'A', 3, 0)]);
  const r2 = buildRatings([row('2026-02-01', 'B', 'A', 3, 0), row('2026-01-01', 'A', 'B', 2, 0)]);
  near(r1.get('a')!.rating, r2.get('a')!.rating);
});
test('Elo: no future leakage — results on/after the match date are ignored', () => {
  const rows = [row('2026-03-01', 'A', 'B', 5, 0), row('2026-03-10', 'A', 'B', 5, 0)];
  const r = buildRatings(rows, undefined, '2026-03-01');
  assert.equal(r.size, 0);
  const r2 = buildRatings(rows, undefined, '2026-03-05');
  assert.equal(r2.get('a')!.games, 1);
});
test('Elo: insufficient history is ineligible, never a guessed rating', () => {
  const c = eloComponent([], 'A', 'B', '2026-05-01');
  assert.equal(c.eligible, false); assert.equal(c.homeRating, null);
  assert.equal(eloComponent([row('2026-01-01', 'A', 'B', 1, 0)], 'A', 'B', '').eligible, false);
});
test('Elo: becomes eligible with enough games', () => {
  const rows: ResultRow[] = [];
  for (let i = 1; i <= 6; i++) rows.push(row(`2026-01-0${i}`, i % 2 ? 'A' : 'B', i % 2 ? 'B' : 'A', 2, 1));
  const c = eloComponent(rows, 'A', 'B', '2026-02-01');
  assert.equal(c.eligible, true); assert.ok(c.expected! > 0 && c.expected! < 1);
});
test('Elo: duplicate results counted once; demo records excluded', () => {
  assert.equal(dedupeResults([row('2026-01-01', 'A', 'B', 1, 0), row('2026-01-01', 'a', 'b', 1, 0)]).length, 1);
  const mk = (isDemo: boolean) => ({ isDemo, input: { info: { home: 'A', away: 'B', date: '2026-01-01' } }, score: { home: 1, away: 0 } });
  assert.equal(resultsFromRecords([mk(true), mk(false)]).length, 1);
});

test('Form: recency weighting favours the most recent match', () => {
  const m = (gf: number) => ({ date: '', venue: '' as const, gf, ga: 0, opp: null });
  const recentHigh = teamForm([m(4), m(0), m(0), m(0), m(0)] as any, 'home');
  const recentLow = teamForm([m(0), m(0), m(0), m(0), m(4)] as any, 'home');
  assert.ok(recentHigh.attack! > recentLow.attack!);
});
test('Form: invalid recent rows are reported, empty rows are ignored', () => {
  assert.equal(validateRecent([{ date: '', venue: '', gf: null, ga: null, opp: null }] as any, 'X').length, 0);
  assert.equal(validateRecent([{ date: '', venue: '', gf: 2, ga: null, opp: null }] as any, 'X').length, 1);
  assert.equal(validateRecent([{ date: '', venue: '', gf: -1, ga: 0, opp: null }] as any, 'X').length, 1);
  assert.equal(validateRecent([{ date: '', venue: '', gf: 1, ga: 0, opp: 9 }] as any, 'X').length, 1);
});
test('Form: letters fallback returns null rating when no letters', () => {
  assert.equal(lettersRating([]).rating, null);
});

test('Data class thresholds', () => {
  assert.equal(classifyData(0.9, 0), 'insufficient');
  assert.equal(classifyData(0.2, 3), 'insufficient');
  assert.equal(classifyData(0.4, 3), 'low');
  assert.equal(classifyData(0.6, 3), 'medium');
  assert.equal(classifyData(0.9, 3), 'high');
  assert.notEqual(classifyData(0.9, 1), 'high');
  assert.ok(CONF_CAP.insufficient < CONF_CAP.low && CONF_CAP.low < CONF_CAP.medium && CONF_CAP.medium < CONF_CAP.high);
});

test('Hybrid analysis: effective weights sum to 1 and are recorded', () => {
  const a = analyse(exampleInput(), undefined, new Date('2026-12-01'), { history: [] });
  assert.equal(a.version, 2); assert.equal(a.modelVersion, 'hybrid-2.0');
  const w = a.hybrid!.components.filter((c) => c.eligible).reduce((s, c) => s + c.weight, 0);
  near(w, 1, 1e-9);
  assert.ok(a.hybrid!.components.some((c) => !c.eligible && c.key === 'elo'), 'Elo ineligible without history');
});
test('Hybrid analysis: H2H cannot dominate', () => {
  const a = analyse(exampleInput(), undefined, new Date('2026-12-01'), { history: [] });
  const h = a.hybrid!.components.find((c) => c.key === 'h2h');
  if (h && h.eligible) assert.ok(h.weight <= DEFAULT_HYBRID_WEIGHTS.h2h + 1e-9 + 0.05);
});
test('Hybrid analysis: missing inputs are listed, probabilities normalised', () => {
  const a = analyse(exampleInput(), undefined, new Date('2026-12-01'), { history: [] });
  assert.ok(a.hybrid!.missing.length > 0);
  near(a.model1x2.home + a.model1x2.draw + a.model1x2.away, 1, 1e-9);
});
test('Hybrid analysis: confidence never exceeds the data-class cap', () => {
  const a = analyse(exampleInput(), undefined, new Date('2026-12-01'), { history: [] });
  const cap = a.hybrid!.confidenceCap;
  for (const p of [a.ah, a.ou]) if (p) assert.ok(p.confidence <= cap);
});
test('Original engine path is unchanged by the hybrid option', () => {
  const a = analyse(exampleInput());
  assert.equal(a.version, 1); assert.equal(a.hybrid, undefined);
});
test('Insufficient data: bare input is rejected, not invented', () => {
  assert.throws(() => analyse(emptyInput(), undefined, new Date(), { history: [] }));
});
test('validateInput reports bad recent-match rows', () => {
  const i = exampleInput(); i.recent = { home: [{ date: '', venue: '', gf: 1, ga: null, opp: null }], away: [] } as any;
  assert.ok(validateInput(i).some((m) => m.includes('ผลล่าสุด')));
});

test('AH / OU settlement for quarter lines (independent cases)', () => {
  // ahOutcome(handicap applied to the picked side, goals for, goals against)
  assert.equal(ahOutcome(-0.25, 1, 1), 'halfLoss');
  assert.equal(ahOutcome(0.25, 1, 1), 'halfWin');
  assert.equal(ahOutcome(-0.75, 1, 0), 'halfWin');
  assert.equal(ahOutcome(-1.75, 2, 0), 'halfWin');
  assert.equal(ahOutcome(-1.75, 1, 0), 'loss');
  assert.equal(ahOutcome(0, 1, 1), 'push');
  assert.equal(ouOutcome('over', 2.25, 2), 'halfLoss');
  assert.equal(ouOutcome('over', 2.75, 3), 'halfWin');
  assert.equal(ouOutcome('under', 3.75, 3), 'win');
  assert.equal(ouOutcome('under', 1.5, 1), 'win');
  assert.equal(ouOutcome('over', 4, 4), 'push');
});
test('AH / OU distributions each sum to 1 for all quarter lines', () => {
  const m = scoreMatrix(1.5, 1.1, 0, 12);
  const sum = (d: any) => d.win + d.halfWin + d.push + d.halfLoss + d.loss;
  for (let l = -2; l <= 2; l += 0.25) near(sum(ahDistribution(m, 'home', l)), 1, 1e-6);
  for (let l = 1.5; l <= 4; l += 0.25) near(sum(ouDistribution(m, 'over', l)), 1, 1e-6);
});
test('EV: fair price gives zero, margin-removed probs sum to 1', () => {
  near(expectedValue({ win: 0.5, halfWin: 0, push: 0, halfLoss: 0, loss: 0.5 }, 2), 0, 1e-9);
  near(devig([2.1, 3.4, 3.6]).probs.reduce((a, b) => a + b, 0), 1);
});

test('Calibration is gated below the minimum observation count', () => {
  const r = evaluateCalibration(Array.from({ length: MIN_CALIBRATION - 1 }, () => ({ p: 0.6, y: 1 })));
  assert.equal(r.sufficient, false); assert.equal(r.platt, null);
});
test('Platt and isotonic fit monotone, bounded outputs', () => {
  const obs = Array.from({ length: 200 }, (_, i) => { const p = 0.2 + 0.6 * (i / 199); return { p, y: (i * 7) % 10 < p * 10 ? 1 : 0 }; });
  const pl = fitPlatt(obs)!; assert.ok(pl);
  assert.ok(applyPlatt(pl, 0.3) <= applyPlatt(pl, 0.7));
  const iso = fitIsotonic(obs)!;
  assert.ok(applyIsotonic(iso, 0.3) <= applyIsotonic(iso, 0.7));
  assert.equal(evaluateCalibration(obs).sufficient, true);
});

function rec(i: number, home: string, away: string, hg: number, ag: number): PredictionRecord {
  const inp = exampleInput(); inp.info.home = home; inp.info.away = away; inp.info.date = `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`;
  const a = analyse(inp);
  return autoSettle({ id: 'r' + i, createdAt: `${inp.info.date}T10:00:00Z`, updatedAt: '', isDemo: false, input: inp, analysis: a, score: { home: hg, away: ag }, bets: newBets(a) });
}
test('Walk-forward: demo excluded, stored records not mutated, leakage guard', () => {
  const recs = Array.from({ length: 6 }, (_, i) => rec(i, i % 2 ? 'Alpha' : 'Beta', i % 2 ? 'Beta' : 'Alpha', 2, 1));
  const demo = { ...rec(9, 'X', 'Y', 1, 0), isDemo: true };
  const snap = JSON.stringify([...recs, demo]);
  const w = walkForward([...recs, demo]);
  assert.equal(w.demoExcluded, 1); assert.equal(w.matches, 6);
  assert.equal(w.sufficient, false, 'n<30 must not claim a conclusion');
  assert.equal(JSON.stringify([...recs, demo]), snap);
  assert.deepEqual(w.engines.map((e) => e.key), ['original', 'hybrid', 'market']);
});
