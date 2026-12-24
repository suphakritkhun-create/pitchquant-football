import { useEffect, useMemo, useState } from 'react';
import { analyseBaccarat, AUTO_ANALYSE_HANDS, bacStats, beadPlate, bigRoad, derivedRoad, DEFAULT_RULES, edges, fullShoe, outcomeProbs, RANKS, shoeState, type BacAnalysis, type Cell, type Rank, type Res, type Rules } from '../engine/baccarat';
import { BacFloat } from './BacFloat';
import { backtestSimulated, scoreTech, TECHS, TECH_TH } from '../engine/bacstrategy';
import { kv } from '../storage';
import { Callout, Icon, NumField, ProbBar, SelectField, Stat, useUI } from '../ui/kit';

const KEY = 'fap:v1:local:baccarat';
interface Saved { current: Res[]; archive: { id: string; at: string; seq: Res[] }[]; rules: Rules; /** Cards dealt so far, in order (supports undo). */ cards: Rank[]; complete: boolean; betAmount: number }
const toSeen = (cards: Rank[]) => { const o: Partial<Record<Rank, number>> = {}; for (const c of cards) o[c] = (o[c] ?? 0) + 1; return o; };
const load = (): Saved => {
  try {
    const v = JSON.parse(kv.get(KEY) || 'null');
    if (v && Array.isArray(v.current)) {
      // schema migration: older saves stored rank counts (`seen`); expand them into an ordered card list
      const cards: Rank[] = Array.isArray(v.cards) ? v.cards : Object.entries<number>(v.seen ?? {}).flatMap(([k, n]) => Array.from({ length: Math.max(0, Math.floor(n)) }, () => k as Rank));
      return { current: v.current, archive: v.archive ?? [], rules: { ...DEFAULT_RULES, ...v.rules }, cards, complete: !!v.complete, betAmount: typeof v.betAmount === 'number' ? v.betAmount : 100 };
    }
  } catch { /* ignore */ }
  return { current: [], archive: [], rules: DEFAULT_RULES, cards: [], complete: false, betAmount: 100 };
};
const COLOR: Record<string, string> = { P: '#38bdf8', B: '#f87171', T: '#34d399', R: '#f87171', U: '#38bdf8' };
const LABEL: Record<string, string> = { P: 'ผู้เล่น', B: 'เจ้ามือ', T: 'เสมอ' };
const S = 22;

function Grid({ cells, width, kind, label }: { cells: Cell[]; width: number; kind: 'bead' | 'big' | 'eye' | 'small' | 'roach'; label: string }) {
  const w = Math.max(width, 12) * S + 4;
  return (
    <div>
      <div className="lbl" style={{ marginBottom: 4 }}>{label}</div>
      <div style={{ overflowX: 'auto', border: '1px solid var(--line)', borderRadius: 10, background: 'rgba(255,255,255,.02)' }}>
        <svg width={w} height={6 * S + 4} role="img" aria-label={label}>
          {Array.from({ length: Math.max(width, 12) + 1 }, (_, i) => <line key={'v' + i} x1={i * S + 2} x2={i * S + 2} y1={2} y2={6 * S + 2} stroke="var(--line)" strokeWidth=".5" />)}
          {Array.from({ length: 7 }, (_, i) => <line key={'h' + i} y1={i * S + 2} y2={i * S + 2} x1={2} x2={Math.max(width, 12) * S + 2} stroke="var(--line)" strokeWidth=".5" />)}
          {cells.map((c, i) => {
            const cx = c.x * S + S / 2 + 2, cy = c.y * S + S / 2 + 2, col = COLOR[c.sym] ?? '#999';
            if (kind === 'bead') return <g key={i}><circle cx={cx} cy={cy} r={S / 2 - 2} fill={col} /><text x={cx} y={cy + 4} textAnchor="middle" fontSize="10" fill="#07101f" fontWeight="700">{c.sym === 'P' ? 'ผ' : c.sym === 'B' ? 'ม' : 'ส'}</text></g>;
            if (kind === 'big') return <g key={i}><circle cx={cx} cy={cy} r={S / 2 - 3} fill="none" stroke={col} strokeWidth="2.2" />{c.ties > 0 && <line x1={cx - 6} y1={cy + 6} x2={cx + 6} y2={cy - 6} stroke={COLOR.T} strokeWidth="2" />}</g>;
            if (kind === 'eye') return <circle key={i} cx={cx} cy={cy} r={S / 2 - 5} fill="none" stroke={col} strokeWidth="2" />;
            if (kind === 'small') return <circle key={i} cx={cx} cy={cy} r={S / 2 - 6} fill={col} />;
            return <line key={i} x1={cx - 5} y1={cy + 5} x2={cx + 5} y2={cy - 5} stroke={col} strokeWidth="2.4" />;
          })}
        </svg>
      </div>
    </div>
  );
}

