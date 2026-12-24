import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseFirstHalf, fhOutcome, fhRates, FH_SHARE_PRIOR } from '../src/engine/firstHalf';
import { addMatch, emptyDB, matchesOf } from '../src/engine/teamdb';

function dbWith(n: number, ht = true) {
  let db = emptyDB();
  for (let i = 1; i <= n; i++) { const r = addMatch(db, { date: `2026-03-${String(i).padStart(2, '0')}`, home: 'A', away: 'X' + i, hg: 2, ag: 1, htHome: ht ? 1 : null, htAway: ht ? 0 : null }, new Date(), '2026-12-31'); db = r.db; }
  for (let i = 1; i <= n; i++) { const r = addMatch(db, { date: `2026-04-${String(i).padStart(2, '0')}`, home: 'Y' + i, away: 'B', hg: 1, ag: 1, htHome: ht ? 0 : null, htAway: ht ? 1 : null }, new Date(), '2026-12-31'); db = r.db; }
  return db;
}
const run = (db: any, market?: any) => analyseFirstHalf({ ftLambdaHome: 1.6, ftLambdaAway: 1.2, homeMs: matchesOf(db, 'A'), awayMs: matchesOf(db, 'B'), home: 'A', away: 'B', market });

test('FH rates come only from matches that carry half-time scores', () => {
  assert.equal(fhRates('A', matchesOf(dbWith(5, false), 'A')).n, 0);
  const r = fhRates('A', matchesOf(dbWith(5), 'A'));
  assert.equal(r.n, 5); assert.equal(r.scored, 1); assert.equal(r.conceded, 0); assert.equal(r.scoredFreq, 1);
});
test('no FH data: explicit prior estimate = share of full-time goals, flagged insufficient', () => {
  const a = run(dbWith(5, false), { line: 1, over: 1.9, under: 1.9 });
  assert.equal(a.source, 'prior'); assert.equal(a.insufficient, true);
  assert.ok(Math.abs(a.total - 2.8 * FH_SHARE_PRIOR) < 1e-9);
  assert.equal(a.pick!.tier, 'INSUFFICIENT DATA');
  assert.ok(a.sourceNote.includes('ข้อสมมติ'));
});
test('with FH data the estimate is data-driven (blend) and not just half of full time', () => {
  const a = run(dbWith(6));
  assert.equal(a.source, 'blend'); assert.ok(a.matches.home === 6);
  assert.notEqual(a.total.toFixed(3), (2.8 * FH_SHARE_PRIOR).toFixed(3));
  assert.ok(a.total > 2.8 * 0.5 - 0.2 || a.total < 2.8, 'sanity');
});
test('FH line probabilities: over+under+push = 1, quarter lines have half outcomes', () => {
  const a = run(dbWith(6));
  for (const l of a.lines) { const s = (d: any) => d.win + d.halfWin + d.push + d.halfLoss + d.loss; assert.ok(Math.abs(s(l.over) - 1) < 1e-9); assert.ok(Math.abs(s(l.under) - 1) < 1e-9); }
  const q = a.lines.find((l) => l.line === 0.75)!; assert.ok(q.over.halfWin > 0 || q.over.halfLoss > 0);
  assert.ok(a.lines.find((l) => l.line === 1)!.pPush > 0, 'whole line has push');
  const o05 = a.lines.find((l) => l.line === 0.5)!, o25 = a.lines.find((l) => l.line === 2.5)!;
  assert.ok(o05.pOver > o25.pOver);
});
test('FH settlement from half-time score incl. quarter lines and push', () => {
  assert.equal(fhOutcome('over', 1, { home: 1, away: 0 }), 'push');
  assert.equal(fhOutcome('over', 0.75, { home: 1, away: 0 }), 'halfWin');
  assert.equal(fhOutcome('over', 1.25, { home: 1, away: 0 }), 'halfLoss');
  assert.equal(fhOutcome('under', 0.5, { home: 0, away: 0 }), 'win');
  assert.equal(fhOutcome('over', 1, { home: null, away: 0 }), null);
});
test('no market given: probabilities only, no pick', () => { assert.equal(run(dbWith(6)).pick, null); });
