import test from 'node:test';
import assert from 'node:assert/strict';
import { fillOpponentStrength, strengthFromElo } from '../src/engine/hybrid/oppstrength';
import { estimateHomeAdvantage, HA_MIN_MATCHES } from '../src/engine/hybrid/homeadv';
import type { ResultRow } from '../src/engine/hybrid/elo';
import { analyse } from '../src/engine/model';
import { exampleInput } from '../src/storage/demo';
import { emptyRecent } from '../src/engine/defaults';
import { extraMarkets } from '../src/engine/extras';
import { scoreMatrix } from '../src/engine/poisson';

const row = (i: number, home: string, away: string, hg: number, ag: number): ResultRow => ({ date: `2026-01-${String(1 + (i % 28)).padStart(2, '0')}`, home, away, hg, ag, source: 'history' });

test('opponent strength from Elo: strong opponent > weak opponent, unknown stays unknown, manual wins', () => {
  const hist: ResultRow[] = [];
  for (let i = 0; i < 8; i++) { hist.push(row(i, 'Strong', 'Mid' + i, 3, 0)); hist.push(row(i + 8, 'Weak', 'Mid' + i, 0, 3)); }
  const mk = (opponent: string, opp: number | null = null) => ({ date: '', opponent, venue: 'home' as const, gf: 1, ga: 0, opp });
  const out = fillOpponentStrength([mk('Strong'), mk('Weak'), mk('Nobody'), mk('Strong', 2)], hist, '2026-06-01');
  assert.ok(out.recent[0].opp! > 3 && out.recent[1].opp! < 3);
  assert.equal(out.recent[2].opp, null); assert.equal(out.recent[3].opp, 2);
  assert.deepEqual([out.filled, out.manual, out.unknown], [2, 1, 1]);
  assert.ok(strengthFromElo(2500) === 5 && strengthFromElo(0) === 1 && Math.abs(strengthFromElo(1500) - 3) < 1e-9);
});
test('opponent strength: no leakage — results on/after the match date are ignored', () => {
  const hist: ResultRow[] = []; for (let i = 0; i < 8; i++) hist.push({ date: '2026-07-0' + (1 + (i % 8)), home: 'X', away: 'Y' + i, hg: 5, ag: 0, source: 'history' });
  const out = fillOpponentStrength([{ date: '', opponent: 'X', venue: '', gf: 1, ga: 1, opp: null }], hist, '2026-07-01');
  assert.equal(out.filled, 0);
});
test('home advantage: default below the minimum sample, data-driven and shrunk above it', () => {
  const few = estimateHomeAdvantage([row(1, 'A', 'B', 2, 1)], '2026-12-01', 1.25);
  assert.equal(few.source, 'default'); assert.equal(few.value, 1.25);
  const rows: ResultRow[] = []; for (let i = 0; i < 60; i++) rows.push({ date: `2026-01-${String(1 + (i % 28)).padStart(2, '0')}`, home: 'H' + i, away: 'A' + i, hg: 3, ag: 1, source: 'history' });
  const many = estimateHomeAdvantage(rows, '2026-12-01', 1.25);
  assert.equal(many.source, 'data'); assert.ok(many.value > 1.25 && many.value < 3 / 1, 'moves toward the data (raw 3.0) but is shrunk and capped');
  assert.ok(many.value <= 1.8);
  assert.ok(HA_MIN_MATCHES >= 30);
  const none = estimateHomeAdvantage(rows, '2026-01-01', 1.25); assert.equal(none.source, 'default', 'only results before the match date count');
});
test('analysis records the home advantage actually used and the opponent-strength source', () => {
  const inp = exampleInput(); inp.info.date = '2026-12-01';
  inp.recent = { home: [{ date: '', opponent: 'Foe', venue: 'home', gf: 2, ga: 0, opp: null }, ...emptyRecent().slice(1)], away: emptyRecent() };
  const a = analyse(inp, undefined, new Date('2026-12-02'), { history: [] });
  assert.equal(a.hybrid!.homeAdvantage!.source, 'default'); assert.equal(a.hybrid!.oppStrength!.home.unknown, 1);
});
test('extra markets: consistent with the score matrix', () => {
  const m = scoreMatrix(1.6, 1.1, -0.05, 12);
  const x = extraMarkets(m);
  assert.ok(Math.abs(x.dc.homeDraw - (x.home + x.draw)) < 1e-9 && Math.abs(x.home + x.draw + x.away - 1) < 1e-9);
  assert.ok(Math.abs(x.dnb.home + x.dnb.away - 1) < 1e-9);
  assert.ok(x.cleanSheet.home > 0 && x.cleanSheet.home < 1 && x.teamOver15.home < x.teamOver05.home);
  assert.ok(Math.abs(x.winBy.home1 + x.winBy.home2 + x.winBy.home3plus - x.home) < 1e-9);
  assert.ok(x.over[2.5] < x.over[1.5] && x.over[3.5] < x.over[2.5]);
});
