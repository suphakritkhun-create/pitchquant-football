/**
 * Baccarat analytics. Completely independent of the football engine.
 * Three kinds of numbers are kept strictly apart:
 *   1. theoretical probabilities (full shoe, game rules only),
 *   2. card-composition probabilities (only when the dealt cards are complete and consistent),
 *   3. historical outcome frequencies (descriptive; NOT a prediction of the next hand).
 */

export type Res = 'P' | 'B' | 'T';

// ------------------------------------------------------------------ probabilities
export interface Rules {
  decks: number;
  /** Payout per 1 staked on a winning Player bet (standard 1). */
  playerPays: number;
  /** Payout per 1 staked on a winning Banker bet BEFORE commission (standard 1). */
  bankerPays: number;
  /** What happens to Player/Banker bets on a Tie: standard casinos push (stake returned). */
  tieRule: 'push' | 'lose';
  /** Banker commission, e.g. 0.05. Ignored when `superSix` is on. */
  commission: number;
  /** "No commission" table: Banker pays 1:2 when winning with a total of 6. */
  superSix: boolean;
  /** Tie pays N : 1 (8 is standard, some tables pay 9). */
  tiePays: number;
}
export const DEFAULT_RULES: Rules = { decks: 8, playerPays: 1, bankerPays: 1, tieRule: 'push', commission: 0.05, superSix: false, tiePays: 8 };

export interface Outcome { player: number; banker: number; tie: number; bankerWinsWith6: number }

/** Card values 0..9 (10/J/Q/K = 0, Ace = 1). counts[v] = number of cards of value v in the shoe. */
export const fullShoe = (decks: number): number[] => [16 * decks, 4 * decks, 4 * decks, 4 * decks, 4 * decks, 4 * decks, 4 * decks, 4 * decks, 4 * decks, 4 * decks];

/** Exact outcome probabilities by enumeration without replacement from the given composition. */
export function outcomeProbs(counts: number[]): Outcome {
  const c = counts.slice();
  let total = c.reduce((a, b) => a + b, 0);
  const res: Outcome = { player: 0, banker: 0, tie: 0, bankerWinsWith6: 0 };
  const take = (v: number) => { c[v]--; total--; };
  const give = (v: number) => { c[v]++; total++; };
  const settle = (p: number, b: number, w: number) => {
    if (p > b) res.player += w; else if (b > p) { res.banker += w; if (b === 6) res.bankerWinsWith6 += w; } else res.tie += w;
  };
  const bankerDraws = (bt: number, p3: number | null) => {
    if (p3 === null) return bt <= 5;
    if (bt <= 2) return true;
    if (bt === 3) return p3 !== 8;
    if (bt === 4) return p3 >= 2 && p3 <= 7;
    if (bt === 5) return p3 >= 4 && p3 <= 7;
    if (bt === 6) return p3 === 6 || p3 === 7;
    return false;
  };
  if (total < 6) return res;
  for (let a = 0; a < 10; a++) { if (!c[a]) continue; const wa = c[a] / total; take(a);
    for (let b = 0; b < 10; b++) { if (!c[b]) continue; const wb = wa * c[b] / total; take(b);
      for (let d = 0; d < 10; d++) { if (!c[d]) continue; const wd = wb * c[d] / total; take(d);
        for (let e = 0; e < 10; e++) { if (!c[e]) continue; const we = wd * c[e] / total; take(e);
          const pt = (a + d) % 10, bt = (b + e) % 10;
          if (pt >= 8 || bt >= 8) settle(pt, bt, we);
          else if (pt >= 6) { // player stands
            if (bankerDraws(bt, null)) { for (let f = 0; f < 10; f++) { if (!c[f]) continue; const wf = we * c[f] / total; settle(pt, (bt + f) % 10, wf); } }
            else settle(pt, bt, we);
          } else { // player draws
            for (let f = 0; f < 10; f++) { if (!c[f]) continue; const wf = we * c[f] / total; take(f); const p2t = (pt + f) % 10;
              if (bankerDraws(bt, f)) { for (let g = 0; g < 10; g++) { if (!c[g]) continue; settle(p2t, (bt + g) % 10, wf * c[g] / total); } }
              else settle(p2t, bt, wf);
              give(f); }
          }
          give(e); }
        give(d); }
      give(b); }
    give(a); }
  return res;
}

