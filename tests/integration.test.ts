import test from 'node:test';
import assert from 'node:assert/strict';
import { localRepo, draftStore } from '../src/storage';
import { buildDemoRecords, exampleInput } from '../src/storage/demo';
import { analyse } from '../src/engine/model';
import { autoSettle, entriesOf, monthly, newBets, profitSeries, summarize, type PredictionRecord } from '../src/engine/settlement';
import { backtest } from '../src/engine/backtest';
import { validateInput } from '../src/engine/stats';
import { betProfit } from '../src/engine/settlement';
import { toCsv } from '../src/engine/csv';

test('workflow: analyse → save → reload → settle → dashboard → backtest', async () => {
  const repo = localRepo('itest');
  const input = exampleInput();
  assert.deepEqual(validateInput(input), []);
  const analysis = analyse(input);
  const rec: PredictionRecord = { id: 'r1', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', isDemo: false, input, analysis, score: { home: null, away: null }, bets: newBets(analysis) };
  await repo.upsert(rec);
  let got = (await repo.list())[0];
  assert.equal(got.id, 'r1');
  assert.equal(got.bets.ah!.status, 'PENDING');
  // settle through score; pending is not counted until then
  assert.equal(summarize(entriesOf([got])).settled, 0);
  got = autoSettle({ ...got, score: { home: 2, away: 2 } });
  await repo.upsert(got);
  const again = (await repo.list())[0];
  assert.equal(again.score.home, 2);
  const s = summarize(entriesOf([again]));
  assert.equal(s.settled, 2);
  assert.equal(s.net, betProfit(again.bets.ah) + betProfit(again.bets.ou));
  assert.equal(profitSeries(entriesOf([again])).length, 2);
  assert.equal(monthly(entriesOf([again])).length, 1);
  await repo.remove(['r1']);
  assert.equal((await repo.list()).length, 0);
});

test('demo data is flagged, valid and evaluated without claiming accuracy on small samples', () => {
  const demo = buildDemoRecords();
  assert.ok(demo.length >= 10 && demo.every((r) => r.isDemo));
  assert.ok(demo.every((r) => validateInput(r.input).length === 0));
  const pending = demo.filter((r) => r.score.home === null);
  assert.ok(pending.length > 0 && pending.every((r) => r.bets.ah?.status === 'PENDING'));
  const b = backtest(entriesOf(demo));
  assert.ok(b.n > 0 && b.n <= demo.length * 2);
  assert.equal(b.sufficient, b.n >= 30);
});

test('drafts persist per user and CSV export is well formed', () => {
  const d = draftStore('u1');
  const input = exampleInput();
  d.save({ input, editingId: null, savedAt: 'x' });
  assert.equal(d.load()?.input.info.home, input.info.home);
  assert.equal(draftStore('u2').load(), null);
  d.clear(); assert.equal(d.load(), null);
  const csv = toCsv(buildDemoRecords());
  const lines = csv.split('\n');
  const cols = lines[0].split(',').length;
  assert.ok(lines.length > 10);
  for (const l of lines.slice(1, 4)) assert.ok(l.length > 0);
  assert.equal(cols, 28);
});
