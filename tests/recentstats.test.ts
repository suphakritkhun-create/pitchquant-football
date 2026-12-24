import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTeamStats, isValidRow, summarizeRecent, withDerivedStats } from '../src/engine/recentStats';
import { emptyRecent, emptyInput } from '../src/engine/defaults';
import { emptyTeam, validateInput } from '../src/engine/stats';
import { analyse } from '../src/engine/model';
import { exampleInput } from '../src/storage/demo';
import type { RecentMatch } from '../src/engine/types';

const row = (venue: 'home' | 'away' | '', gf: number | null, ga: number | null, date = '', opponent = 'X'): RecentMatch => ({ date, opponent, venue, gf, ga, opp: null });
const list = (rows: RecentMatch[]) => [...rows, ...emptyRecent()].slice(0, 10);
// W home 2-0, D away 1-1, L home 0-1, W away 3-0, W home 3-2
const SAMPLE = [row('home', 2, 0), row('away', 1, 1), row('home', 0, 1), row('away', 3, 0), row('home', 3, 2)];

test('all required statistics are derived from the rows', () => {
  const s = summarizeRecent(list(SAMPLE));
  assert.equal(s.valid, 5); assert.equal(s.max, 10);
  assert.deepEqual([s.wins, s.draws, s.losses], [3, 1, 1]);
  assert.deepEqual([s.home.n, s.home.w, s.home.d, s.home.l], [3, 2, 0, 1]);
  assert.deepEqual([s.away.n, s.away.w, s.away.d, s.away.l], [2, 1, 1, 0]);
  assert.equal(s.gf, 9); assert.equal(s.ga, 4); assert.equal(s.avgGf, 1.8); assert.equal(s.avgGa, 0.8);
  assert.equal(s.cleanSheets, 2); assert.equal(s.failedToScore, 1); assert.equal(s.btts, 2);
  assert.equal(s.over15, 4); assert.equal(s.over25, 2); assert.equal(s.under25, 3);
  assert.equal(s.points, 10); assert.equal(s.winPct, 0.6); assert.equal(s.over25Pct, 0.4); assert.equal(s.bttsPct, 0.4);
});
test('empty or incomplete rows are never counted as 0-0', () => {
  const s = summarizeRecent(list([row('home', 1, null), row('away', null, 2), row('home', null, null)]));
  assert.equal(s.valid, 0); assert.equal(s.avgGf, null); assert.equal(s.winPct, null); assert.equal(s.gf, 0);
  assert.equal(s.entered, 2 + 1, 'rows with some content are reported as entered, not valid');
  assert.equal(isValidRow(row('', 0, 0)), true, 'a real 0-0 is valid');
  assert.equal(isValidRow(row('', -1, 0)), false); assert.equal(isValidRow(row('', 1.5, 0)), false);
});
test('percentages use only valid rows (7/10 style)', () => {
  const s = summarizeRecent(list([...SAMPLE, row('home', 1, 0), row('away', 0, 0)]));
  assert.equal(s.valid, 7); assert.equal(s.winPct, 4 / 7);
});
test('edit: changing goals recalculates everything affected', () => {
  const a = summarizeRecent(list(SAMPLE));
  const edited = SAMPLE.map((m, i) => (i === 2 ? { ...m, gf: 4, ga: 0 } : m)); // L -> W
  const b = summarizeRecent(list(edited));
  assert.deepEqual([b.wins, b.losses], [a.wins + 1, a.losses - 1]);
  assert.equal(b.gf, a.gf + 4); assert.equal(b.cleanSheets, a.cleanSheets + 1); assert.equal(b.home.w, a.home.w + 1);
});
test('edit: switching Home/Away moves the split correctly', () => {
  const a = summarizeRecent(list(SAMPLE));
  const b = summarizeRecent(list(SAMPLE.map((m, i) => (i === 0 ? { ...m, venue: 'away' as const } : m))));
  assert.equal(b.home.w, a.home.w - 1); assert.equal(b.away.w, a.away.w + 1);
  assert.equal(b.wins, a.wins, 'overall record unchanged');
});
test('delete (clearing a row) recalculates; unknown venue counts overall but not splits', () => {
  const rows = [...SAMPLE]; rows[1] = row('', null, null);
  const s = summarizeRecent(list(rows));
  assert.equal(s.valid, 4); assert.equal(s.draws, 0);
  const u = summarizeRecent(list([row('', 2, 0)]));
  assert.equal(u.wins, 1); assert.equal(u.home.n + u.away.n, 0); assert.equal(u.unknownVenue, 1);
});
test('date ordering: newest first for form letters when all rows are dated', () => {
  const s = summarizeRecent(list([row('home', 0, 1, '2026-01-01'), row('home', 2, 0, '2026-03-01')]));
  assert.deepEqual(s.letters, ['W', 'L']);
});
test('engine stats come from the rows; fixture side picks the right split', () => {
  const t = deriveTeamStats(list(SAMPLE), 'home', emptyTeam());
  assert.equal(t.played, 5); assert.equal(t.wins, 3); assert.deepEqual([t.venueW, t.venueD, t.venueL], [2, 0, 1]);
  const u = deriveTeamStats(list(SAMPLE), 'away', emptyTeam());
  assert.deepEqual([u.venueW, u.venueD, u.venueL], [1, 1, 0]);
  assert.deepEqual(t.form, ['W', 'D', 'L', 'W', 'W']);
});
test('no rows: saved legacy statistics are preserved', () => {
  const legacy = { ...emptyTeam(), played: 20, wins: 10, draws: 5, losses: 5, gf: 30, ga: 20 };
  assert.deepEqual(deriveTeamStats(emptyRecent(), 'home', legacy), legacy);
});
test('home and away datasets are independent', () => {
  const inp = emptyInput();
  inp.info.home = 'H'; inp.info.away = 'A';
  inp.recent = { home: list(SAMPLE), away: list([row('home', 0, 0), row('away', 0, 2)]) };
  const out = withDerivedStats(inp);
  assert.equal(out.homeStats.played, 5); assert.equal(out.awayStats.played, 2);
  assert.equal(out.awayStats.wins, 0); assert.equal(out.awayStats.losses, 1);
  assert.equal(inp.homeStats.played, null, 'input is not mutated');
});
test('the prediction engine receives the derived statistics', () => {
  const base = exampleInput();
  const mk = (gf: number) => { const i = structuredClone(base); i.recent = { home: list(Array.from({ length: 8 }, () => row('home', gf, 0))), away: list(Array.from({ length: 8 }, () => row('away', 1, 1))) }; return withDerivedStats(i); };
  const hi = mk(4), lo = mk(0);
  assert.equal(hi.homeStats.gf, 32); assert.equal(lo.homeStats.gf, 0);
  const aHi = analyse(hi, undefined, new Date('2026-12-01'), { history: [] }), aLo = analyse(lo, undefined, new Date('2026-12-01'), { history: [] });
  const pHi = aHi.hybrid!.components.find((c) => c.key === 'poisson')!, pLo = aLo.hybrid!.components.find((c) => c.key === 'poisson')!;
  assert.ok(pHi.lambdaHome! > pLo.lambdaHome!, 'higher scoring rows raise the Poisson home expectation');
  assert.ok(aHi.lambda.home > aLo.lambda.home);
});
test('validation: derived statistics never trigger manual-stat errors; bad rows are reported', () => {
  const i = exampleInput(); i.recent = { home: list([row('home', 2, 0), row('away', 1, 1)]), away: list([row('home', 1, 0)]) };
  assert.deepEqual(validateInput(withDerivedStats(i)).filter((m) => m.includes('ผลล่าสุด')), []);
  i.recent.home[3] = { ...row('home', 1, null) };
  assert.ok(validateInput(i).some((m) => m.includes('ผลล่าสุด')));
});
