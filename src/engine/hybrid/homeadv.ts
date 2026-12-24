/**
 * League home advantage estimated from the user's own stored results, shrunk toward the default.
 * Multiplier x is the ratio of home to away expected goals (the engine scales home λ by √x and away λ by 1/√x).
 */
import { dedupeResults, type ResultRow } from './elo';

export const HA_MIN_MATCHES = 30;
export const HA_SHRINK_K = 30;

export interface HomeAdv { value: number; source: 'data' | 'default'; n: number; raw: number | null; note: string }

export function estimateHomeAdvantage(history: ResultRow[], before: string, prior: number): HomeAdv {
  const rows = dedupeResults(history).filter((r) => !before || (r.date && r.date < before));
  const n = rows.length;
  if (n < HA_MIN_MATCHES) return { value: prior, source: 'default', n, raw: null, note: `ใช้ค่าความได้เปรียบเจ้าบ้านตั้งต้น ${prior} (ผลที่บันทึกไว้ ${n} นัด ต้องมีอย่างน้อย ${HA_MIN_MATCHES} นัดจึงจะประเมินจากข้อมูลจริง)` };
  const hg = rows.reduce((s, r) => s + r.hg, 0) + 0.5, ag = rows.reduce((s, r) => s + r.ag, 0) + 0.5; // +0.5: avoids 0/0 on tiny scoring samples
  const raw = hg / ag;
  const w = n / (n + HA_SHRINK_K);
  const value = Math.min(1.8, Math.max(1.0, Math.exp(w * Math.log(raw) + (1 - w) * Math.log(prior))));
  return { value, source: 'data', n, raw, note: `ประเมินจากผล ${n} นัดของคุณ: อัตราส่วนประตูเจ้าบ้าน/ทีมเยือน ${raw.toFixed(2)} ถ่วง ${(w * 100).toFixed(0)}% กับค่าตั้งต้น ${prior} → ใช้ ${value.toFixed(2)}` };
}