export interface Edge { ev: number; houseEdge: number }
export interface BetEdges { player: Edge; banker: Edge; tie: Edge }
/** Expected value per 1 unit staked, from the exact outcome probabilities and the pay table in `rules`. */
export function edges(o: Outcome, rules: Rules = DEFAULT_RULES): BetEdges {
  const lossOnTie = rules.tieRule === 'lose' ? o.tie : 0; // extra losing probability when ties do not push
  const player = o.player * rules.playerPays - o.banker - lossOnTie;
  const bankerWin = rules.superSix
    ? (o.banker - o.bankerWinsWith6) * rules.bankerPays + o.bankerWinsWith6 * rules.bankerPays * 0.5
    : o.banker * rules.bankerPays * (1 - rules.commission);
  const banker = bankerWin - o.player - lossOnTie;
  const tie = o.tie * rules.tiePays - (1 - o.tie);
  const mk = (ev: number): Edge => ({ ev, houseEdge: -ev });
  return { player: mk(player), banker: mk(banker), tie: mk(tie) };
}

// ------------------------------------------------------------------ shoe tracking
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
export type Rank = typeof RANKS[number];
export const rankValue = (r: Rank): number => (r === 'A' ? 1 : r === '10' || r === 'J' || r === 'Q' || r === 'K' ? 0 : Number(r));

export interface ShoeState { ok: boolean; reason: string; remaining: number[] | null; dealt: number; remainingCards: number }
/** Composition is only produced when the user states the card list is complete AND no rank exceeds its deck limit. */
export function shoeState(seen: Partial<Record<Rank, number>>, decks: number, complete: boolean): ShoeState {
  let dealt = 0;
  for (const r of RANKS) {
    const n = seen[r] ?? 0;
    if (!Number.isInteger(n) || n < 0) return { ok: false, reason: `จำนวนไพ่ ${r} ไม่ถูกต้อง`, remaining: null, dealt, remainingCards: decks * 52 };
    if (n > 4 * decks) return { ok: false, reason: `ไพ่ ${r} ใส่ได้ไม่เกิน ${4 * decks} ใบ (${decks} สำรับ)`, remaining: null, dealt, remainingCards: decks * 52 };
    dealt += n;
  }
  if (!complete) return { ok: false, reason: 'ยังไม่ยืนยันว่ากรอกไพ่ครบทุกใบตั้งแต่สับไพ่ จึงไม่คำนวณจากไพ่ที่เหลือ', remaining: null, dealt, remainingCards: decks * 52 - dealt };
  const rem = fullShoe(decks);
  for (const r of RANKS) rem[rankValue(r)] -= seen[r] ?? 0;
  if (rem.some((x) => x < 0)) return { ok: false, reason: 'จำนวนไพ่ที่กรอกเกินจำนวนในสำรับ', remaining: null, dealt, remainingCards: decks * 52 - dealt };
  if (rem.reduce((a, b) => a + b, 0) < 6) return { ok: false, reason: 'ไพ่เหลือน้อยเกินไปสำหรับคำนวณหนึ่งตา', remaining: null, dealt, remainingCards: decks * 52 - dealt };
  return { ok: true, reason: '', remaining: rem, dealt, remainingCards: decks * 52 - dealt };
}

