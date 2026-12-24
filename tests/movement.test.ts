import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseAH, analyseOU, analyseX2 } from '../src/engine/marketAnalysis';
import { buildMovementReport, lineStrength, probStrength } from '../src/engine/movement';
import { emptyInput } from '../src/engine/defaults';

const ahIn = (o: any, c: any) => { const i = emptyInput(); i.ah.opening = { ...i.ah.opening, ...o }; i.ah.current = { ...i.ah.current, ...c }; return i.ah; };
const rep = (ah: any) => buildMovementReport(analyseAH(ah, 'H', 'A', 'proportional' as any), null, null, { home: 'H', away: 'A' });

test('home favourite line grows: strengthens HOME (sign normalised)', () => {
  const r = rep(ahIn({ line: 0.25, favorite: 'home', favOdds: 1.95, dogOdds: 1.95 }, { line: 0.5, favorite: 'home', favOdds: 1.95, dogOdds: 1.95 }));
  const s = r.signals.find((x) => x.key === 'ah-line')!;
  assert.ok(s.label.includes('แรงขึ้น')); assert.equal(s.strength, 'moderate');
});
test('away favourite line grows: weakens HOME', () => {
  const r = rep(ahIn({ line: 0.25, favorite: 'away', favOdds: 1.95, dogOdds: 1.95 }, { line: 0.5, favorite: 'away', favOdds: 1.95, dogOdds: 1.95 }));
  assert.ok(r.signals.find((x) => x.key === 'ah-line')!.label.includes('อ่อนลง'));
});
test('favourite switch crosses zero correctly (home -0.25 -> away -0.25 = 0.5 toward away)', () => {
  const m = analyseAH(ahIn({ line: 0.25, favorite: 'home', favOdds: 1.95, dogOdds: 1.95 }, { line: 0.25, favorite: 'away', favOdds: 1.95, dogOdds: 1.95 }), 'H', 'A', 'proportional' as any);
  assert.equal(m.lineShiftTowardHome, -0.5); assert.equal(m.favoriteSwitched, true);
  assert.ok(rep(ahIn({ line: 0.25, favorite: 'home', favOdds: 1.95, dogOdds: 1.95 }, { line: 0.25, favorite: 'away', favOdds: 1.95, dogOdds: 1.95 })).signals.some((s) => s.key === 'unusual'));
});
test('price-only shortening (1.95 -> 1.75) is not read as a stronger team in every market', () => {
  const r = rep(ahIn({ line: 0.5, favorite: 'home', favOdds: 1.95, dogOdds: 1.95 }, { line: 0.5, favorite: 'home', favOdds: 1.75, dogOdds: 2.15 }));
  const s = r.signals.find((x) => x.key === 'ah-price')!;
  assert.ok(s.evidence.join(' ').includes('ไม่ได้แปลว่าทีมแข็งขึ้นในทุกตลาด'));
  assert.notEqual(s.strength, 'none');
});
test('line moved: prices flagged as not comparable', () => {
  const r = rep(ahIn({ line: 0.5, favorite: 'home', favOdds: 1.95, dogOdds: 1.95 }, { line: 0.75, favorite: 'home', favOdds: 1.7, dogOdds: 2.2 }));
  assert.ok(r.signals.some((s) => s.key === 'ah-line-price' && s.evidence.join('').includes('เทียบ')));
});
test('no movement gives no strength; missing opening gives no AH signal', () => {
  const same = { line: 0.5, favorite: 'home', favOdds: 1.95, dogOdds: 1.95 };
  assert.equal(rep(ahIn(same, same)).signals[0].strength, 'none');
  assert.equal(rep(ahIn({ line: null }, same)).signals.length, 0);
});
test('never claims sharp money / volume', () => {
  const r = rep(ahIn({ line: 0.25, favorite: 'home', favOdds: 1.95, dogOdds: 1.95 }, { line: 1, favorite: 'home', favOdds: 1.7, dogOdds: 2.2 }));
  const text = JSON.stringify(r);
  assert.ok(!/sharp|เงินใหญ่|เงินเทพ/i.test(text.replace('ไม่สามารถบอกปริมาณเงินเดิมพัน', '')));
  assert.ok(r.caveat.includes('ไม่สามารถบอกปริมาณเงินเดิมพัน'));
});
test('O/U line change uses implied totals, price change uses probabilities', () => {
  const i = emptyInput();
  i.ou.opening = { ...i.ou.opening, line: 2.5, over: 1.95, under: 1.95 }; i.ou.current = { ...i.ou.current, line: 2.75, over: 1.95, under: 1.95 };
  const r = buildMovementReport(null, analyseOU(i.ou, 'proportional' as any), null, { home: 'H', away: 'A' });
  assert.equal(r.signals[0].key, 'ou-line'); assert.equal(r.signals[0].strength, 'moderate');
});
test('model-market disagreement is shown not hidden; thresholds', () => {
  const i = emptyInput();
  i.x2.opening = { ...i.x2.opening, home: 2.0, draw: 3.4, away: 3.8 }; i.x2.current = { ...i.x2.current, home: 2.0, draw: 3.4, away: 3.8 };
  const r = buildMovementReport(null, null, analyseX2(i.x2, 'H', 'A', 'proportional' as any), { home: 'H', away: 'A', model1x2: { home: 0.7, draw: 0.2, away: 0.1 } });
  assert.equal(r.signals.find((s) => s.key === 'model-1x2')!.strength, 'large');
  assert.equal(lineStrength(0.25), 'moderate'); assert.equal(lineStrength(0.1), 'none'); assert.equal(probStrength(0.07), 'large');
});
