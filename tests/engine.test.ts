import test from 'node:test';
import assert from 'node:assert/strict';
import { devig, devig2, formatLine, signedLabel, toDecimal } from '../src/engine/odds';
import { poissonPmf, scoreMatrix, outcome1x2 } from '../src/engine/poisson';
import {
  ahDistribution, ahOutcome, effectiveProb, expectedValue, ouDistribution, ouOutcome, profitFor, splitLine, fairOdds,
} from '../src/engine/markets';
import { fitMarkets, ouSnapshot, totalGoalsFromProb } from '../src/engine/marketAnalysis';
import { deriveTeam, emptyTeam, summarizeH2H, validateTeam, formRating, emptyH2H } from '../src/engine/stats';
import { analyse, InsufficientDataError } from '../src/engine/model';
import { emptyInput } from '../src/engine/defaults';
import { autoSettle, newBets, entriesOf, summarize, profitSeries, type PredictionRecord } from '../src/engine/settlement';
import { backtest } from '../src/engine/backtest';
import type { MatchInput } from '../src/engine/types';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !≈ ${b}`);

test('odds conversion to decimal', () => {
  near(toDecimal(1.95, 'decimal')!, 1.95);
  near(toDecimal(0.95, 'hk')!, 1.95);
  near(toDecimal(0.9, 'malay')!, 1.9);
  near(toDecimal(-0.8, 'malay')!, 2.25);
  near(toDecimal(-1.25, 'indo')!, 1.8);
  near(toDecimal(0.8, 'indo')!, 1.8);
  near(toDecimal(-110, 'american')!, 1.9090909, 1e-6);
  near(toDecimal(150, 'american')!, 2.5);
  assert.equal(toDecimal(0.5, 'decimal'), null);
  assert.equal(toDecimal(50, 'american'), null);
  assert.equal(toDecimal(null, 'hk'), null);
  assert.equal(toDecimal(-1, 'hk'), null);
});

test('margin removal sums to 1 and reports margin', () => {
  const r = devig2(1.9, 1.9);
  near(r.p1, 0.5); near(r.margin, 2 / 1.9 - 1);
  const x = devig([2.1, 3.4, 3.6]);
  near(x.probs.reduce((a, b) => a + b, 0), 1);
  const pw = devig([1.5, 4.5, 7], 'power');
  near(pw.probs.reduce((a, b) => a + b, 0), 1);
  // power method removes proportionally more from long shots
  assert.ok(pw.probs[2] < devig([1.5, 4.5, 7]).probs[2]);
});

test('line labels', () => {
  assert.equal(formatLine(0.75), '0.5/1');
  assert.equal(formatLine(0.25), '0/0.5');
  assert.equal(formatLine(2), '2');
  assert.equal(signedLabel(-1.25), '-1/1.5');
  assert.equal(signedLabel(0), '0');
});

test('poisson pmf and matrix normalisation', () => {
  near(poissonPmf(0, 1.5), Math.exp(-1.5));
  near(poissonPmf(2, 1.5), (Math.exp(-1.5) * 1.5 * 1.5) / 2);
  for (const rho of [0, -0.1, 0.05]) {
    const m = scoreMatrix(1.6, 1.1, rho);
    near(m.flat().reduce((a, b) => a + b, 0), 1);
    const o = outcome1x2(m);
    near(o.home + o.draw + o.away, 1);
    assert.ok(o.home > o.away);
  }
  // negative rho raises 0-0 and 1-1
  assert.ok(scoreMatrix(1.4, 1.2, -0.1)[0][0] > scoreMatrix(1.4, 1.2, 0)[0][0]);
});

test('asian handicap settlement', () => {
  // -0.5: need to win
  assert.equal(ahOutcome(-0.5, 1, 0), 'win'); assert.equal(ahOutcome(-0.5, 1, 1), 'loss');
  // -0.25: draw = half loss, win = win
  assert.equal(ahOutcome(-0.25, 1, 1), 'halfLoss'); assert.equal(ahOutcome(-0.25, 2, 1), 'win'); assert.equal(ahOutcome(-0.25, 0, 1), 'loss');
  // +0.25: draw = half win
  assert.equal(ahOutcome(0.25, 1, 1), 'halfWin'); assert.equal(ahOutcome(0.25, 0, 1), 'loss');
  // 0: draw = push
  assert.equal(ahOutcome(0, 2, 2), 'push'); assert.equal(ahOutcome(0, 1, 0), 'win');
  // -0.75: win by 1 = half win, win by 2 = win, draw = loss
  assert.equal(ahOutcome(-0.75, 1, 0), 'halfWin'); assert.equal(ahOutcome(-0.75, 2, 0), 'win'); assert.equal(ahOutcome(-0.75, 1, 1), 'loss');
  // -1: win by 1 = push
  assert.equal(ahOutcome(-1, 2, 1), 'push'); assert.equal(ahOutcome(-1, 3, 1), 'win');
  // -1.25: win by 1 = half loss
  assert.equal(ahOutcome(-1.25, 2, 1), 'halfLoss'); assert.equal(ahOutcome(-1.25, 3, 1), 'win');
  // +0.75: lose by 1 = half loss
  assert.equal(ahOutcome(0.75, 0, 1), 'halfLoss'); assert.equal(ahOutcome(0.75, 0, 2), 'loss'); assert.equal(ahOutcome(0.75, 1, 1), 'win');
  assert.deepEqual(splitLine(-0.25), [-0.5, 0]);
  assert.deepEqual(splitLine(0.75), [0.5, 1]);
  assert.deepEqual(splitLine(-1), [-1]);
});

test('over/under settlement (whole, half, quarter)', () => {
  assert.equal(ouOutcome('over', 2.5, 3), 'win'); assert.equal(ouOutcome('over', 2.5, 2), 'loss');
  assert.equal(ouOutcome('over', 2, 2), 'push'); assert.equal(ouOutcome('under', 2, 2), 'push');
  assert.equal(ouOutcome('over', 2.25, 2), 'halfLoss'); assert.equal(ouOutcome('over', 2.25, 3), 'win');
  assert.equal(ouOutcome('over', 2.75, 3), 'halfWin'); assert.equal(ouOutcome('under', 2.75, 3), 'halfLoss');
  assert.equal(ouOutcome('under', 2.25, 2), 'halfWin'); assert.equal(ouOutcome('under', 2.25, 1), 'win');
});

test('profit calculations', () => {
  near(profitFor('win', 100, 1.9), 90); near(profitFor('halfWin', 100, 1.9), 45);
  near(profitFor('push', 100, 1.9), 0); near(profitFor('halfLoss', 100, 1.9), -50); near(profitFor('loss', 100, 1.9), -100);
});

test('distributions sum to 1; EV and fair odds consistent', () => {
  const m = scoreMatrix(1.7, 1.0, -0.05);
  for (const h of [-1.5, -1, -0.75, -0.25, 0, 0.25, 0.75]) {
    const d = ahDistribution(m, 'home', h);
    near(Object.values(d).reduce((a, b) => a + b, 0), 1);
    const dA = ahDistribution(m, 'away', -h);
    near(d.win, dA.loss); near(d.halfWin, dA.halfLoss); near(d.push, dA.push);
    const fo = fairOdds(d);
    if (fo) near(expectedValue(d, fo), 0, 1e-9);
  }
  const d = ahDistribution(m, 'home', -0.5);
  near(d.win, outcome1x2(m).home); near(d.push, 0);
  const ov = ouDistribution(m, 'over', 2.5), un = ouDistribution(m, 'under', 2.5);
  near(ov.win + un.win, 1);
  near(effectiveProb(ov), ov.win);
  // push-adjusted effective probability for whole line
  const ov2 = ouDistribution(m, 'over', 2);
  near(effectiveProb(ov2), ov2.win / (1 - ov2.push));
});

test('market fit recovers known goal expectations', () => {
  const lh = 1.8, la = 0.9, m = scoreMatrix(lh, la, -0.05, 12);
  const targets = {
    ah: { homeHcp: -0.75, pHome: effectiveProb(ahDistribution(m, 'home', -0.75)) },
    ou: { line: 2.5, pOver: effectiveProb(ouDistribution(m, 'over', 2.5)) },
    x2: { probs: (() => { const o = outcome1x2(m); return [o.home, o.draw, o.away] as [number, number, number]; })() },
  };
  const f = fitMarkets(targets, { ah: 1, ou: 1, x2: 0.5 }, -0.05, 12, { total: 2.6, sup: 0.3 })!;
  near(f.lambdaHome, lh, 0.03); near(f.lambdaAway, la, 0.03); assert.ok(f.rmse < 0.005);
  // total goals from a single O/U price
  const T = totalGoalsFromProb(2.5, 0.5);
  assert.ok(T > 2.3 && T < 3.0, String(T));
  const snap = ouSnapshot({ line: 2.5, over: 1.9, under: 1.9 }, 'decimal', 'proportional')!;
  near(snap.pOver, 0.5);
});

test('team validation rejects impossible combinations', () => {
  const t = emptyTeam();
  Object.assign(t, { played: 10, wins: 6, draws: 3, losses: 2 });
  assert.ok(validateTeam(t, 'ทีมเจ้าบ้าน').some((e) => /ต้องเท่ากับจำนวนนัดที่เล่น/.test(e)));
  Object.assign(t, { losses: 1, gf: 4, ga: 5 });
  assert.ok(validateTeam(t, 'ทีมเจ้าบ้าน').some((e) => /ต้องไม่น้อยกว่าจำนวนนัดที่ชนะ/.test(e)));
  Object.assign(t, { gf: 15, venueW: 7 });
  assert.ok(validateTeam(t, 'ทีมเจ้าบ้าน').some((e) => /ชนะในบ้าน\/นอกบ้านเกินชนะรวม/.test(e)));
  Object.assign(t, { venueW: 3, shots: 10, shotsOnTarget: 12 });
  assert.ok(validateTeam(t, 'ทีมเจ้าบ้าน').some((e) => /ยิงตรงกรอบเกิน/.test(e)));
  Object.assign(t, { shotsOnTarget: 5, cleanSheets: 12 });
  assert.ok(validateTeam(t, 'ทีมเจ้าบ้าน').some((e) => /คลีนชีต/.test(e)));
  Object.assign(t, { cleanSheets: 4, venueW: 3 });
  assert.deepEqual(validateTeam(t, 'ทีมเจ้าบ้าน'), []);
  assert.ok(validateTeam({ ...emptyTeam(), played: 2.5 }, 'Away').length > 0);
});

test('derived stats and form rating', () => {
  const t = { ...emptyTeam(), played: 10, wins: 5, draws: 3, losses: 2, gf: 15, ga: 9 };
  const d = deriveTeam(t);
  near(d.winPct!, 0.5); near(d.gd!, 6); near(d.gfPm!, 1.5); near(d.ppg!, 1.8);
  assert.equal(formRating(['W', 'W', 'W', 'W', 'W']).rating, 1);
  assert.equal(formRating(['L', 'L', 'L', 'L', 'L']).rating, 0);
  assert.ok(formRating(['W', 'L', 'L', 'L', 'L']).rating! > formRating(['L', 'L', 'L', 'L', 'W']).rating!);
  assert.equal(formRating(['', '', '', '', '']).rating, null);
});

test('H2H aggregation, home/away alternation and recency weights', () => {
  const h = emptyH2H(); h.played = true;
  h.matches[0] = { date: '2026-05-01', home: 'home', hg: 2, ag: 1 };   // fixture home won at home
  h.matches[1] = { date: '2025-11-01', home: 'away', hg: 1, ag: 1 };   // draw, fixture away team was home
  h.matches[2] = { date: '2020-01-01', home: 'away', hg: 0, ag: 3 };   // fixture home team won away (3-0) – old
  h.matches[3] = { date: '2024-01-01', home: 'home', hg: 0, ag: 0 };
  const s = summarizeH2H(h, '2026-12-01', 3)!;
  assert.equal(s.n, 4); assert.equal(s.homeWins, 2); assert.equal(s.draws, 2); assert.equal(s.awayWins, 0);
  near(s.avgGoals, (3 + 2 + 3 + 0) / 4);
  near(s.bttsPct, 0.5); near(s.over25Pct, 0.5); near(s.over15Pct, 0.75); near(s.over35Pct, 0);
  assert.deepEqual(s.homeTeamAway, { n: 2, w: 1, d: 1, l: 0 });
  assert.ok(s.rows[0].weight > s.rows[2].weight * 4);
  // goals are attributed to the right team: match[2] fixture-home scored 3
  assert.equal(s.rows[2].goalsHomeTeam, 3);
  assert.equal(summarizeH2H({ ...h, played: false }, null, 3), null);
});

function sampleInput(): MatchInput {
  const i = emptyInput();
  i.info = { home: 'Alpha FC', away: 'Beta United', league: 'Test League', date: '2026-12-20', time: '19:00', status: 'upcoming', notes: '' };
  i.homeStats = { ...emptyTeam(), played: 16, wins: 10, draws: 3, losses: 3, gf: 30, ga: 14, venueW: 6, venueD: 1, venueL: 1, form: ['W', 'W', 'D', 'W', 'L'], cleanSheets: 6, failedToScore: 2, shots: 220, shotsOnTarget: 90 };
  i.awayStats = { ...emptyTeam(), played: 16, wins: 5, draws: 4, losses: 7, gf: 20, ga: 24, venueW: 2, venueD: 2, venueL: 4, form: ['L', 'D', 'W', 'L', 'L'], cleanSheets: 3, failedToScore: 4 };
  i.ah = { format: 'hk', opening: { line: 0.75, favorite: 'home', favOdds: 0.9, dogOdds: 0.98 }, current: { line: 1, favorite: 'home', favOdds: 0.95, dogOdds: 0.93 } };
  i.ou = { format: 'decimal', opening: { line: 2.5, over: 1.9, under: 1.95 }, current: { line: 2.75, over: 1.95, under: 1.9 } };
  i.x2 = { format: 'decimal', opening: { home: 1.7, draw: 3.9, away: 5 }, current: { home: 1.6, draw: 4.1, away: 5.6 } };
  return i;
}

test('analysis: consistent probabilities and structure', () => {
  const a = analyse(sampleInput());
  near(a.model1x2.home + a.model1x2.draw + a.model1x2.away, 1);
  for (const p of [a.ah!, a.ou!]) {
    near(Object.values(p.dist).reduce((x, y) => x + y, 0), 1);
    assert.ok(p.probRange[0] <= p.effProb + 1e-9 && p.effProb <= p.probRange[1] + 1e-9);
    assert.ok(p.confidence >= 5 && p.confidence <= 95);
    assert.ok(['STRONG VALUE', 'MODERATE VALUE', 'LOW VALUE', 'NO BET'].includes(p.tier));
    assert.ok(p.explanation.length >= 6);
  }
  assert.ok(a.lambda.home > a.lambda.away);
  near(a.lambda.components.reduce((x, c) => x + c.weight, 0), 1);
  // the home side is -1 on a 1.00 line → handicap sign convention
  assert.ok(a.ah!.hcp === -1 || a.ah!.hcp === 1);
  assert.equal(a.ahMove.direction, 'home');
  assert.ok(a.quality.score > 0.5 && !a.quality.limited);
  // Estimated probability and confidence are different quantities
  assert.notEqual(Math.round(a.ah!.effProb * 100), Math.round(a.ah!.confidence));
});

test('analysis: favourite/underdog odds map to the right side', () => {
  const i = sampleInput();
  i.ah.current = { line: 0.5, favorite: 'away', favOdds: 1.7, dogOdds: 2.2 };
  i.ah.format = 'decimal';
  const a = analyse(i);
  assert.equal(a.ahMove.current!.homeHcp, 0.5);
  const homeOdds = a.ah!.side === 'home' ? a.ah!.odds : a.ah!.other.odds;
  near(homeOdds, 2.2);
});

test('analysis: limited data warns, no data throws, impossible data throws', () => {
  const only = emptyInput(); only.info.home = 'A'; only.info.away = 'B';
  only.ou.current = { line: 2.5, over: 1.9, under: 1.9 };
  const a = analyse(only);
  assert.ok(a.quality.limited); assert.ok(a.final.warnings.length > 0); assert.equal(a.ah, null);
  assert.ok(a.ou);
  const none = emptyInput(); none.info.home = 'A'; none.info.away = 'B';
  assert.throws(() => analyse(none), InsufficientDataError);
  const bad = sampleInput(); bad.homeStats.wins = 12;
  assert.throws(() => analyse(bad), /ต้องเท่ากับจำนวนนัดที่เล่น/);
  const noname = sampleInput(); noname.info.away = '';
  assert.throws(() => analyse(noname), /ชื่อทีมเยือน/);
});

test('analysis is deterministic', () => {
  const t = new Date('2026-12-19T00:00:00Z');
  assert.deepEqual(analyse(sampleInput(), undefined, t), analyse(sampleInput(), undefined, t));
});

function rec(score: [number | null, number | null], inp = sampleInput()): PredictionRecord {
  const analysis = analyse(inp);
  return autoSettle({
    id: Math.random().toString(36), createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', isDemo: false,
    input: inp, analysis, score: { home: score[0], away: score[1] }, bets: newBets(analysis),
  });
}

test('automatic settlement from score and profit/ROI', () => {
  const a = analyse(sampleInput());
  const pending = rec([null, null]);
  assert.equal(pending.bets.ah!.status, 'PENDING');
  const r = rec([3, 0]);
  const ahBet = r.bets.ah!, ouBet = r.bets.ou!;
  assert.notEqual(ahBet.status, 'PENDING'); assert.notEqual(ouBet.status, 'PENDING');
  const entries = entriesOf([r, pending]);
  const s = summarize(entries);
  assert.equal(s.total, 4); assert.equal(s.pending, 2); assert.equal(s.settled, 2);
  near(s.stake, 2);
  assert.equal(s.win + s.halfWin + s.push + s.halfLoss + s.loss, 2);
  // manual override is respected and profit follows the override
  const ov = { ...r, bets: { ...r.bets, ah: { ...r.bets.ah!, status: 'LOSS' as const, manual: true, stake: 50 } } };
  assert.equal(autoSettle(ov).bets.ah!.status, 'LOSS');
  const s2 = summarize(entriesOf([ov]).filter((e) => e.market === 'ah'));
  near(s2.net, -50); near(s2.roi!, -1);
  assert.equal(profitSeries(entriesOf([r])).length, 2);
  void a;
});

test('backtest: insufficient sample is not called accurate; metrics computed', () => {
  const recs = [rec([3, 0]), rec([0, 0]), rec([1, 2])];
  const b = backtest(entriesOf(recs));
  assert.equal(b.sufficient, false);
  assert.match(b.verdict, /หลักฐานยังไม่เพียงพอ/);
  assert.ok(b.brier! >= 0 && b.brier! <= 1); assert.ok(b.logLoss! > 0);
  assert.ok(b.calibration.length > 0);
  const empty = backtest([]);
  assert.equal(empty.n, 0); assert.equal(empty.brier, null);
  const many = backtest(entriesOf(Array.from({ length: 20 }, (_, i) => rec([i % 4, (i * 3) % 3]))));
  assert.equal(many.sufficient, true);
  assert.ok(many.byConfidence.length > 0);
});

test('relocalize: English text of old records is refreshed to Thai without changing numbers', async () => {
  const { refreshText, needsRefresh } = await import('../src/engine/relocalize');
  const { exampleInput } = await import('../src/storage/demo');
  const a = analyse(exampleInput());
  const old = JSON.parse(JSON.stringify(a));
  old.final.text = 'The model does not find enough positive expected value.';
  if (old.ah) old.ah.explanation = [{ factor: 'Team form', text: 'Recency-weighted form rating' }];
  assert.ok(needsRefresh(old));
  const rec: any = { id: 'x', createdAt: '', updatedAt: '', isDemo: true, input: exampleInput(), analysis: old, score: { home: null, away: null }, bets: { ah: null, ou: null } };
  const out = refreshText(rec).analysis!;
  assert.match(out.final.text, /[\u0E00-\u0E7F]/);
  assert.equal(out.ah?.ev, old.ah?.ev);
  assert.equal(out.final.tier, old.final.tier);
});