// ------------------------------------------------------------------ statistics
export interface BacStats {
  total: number; player: number; banker: number; tie: number;
  playerPct: number | null; bankerPct: number | null; tiePct: number | null;
  longestPlayer: number; longestBanker: number; longestTie: number;
  /** Current streak (ties ignored for P/B streaks). */
  currentStreak: { res: 'P' | 'B' | null; len: number };
}
export function bacStats(seq: Res[]): BacStats {
  const n = seq.length, cnt = { P: 0, B: 0, T: 0 };
  let lp = 0, lb = 0, lt = 0, runT = 0;
  for (const r of seq) cnt[r]++;
  // ties streak
  for (const r of seq) { if (r === 'T') { runT++; lt = Math.max(lt, runT); } else runT = 0; }
  // P/B streaks ignoring ties
  const pb = seq.filter((r) => r !== 'T') as ('P' | 'B')[];
  let run = 0, prev: 'P' | 'B' | null = null;
  for (const r of pb) { run = r === prev ? run + 1 : 1; prev = r; if (r === 'P') lp = Math.max(lp, run); else lb = Math.max(lb, run); }
  return {
    total: n, player: cnt.P, banker: cnt.B, tie: cnt.T,
    playerPct: n ? cnt.P / n : null, bankerPct: n ? cnt.B / n : null, tiePct: n ? cnt.T / n : null,
    longestPlayer: lp, longestBanker: lb, longestTie: lt, currentStreak: { res: prev, len: prev ? run : 0 },
  };
}

// ------------------------------------------------------------------ roads
export interface Cell { x: number; y: number; sym: string; ties: number }
export interface Road { cols: string[][]; cells: Cell[]; width: number }
const ROWS = 6;

/** Lay symbols out in the standard 6-row grid: same symbol goes down, a change starts a new column, overflow turns right ("dragon tail"). */
function layout(cols: string[][], ties: number[][]): Road {
  const occ = new Set<string>();
  const cells: Cell[] = [];
  let startX = -1, width = 0;
  cols.forEach((col, ci) => {
    startX += 1; let x = startX, y = 0;
    col.forEach((sym, k) => {
      if (k > 0) { if (y + 1 < ROWS && !occ.has(`${x},${y + 1}`)) y += 1; else x += 1; }
      occ.add(`${x},${y}`); cells.push({ x, y, sym, ties: ties[ci]?.[k] ?? 0 }); width = Math.max(width, x + 1);
    });
  });
  return { cols, cells, width };
}

/** Big Road: ties never start a column; they are marked on the previous cell. */
export function bigRoad(seq: Res[]): Road & { leadingTies: number } {
  const cols: ('P' | 'B')[][] = [], ties: number[][] = []; let leading = 0;
  for (const r of seq) {
    if (r === 'T') { if (!cols.length) leading++; else ties[cols.length - 1][cols[cols.length - 1].length - 1]++; continue; }
    const last = cols[cols.length - 1];
    if (last && last[0] === r) { last.push(r); ties[cols.length - 1].push(0); } else { cols.push([r]); ties.push([0]); }
  }
  return { ...layout(cols, ties), leadingTies: leading };
}

/** Derived roads. offset 1 = Big Eye Boy, 2 = Small Road, 3 = Cockroach Pig. 'R' (red) = repeat pattern, 'U' (blue) = break. */
export function derivedRoad(seq: Res[], offset: 1 | 2 | 3): Road {
  const big = bigRoad(seq).cols;
  const out: ('R' | 'U')[] = [];
  big.forEach((col, c) => {
    col.forEach((_, r) => {
      const begins = (c === offset && r >= 1) || c >= offset + 1;
      if (!begins) return;
      if (r === 0) out.push(big[c - 1].length === big[c - 1 - offset].length ? 'R' : 'U');
      else { const h = big[c - offset].length; out.push(h >= r + 1 ? 'R' : h === r ? 'U' : 'R'); }
    });
  });
  const cols: string[][] = [];
  for (const s of out) { const last = cols[cols.length - 1]; if (last && last[0] === s) last.push(s); else cols.push([s]); }
  return layout(cols, cols.map((c) => c.map(() => 0)));
}

