import test from 'node:test';
import assert from 'node:assert/strict';
import { backtestSimulated, consensus, dealHand, mulberry32, scoreTech, techPick, TECHS } from '../src/engine/bacstrategy';

test('dealer: tableau spot checks', () => {
  const seq = (cards: number[]) => { let i = 0; return () => cards[i++]; };
  assert.equal(dealHand(seq([9, 0, 0, 0])), 'P');
  assert.equal(dealHand(seq([0, 0, 8, 1])), 'B');
  assert.equal(dealHand(seq([2, 3, 1, 2, 3, 0])), 'P');      // P 5 draws 3 -> 8; B 3 draws; B ends 3
  assert.equal(dealHand(seq([2, 2, 3, 3, 6, 4])), 'T');      // P 4 draws 6 -> 0; B 6 draws on a 6 -> 0; tie
  assert.equal(dealHand(seq([2, 3, 3, 3, 5, 4])), 'B');      // P 5 draws 5 -> 0; B 6 stands on a 5 -> B wins
});
test('simulated frequencies match the exact 8-deck probabilities', () => {
  const r = backtestSimulated(250, 7);
  assert.ok(r.hands > 15000);
  assert.ok(Math.abs(r.freq.B - 0.458597) < 0.012, 'B ' + r.freq.B);
  assert.ok(Math.abs(r.freq.P - 0.446247) < 0.012, 'P ' + r.freq.P);
  assert.ok(Math.abs(r.freq.T - 0.095156) < 0.01, 'T ' + r.freq.T);
});
test('no technique beats chance on simulated shoes (hit rate within sampling error of ~50%)', () => {
  const r = backtestSimulated(250, 99);
  for (const t of TECHS) { const s = r.scores[t]; assert.ok(s.rate !== null && s.rate > 0.47 && s.rate < 0.535, `${t} ${s.rate}`); }
  const best = Math.max(...TECHS.map((t) => r.scores[t].rate!));
  assert.ok(best - r.scores.banker.rate! < 0.02, 'nothing meaningfully beats Banker-always');
});
test('techniques use only past hands and consensus is well-formed', () => {
  assert.equal(techPick(['B', 'B', 'B'] as any, 'antidragon'), 'P'); assert.equal(techPick(['B', 'P'] as any, 'follow'), 'P');
  const c = consensus([['B', 'P', 'B', 'B', 'P', 'P', 'B'] as any], ['B', 'P', 'B', 'P'] as any, null);
  assert.ok(c.pick === 'B' || c.pick === 'P'); assert.ok(c.agree >= 1 && c.agree <= TECHS.length);
  const a = consensus([], ['B', 'P'] as any, 0.4); assert.equal(a.picks.cards, 'P');
  assert.deepEqual(scoreTech([['T', 'T'] as any], 'banker'), { hits: 0, misses: 0, abstain: 0, rate: null });
});
