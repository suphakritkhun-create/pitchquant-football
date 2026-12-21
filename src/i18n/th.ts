/**
 * Shared Thai terminology (single source of truth for user-facing football/betting terms).
 * Stored identifiers (e.g. tier 'STRONG VALUE', status 'HALF_WIN') are NOT translated – they are
 * persisted in saved records. Use these maps to display them.
 */
import type { Outcome5, Risk, SettleStatus, Tier } from '../engine/types';

export const APP_NAME = 'PITCHQUANT';

export const TERMS = {
  matchAnalysis: 'วิเคราะห์ฟุตบอล',
  predictionsSummary: 'สรุปทีเด็ด',
  homeTeam: 'ทีมเจ้าบ้าน',
  awayTeam: 'ทีมเยือน',
  favourite: 'ทีมต่อ',
  underdog: 'ทีมรอง',
  handicap: 'ราคาต่อรอง',
  overUnder: 'สูง/ต่ำ',
  over: 'สูง',
  under: 'ต่ำ',
  openingOdds: 'ราคาเปิด',
  currentOdds: 'ราคาปัจจุบัน',
  h2h: 'สถิติการพบกัน',
  confidence: 'ความมั่นใจ',
  prediction: 'ทรรศนะ',
  performance: 'ผลงาน',
  history: 'ประวัติ',
  pending: 'รอผล',
  analyze: 'วิเคราะห์',
  viewFull: 'ดูบทวิเคราะห์ฉบับเต็ม',
  edit: 'แก้ไข',
  delete: 'ลบ',
  duplicate: 'ทำสำเนา',
  estimatedProb: 'ความน่าจะเป็นที่ประเมิน',
  modelConfidence: 'ความมั่นใจของโมเดล',
  expectedValue: 'ค่าคาดหวัง (EV)',
  actualAccuracy: 'ความแม่นยำจริงย้อนหลัง',
} as const;

/** Settlement status → Thai (required wording). */
export const STATUS_TH: Record<SettleStatus, string> = {
  PENDING: 'รอผล',
  WIN: 'ชนะ',
  HALF_WIN: 'ชนะครึ่ง',
  PUSH: 'เสมอ (คืนทุน)',
  HALF_LOSS: 'แพ้ครึ่ง',
  LOSS: 'แพ้',
};

export const OUTCOME_TH: Record<Outcome5, string> = {
  win: 'ชนะเต็ม', halfWin: 'ชนะครึ่ง', push: 'เสมอ (คืนทุน)', halfLoss: 'แพ้ครึ่ง', loss: 'แพ้เต็ม',
};

export const TIER_TH: Record<Tier, string> = {
  'STRONG VALUE': 'คุ้มค่ามาก',
  'MODERATE VALUE': 'คุ้มค่าปานกลาง',
  'LOW VALUE': 'คุ้มค่าน้อย',
  'NO BET': 'ไม่แนะนำให้เล่น',
  'INSUFFICIENT DATA': 'ข้อมูลไม่เพียงพอ',
};
export const TIER_NOTE_TH: Record<Tier, string> = {
  'STRONG VALUE': 'มีส่วนต่างเชิงบวกชัดเจนและความมั่นใจสูง',
  'MODERATE VALUE': 'มีส่วนต่างเชิงบวก แต่ความมั่นใจหรือความทนทานของผลอยู่ระดับปานกลาง',
  'LOW VALUE': 'ส่วนต่างเล็กน้อยหรือไม่แน่นอน',
  'NO BET': 'ไม่มีส่วนต่างที่ราคาปัจจุบัน การไม่เล่นคือคำแนะนำ',
  'INSUFFICIENT DATA': 'หลักฐานเชิงสถิติไม่พอ ระบบจึงไม่ให้คำแนะนำ',
};

export const RISK_TH: Record<Risk, string> = { Low: 'ต่ำ', Medium: 'ปานกลาง', High: 'สูง' };
export const CONF_LABEL_TH: Record<'High' | 'Medium' | 'Low', string> = { High: 'สูง', Medium: 'ปานกลาง', Low: 'ต่ำ' };
export const RELIABILITY_TH = { Good: 'ดี', Moderate: 'ปานกลาง', Limited: 'จำกัด' } as const;

export const MATCH_STATUS_TH = { upcoming: 'ยังไม่แข่ง', live: 'กำลังแข่ง', finished: 'จบแล้ว' } as const;

export const ODDS_FORMAT_TH = { decimal: 'เดซิมัล (Decimal)', hk: 'ฮ่องกง', malay: 'มาเลย์', indo: 'อินโดนีเซีย', american: 'อเมริกัน' } as const;

/** Thai-style number/date helpers */
export const fmtDateTh = (iso: string | null | undefined): string => {
  if (!iso) return 'ไม่ระบุวันที่';
  const d = new Date(iso.length <= 10 ? iso + 'T00:00:00' : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
};