/** Bead plate: every hand in order, filled column by column (6 rows). */
export function beadPlate(seq: Res[]): Cell[] {
  return seq.map((r, i) => ({ x: Math.floor(i / ROWS), y: i % ROWS, sym: r, ties: 0 }));
}

// ------------------------------------------------------------------ analysis (the "Analyze" button)
export type Pick = 'banker' | 'player' | 'tie' | 'none';
export interface BacAnalysisInput { seq: Res[]; rules: Rules; seen: Partial<Record<Rank, number>>; complete: boolean; betAmount: number }
export interface BacAnalysis {
  status: 'ok' | 'invalid';
  statusNote: string;
  /** What the headline probabilities are based on. */
  basis: 'composition' | 'theoretical';
  basisNote: string;
  /** Next-hand probabilities used for EV (composition-adjusted when the card list is complete, else theoretical). */
  probs: { banker: number; player: number; tie: number };
  theoretical: { banker: number; player: number; tie: number };
  composition: { banker: number; player: number; tie: number } | null;
  /** Descriptive only. NEVER used as a probability of the next hand. */
  historical: { n: number; banker: number | null; player: number | null; tie: number | null };
  mostLikely: 'banker' | 'player' | 'tie';
  /** Banker minus Player probability (percentage points as a fraction). */
  bankerMinusPlayer: number;
  edges: BetEdges;
  /** Expected profit for the configured bet amount. */
  evAmount: { banker: number; player: number; tie: number; amount: number };
  recommendation: Pick;
  recommendationNote: string;
  /** The lowest-house-edge main bet (Banker or Player; Tie excluded). Informational: it is NOT a prediction and is still negative EV unless the composition says otherwise. */
  ifPlaying: { pick: 'banker' | 'player'; ev: number; note: string };
  quality: { level: 'high' | 'medium' | 'low'; label: string; notes: string[] };
  /** Experimental, descriptive pattern statistic: z-score of the Banker share among non-tie hands vs the theoretical share. */
  experimental: { n: number; z: number | null; note: string };
  dealt: number; remainingCards: number | null;
}

/** Minimum EV per unit before any bet is suggested. Below this the analysis says No Bet. */
export const MIN_EV_TO_BET = 0.01;

/** Recommendation rule, kept separate so it can be tested directly. A bet needs: composition-based basis, positive EV above the minimum. */
export function recommend(e: BetEdges, basis: 'composition' | 'theoretical'): { pick: Pick; note: string } {
  const best = (['banker', 'player', 'tie'] as const).map((k) => ({ k, ev: e[k].ev })).sort((a, b) => b.ev - a.ev)[0];
  if (best.ev <= 0) return { pick: 'none', note: 'ทุกการเดิมพันมีค่าคาดหวังติดลบตามกติกาที่ตั้งไว้ จึงไม่มีตัวเลือกที่คุ้มค่า (ไม่เดิมพัน)' };
  if (basis === 'theoretical') return { pick: 'none', note: 'ค่าคาดหวังเป็นบวกเฉพาะตามการตั้งค่าที่ใส่ ซึ่งผิดปกติ และยังไม่มีข้อมูลไพ่ครบมายืนยัน จึงไม่แนะนำให้เดิมพัน' };
  if (best.ev < MIN_EV_TO_BET) return { pick: 'none', note: `ข้อได้เปรียบ ${(best.ev * 100).toFixed(2)}% ต่ำกว่าเกณฑ์ขั้นต่ำ ${(MIN_EV_TO_BET * 100).toFixed(0)}% ซึ่งเล็กเกินกว่าจะแยกจากความคลาดเคลื่อน` };
  return { pick: best.k, note: `ค่าคาดหวังบวกตามองค์ประกอบไพ่ที่ยืนยันครบ (${(best.ev * 100).toFixed(2)}% ต่อหน่วย) ใช้ได้เฉพาะตาถัดไปและไม่รับประกันผล` };
}

