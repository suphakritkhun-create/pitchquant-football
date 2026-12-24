import test from 'node:test';
import assert from 'node:assert/strict';
import { addMatch, emptyDB, exportBackup, importBackup, matchesOf, removeMatch, summarizeTeam, toLetters, toRecent, toTeamStats, updateMatch, validateMatch, type TeamDB } from '../src/engine/teamdb';
import { emptyTeam } from '../src/engine/stats';

const T = '2026-12-31';
const add = (db: TeamDB, date: string, home: string, away: string, hg: number, ag: number, ht?: [number, number]) => {
  const r = addMatch(db, { date, home, away, hg, ag, htHome: ht?.[0] ?? null, htAway: ht?.[1] ?? null }, new Date('2026-12-01'), T);
  assert.equal(r.status, 'added', r.errors.join()); return r.db;
};
function sample() {
  let db = emptyDB();
  db = add(db, '2026-01-01', 'A', 'B', 2, 0);   // A home W, clean sheet
  db = add(db, '2026-01-08', 'C', 'A', 1, 1);   // A away D, btts
  db = add(db, '2026-01-15', 'A', 'D', 0, 1);   // A home L, failed to score
  db = add(db, '2026-01-22', 'E', 'A', 0, 3);   // A away W, clean sheet, over 2.5
  return db;
}

