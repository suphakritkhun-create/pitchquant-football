/**
 * Market Movement Engine. Interprets opening -> current market changes WITHOUT over-claiming.
 *  - Handicap signs are normalised to the HOME team before any comparison (see AHSnapshot.homeHcp).
 *  - Prices are only compared like-for-like when the line (and favourite) is unchanged; a line shift is reported separately.
 *  - Nothing here infers betting volume, liquidity, or "sharp" money: odds alone cannot show that.
 * Every signal carries the exact input values that support it.
 */
import type { AHMovement, OUMovement, X2Movement } from './marketAnalysis';
import { signedLabel } from './odds';

export type Strength = 'none' | 'small' | 'moderate' | 'large';
export interface Signal { key: string; label: string; strength: Strength; evidence: string[] }

export interface MovementContext {
  home: string; away: string;
  /** Model 1X2 probabilities (for market-model disagreement). */
  model1x2?: { home: number; draw: number; away: number } | null;
  /** Model probability vs margin-free market probability of the selection the model picked. */
  ahPick?: { team: string; modelProb: number; marketProb: number | null } | null;
  ouPick?: { side: 'over' | 'under'; modelProb: number; marketProb: number | null } | null;
}
export interface MovementReport { signals: Signal[]; caveat: string; hasData: boolean }

export const CAVEAT = 'การตีความนี้ใช้เฉพาะตัวเลขราคาที่คุณกรอก ไม่สามารถบอกปริมาณเงินเดิมพัน สภาพคล่อง หรือเจตนาของผู้เล่นในตลาดได้ และไม่ได้พิสูจน์ว่าฝั่งใดจะถูก';