/** Hands needed before the next-bet summary is shown automatically. */
export const AUTO_ANALYSE_HANDS = 10;

export function lowestEdgeBet(e: BetEdges): BacAnalysis['ifPlaying'] {
  const pick: 'banker' | 'player' = e.banker.ev >= e.player.ev ? 'banker' : 'player';
  const ev = e[pick].ev;
  return { pick, ev, note: `ถ้าจะเล่นเอง ตัวเลือกที่เสียเปรียบน้อยที่สุดคือ${pick === 'banker' ? 'เจ้ามือ' : 'ผู้เล่น'} (EV ${(ev * 100).toFixed(2)}% ต่อหน่วย) นี่ไม่ใช่การทำนายผล การออกซ้ำหรือแผนภูมิไม่ได้ทำให้ตาถัดไปเปลี่ยน และห้ามเพิ่มเงินเดิมพันเพื่อเอาคืน` };
}

export function analyseBaccarat(inp: BacAnalysisInput): BacAnalysis {
  const { rules, seq } = inp;
  const theo = outcomeProbs(fullShoe(rules.decks));
  const theoretical = { banker: theo.banker, player: theo.player, tie: theo.tie };
  const hs = bacStats(seq);
  const historical = { n: hs.total, banker: hs.bankerPct, player: hs.playerPct, tie: hs.tiePct };
  const sh = shoeState(inp.seen, rules.decks, inp.complete);
  const anyCards = Object.values(inp.seen).some((n) => (n ?? 0) > 0);
  const invalidCards = anyCards && !sh.ok && /ไม่เกิน|ไม่ถูกต้อง|เกินจำนวน/.test(sh.reason);
  let comp: Outcome | null = null;
  if (sh.ok) comp = outcomeProbs(sh.remaining!);
  const used = comp ?? theo;
  const basis: BacAnalysis['basis'] = comp ? 'composition' : 'theoretical';
  const e = edges(used, rules);
  const probs = { banker: used.banker, player: used.player, tie: used.tie };
  const mostLikely = (['banker', 'player', 'tie'] as const).sort((a, b) => probs[b] - probs[a])[0];
  const rec = invalidCards ? { pick: 'none' as Pick, note: 'ข้อมูลไพ่ไม่สอดคล้องกัน ต้องแก้ไขก่อน' } : recommend(e, basis);
  const notes: string[] = [];
  let level: BacAnalysis['quality']['level'] = 'low';
  if (comp) { level = sh.dealt >= 52 ? 'high' : 'medium'; notes.push(`คำนวณจากไพ่ที่เหลือ ${sh.remainingCards} ใบ (ออกไปแล้ว ${sh.dealt} ใบ)`); }
  else { notes.push('ใช้ค่าพื้นฐานตามทฤษฎีของจำนวนสำรับและกติกาที่เลือก'); notes.push(invalidCards ? sh.reason : anyCards ? 'ไพ่ที่กรอกยังไม่ครบ/ยังไม่ยืนยัน จึงคำนวณจากองค์ประกอบไพ่ที่เหลือแบบแม่นยำไม่ได้' : 'ยังไม่ได้กรอกไพ่รายใบ ผลเสมอ/เจ้ามือ/ผู้เล่นอย่างเดียวไม่บอกองค์ประกอบไพ่ที่เหลือ'); }
  if (hs.total < 30) notes.push('ประวัติผลน้อยกว่า 30 ตา สถิติย้อนหลังผันผวนมากและไม่มีผลต่อความน่าจะเป็นที่คำนวณ');
  const pbTheo = theo.banker / (theo.banker + theo.player);
  const nPB = hs.banker + hs.player;
  const z = nPB >= 10 ? (hs.banker - nPB * pbTheo) / Math.sqrt(nPB * pbTheo * (1 - pbTheo)) : null;
  return {
    status: invalidCards ? 'invalid' : 'ok',
    statusNote: invalidCards ? sh.reason : 'วิเคราะห์สำเร็จ',
    basis,
    basisNote: comp ? 'ความน่าจะเป็นปรับตามองค์ประกอบไพ่ที่เหลือ (ยืนยันว่ากรอกไพ่ครบ)' : 'ความน่าจะเป็นตามทฤษฎี (ยังไม่มีข้อมูลไพ่ครบ) ไม่ใช่การทำนายจากแผนภูมิ',
    probs, theoretical, composition: comp ? { banker: comp.banker, player: comp.player, tie: comp.tie } : null, historical,
    mostLikely, bankerMinusPlayer: probs.banker - probs.player, edges: e,
    evAmount: { amount: inp.betAmount, banker: e.banker.ev * inp.betAmount, player: e.player.ev * inp.betAmount, tie: e.tie.ev * inp.betAmount },
    recommendation: rec.pick, recommendationNote: rec.note, ifPlaying: lowestEdgeBet(e),
    quality: { level, label: level === 'high' ? 'สูง (ไพ่ครบ)' : level === 'medium' ? 'ปานกลาง (ไพ่ครบแต่ออกไปน้อย)' : 'ต่ำ (ทฤษฎีพื้นฐานเท่านั้น)', notes },
    experimental: { n: nPB, z, note: z === null ? 'ต้องมีผลเจ้ามือ/ผู้เล่นอย่างน้อย 10 ตา' : `สัดส่วนเจ้ามือเทียบทฤษฎี z = ${z.toFixed(2)} ${Math.abs(z) < 2 ? '(อยู่ในช่วงความผันผวนปกติ)' : '(เบี่ยงเบนมากกว่าปกติในตัวอย่างนี้)'} ไม่ได้ใช้เป็นความน่าจะเป็นของตาถัดไป และไม่ได้พิสูจน์ว่าแนวโน้มจะต่อเนื่องหรือย้อนกลับ` },
    dealt: sh.dealt, remainingCards: comp ? sh.remainingCards : null,
  };
}

