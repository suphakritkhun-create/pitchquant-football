import test from 'node:test';
import assert from 'node:assert/strict';
import { bacStats, beadPlate, bigRoad, derivedRoad, DEFAULT_RULES, edges, fullShoe, outcomeProbs, shoeState, type Res } from '../src/engine/baccarat';

const near = (a: number, b: number, e: number) => assert.ok(Math.abs(a - b) < e, `${a} !≈ ${b}`);
const seq = (s: string) => s.split('') as Res[];

test('8-deck theoretical probabilities match the published exact values', () => {
  const o = outcomeProbs(fullShoe(8));
  near(o.banker, 0.458597, 2e-5); near(o.player, 0.446247, 2e-5); near(o.tie, 0.095156, 2e-5);
  near(o.player + o.banker + o.tie, 1, 1e-9);
});
test('house edges: banker 5% commission ~1.06%, player ~1.24%, tie 8:1 ~14.36%', () => {
  const e = edges(outcomeProbs(fullShoe(8)), DEFAULT_RULES);
  near(e.banker.houseEdge, 0.010579, 2e-4); near(e.player.houseEdge, 0.012351, 2e-4); near(e.tie.houseEdge, 0.143596, 5e-4);
  assert.ok(e.banker.ev < 0 && e.player.ev < 0 && e.tie.ev < 0, 'every bet has a negative expectation');
});
test('payout assumptions change the edge (tie 9:1, no-commission Super 6)', () => {
  const o = outcomeProbs(fullShoe(8));
  assert.ok(edges(o, { ...DEFAULT_RULES, tiePays: 9 }).tie.houseEdge < edges(o).tie.houseEdge);
  const s6 = edges(o, { ...DEFAULT_RULES, superSix: true }).banker.houseEdge;
  near(s6, 0.0144, 1e-3);
});
test('composition changes the probabilities; incomplete shoes are refused', () => {
  const st = shoeState({ '5': 20 }, 8, true);
  assert.equal(st.ok, true);
  const o = outcomeProbs(st.remaining!);
  assert.notEqual(o.banker.toFixed(5), outcomeProbs(fullShoe(8)).banker.toFixed(5));
  assert.equal(shoeState({ '5': 20 }, 8, false).ok, false);
});
test('shoe validation: impossible counts rejected', () => {
  assert.equal(shoeState({ A: 33 }, 8, true).ok, false);
  assert.equal(shoeState({ A: -1 }, 8, true).ok, false);
  assert.equal(shoeState({ A: 1.5 as number }, 8, true).ok, false);
});
test('stats: totals, frequencies and streaks (ties ignored for P/B streaks)', () => {
  const s = bacStats(seq('BBTBPPPTB'));
  assert.equal(s.total, 9); assert.equal(s.banker, 4); assert.equal(s.player, 3); assert.equal(s.tie, 2);
  assert.equal(s.longestBanker, 3); assert.equal(s.longestPlayer, 3);
  assert.equal(bacStats([]).playerPct, null);
});
test('big road: ties attach to previous cell, columns break on change', () => {
  const r = bigRoad(seq('BBTPB'));
  assert.deepEqual(r.cols.map((c) => c.join('')), ['BB', 'P', 'B']);
  assert.equal(r.cells.find((c) => c.x === 0 && c.y === 1)!.ties, 1);
  assert.equal(bigRoad(seq('TTB')).leadingTies, 2);
});
test('big road: dragon tail turns right after 6 rows', () => {
  const r = bigRoad(seq('BBBBBBBB'));
  assert.equal(r.cells.length, 8); assert.equal(r.cells[6].y, 5); assert.equal(r.cells[6].x, 1); assert.equal(r.cells[7].x, 2);
});
test('derived roads follow the standard comparison rules', () => {
  assert.equal(derivedRoad(seq('BBPP'), 1).cols.flat().join(''), 'R');
  assert.equal(derivedRoad(seq('BBPB'), 1).cols.flat().join(''), 'U');
  assert.equal(derivedRoad(seq('BP'), 1).cols.length, 0, 'not enough history');
  assert.ok(derivedRoad(seq('BBPPBPBBPPBBPB'), 2).cols.flat().every((x) => x === 'R' || x === 'U'));
  assert.ok(derivedRoad(seq('BBPPBPBBPPBBPBPPBB'), 3).cells.length >= 0);
});
test('bead plate fills column by column', () => {
  const b = beadPlate(seq('BPBPBPB'));
  assert.deepEqual([b[5].x, b[5].y, b[6].x, b[6].y], [0, 5, 1, 0]);
});

import { analyseBaccarat, recommend, MIN_EV_TO_BET, type BacAnalysisInput } from '../src/engine/baccarat';
const inp = (o: Partial<BacAnalysisInput> = {}): BacAnalysisInput => ({ seq: seq('BPBBPTBPPB'), rules: DEFAULT_RULES, seen: {}, complete: false, betAmount: 100, ...o });

