import type { OddsFormat } from './types';

export const ODDS_FORMATS: { value: OddsFormat; label: string; hint: string }[] = [
  { value: 'decimal', label: 'เดซิมัล (Decimal)', hint: 'เช่น 1.95 (รวมเงินต้น)' },
  { value: 'hk', label: 'ฮ่องกง', hint: 'เช่น 0.95 (เฉพาะกำไร)' },
  { value: 'malay', label: 'มาเลย์', hint: 'เช่น 0.95 หรือ -0.95' },
  { value: 'indo', label: 'อินโดนีเซีย', hint: 'เช่น 0.95 หรือ -1.05' },
  { value: 'american', label: 'อเมริกัน', hint: 'เช่น -105 หรือ +110' },
];

/** Convert odds in any supported format to decimal odds. Returns null when invalid. */
export function toDecimal(value: number | null | undefined, fmt: OddsFormat): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  let d: number;
  switch (fmt) {
    case 'decimal':
      d = value;
      break;
    case 'hk':
      if (value <= 0) return null;
      d = 1 + value;
      break;
    case 'malay':
      if (value === 0) return null;
      d = value > 0 ? 1 + value : 1 + 1 / Math.abs(value);
      break;
    case 'indo':
      if (value === 0) return null;
      d = value > 0 ? 1 + value : 1 + 1 / Math.abs(value);
      break;
    case 'american':
      if (Math.abs(value) < 100) return null;
      d = value > 0 ? 1 + value / 100 : 1 + 100 / Math.abs(value);
      break;
  }
  return d > 1 && Number.isFinite(d) ? d : null;
}

export const impliedProb = (decimal: number): number => 1 / decimal;

export type DevigMethod = 'proportional' | 'power';

/** Remove bookmaker margin from a set of decimal odds covering a complete market. */
export function devig(decimals: number[], method: DevigMethod = 'proportional'): { probs: number[]; margin: number; raw: number[] } {
  const raw = decimals.map(impliedProb);
  const sum = raw.reduce((a, b) => a + b, 0);
  const margin = sum - 1;
  if (method === 'power' && sum > 1) {
    // find k such that sum(raw_i^k) = 1 (k >= 1)
    let lo = 1, hi = 30;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      const s = raw.reduce((a, r) => a + Math.pow(r, mid), 0);
      if (s > 1) lo = mid; else hi = mid;
    }
    const k = (lo + hi) / 2;
    const probs = raw.map((r) => Math.pow(r, k));
    const t = probs.reduce((a, b) => a + b, 0);
    return { probs: probs.map((p) => p / t), margin, raw };
  }
  return { probs: raw.map((r) => r / sum), margin, raw };
}

export const devig2 = (d1: number, d2: number, method: DevigMethod = 'proportional') => {
  const r = devig([d1, d2], method);
  return { p1: r.probs[0], p2: r.probs[1], margin: r.margin };
};

// ---------- Handicap / goal line helpers ----------

export interface LineOption { label: string; value: number }

/** Asian handicap dropdown exactly as specified (note: the spec has no 3/3.5 or 3.5/4). */
export const AH_LINE_OPTIONS: LineOption[] = [
  ['0', 0], ['0/0.5', 0.25], ['0.5', 0.5], ['0.5/1', 0.75], ['1', 1], ['1/1.5', 1.25], ['1.5', 1.5],
  ['1.5/2', 1.75], ['2', 2], ['2/2.5', 2.25], ['2.5', 2.5], ['2.5/3', 2.75], ['3', 3], ['3.5', 3.5], ['4', 4],
].map(([label, value]) => ({ label: label as string, value: value as number }));

/** Goal-line dropdown: the ten specified lines plus the quarter lines between them. */
export const OU_LINE_OPTIONS: LineOption[] = (() => {
  const out: LineOption[] = [];
  for (let q = 2; q <= 20; q++) {
    const v = q / 4;
    const whole = q % 2 === 0;
    const lo = Math.floor(v * 2) / 2;
    out.push({ value: v, label: whole ? v.toFixed(1) : `${v.toFixed(2)} (${trim(lo)}/${trim(lo + 0.5)})` });
  }
  return out;
})();

function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : String(n);
}

/** 0.75 -> "0.5/1", 1 -> "1" */
export function formatLine(v: number): string {
  const q = Math.round(v * 4);
  if (q % 2 === 0) return String(q / 4);
  return `${trim((q - 1) / 4)}/${trim((q + 1) / 4)}`;
}

/** Signed handicap label, e.g. -0.75 -> "-0.5/1", 0.25 -> "+0/0.5", 0 -> "0". */
export function signedLabel(h: number): string {
  if (Math.abs(h) < 1e-9) return '0';
  return `${h < 0 ? '-' : '+'}${formatLine(Math.abs(h))}`;
}

export const fmtPct = (p: number | null | undefined, d = 1): string => (p === null || p === undefined || !Number.isFinite(p) ? '–' : `${(p * 100).toFixed(d)}%`);
export const fmtNum = (n: number | null | undefined, d = 2): string => (n === null || n === undefined || !Number.isFinite(n) ? '–' : n.toFixed(d));