test('summary: counts, splits, goals, clean sheets, frequencies', () => {
  const s = summarizeTeam('A', sample().matches);
  assert.equal(s.n, 4); assert.equal(s.wins, 2); assert.equal(s.draws, 1); assert.equal(s.losses, 1);
  assert.deepEqual([s.home.w, s.home.d, s.home.l, s.home.n], [1, 0, 1, 2]);
  assert.deepEqual([s.away.w, s.away.d, s.away.l, s.away.n], [1, 1, 0, 2]);
  assert.equal(s.gf, 6); assert.equal(s.ga, 2); assert.equal(s.avgGf, 1.5); assert.equal(s.avgGa, 0.5);
  assert.equal(s.cleanSheets, 2); assert.equal(s.failedToScore, 1);
  assert.equal(s.btts, 1); assert.equal(s.over15, 3); assert.equal(s.over25, 1); assert.equal(s.over35, 0);
  assert.equal(s.under25, 3); assert.equal(s.under35, 4);
  assert.equal(s.points, 7); assert.equal(s.winPct, 0.5);
  assert.equal(s.homePerfPct, 3 / 6); assert.equal(s.awayPerfPct, 4 / 6);
});
test('summary of a team with no matches is null, never zero-filled averages', () => {
  const s = summarizeTeam('Z', sample().matches);
  assert.equal(s.n, 0); assert.equal(s.avgGf, null); assert.equal(s.winPct, null);
});
test('a match is stored once and shared by both teams', () => {
  const db = sample();
  assert.equal(db.matches.length, 4);
  assert.equal(matchesOf(db, 'B').length, 1); assert.equal(matchesOf(db, 'A').length, 4);
  assert.equal(matchesOf(db, 'b')[0].id, matchesOf(db, 'A').find((m) => m.away === 'B')!.id);
});
test('last-10 selection: newest first, capped, strictly-before filter', () => {
  let db = emptyDB();
  for (let i = 1; i <= 12; i++) db = add(db, `2026-02-${String(i).padStart(2, '0')}`, 'A', 'X' + i, 1, 0);
  const l = matchesOf(db, 'A', 10);
  assert.equal(l.length, 10); assert.equal(l[0].date, '2026-02-12'); assert.equal(l[9].date, '2026-02-03');
  assert.equal(matchesOf(db, 'A', 10, '2026-02-05').length, 4);
});
test('duplicate detection (case/space insensitive) and no silent add', () => {
  const db = sample();
  const r = addMatch(db, { date: '2026-01-01', home: ' a ', away: 'B', hg: 5, ag: 5 }, new Date(), T);
  assert.equal(r.status, 'duplicate'); assert.equal(r.db.matches.length, 4);
});
test('validation: future match, bad scores, same team, half-time rules', () => {
  assert.ok(validateMatch({ date: '2027-01-01', home: 'A', away: 'B', hg: 1, ag: 0 }, '2026-12-01').length);
  assert.ok(validateMatch({ date: '2026-01-01', home: 'A', away: 'B', hg: -1, ag: 0 }, T).length);
  assert.ok(validateMatch({ date: '2026-01-01', home: 'A', away: 'B', hg: 1.5, ag: 0 }, T).length);
  assert.ok(validateMatch({ date: '2026-01-01', home: 'A', away: 'a', hg: 1, ag: 0 }, T).length);
  assert.ok(validateMatch({ date: '2026-01-01', home: 'A', away: 'B', hg: 1, ag: 0, htHome: 2, htAway: 0 }, T).length);
  assert.ok(validateMatch({ date: '2026-01-01', home: 'A', away: 'B', hg: 1, ag: 0, htHome: 1, htAway: null }, T).length);
  assert.equal(validateMatch({ date: '2026-01-01', home: 'A', away: 'B', hg: 1, ag: 0, htHome: 1, htAway: 0 }, T).length, 0);
  assert.ok(validateMatch({ date: '', home: 'A', away: 'B', hg: 1, ag: 0 }, T).length);
});
test('edit and delete update summaries; edit cannot create a duplicate', () => {
  let db = sample();
  const id = db.matches[0].id;
  db = updateMatch(db, id, { date: '2026-01-01', home: 'A', away: 'B', hg: 0, ag: 0 }, T).db;
  assert.equal(summarizeTeam('A', db.matches).wins, 1);
  assert.equal(updateMatch(db, id, { date: '2026-01-08', home: 'C', away: 'A', hg: 1, ag: 1 }, T).status, 'duplicate');
  db = removeMatch(db, id);
  assert.equal(summarizeTeam('A', db.matches).n, 3); assert.equal(db.matches.length, 3);
});
test('bridge: recent rows, letters, TeamStats derived without inventing opponent strength', () => {
  const ms = matchesOf(sample(), 'A', 10);
  const r = toRecent('A', ms);
  assert.equal(r[0].venue, 'away'); assert.equal(r[0].gf, 3); assert.equal(r[0].ga, 0); assert.equal(r[0].opp, null);
  assert.deepEqual(toLetters('A', ms), ['W', 'L', 'D', 'W']);
  const ts = toTeamStats('A', ms, 'home', emptyTeam());
  assert.equal(ts.played, 4); assert.equal(ts.venueW, 1); assert.equal(ts.cleanSheets, 2);
  assert.equal(toTeamStats('Z', [], 'home', emptyTeam()).played, null);
});
test('backup export/import: round trip, merge, duplicates skipped, never deletes', () => {
  const db = sample();
  const text = exportBackup(db, [{ id: 'r1' }], new Date('2026-12-01'));
  const r = importBackup(text, emptyDB());
  assert.equal(r.ok, true); assert.equal(r.addedMatches, 4); assert.equal(r.records.length, 1);
  const again = importBackup(text, r.db);
  assert.equal(again.addedMatches, 0); assert.equal(again.skippedDuplicates, 4); assert.equal(again.db.matches.length, 4);
  const extra = add(r.db, '2026-03-01', 'Q', 'R', 1, 1);
  assert.equal(importBackup(text, extra).db.matches.length, 5, 'existing local data is kept');
});
test('import rejects foreign / newer / corrupt files and leaves DB untouched', () => {
  const db = sample();
  assert.equal(importBackup('not json', db).ok, false);
  assert.equal(importBackup('{"app":"other","schema":1}', db).ok, false);
  assert.equal(importBackup('{"app":"pitchquant","schema":99}', db).ok, false);
  const bad = importBackup(JSON.stringify({ app: 'pitchquant', schema: 1, teamdb: { matches: [{ date: 'x', home: 'A', away: 'B', hg: 1, ag: 0 }] } }), db);
  assert.equal(bad.skippedInvalid, 1); assert.equal(bad.db.matches.length, 4);
});