export function BaccaratPage() {
  const { toast, confirm } = useUI();
  const [st, setSt] = useState<Saved>(load);
  useEffect(() => { kv.set(KEY, JSON.stringify(st)); }, [st]);
  const seq = st.current;
  const stats = useMemo(() => bacStats(seq), [seq]);
  const big = useMemo(() => bigRoad(seq), [seq]);
  const eye = useMemo(() => derivedRoad(seq, 1), [seq]);
  const small = useMemo(() => derivedRoad(seq, 2), [seq]);
  const roach = useMemo(() => derivedRoad(seq, 3), [seq]);
  const bead = useMemo(() => beadPlate(seq), [seq]);
  const theo = useMemo(() => outcomeProbs(fullShoe(st.rules.decks)), [st.rules.decks]);
  const seen = useMemo(() => toSeen(st.cards), [st.cards]);
  const shoe = useMemo(() => shoeState(seen, st.rules.decks, st.complete), [seen, st.rules.decks, st.complete]);
  const [result, setResult] = useState<{ a: BacAnalysis; key: string; at: string } | null>(null);
  const inputKey = JSON.stringify([st.current, st.rules, st.cards, st.complete, st.betAmount]);
  const analyze = () => { setResult({ a: analyseBaccarat({ seq: st.current, rules: st.rules, seen, complete: st.complete, betAmount: st.betAmount }), key: inputKey, at: new Date().toISOString() }); };
  const auto = useMemo(() => (seq.length >= AUTO_ANALYSE_HANDS ? analyseBaccarat({ seq: st.current, rules: st.rules, seen, complete: st.complete, betAmount: st.betAmount }) : null), [seq.length >= AUTO_ANALYSE_HANDS, inputKey]);
  const comp = useMemo(() => (shoe.ok ? outcomeProbs(shoe.remaining!) : null), [shoe]);
  const e1 = edges(theo, st.rules);
  const e2 = comp ? edges(comp, st.rules) : null;
  const add = (r: Res) => setSt((s) => ({ ...s, current: [...s.current, r] }));
  const archiveShoes = useMemo(() => st.archive.map((a) => a.seq), [st.archive]);
  const archived = st.archive.flatMap((a) => a.seq);
  const all = bacStats([...archived, ...seq]);
  const money = (x: number) => (x * 100).toFixed(2) + '%';
  const rule = (p: Partial<Rules>) => setSt((s) => ({ ...s, rules: { ...s.rules, ...p } }));

  return (
    <div className="stack-lg">
      <BacFloat seq={seq} archive={archiveShoes} pBanker={comp ? comp.banker / (comp.banker + comp.player) : null} pTheo={theo.banker / (theo.banker + theo.player)} onAdd={add} />
      <Callout tone="warn"><b>ข้อควรรู้:</b> บาคาร่ามีค่าความได้เปรียบของเจ้ามือ (house edge) ทุกการเดิมพันมีค่าคาดหวังติดลบในระยะยาว แผนภูมิเส้นทาง (Road) เป็นเพียงการบันทึกประวัติที่ผ่านมา <b>ไม่สามารถทำนายตาถัดไปได้</b> และไม่มีระบบเพิ่มเงินเดิมพันใดที่ลบความได้เปรียบของเจ้ามือ ห้ามเพิ่มเงินเดิมพันเพื่อตามเอาคืน เล่นเฉพาะเงินที่เสียได้ โมดูลนี้แยกจากระบบวิเคราะห์ฟุตบอลโดยสิ้นเชิง</Callout>

      <div className="card pad stack">
        <div className="h-md">บันทึกผลทีละตา</div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn big" style={{ borderColor: COLOR.P }} onClick={() => add('P')}>ผู้เล่น (Player)</button>
          <button className="btn big" style={{ borderColor: COLOR.B }} onClick={() => add('B')}>เจ้ามือ (Banker)</button>
          <button className="btn big" style={{ borderColor: COLOR.T }} onClick={() => add('T')}>เสมอ (Tie)</button>
          <button className="btn" disabled={!seq.length} onClick={() => setSt((s) => ({ ...s, current: s.current.slice(0, -1) }))}>ย้อนกลับ 1 ตา</button>
          <button className="btn" disabled={!seq.length} onClick={async () => { if (await confirm({ title: 'จบสำรับนี้และเริ่มสำรับใหม่?', message: 'ประวัติสำรับนี้จะถูกเก็บไว้ในสถิติสำรับที่ผ่านมา และไพ่ที่บันทึกไว้จะถูกล้าง', confirmLabel: 'เริ่มสำรับใหม่' })) setSt((s) => ({ ...s, archive: [...s.archive, { id: String(Date.now()), at: new Date().toISOString(), seq: s.current }], current: [], cards: [], complete: false })); }}>เริ่มสำรับใหม่</button>
        </div>
        <div className="muted" style={{ fontSize: 12.5 }}>{seq.length} ตาในสำรับนี้ · สำรับที่เก็บไว้ {st.archive.length}</div>
      </div>

      <div className="card pad stack" data-testid="bac-next">
        <div className="h-md">ควรแทงอะไรต่อไป</div>
        {!auto ? <div className="muted" data-testid="bac-next-wait">กรอกผลอีก {AUTO_ANALYSE_HANDS - seq.length} ตา (ครบ {AUTO_ANALYSE_HANDS} ตา) ระบบจะสรุปให้อัตโนมัติ</div> : (
          <>
            <div className="grid g3">
              <Stat k="ข้อสรุปตาถัดไป" v={auto.recommendation === 'none' ? 'ไม่เดิมพัน (No Bet)' : PICK_TH[auto.recommendation]} tone={auto.recommendation === 'none' ? undefined : 'good'} />
              <Stat k="เสียเปรียบน้อยสุด" v={PICK_TH[auto.ifPlaying.pick]} d={'EV ' + (auto.ifPlaying.ev * 100).toFixed(2) + '%'} />
              <Stat k="ข้อมูลที่ใช้" v={auto.basis === 'composition' ? 'ไพ่ที่เหลือ' : 'ทฤษฎี'} />
            </div>
            <Callout tone={auto.recommendation === 'none' ? 'warn' : undefined}>{auto.recommendationNote}</Callout>
            <div className="muted" style={{ fontSize: 13 }}>{auto.ifPlaying.note}</div>
          </>
        )}
      </div>

      <div className="card pad stack">
        <div className="h-md">วิเคราะห์ตาถัดไป</div>
        <div className="muted" style={{ fontSize: 13 }}>คำนวณจากกติกาและไพ่ที่กรอก ไม่ได้ใช้แผนภูมิหรือสถิติย้อนหลังทำนายตาถัดไป</div>
        <button className="btn primary big" onClick={analyze}><Icon n="bolt" s /> วิเคราะห์</button>
        {result && <BacResult r={result.a} stale={result.key !== inputKey} amount={st.betAmount} />}
      </div>

      <div className="card pad stack">
        <div className="h-md">แผนภูมิ (ประวัติที่ผ่านมา ไม่ใช่การทำนาย)</div>
        <Grid cells={bead} width={Math.ceil(seq.length / 6)} kind="bead" label="Bead Plate (ผ=ผู้เล่น ม=เจ้ามือ ส=เสมอ)" />
        <Grid cells={big.cells} width={big.width} kind="big" label="Big Road (ขีดเขียว = เสมอ)" />
        <Grid cells={eye.cells} width={eye.width} kind="eye" label="Big Eye Boy" />
        <Grid cells={small.cells} width={small.width} kind="small" label="Small Road" />
        <Grid cells={roach.cells} width={roach.width} kind="roach" label="Cockroach Pig" />
      </div>

      <div className="card pad stack">
        <div className="h-md">สถิติจากผลที่บันทึก (ความถี่ในอดีต)</div>
        <div className="grid gauto">
          <Stat k="จำนวนตาทั้งหมด" v={stats.total} d={`รวมสำรับเก่า ${all.total}`} />
          <Stat k="ผู้เล่น" v={stats.player} d={stats.playerPct === null ? '–' : money(stats.playerPct)} />
          <Stat k="เจ้ามือ" v={stats.banker} d={stats.bankerPct === null ? '–' : money(stats.bankerPct)} />
          <Stat k="เสมอ" v={stats.tie} d={stats.tiePct === null ? '–' : money(stats.tiePct)} />
          <Stat k="ชนะติดยาวสุด ผู้เล่น" v={stats.longestPlayer} /><Stat k="ชนะติดยาวสุด เจ้ามือ" v={stats.longestBanker} /><Stat k="เสมอติดกันยาวสุด" v={stats.longestTie} />
          <Stat k="ชุดปัจจุบัน" v={stats.currentStreak.res ? `${LABEL[stats.currentStreak.res]} ${stats.currentStreak.len}` : '–'} />
        </div>
        {stats.total > 0 && <ProbBar parts={[{ label: 'ผู้เล่น', p: stats.player / stats.total, color: COLOR.P }, { label: 'เจ้ามือ', p: stats.banker / stats.total, color: COLOR.B }, { label: 'เสมอ', p: stats.tie / stats.total, color: COLOR.T }]} />}
        {stats.total > 0 && stats.total < 100 && <div className="muted" style={{ fontSize: 12.5 }}>ตัวอย่างยังน้อย ความถี่ที่เห็นจึงผันผวนได้มาก และไม่ได้บอกว่าตาถัดไปจะออกอะไร</div>}
        {st.archive.length > 0 && <div className="muted" style={{ fontSize: 12.5 }}>สถิติรวมทุกสำรับ: ผู้เล่น {all.player} · เจ้ามือ {all.banker} · เสมอ {all.tie} จาก {all.total} ตา</div>}
      </div>

      <div className="card pad stack">
        <div className="h-md">ความน่าจะเป็นตามทฤษฎี (ตามกติกาที่ตั้งค่า)</div>
        <div className="grid g4">
          <SelectField label="จำนวนสำรับ" value={String(st.rules.decks)} onChange={(v) => rule({ decks: Number(v) })} options={[{ value: '6', label: '6 สำรับ' }, { value: '8', label: '8 สำรับ' }]} />
          <SelectField label="รูปแบบจ่ายเจ้ามือ" value={st.rules.superSix ? 'ss' : 'com'} onChange={(v) => rule({ superSix: v === 'ss' })} options={[{ value: 'com', label: 'หักค่าคอมมิชชัน' }, { value: 'ss', label: 'ไม่หักค่าคอม (ชนะ 6 จ่ายครึ่ง)' }]} />
          <NumField label="ค่าคอมมิชชัน %" value={st.rules.commission * 100} onChange={(v) => rule({ commission: Math.min(10, Math.max(0, v ?? 5)) / 100 })} />
          <NumField label="อัตราจ่ายเสมอ (ต่อ 1)" int value={st.rules.tiePays} onChange={(v) => rule({ tiePays: Math.min(20, Math.max(1, v ?? 8)) })} />
          <NumField label="อัตราจ่ายผู้เล่น (ต่อ 1)" value={st.rules.playerPays} onChange={(v) => rule({ playerPays: Math.min(5, Math.max(0.1, v ?? 1)) })} />
          <NumField label="อัตราจ่ายเจ้ามือ ก่อนหักคอม (ต่อ 1)" value={st.rules.bankerPays} onChange={(v) => rule({ bankerPays: Math.min(5, Math.max(0.1, v ?? 1)) })} />
          <SelectField label="เมื่อออกเสมอ เดิมพันเจ้ามือ/ผู้เล่น" value={st.rules.tieRule} onChange={(v) => rule({ tieRule: v as 'push' | 'lose' })} options={[{ value: 'push', label: 'คืนเงิน (มาตรฐาน)' }, { value: 'lose', label: 'ถือว่าแพ้' }]} />
          <NumField label="จำนวนเงินเดิมพัน" value={st.betAmount} onChange={(v) => setSt((x) => ({ ...x, betAmount: Math.min(1e9, Math.max(0, v ?? 0)) }))} />
        </div>
        <EdgeTable theo={theo} e={e1} />
        <div className="muted" style={{ fontSize: 12.5 }}>เสมอจะคืนเงินเดิมพันของผู้เล่นและเจ้ามือ (push) ค่าคาดหวังคิดต่อ 1 หน่วยเดิมพัน ค่าจริงขึ้นกับกติกาของโต๊ะที่เล่น</div>
      </div>

      <div className="card pad stack">
        <div className="h-md">ติดตามไพ่ในสำรับ (ไม่บังคับ)</div>
        <div className="muted" style={{ fontSize: 13 }}>กรอกจำนวนไพ่แต่ละแต้มที่ออกไปแล้วตั้งแต่สับไพ่ ระบบจะคำนวณจากไพ่ที่เหลือก็ต่อเมื่อคุณยืนยันว่ากรอกครบทุกใบและตัวเลขไม่เกินจำนวนในสำรับ</div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {RANKS.map((rk) => <button key={rk} className="btn" style={{ minWidth: 44, minHeight: 44 }} onClick={() => setSt((x) => (x.cards.filter((c) => c === rk).length >= 4 * x.rules.decks ? x : { ...x, cards: [...x.cards, rk] }))} aria-label={`เพิ่มไพ่ ${rk}`}>{rk}<span className="muted" style={{ fontSize: 10, marginLeft: 4 }}>{seen[rk] ?? 0}</span></button>)}
        </div>
        <div className="row"><button className="btn sm" disabled={!st.cards.length} onClick={() => setSt((x) => ({ ...x, cards: x.cards.slice(0, -1) }))}>ย้อนไพ่ใบล่าสุด</button>
          <span className="muted" style={{ fontSize: 12.5 }}>ไพ่ล่าสุด: {st.cards.slice(-8).join(' ') || '–'}</span></div>
        <label className="row" style={{ minHeight: 44 }}><input type="checkbox" checked={st.complete} onChange={(e) => setSt((s) => ({ ...s, complete: e.target.checked }))} /> <span style={{ fontSize: 13.5 }}>ยืนยันว่ากรอกไพ่ที่ออกไปแล้วครบทุกใบตั้งแต่สับไพ่</span></label>
        <div className="muted" style={{ fontSize: 12.5 }}>ออกไปแล้ว {shoe.dealt} ใบ · เหลือ {shoe.remainingCards} ใบ</div>
        {!shoe.ok && <Callout tone="warn">{shoe.reason}</Callout>}
        {comp && e2 && <><div className="lbl">ความน่าจะเป็นจากองค์ประกอบไพ่ที่เหลือ (ประมาณการ ไม่ใช่การรับประกัน)</div><EdgeTable theo={comp} e={e2} /></>}
        <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => setSt((x) => ({ ...x, cards: [], complete: false }))}><Icon n="trash" s /> ล้างไพ่ที่กรอก</button>
      </div>
      <SimTest shoes={[...archiveShoes, seq]} />
      <div className="disclaimer">ข้อมูลบาคาร่าเก็บในเบราว์เซอร์ของคุณเท่านั้น ไม่ปะปนกับข้อมูลฟุตบอล สถิติและแผนภูมิไม่ใช่คำแนะนำในการเดิมพัน หากการเล่นเริ่มส่งผลต่อการเงินหรือชีวิต ควรหยุดและขอความช่วยเหลือ</div>
      <div className="bac-spacer" aria-hidden />
    </div>
  );
}

