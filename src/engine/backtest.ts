/**
 * Model evaluation. Strictly separate from prediction generation: it only reads saved, settled
 * predictions and never changes them.
 *
 * Realised value y per settled pick: win 1, half win .75, half loss .25, loss 0 (pushes are excluded).
 * Predicted value p is the model's push-adjusted effective probability stored at analysis time.
 */
import { OUTCOME_CREDIT, STATUS_TO_OUTCOME } from './markets';
import { signedLabel as signedLabelOf } from './odds';
import { betProfit, summarize, type Entry } from './settlement';
import type { AHPick } from './model';

export const MIN_SAMPLE = 30;

export interface Group { key: string; n: number; accuracy: number | null; avgPred: number | null; roi: number | null; net: number }
export interface CalBin { lo: number; hi: number; n: number; avgPred: number; avgObs: number }
export interface Backtest {
  n: number; nonPush: number; accuracy: number | null; brier: number | null; logLoss: number | null;
  marketBrier: number | null; marketN: number; baselineBrier: number | null;
  ece: number | null; roi: number | null; net: number; stake: number;
  accuracyCI: [number, number] | null;
  calibration: CalBin[];
  byConfidence: Group[]; byAHLine: Group[]; byOULine: Group[];
  sufficient: boolean; verdict: string;
}

function wilson(k: number, n: number): [number, number] | null {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}

function group(entries: Entry[], keyOf: (e: Entry) => string, order?: string[]): Group[] {
  const m = new Map<string, Entry[]>();
  for (const e of entries) m.set(keyOf(e), [...(m.get(keyOf(e)) ?? []), e]);
  const keys = [...m.keys()].sort((a, b) => (order ? order.indexOf(a) - order.indexOf(b) : a.localeCompare(b, undefined, { numeric: true })));
  return keys.map((key) => {
    const es = m.get(key)!, s = summarize(es);
    return { key, n: s.settled, accuracy: s.accuracy, avgPred: s.avgProb, roi: s.roi, net: s.net };
  });
}

export function backtest(all: Entry[]): Backtest {
  const settled = all.filter((e) => e.bet.status !== 'PENDING');
  const pts = settled
    .map((e) => ({ e, y: OUTCOME_CREDIT[STATUS_TO_OUTCOME[e.bet.status as Exclude<typeof e.bet.status, 'PENDING'>]], p: Math.min(1 - 1e-6, Math.max(1e-6, e.pick.effProb)) }))
    .filter((x): x is { e: Entry; y: number; p: number } => x.y !== null);
  const n = pts.length;
  const s = summarize(settled);
  const mean = (f: (x: (typeof pts)[number]) => number) => (n ? pts.reduce((a, x) => a + f(x), 0) / n : null);
  const brier = mean((x) => (x.p - x.y) ** 2);
  const logLoss = mean((x) => -(x.y * Math.log(x.p) + (1 - x.y) * Math.log(1 - x.p)));
  const withMkt = pts.filter((x) => x.e.pick.marketProb !== null);
  const marketBrier = withMkt.length ? withMkt.reduce((a, x) => a + (x.e.pick.marketProb! - x.y) ** 2, 0) / withMkt.length : null;
  const ownBrierOnMkt = withMkt.length ? withMkt.reduce((a, x) => a + (x.p - x.y) ** 2, 0) / withMkt.length : null;

  const cal: CalBin[] = [];
  for (let lo = 0; lo < 1; lo += 0.1) {
    const hi = lo + 0.1;
    const inBin = pts.filter((x) => x.p >= lo - 1e-9 && (x.p < hi - 1e-9 || (hi >= 1 && x.p <= 1)));
    if (inBin.length) cal.push({ lo, hi, n: inBin.length, avgPred: inBin.reduce((a, x) => a + x.p, 0) / inBin.length, avgObs: inBin.reduce((a, x) => a + x.y, 0) / inBin.length });
  }
  const ece = n ? cal.reduce((a, b) => a + (b.n / n) * Math.abs(b.avgPred - b.avgObs), 0) : null;
  const accuracy = n ? pts.reduce((a, x) => a + x.y, 0) / n : null;
  const hits = pts.filter((x) => x.y >= 0.75).length;

  const confBucket = (e: Entry) => (e.pick.confidence >= 70 ? '70–100' : e.pick.confidence >= 55 ? '55–70' : e.pick.confidence >= 40 ? '40–55' : '0–40');
  const sufficient = n >= MIN_SAMPLE;
  let verdict: string;
  if (!n) verdict = 'ยังไม่มีทรรศนะที่ตัดสินผลแล้ว กรุณาบันทึกผลการแข่งขันเพื่อดูตัวชี้วัดการตรวจสอบโมเดล';
  else if (!sufficient) verdict = `หลักฐานยังไม่เพียงพอ: มีทรรศนะที่ตัดสินผลแล้วและไม่เสมอ ${n} รายการ (ต้องมีอย่างน้อย ${MIN_SAMPLE} รายการ สถิติการปรับเทียบจึงจะมีความหมาย) ตัวเลขตอนนี้ยังบอกไม่ได้ว่าโมเดลแม่นหรือไม่แม่น`;
  else {
    const parts: string[] = [`คำนวณจากทรรศนะที่ตัดสินผลแล้วและไม่เสมอ ${n} รายการ`];
    if (marketBrier !== null && ownBrierOnMkt !== null)
      parts.push(`คะแนน Brier ของโมเดล ${ownBrierOnMkt.toFixed(3)} เทียบกับตลาดที่หักค่าน้ำแล้ว ${marketBrier.toFixed(3)} ในตัวเลือกชุดเดียวกัน (ยิ่งต่ำยิ่งดี)`);
    if (ece !== null) parts.push(`ช่องว่างการปรับเทียบเฉลี่ย ${(ece * 100).toFixed(1)} จุดเปอร์เซ็นต์`);
    parts.push('แม้มีตัวอย่างเท่านี้ ผลการปรับเทียบในอดีตก็ไม่ได้รับประกันความแม่นยำหรือกำไรในอนาคต');
    verdict = parts.join(' ');
  }

  return {
    n, nonPush: n, accuracy, brier, logLoss, marketBrier, marketN: withMkt.length, baselineBrier: n ? 0.25 : null,
    ece, roi: s.roi, net: settled.reduce((a, e) => a + betProfit(e.bet), 0), stake: s.stake,
    accuracyCI: wilson(hits, n), calibration: cal,
    byConfidence: group(settled, confBucket, ['0–40', '40–55', '55–70', '70–100']),
    byAHLine: group(settled.filter((e) => e.market === 'ah'), (e) => signedLabelOf((e.pick as AHPick).hcp)),
    byOULine: group(settled.filter((e) => e.market === 'ou'), (e) => String((e.pick as unknown as { line: number }).line)),
    sufficient, verdict,
  };
}