// ------------------------------------------------------------------ per-hand picks (entertainment scoreboard, NOT a predictor)
export type Strategy = 'model' | 'follow' | 'chop' | 'majority';
export const STRATEGY_TH: Record<Strategy, string> = { model: 'โมเดลความน่าจะเป็น', follow: 'ตามเส้น (ซ้ำตาก่อน)', chop: 'สลับสี (ตรงข้ามตาก่อน)', majority: 'สีที่ออกบ่อยใน 10 ตาหลัง' };
/** Pick Banker or Player for the hand after `seq`. Ties are skipped when looking back. `pBanker` overrides the model pick when a composition-based probability is known. */
export function pickNext(seq: Res[], s: Strategy, pBanker: number | null = null): 'B' | 'P' {
  const pb = seq.filter((x) => x === 'B' || x === 'P') as ('B' | 'P')[];
  const last = pb[pb.length - 1];
  if (s === 'model') return pBanker !== null ? (pBanker >= 0.5 ? 'B' : 'P') : 'B';
  if (!last) return 'B';
  if (s === 'follow') return last;
  if (s === 'chop') return last === 'B' ? 'P' : 'B';
  const w = pb.slice(-10); const b = w.filter((x) => x === 'B').length;
  return b * 2 >= w.length ? 'B' : 'P';
}
/** Replays the whole sequence: what this strategy would have picked before every hand, and how often it was right (ties = push, not counted). */
export function scoreStrategy(seq: Res[], s: Strategy): { hits: number; misses: number; pushes: number; rate: number | null } {
  let hits = 0, misses = 0, pushes = 0;
  for (let i = 0; i < seq.length; i++) {
    const r = seq[i];
    if (r === 'T') { pushes++; continue; }
    if (pickNext(seq.slice(0, i), s) === r) hits++; else misses++;
  }
  return { hits, misses, pushes, rate: hits + misses ? hits / (hits + misses) : null };
}