export const probStrength = (d: number): Strength => { const a = Math.abs(d); return a >= 0.06 ? 'large' : a >= 0.03 ? 'moderate' : a >= 0.015 ? 'small' : 'none'; };
export const lineStrength = (d: number): Strength => { const a = Math.abs(d); return a >= 0.5 - 1e-9 ? 'large' : a >= 0.25 - 1e-9 ? 'moderate' : 'none'; };
const pp = (x: number) => (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + ' จุด';
const pct = (x: number) => (x * 100).toFixed(1) + '%';
const o2 = (x: number) => x.toFixed(2);

export function buildMovementReport(ah: AHMovement | null, ou: OUMovement | null, x2: X2Movement | null, ctx: MovementContext): MovementReport {
  const signals: Signal[] = [];
  const nm = (s: 'home' | 'away') => (s === 'home' ? ctx.home || 'ทีมเจ้าบ้าน' : ctx.away || 'ทีมเยือน');

  // ---------------- Asian handicap
  if (ah?.opening && ah.current) {
    const o = ah.opening, c = ah.current, shift = ah.lineShiftTowardHome ?? 0;
    const lineMoved = Math.abs(shift) > 1e-9;
    const ev = [`เส้นตอนเปิด (มุมเจ้าบ้าน): ${signedLabel(o.homeHcp)} → ปัจจุบัน: ${signedLabel(c.homeHcp)}`];
    if (lineMoved) {
      const toward = shift > 0 ? 'home' : 'away';
      signals.push({
        key: 'ah-line', label: `เส้นราคาต่อรอง${shift > 0 ? 'แรงขึ้น' : 'อ่อนลง'}สำหรับ ${nm('home')} (${nm(toward)} ถูกตลาดให้ค่ามากขึ้น)`, strength: lineStrength(shift),
        evidence: [...ev, `ขยับ ${Math.abs(shift)} ประตูไปทาง ${nm(toward)}`, ...(ah.favoriteSwitched ? ['ทีมต่อเปลี่ยนฝั่ง'] : [])],
      });
      const fe = [`ราคาน้ำทีมต่อ ${o2(o.favDec)} → ${o2(c.favDec)} / ทีมรอง ${o2(o.dogDec)} → ${o2(c.dogDec)}`, 'เส้นเปลี่ยน จึงเทียบราคาน้ำเดิมกับใหม่ตรง ๆ ไม่ได้ (ไม่ใช่ตลาดเดียวกัน)'];
      signals.push({ key: 'ah-line-price', label: 'เส้นขยับพร้อมราคาขยับ (เทียบราคาไม่ได้โดยตรง)', strength: 'none', evidence: fe });
    } else {
      const d = (ah.homeProbChange ?? 0);
      const str = probStrength(d);
      const side = d > 0 ? 'home' : 'away';
      const stFav = ah.favOddsState, stDog = ah.dogOddsState;
      const label = str === 'none' ? 'เส้นและราคาน้ำแทบไม่เปลี่ยน' : `ราคาน้ำขยับโดยเส้นเท่าเดิม: ความน่าจะเป็นที่ปรับสมดุลขยับไปทาง ${nm(side)}`;
      signals.push({
        key: 'ah-price', label, strength: str,
        evidence: [...ev, `น้ำทีมต่อ ${o2(o.favDec)} → ${o2(c.favDec)} (${stFav === 'shortening' ? 'ต่ำลง' : stFav === 'drifting' ? 'สูงขึ้น' : 'เท่าเดิม'}) · น้ำทีมรอง ${o2(o.dogDec)} → ${o2(c.dogDec)} (${stDog === 'shortening' ? 'ต่ำลง' : stDog === 'drifting' ? 'สูงขึ้น' : 'เท่าเดิม'})`,
          `ความน่าจะเป็นหลังหักค่าน้ำ เจ้าบ้าน ${pct(o.pHome)} → ${pct(c.pHome)} (${pp(d)})`,
          'ราคาต่ำลง = ตลาดให้ความน่าจะเป็นสูงขึ้นกับตัวเลือกนั้นในตลาดนี้เท่านั้น ไม่ได้แปลว่าทีมแข็งขึ้นในทุกตลาด'],
      });
    }
  }

  // ---------------- Over / Under
  if (ou?.opening && ou.current) {
    const o = ou.opening, c = ou.current;
    const lm = ou.lineMove ?? 0, dp = ou.pOverChange ?? 0, dt = ou.totalChange ?? 0;
    const ev = [`เส้นประตู ${o.line} → ${c.line}`, `น้ำสูง ${o2(o.overDec)} → ${o2(c.overDec)} · น้ำต่ำ ${o2(o.underDec)} → ${o2(c.underDec)}`, `ประตูรวมที่ราคาบ่งชี้ ${o.expectedTotal.toFixed(2)} → ${c.expectedTotal.toFixed(2)} (${dt >= 0 ? '+' : ''}${dt.toFixed(2)})`];
    if (Math.abs(lm) > 1e-9) {
      signals.push({ key: 'ou-line', label: `เส้นสูง/ต่ำ${lm > 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${Math.abs(lm)} ประตู`, strength: lineStrength(lm), evidence: [...ev, 'เส้นเปลี่ยน จึงเทียบราคาน้ำตรง ๆ ไม่ได้ ใช้ประตูรวมที่บ่งชี้เทียบแทน'] });
    } else {
      const str = probStrength(dp);
      signals.push({ key: 'ou-price', label: str === 'none' ? 'เส้นและราคาสูง/ต่ำแทบไม่เปลี่ยน' : `เส้นเท่าเดิม ราคาน้ำขยับไปทาง${dp > 0 ? 'สูง' : 'ต่ำ'}`, strength: str, evidence: [...ev, `ความน่าจะเป็นสูงหลังหักค่าน้ำ ${pct(o.pOver)} → ${pct(c.pOver)} (${pp(dp)})`] });
    }
  }

  // ---------------- 1X2
  if (x2?.opening && x2.current && x2.change) {
    const [h, d, a] = x2.change, o = x2.opening, c = x2.current;
    const big = Math.max(Math.abs(h), Math.abs(d), Math.abs(a));
    signals.push({
      key: 'x2', label: big < 0.015 ? 'ตลาด 1X2 แทบไม่เปลี่ยน' : `ตลาด 1X2 ขยับไปทาง ${h - a > 0.015 ? nm('home') : a - h > 0.015 ? nm('away') : 'เสมอ'}`, strength: probStrength(big),
      evidence: [`ราคา เจ้าบ้าน ${o2(o.dec[0])} → ${o2(c.dec[0])} · เสมอ ${o2(o.dec[1])} → ${o2(c.dec[1])} · เยือน ${o2(o.dec[2])} → ${o2(c.dec[2])}`, `ความน่าจะเป็นหลังหักค่าน้ำ เจ้าบ้าน ${pp(h)} · เสมอ ${pp(d)} · เยือน ${pp(a)}`],
    });
  }

  // ---------------- model vs market (disagreement shown, never hidden)
  if (ctx.model1x2 && x2?.current) {
    const m = ctx.model1x2, k = x2.current.probs;
    const gap = [m.home - k[0], m.draw - k[1], m.away - k[2]];
    const worst = Math.max(...gap.map(Math.abs));
    signals.push({
      key: 'model-1x2', label: worst < 0.03 ? 'โมเดลและตลาด 1X2 สอดคล้องกัน' : 'โมเดลและตลาด 1X2 ไม่ตรงกัน', strength: probStrength(worst),
      evidence: [`โมเดล เจ้าบ้าน/เสมอ/เยือน ${pct(m.home)} / ${pct(m.draw)} / ${pct(m.away)}`, `ตลาดหลังหักค่าน้ำ ${pct(k[0])} / ${pct(k[1])} / ${pct(k[2])}`, 'ความไม่ตรงกันไม่ได้พิสูจน์ว่าโมเดลหรือตลาดฝั่งใดผิด'],
    });
  }
  const pick = ctx.ahPick;
  if (pick && pick.marketProb !== null) {
    const g = pick.modelProb - pick.marketProb;
    signals.push({ key: 'model-ah', label: Math.abs(g) < 0.03 ? `โมเดลและตลาดสอดคล้องกันที่ ${pick.team}` : `โมเดลให้โอกาส ${pick.team} ${g > 0 ? 'สูงกว่า' : 'ต่ำกว่า'}ตลาด`, strength: probStrength(g), evidence: [`โมเดล ${pct(pick.modelProb)} เทียบตลาด ${pct(pick.marketProb)} (${pp(g)})`] });
  }

  // ---------------- possible overreaction (hypothesis only)
  const ahS = signals.find((s) => s.key === 'ah-price' || s.key === 'ah-line');
  if (ah?.current && ahS && ahS.strength !== 'none' && ctx.ahPick && ctx.ahPick.marketProb !== null) {
    const movedHome = (ah.lineShiftTowardHome ?? ah.homeProbChange ?? 0) > 0;
    const pickIsHome = ctx.ahPick.team === ctx.home;
    const movedTowardPick = movedHome === pickIsHome;
    const g = ctx.ahPick.modelProb - ctx.ahPick.marketProb;
    if (!movedTowardPick && g > 0.05) signals.push({ key: 'overreaction', label: 'ตลาดอาจเคลื่อนออกจากฝั่งที่โมเดลให้ค่า (สมมติฐาน ไม่ใช่ข้อสรุป)', strength: 'small', evidence: [`ตลาดขยับห่างจาก ${ctx.ahPick.team} แต่โมเดลยังให้ ${pct(ctx.ahPick.modelProb)} สูงกว่าตลาด ${pct(ctx.ahPick.marketProb)}`, 'อาจเป็นเพราะข้อมูลที่โมเดลไม่มี เช่น ข่าวผู้เล่นหรือตัวจริง'] });
  }

  // ---------------- unusual movement
  const unusual: string[] = [];
  if (ah?.opening && ah.current && Math.abs(ah.lineShiftTowardHome ?? 0) >= 0.75) unusual.push(`เส้นราคาต่อรองขยับ ${Math.abs(ah.lineShiftTowardHome!)} ประตู`);
  if (ah?.favoriteSwitched) unusual.push('ทีมต่อเปลี่ยนฝั่ง');
  if (ou?.opening && ou.current && Math.abs(ou.lineMove ?? 0) >= 0.75) unusual.push(`เส้นสูง/ต่ำขยับ ${Math.abs(ou.lineMove!)} ประตู`);
  if (x2?.change && Math.max(...x2.change.map(Math.abs)) >= 0.08) unusual.push('ความน่าจะเป็น 1X2 เปลี่ยนตั้งแต่ 8 จุดขึ้นไป');
  if (unusual.length) signals.push({ key: 'unusual', label: 'การเคลื่อนไหวผิดปกติเมื่อเทียบกับเกณฑ์ที่ตั้งไว้', strength: 'large', evidence: [...unusual, 'เป็นเพียงการเคลื่อนไหวที่มากกว่าปกติตามเกณฑ์ ไม่ได้ระบุสาเหตุ'] });

  return { signals, caveat: CAVEAT, hasData: signals.length > 0 };
}