function EdgeTable({ theo, e }: { theo: { player: number; banker: number; tie: number }; e: ReturnType<typeof edges> }) {
  const pc = (x: number) => (x * 100).toFixed(2) + '%';
  return (
    <div className="tbl-wrap"><table className="tbl">
      <thead><tr><th>การเดิมพัน</th><th className="n">ความน่าจะเป็น</th><th className="n">ค่าคาดหวัง / 1 หน่วย</th><th className="n">ความได้เปรียบของเจ้ามือ</th></tr></thead>
      <tbody>
        <tr><td>เจ้ามือ</td><td className="n">{pc(theo.banker)}</td><td className="n">{e.banker.ev.toFixed(4)}</td><td className="n">{pc(e.banker.houseEdge)}</td></tr>
        <tr><td>ผู้เล่น</td><td className="n">{pc(theo.player)}</td><td className="n">{e.player.ev.toFixed(4)}</td><td className="n">{pc(e.player.houseEdge)}</td></tr>
        <tr><td>เสมอ</td><td className="n">{pc(theo.tie)}</td><td className="n">{e.tie.ev.toFixed(4)}</td><td className="n">{pc(e.tie.houseEdge)}</td></tr>
      </tbody></table></div>
  );
}

const PICK_TH: Record<string, string> = { banker: 'เจ้ามือ', player: 'ผู้เล่น', tie: 'เสมอ', none: 'ไม่เดิมพัน (No Bet)' };
const QUAL_TONE: Record<string, string> = { high: 'good', medium: 'warn', low: 'warn' };