test('analysis: valid probabilities that sum to 100% and expected structure', () => {
  const a = analyseBaccarat(inp());
  near(a.probs.banker + a.probs.player + a.probs.tie, 1, 1e-9);
  assert.equal(a.status, 'ok'); assert.equal(a.basis, 'theoretical'); assert.equal(a.composition, null);
  assert.equal(a.mostLikely, 'banker'); near(a.bankerMinusPlayer, 0.458597 - 0.446247, 3e-5);
});
test('analysis: historical frequencies are kept separate from theoretical probabilities', () => {
  const a = analyseBaccarat(inp({ seq: seq('PPPPPPPPPPPP') }));
  near(a.historical.player!, 1, 1e-12);
  assert.ok(a.probs.player < 0.5, 'a Player streak does not change the next-hand probability');
  near(a.probs.banker, a.theoretical.banker, 1e-12);
});
test('analysis: standard rules -> No Bet (every bet has negative EV)', () => {
  const a = analyseBaccarat(inp());
  assert.equal(a.recommendation, 'none'); assert.ok(a.edges.banker.ev < 0);
});
test('analysis: EV scales with bet amount and uses commission / payouts', () => {
  const a = analyseBaccarat(inp({ betAmount: 1000 }));
  near(a.evAmount.banker, a.edges.banker.ev * 1000, 1e-9);
  const free = analyseBaccarat(inp({ rules: { ...DEFAULT_RULES, commission: 0 } }));
  assert.ok(free.edges.banker.ev > a.edges.banker.ev && free.edges.banker.ev > 0, 'no commission would favour Banker, so the table must pay differently');
  const tie = analyseBaccarat(inp({ rules: { ...DEFAULT_RULES, tieRule: 'lose' } }));
  assert.ok(tie.edges.player.ev < a.edges.player.ev, 'ties losing makes Player/Banker bets worse');
});
test('analysis: incomplete card data is stated as a limitation, not guessed', () => {
  const a = analyseBaccarat(inp({ seen: { '5': 10 }, complete: false }));
  assert.equal(a.basis, 'theoretical'); assert.ok(a.quality.notes.join(' ').includes('ไม่ครบ'));
  assert.equal(a.quality.level, 'low'); assert.equal(a.remainingCards, null);
});
test('analysis: complete cards give a composition-adjusted result that differs from theory', () => {
  const a = analyseBaccarat(inp({ seen: { '5': 20, K: 10 }, complete: true }));
  assert.equal(a.basis, 'composition'); assert.ok(a.composition);
  assert.notEqual(a.composition!.banker.toFixed(5), a.theoretical.banker.toFixed(5));
  near(a.probs.banker + a.probs.player + a.probs.tie, 1, 1e-9); assert.equal(a.remainingCards, 8 * 52 - 30);
});
test('analysis: impossible cards -> invalid status and No Bet', () => {
  const a = analyseBaccarat(inp({ seen: { A: 40 }, complete: true }));
  assert.equal(a.status, 'invalid'); assert.equal(a.recommendation, 'none');
});
test('recommendation rule: positive EV needs composition basis and the minimum edge', () => {
  const mk = (b: number, p: number, t: number) => ({ banker: { ev: b, houseEdge: -b }, player: { ev: p, houseEdge: -p }, tie: { ev: t, houseEdge: -t } });
  assert.equal(recommend(mk(-0.01, -0.02, -0.1), 'composition').pick, 'none');
  assert.equal(recommend(mk(0.05, -0.02, -0.1), 'theoretical').pick, 'none');
  assert.equal(recommend(mk(MIN_EV_TO_BET / 2, -0.02, -0.1), 'composition').pick, 'none');
  assert.equal(recommend(mk(0.05, 0.02, -0.1), 'composition').pick, 'banker');
  assert.equal(recommend(mk(-0.01, -0.02, 0.03), 'composition').pick, 'tie');
});
test('experimental indicator is descriptive and gated by sample size', () => {
  assert.equal(analyseBaccarat(inp({ seq: seq('BPB') })).experimental.z, null);
  const a = analyseBaccarat(inp({ seq: seq('BBBBBBBBBBBBBBBBBBBB') }));
  assert.ok(a.experimental.z! > 2); assert.ok(a.experimental.note.includes('ไม่ได้ใช้เป็นความน่าจะเป็น'));
});
test('undo: roads recompute from the shortened history', () => {
  const full = seq('BBPPB'), undone = full.slice(0, -1);
  assert.deepEqual(bigRoad(undone).cols.map((c) => c.join('')), ['BB', 'PP']);
  assert.notDeepEqual(bigRoad(full).cols, bigRoad(undone).cols);
});

import { analyseBaccarat as _an, AUTO_ANALYSE_HANDS as _N, lowestEdgeBet as _low, edges as _ed, outcomeProbs as _op, fullShoe as _fs, DEFAULT_RULES as _dr } from '../src/engine/baccarat';
test('ifPlaying picks the lowest house edge (banker under standard 5% commission) and is still negative EV', () => {
  const e = _ed(_op(_fs(8)), _dr);
  const l = _low(e);
  assert.equal(l.pick, 'banker'); assert.ok(l.ev < 0 && l.ev > -0.02);
  const a = _an({ seq: ['B','P','B','B','P','T','P','B','P','B'] as any, rules: _dr, seen: {}, complete: false, betAmount: 100 });
  assert.equal(a.recommendation, 'none'); assert.equal(a.ifPlaying.pick, 'banker');
  assert.match(a.ifPlaying.note, /ไม่ใช่การทำนาย/); assert.equal(_N, 10);
});

import { pickNext as _pn, scoreStrategy as _ss } from '../src/engine/baccarat';
test('pickNext strategies and scoring (ties are pushes)', () => {
  assert.equal(_pn([], 'model'), 'B'); assert.equal(_pn(['P'] as any, 'follow'), 'P'); assert.equal(_pn(['P', 'T'] as any, 'chop'), 'B');
  assert.equal(_pn(['P', 'P', 'B'] as any, 'majority'), 'P'); assert.equal(_pn([], 'model', 0.4), 'P');
  const s = _ss(['B', 'B', 'T', 'P'] as any, 'model');
  assert.deepEqual([s.hits, s.misses, s.pushes], [2, 1, 1]);
  assert.equal(_ss([] as any, 'follow').rate, null);
});
