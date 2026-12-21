/**
 * Probability calibration. Used ONLY when enough settled observations exist.
 * Observations are (predicted probability p, realised value y in [0,1]); pushes are excluded by the caller.
 * Evaluation is chronological: fit on the earlier part, test on the later part (no in-sample flattery).
 */
export const MIN_CALIBRATION = 100;

export interface Obs { p: number; y: number }
const clip = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export interface Platt { a: number; b: number }
/** Platt scaling: p' = sigmoid(a·logit(p) + b), fitted by Newton–Raphson on the log loss (with tiny ridge). */
export function fitPlatt(obs: Obs[]): Platt | null {
  if (obs.length < 10) return null;
  let a = 1, b = 0;
  for (let it = 0; it < 50; it++) {
    let g0 = 0, g1 = 0, h00 = 1e-6, h01 = 0, h11 = 1e-6;
    for (const o of obs) {
      const x = logit(o.p), q = sigmoid(a * x + b), r = q - o.y, w = q * (1 - q);
      g0 += r * x; g1 += r; h00 += w * x * x; h01 += w * x; h11 += w;
    }
    const det = h00 * h11 - h01 * h01;
    if (Math.abs(det) < 1e-12) break;
    const da = (h11 * g0 - h01 * g1) / det, db = (h00 * g1 - h01 * g0) / det;
    a -= da; b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return Number.isFinite(a) && Number.isFinite(b) ? { a, b } : null;
}
export const applyPlatt = (m: Platt, p: number) => sigmoid(m.a * logit(p) + m.b);

/** Isotonic regression (pool-adjacent-violators) -> step function on sorted p. */
export function fitIsotonic(obs: Obs[]): { x: number[]; y: number[] } | null {
  if (obs.length < 10) return null;
  const s = [...obs].sort((u, v) => u.p - v.p);
  const blocks = s.map((o) => ({ sum: o.y, n: 1, x: o.p }));
  const out: { sum: number; n: number; x: number }[] = [];
  for (const b of blocks) {
    out.push({ ...b });
    while (out.length > 1 && out[out.length - 2].sum / out[out.length - 2].n > out[out.length - 1].sum / out[out.length - 1].n) {
      const t = out.pop()!, u = out.pop()!;
      out.push({ sum: u.sum + t.sum, n: u.n + t.n, x: t.x });
    }
  }
  return { x: out.map((b) => b.x), y: out.map((b) => b.sum / b.n) };
}
export function applyIsotonic(m: { x: number[]; y: number[] }, p: number): number {
  for (let i = 0; i < m.x.length; i++) if (p <= m.x[i]) return m.y[i];
  return m.y[m.y.length - 1];
}

const brier = (o: Obs[], f: (p: number) => number) => o.reduce((a, x) => a + (f(x.p) - x.y) ** 2, 0) / o.length;
const ll = (o: Obs[], f: (p: number) => number) => o.reduce((a, x) => a - (x.y * Math.log(clip(f(x.p))) + (1 - x.y) * Math.log(1 - clip(f(x.p)))), 0) / o.length;

export interface CalibrationReport {
  sufficient: boolean; n: number; need: number; nTrain: number; nTest: number;
  platt: Platt | null;
  raw: { brier: number; logLoss: number } | null;
  calibrated: { brier: number; logLoss: number } | null;
  isotonic: { brier: number; logLoss: number } | null;
  message: string;
}
/** Chronological split 70/30. `obs` must already be in chronological order. */
export function evaluateCalibration(obs: Obs[]): CalibrationReport {
  const n = obs.length;
  if (n < MIN_CALIBRATION) return { sufficient: false, n, need: MIN_CALIBRATION, nTrain: 0, nTest: 0, platt: null, raw: null, calibrated: null, isotonic: null, message: `ข้อมูลที่ตัดสินผลแล้ว ${n} รายการ ยังไม่ถึง ${MIN_CALIBRATION} จึงยังไม่ปรับเทียบความน่าจะเป็น (Platt/Isotonic)` };
  const cut = Math.floor(n * 0.7), train = obs.slice(0, cut), test = obs.slice(cut);
  const platt = fitPlatt(train), iso = fitIsotonic(train);
  const id = (p: number) => p;
  return {
    sufficient: true, n, need: MIN_CALIBRATION, nTrain: train.length, nTest: test.length, platt,
    raw: { brier: brier(test, id), logLoss: ll(test, id) },
    calibrated: platt ? { brier: brier(test, (p) => applyPlatt(platt, p)), logLoss: ll(test, (p) => applyPlatt(platt, p)) } : null,
    isotonic: iso ? { brier: brier(test, (p) => applyIsotonic(iso, p)), logLoss: ll(test, (p) => applyIsotonic(iso, p)) } : null,
    message: 'ประเมินบนข้อมูลช่วงหลัง 30% ที่โมเดลปรับเทียบไม่เคยเห็น (แบ่งตามเวลา) ผลในอดีตไม่รับประกันอนาคต',
  };
}