/** The result of pressing "วิเคราะห์". Every number comes from baccarat.ts; nothing is estimated here. */
function SimTest({ shoes }: { shoes: Res[][] }) {
  const [r, setR] = useState<ReturnType<typeof backtestSimulated> | null>(null);
  const [busy, setBusy] = useState(false);
  const run = () => { setBusy(true); setTimeout(() => { setR(backtestSimulated(150, Date.now() % 100000)); setBusy(false); }, 30); };
  const mine = shoes.flat().length ? TECHS.map((t) => scoreTech(shoes, t)) : null;
  const pc = (x: number | null) => (x === null ? '–' : (x * 100).toFixed(1) + '%');
  return (
    <div className="card pad stack" data-testid="sim-test">
      <div className="h-md">ทดสอบเทคนิคกับสำรับจำลอง</div>
      <div className="muted" style={{ fontSize: 13 }}>แจกไพ่จำลองตามกติกาจริง 8 สำรับ 150 สำรับ (ประมาณ 10,000 ตา) แล้วให้ทุกเทคนิคเลือกทีละตาเหมือนที่ใช้ในหน้าต่างลอย ถ้าเทคนิคไหนทำนายได้จริง อัตราถูกต้องจะสูงกว่าค่าสุ่มอย่างชัดเจน</div>
      <button className="btn" disabled={busy} onClick={run}>{busy ? 'กำลังจำลอง…' : 'เริ่มทดสอบ'}</button>
      {r && (
        <>
          <div className="muted" style={{ fontSize: 12.5 }}>{r.hands.toLocaleString('th-TH')} ตา · เจ้ามือ {pc(r.freq.B)} · ผู้เล่น {pc(r.freq.P)} · เสมอ {pc(r.freq.T)} (ตามทฤษฎี 45.9 / 44.6 / 9.5)</div>
          <div className="tbl-wrap"><table className="tbl"><thead><tr><th>เทคนิค</th><th className="n">จำลอง</th><th className="n">ข้อมูลคุณ</th></tr></thead><tbody>
            {TECHS.map((t, i) => <tr key={t}><td>{TECH_TH[t]}</td><td className="n">{pc(r.scores[t].rate)}</td><td className="n">{mine ? pc(mine[i].rate) + ' (' + (mine[i].hits + mine[i].misses) + ')' : '–'}</td></tr>)}
          </tbody></table></div>
          <Callout tone="warn">ผลคือทุกเทคนิคอยู่ราว 49–51% เท่าค่าสุ่ม (สูงสุดคือเจ้ามือล้วนซึ่งถูกเพราะเจ้ามือออกบ่อยกว่าเล็กน้อย ไม่ใช่เพราะอ่านเส้น) แปลว่าประวัติตาที่ผ่านมาไม่ได้บอกตาถัดไป และเดิมพันทุกช่องยังมีค่าคาดหวังติดลบ</Callout>
        </>
      )}
    </div>
  );
}

function BacResult({ r, stale, amount }: { r: BacAnalysis; stale: boolean; amount: number }) {
  const pc = (x: number) => (x * 100).toFixed(2) + '%';
  const m = (x: number) => (x >= 0 ? '+' : '') + x.toFixed(2);
  return (
    <div className="stack" data-testid="bac-result">
      {stale && <Callout tone="warn">ข้อมูลเปลี่ยนไปหลังการวิเคราะห์ครั้งนี้ กดวิเคราะห์อีกครั้งเพื่ออัปเดต</Callout>}
      {r.status === 'invalid' && <Callout tone="bad">{r.statusNote}</Callout>}
      <div className="lbl">ความน่าจะเป็นตาถัดไป · {r.basis === 'composition' ? 'ปรับตามองค์ประกอบไพ่ที่เหลือ' : 'ตามทฤษฎี (กติกา/จำนวนสำรับที่เลือก)'}</div>
      <div className="grid g3">
        <Stat k="เจ้ามือ" v={pc(r.probs.banker)} /><Stat k="ผู้เล่น" v={pc(r.probs.player)} /><Stat k="เสมอ" v={pc(r.probs.tie)} />
      </div>
      <ProbBar parts={[{ label: 'เจ้ามือ', p: r.probs.banker, color: COLOR.B }, { label: 'ผู้เล่น', p: r.probs.player, color: COLOR.P }, { label: 'เสมอ', p: r.probs.tie, color: COLOR.T }]} />
      <div className="muted" style={{ fontSize: 13 }}>{r.basisNote}</div>
      <div className="grid g3">
        <Stat k="ผลที่น่าจะเกิดมากที่สุด" v={PICK_TH[r.mostLikely]} d="ตามโมเดลความน่าจะเป็น" />
        <Stat k="เจ้ามือ − ผู้เล่น" v={(r.bankerMinusPlayer * 100).toFixed(2) + ' จุด'} />
        <Stat k={'ข้อสรุป'} v={PICK_TH[r.recommendation]} tone={r.recommendation === 'none' ? undefined : 'good'} />
      </div>
      <Callout tone={r.recommendation === 'none' ? 'warn' : undefined}>{r.recommendationNote}</Callout>
      <div className="tbl-wrap"><table className="tbl"><thead><tr><th>เดิมพัน</th><th className="n">EV ต่อ 1 หน่วย</th><th className="n">EV จากเงิน {amount.toLocaleString('th-TH')}</th></tr></thead>
        <tbody>
          <tr><td>เจ้ามือ</td><td className="n">{r.edges.banker.ev.toFixed(4)}</td><td className="n">{m(r.evAmount.banker)}</td></tr>
          <tr><td>ผู้เล่น</td><td className="n">{r.edges.player.ev.toFixed(4)}</td><td className="n">{m(r.evAmount.player)}</td></tr>
          <tr><td>เสมอ</td><td className="n">{r.edges.tie.ev.toFixed(4)}</td><td className="n">{m(r.evAmount.tie)}</td></tr>
        </tbody></table></div>
      <div><span className={'badge ' + QUAL_TONE[r.quality.level]}>คุณภาพข้อมูล: {r.quality.label}</span></div>
      <ul className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>{r.quality.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      <div className="lbl">สถิติย้อนหลัง (เพียงการนับ ไม่ใช่ความน่าจะเป็นของตาถัดไป)</div>
      <div className="muted" style={{ fontSize: 13 }}>{r.historical.n ? `${r.historical.n} ตา · เจ้ามือ ${pc(r.historical.banker!)} · ผู้เล่น ${pc(r.historical.player!)} · เสมอ ${pc(r.historical.tie!)}` : 'ยังไม่มีผลย้อนหลัง'}</div>
      <div className="lbl">ตัวชี้วัดรูปแบบ (ทดลอง ไม่ได้นำไปคำนวณความน่าจะเป็น)</div>
      <div className="muted" style={{ fontSize: 13 }}>{r.experimental.note}</div>
    </div>
  );
}
