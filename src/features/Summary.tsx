import { useMemo, useState } from 'react';
import { fmtPct } from '../engine/odds';
import { STATUS_LABEL } from '../engine/markets';
import { betProfit, outcomeFor, type Bet, type Market, type PredictionRecord } from '../engine/settlement';
import type { SettleStatus } from '../engine/types';
import { useApp } from '../store';
import { Callout, EmptyState, Icon, Modal, NumField, ScrollTabs, Segmented, SelectField, SkeletonCards, Stat, TextField, TierChip, TIER_CLASS, money, sgn, useUI } from '../ui/kit';
import { Dashboard, Validation } from './Dashboard';
import { toCsv } from '../engine/csv';
import { ResultsBody } from './Results';
import { fmtDateTh, TERMS } from '../i18n/th';

const KEY_TH: Record<string, string> = {
  home: 'ทีมเจ้าบ้าน', away: 'ทีมเยือน', league: 'ลีก', status: 'สถานะ', date: 'วันที่', time: 'เวลา', notes: 'บันทึก',
  played: 'จำนวนนัดที่เล่น', wins: 'ชนะ', draws: 'เสมอ', losses: 'แพ้', gf: 'ประตูได้', ga: 'ประตูเสีย', venueW: 'ชนะ (เหย้า/เยือน)', venueD: 'เสมอ (เหย้า/เยือน)', venueL: 'แพ้ (เหย้า/เยือน)',
  cleanSheets: 'คลีนชีต', failedToScore: 'ยิงไม่ได้', shots: 'ยิงทั้งหมด', shotsOnTarget: 'ยิงตรงกรอบ', xg: 'xG ต่อนัด', xga: 'xGA ต่อนัด',
  format: 'รูปแบบราคาน้ำ', opening: 'ตอนเปิด', current: 'ปัจจุบัน', line: 'เส้นราคา', favorite: 'ทีมต่อ', favOdds: 'ค่าน้ำทีมต่อ', dogOdds: 'ค่าน้ำทีมรอง', over: 'ค่าน้ำสูง', under: 'ค่าน้ำต่ำ', draw: 'เสมอ',
  injuries: 'ผู้เล่นบาดเจ็บ', suspensions: 'ผู้เล่นโดนแบน', lineups: 'ตัวจริงที่คาด', motivation: 'แรงจูงใจ', congestion: 'โปรแกรมถี่', restDays: 'วันพัก', weather: 'สภาพอากาศ', tactics: 'แท็กติก', managerChanges: 'เปลี่ยนผู้จัดการทีม', other: 'อื่น ๆ',
};
const VAL_TH: Record<string, string> = { home: 'เจ้าบ้าน', away: 'เยือน', upcoming: 'ยังไม่แข่ง', live: 'กำลังแข่ง', finished: 'จบแล้ว', decimal: 'เดซิมัล', hk: 'ฮ่องกง', malay: 'มาเลย์', indo: 'อินโดนีเซีย', american: 'อเมริกัน', proportional: 'สัดส่วน', power: 'กำลัง' };
const thKey = (k: string) => KEY_TH[k] ?? k;
const thVal = (v: string) => VAL_TH[v] ?? v;
const recNet = (r: PredictionRecord) => betProfit(r.bets.ah) + betProfit(r.bets.ou);
const anyPending = (r: PredictionRecord) => !!r.analysis && Object.values(r.bets).some((b) => b && b.status === 'PENDING');
const avgConf = (r: PredictionRecord) => { const ps = [r.analysis?.ah, r.analysis?.ou].filter(Boolean) as { confidence: number }[]; return ps.length ? ps.reduce((a, p) => a + p.confidence, 0) / ps.length : null; };
const statusTone = (s: SettleStatus) => (s === 'WIN' || s === 'HALF_WIN' ? 'good' : s === 'LOSS' || s === 'HALF_LOSS' ? 'bad' : s === 'PUSH' ? 'blue' : 'warn');

export function SummaryPage() {
  const { tab, setTab, detailId, setDetailId, records } = useApp();
  const rec = detailId ? records.find((r) => r.id === detailId) : null;
  return (
    <div className="stack-lg page">
      <div><div className="eyebrow">{TERMS.predictionsSummary}</div><h1 className="h-lg">ประวัติ การตัดสินผล และผลงาน</h1></div>
      <ScrollTabs label="ส่วนต่าง ๆ ของสรุปทีเด็ด" value={tab} onChange={setTab} tabs={[{ key: 'history', label: TERMS.history }, { key: 'performance', label: TERMS.performance }, { key: 'validation', label: 'ตรวจสอบโมเดล' }]} />
      <div key={tab} className="page">
        {tab === 'history' && <History />}
        {tab === 'performance' && <Dashboard />}
        {tab === 'validation' && <Validation />}
      </div>
      {rec && <DetailModal rec={rec} onClose={() => setDetailId(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ history
function History() {
  const app = useApp();
  const { records, loading, loadError, reload, remove, loadIntoForm, openDetail, setView, resetForm, addDemo } = app;
  const { confirm, toast } = useUI();
  const [f, setF] = useState({ q: '', league: '', from: '', to: '', ptype: 'all', conf: 'all', result: 'all', sort: 'new' });
  const [exp, setExp] = useState<string | null>(null);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const leagues = useMemo(() => [...new Set(records.map((r) => r.input.info.league.trim()).filter(Boolean))].sort(), [records]);

  const list = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    const out = records.filter((r) => {
      const i = r.input.info;
      if (q && !(i.home + ' ' + i.away).toLowerCase().includes(q)) return false;
      if (f.league && i.league.trim() !== f.league) return false;
      const d = i.date || r.createdAt.slice(0, 10);
      if (f.from && d < f.from) return false;
      if (f.to && d > f.to) return false;
      if (f.ptype === 'ah' && !r.analysis?.ah) return false;
      if (f.ptype === 'ou' && !r.analysis?.ou) return false;
      if (f.ptype === 'draft' && r.analysis) return false;
      if (f.conf !== 'all') { const c = avgConf(r); if (c === null) return false; if (f.conf === 'high' ? c < 70 : f.conf === 'med' ? c < 50 || c >= 70 : c >= 50) return false; }
      if (f.result !== 'all') {
        if (!r.analysis) return false;
        const settled = Object.values(r.bets).filter((b) => b && b.status !== 'PENDING').length;
        if (f.result === 'pending' && !anyPending(r)) return false;
        if (f.result === 'settled' && !settled) return false;
        if (['won', 'lost', 'even'].includes(f.result)) {
          if (!settled) return false;
          const n = recNet(r);
          if (f.result === 'won' ? n <= 1e-9 : f.result === 'lost' ? n >= -1e-9 : Math.abs(n) > 1e-9) return false;
        }
      }
      return true;
    });
    const key = (r: PredictionRecord) => (r.input.info.date || r.createdAt.slice(0, 10)) + (r.input.info.time || '') + r.createdAt;
    return out.sort((a, b) => (f.sort === 'new' ? key(b).localeCompare(key(a)) : key(a).localeCompare(key(b))));
  }, [records, f]);

  const del = async (r: PredictionRecord) => {
    if (await confirm({ title: 'ลบรายการนี้หรือไม่?', message: `${r.input.info.home} พบ ${r.input.info.away} และผลการตัดสินจะถูกลบถาวร`, confirmLabel: 'ลบ', danger: true })) {
      if (await remove([r.id])) toast('ลบรายการแล้ว', 'good');
    }
  };
  const dup = (r: PredictionRecord) => {
    const input = JSON.parse(JSON.stringify(r.input));
    input.info.date = ''; input.info.status = 'upcoming'; input.info.notes = `ทำสำเนาจาก ${r.input.info.home} พบ ${r.input.info.away} ${input.info.notes}`.trim();
    loadIntoForm(input, null); toast('ทำสำเนาการวิเคราะห์ลงในฟอร์มแล้ว – กรุณาอัปเดตทีม วันที่ และค่าน้ำ', 'info');
  };

  const csv = () => toCsv(list);
  const printList = () => { try { window.print(); } catch { toast('ไม่สามารถพิมพ์ได้ในที่นี้ กรุณาใช้การส่งออก CSV แทน', 'warn'); } };

  return (
    <div className="stack">
      <div className="card pad stack no-print">
        <div className="filters">
          <div className="field"><label>ค้นหาทีม</label><div style={{ position: 'relative' }}><input className="in" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="ชื่อทีม…" /></div></div>
          <SelectField label="ลีก" value={f.league} onChange={(v) => set({ league: v })} options={[{ value: '', label: 'ทั้งหมด' }, ...leagues.map((l) => ({ value: l, label: l }))]} />
          <TextField label="ตั้งแต่วันที่" type="date" value={f.from} onChange={(v) => set({ from: v })} />
          <TextField label="ถึงวันที่" type="date" value={f.to} onChange={(v) => set({ to: v })} />
          <SelectField label="ทรรศนะ" value={f.ptype} onChange={(v) => set({ ptype: v })} options={[{ value: 'all', label: 'ทั้งหมด' }, { value: 'ah', label: 'ราคาต่อรอง' }, { value: 'ou', label: 'สูง/ต่ำ' }, { value: 'draft', label: 'เฉพาะฉบับร่าง' }]} />
          <SelectField label="ความมั่นใจ" value={f.conf} onChange={(v) => set({ conf: v })} options={[{ value: 'all', label: 'ทั้งหมด' }, { value: 'high', label: 'สูง (70+)' }, { value: 'med', label: 'ปานกลาง (50–69)' }, { value: 'low', label: 'ต่ำ (<50)' }]} />
          <SelectField label="ผลลัพธ์" value={f.result} onChange={(v) => set({ result: v })} options={[{ value: 'all', label: 'ทั้งหมด' }, { value: 'pending', label: 'รอผล' }, { value: 'settled', label: 'ตัดสินผลแล้ว' }, { value: 'won', label: 'กำไร' }, { value: 'lost', label: 'ขาดทุน' }, { value: 'even', label: 'เสมอทุน' }]} />
        </div>
        <div className="row between">
          <div className="row">
            <Segmented value={f.sort as 'new' | 'old'} onChange={(v) => set({ sort: v })} options={[{ value: 'new', label: 'ใหม่สุด' }, { value: 'old', label: 'เก่าสุด' }]} />
            <span className="muted" style={{ fontSize: 13 }}>{list.length} จาก {records.length} รายการ</span>
            <button className="btn ghost sm" onClick={() => setF({ q: '', league: '', from: '', to: '', ptype: 'all', conf: 'all', result: 'all', sort: f.sort })}>ล้างตัวกรอง</button>
          </div>
          <div className="row">
            <button className="btn sm" onClick={() => setExp('csv')} disabled={!list.length}><Icon n="download" s /> CSV</button>
            <button className="btn sm" onClick={printList} disabled={!list.length}><Icon n="print" s /> PDF / พิมพ์</button>
          </div>
        </div>
      </div>

      {loadError && (
        <Callout tone="bad"><div className="errbox"><div className="ct">โหลดรายการของคุณไม่สำเร็จ</div><div>{loadError}</div><div><button className="btn sm" onClick={() => void reload()}><Icon n="refresh" s /> ลองอีกครั้ง</button></div></div></Callout>
      )}
      {loading && !records.length && <SkeletonCards />}
      {!loading && !loadError && !records.length && (
        <EmptyState icon="history" title="ยังไม่มีทรรศนะ" actions={<><button className="btn primary" onClick={() => { resetForm(); setView('analysis'); }}><Icon n="plus" s /> วิเคราะห์แมตช์</button><button className="btn" onClick={addDemo}><Icon n="sparkle" s /> เพิ่มข้อมูลตัวอย่าง</button></>}>
          ทุกการวิเคราะห์ที่เสร็จแล้วจะถูกบันทึกไว้ที่นี่โดยอัตโนมัติ คุณยังเพิ่มแมตช์ตัวอย่างที่ระบุชัดเจนว่าเป็นข้อมูลสมมติเพื่อลองใช้แดชบอร์ดได้
        </EmptyState>
      )}
      {!loading && records.length > 0 && !list.length && (
        <EmptyState icon="search" title="ไม่พบรายการตามตัวกรองนี้" actions={<button className="btn" onClick={() => setF({ q: '', league: '', from: '', to: '', ptype: 'all', conf: 'all', result: 'all', sort: f.sort })}>ล้างตัวกรอง</button>}>ลองเปลี่ยนชื่อทีม ช่วงวันที่ หรือตัวกรองผลลัพธ์</EmptyState>
      )}

      {list.map((r) => <Card key={r.id} r={r} onView={(focus) => openDetail(r.id, focus)} onEdit={() => { loadIntoForm(r.input, r.id); toast('โหลดลงในฟอร์มเพื่อแก้ไขแล้ว', 'info'); }} onDup={() => dup(r)} onDel={() => void del(r)} />)}
      {exp === 'csv' && <TextExport title="ส่งออก CSV" filename="football-predictions.csv" mime="text/csv" text={csv()} onClose={() => setExp(null)} />}
    </div>
  );
}

type Focus = 'both' | 'ah' | 'ou';

function Card({ r, onView, onEdit, onDup, onDel }: { r: PredictionRecord; onView: (f: Focus) => void; onEdit: () => void; onDup: () => void; onDel: () => void }) {
  const i = r.input.info, a = r.analysis;
  const c = avgConf(r);
  const net = recNet(r);
  return (
    <article className="card rec">
      <div className="row between">
        <div style={{ minWidth: 0 }}>
          <div className="teams">{i.home || '?'}<span className="vs">พบ</span>{i.away || '?'}</div>
          <div className="muted" style={{ fontSize: 13 }}>{i.league || 'ไม่ระบุลีก'} · {fmtDateTh(i.date)} {i.time}{r.score.home !== null && r.score.away !== null ? ` · จบเกม ${r.score.home}–${r.score.away}` : ''}</div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {r.isDemo && <span className="badge demo">ตัวอย่าง</span>}
          {!a && <span className="badge warn">ฉบับร่าง</span>}
          {a?.quality.limited && <span className="badge warn">ข้อมูลจำกัด</span>}
          {c !== null && <span className={'badge ' + (c >= 70 ? 'good' : c >= 50 ? 'blue' : 'warn')}>มั่นใจ {c.toFixed(0)}</span>}
        </div>
      </div>
      {a ? (
        <>
          <div className="mkts">
            <MarketPanel kind="ah" rec={r} onReview={() => onView('ah')} />
            <MarketPanel kind="ou" rec={r} onReview={() => onView('ou')} />
          </div>
          <div className="card-foot">
            <div className="row" style={{ gap: 8 }}><span className="lbl">ภาพรวม</span><TierChip tier={a.final.tier} /><span className={'mono ' + (net > 0 ? 'good' : net < 0 ? 'bad' : 'muted')} style={{ fontSize: 13 }}>{anyPending(r) && net === 0 ? 'รอผล' : `${money(net)} หน่วย`}</span></div>
          </div>
        </>
      ) : <div className="callout warn"><Icon n="alert" /><div>ฉบับร่างที่ยังไม่สมบูรณ์ – ยังไม่ได้รันการวิเคราะห์</div></div>}
      <div className="rec-actions no-print">
        {a ? <button className="btn sm primary" onClick={() => onView('both')}>{TERMS.viewFull}</button> : <button className="btn sm primary" onClick={onEdit}>ทำฉบับร่างต่อ</button>}
        {a && <button className="btn sm" onClick={onEdit}><Icon n="edit" s /> {TERMS.edit}</button>}
        <button className="btn sm" onClick={onDup}><Icon n="copy" s /> {TERMS.duplicate}</button>
        <button className="btn sm danger" onClick={onDel}><Icon n="trash" s /> {TERMS.delete}</button>
      </div>
    </article>
  );
}

function MarketPanel({ kind, rec, onReview }: { kind: Market; rec: PredictionRecord; onReview: () => void }) {
  const a = rec.analysis!;
  const pick = kind === 'ah' ? a.ah : a.ou;
  const label = kind === 'ah' ? TERMS.handicap : TERMS.overUnder;
  if (!pick) return <div className="mk none"><div className="hero-label">{label}</div><div>ยังไม่ได้กรอกตลาด</div></div>;
  const bet = rec.bets[kind];
  const title = kind === 'ah' ? `${a.ah!.team} ${a.ah!.hcpLabel}` : `${a.ou!.side === 'over' ? 'สูง' : 'ต่ำ'} ${a.ou!.line}`;
  return (
    <div className={'mk ' + TIER_CLASS[pick.tier]}>
      <div className="mk-h"><span className="hero-label">{label}</span><TierChip tier={pick.tier} /></div>
      <div className="pick-t">{title}</div>
      <div className="m3">
        <div><div className="k">โอกาสที่ประเมิน</div><div className="v">{fmtPct(pick.effProb, 0)}</div></div>
        <div><div className="k">ความมั่นใจ</div><div className="v">{pick.confidence.toFixed(0)}</div></div>
        <div><div className="k">EV</div><div className={'v ' + (pick.ev > 0 ? 'good' : 'bad')}>{sgn(pick.ev * 100, 1)}%</div></div>
      </div>
      <div className="row between" style={{ gap: 8 }}>
        {bet ? <span className={'badge ' + statusTone(bet.status)}>{STATUS_LABEL[bet.status]}{bet.status !== 'PENDING' ? ` · ${money(betProfit(bet))}` : ''}</span> : <span />}
        <button className="btn sm no-print" onClick={onReview}>ดู{kind === 'ah' ? 'ราคาต่อรอง' : 'สูง/ต่ำ'}</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- detail
const STATUS_OPTS: { value: SettleStatus; label: string; tone?: 'neg' | 'amb' | 'blu' }[] = [
  { value: 'PENDING', label: 'รอผล', tone: 'amb' }, { value: 'WIN', label: 'ชนะ' }, { value: 'HALF_WIN', label: 'ชนะครึ่ง' },
  { value: 'PUSH', label: 'เสมอ (คืนทุน)', tone: 'blu' }, { value: 'HALF_LOSS', label: 'แพ้ครึ่ง', tone: 'neg' }, { value: 'LOSS', label: 'แพ้', tone: 'neg' },
];

function DetailModal({ rec, onClose }: { rec: PredictionRecord; onClose: () => void }) {
  const { patch, loadIntoForm, detailFocus } = useApp();
  const [focus, setFocus] = useState<Focus>(detailFocus);
  const { toast } = useUI();
  const a = rec.analysis;
  if (!a) return null;
  const setScore = (k: 'home' | 'away', v: number | null) => void patch(rec.id, (r) => ({ ...r, score: { ...r.score, [k]: v }, bets: { ah: r.bets.ah && { ...r.bets.ah, manual: false }, ou: r.bets.ou && { ...r.bets.ou, manual: false } } }));
  const setBet = (m: Market, p: Partial<Bet>) => void patch(rec.id, (r) => ({ ...r, bets: { ...r.bets, [m]: { ...r.bets[m]!, ...p } } }));
  const print = () => { try { window.print(); } catch { toast('ไม่สามารถพิมพ์ได้ในที่นี้', 'warn'); } };
  const nameOf = (m: Market) => (m === 'ah' ? (a.ah ? `ราคาต่อรอง: ${a.ah.team} ${a.ah.hcpLabel}` : '') : a.ou ? `สูง/ต่ำ: ${a.ou.side === 'over' ? 'สูง' : 'ต่ำ'} ${a.ou.line}` : '');
  const bets = (['ah', 'ou'] as Market[]).filter((m) => rec.bets[m] && (focus === 'both' || focus === m));
  return (
    <Modal title={`${rec.input.info.home} พบ ${rec.input.info.away}`} onClose={onClose} actions={<><button className="btn sm no-print" onClick={print}><Icon n="print" s /> PDF</button><button className="btn sm no-print" onClick={() => { loadIntoForm(rec.input, rec.id); onClose(); }}><Icon n="edit" s /> {TERMS.edit}</button></>}>
      <div className="no-print"><Segmented full label="เลือกดู" value={focus} onChange={setFocus} options={[{ value: 'both', label: 'ทั้งสองตลาด' }, { value: 'ah', label: 'ราคาต่อรอง' }, { value: 'ou', label: 'สูง/ต่ำ' }]} /></div>
      <div className="card pad stack no-print-border">
        <div className="h-md">บันทึกผลและตัดสินผล</div>
        <div className="grid g3">
          <NumField label={`ประตู ${rec.input.info.home} (จบเกม)`} int value={rec.score.home} onChange={(v) => setScore('home', v)} />
          <NumField label={`ประตู ${rec.input.info.away} (จบเกม)`} int value={rec.score.away} onChange={(v) => setScore('away', v)} />
          <div className="field"><label>สถานะสกอร์</label><div className="muted" style={{ fontSize: 13 }}>{rec.score.home !== null && rec.score.away !== null ? 'ระบบจะตัดสินผลอัตโนมัติจากสกอร์นี้ เว้นแต่คุณแก้ผลเอง' : 'กรอกประตูของทั้งสองทีมเพื่อตัดสินผลอัตโนมัติ หรือเลือกผลด้วยมือด้านล่าง'}</div></div>
        </div>
        {bets.map((m) => {
          const b = rec.bets[m]!;
          const auto = outcomeFor(m, a, rec.score);
          return (
            <div className="panel" key={m}>
              <div className="ph">{nameOf(m)} {b.manual ? <span className="badge warn">แก้ผลด้วยมือ</span> : auto ? <span className="badge acc">อัตโนมัติจากสกอร์</span> : null}</div>
              <div className="grid g3">
                <NumField label="เงินเดิมพัน (หน่วย)" value={b.stake} onChange={(v) => setBet(m, { stake: v ?? 0 })} />
                <NumField label="ค่าน้ำ (เดซิมัล)" value={b.odds} onChange={(v) => setBet(m, { odds: v && v > 1 ? v : b.odds })} hint="ต้องมากกว่า 1.00" />
                <Stat k="กำไร / ขาดทุน" v={b.status === 'PENDING' ? '–' : money(betProfit(b))} tone={b.status === 'PENDING' ? undefined : betProfit(b) >= 0 ? 'good' : 'bad'} d={b.status !== 'PENDING' && b.stake ? `ROI ${fmtPct(betProfit(b) / b.stake, 0)}` : undefined} />
              </div>
              <div style={{ overflowX: 'auto' }}><Segmented label="ผลการตัดสิน" value={b.status} onChange={(v) => setBet(m, { status: v, manual: true })} options={STATUS_OPTS} /></div>
              {b.manual && <div><button className="btn sm" onClick={() => setBet(m, { manual: false })}>กลับไปใช้อัตโนมัติ{auto ? '' : ' (รอผลจนกว่าจะกรอกสกอร์)'}</button></div>}
            </div>
          );
        })}
        {!bets.length && <Callout>การวิเคราะห์นี้ไม่มีตัวเลือกตลาดให้ตัดสินผล</Callout>}
      </div>
      <ResultsBody record={rec} only={focus === 'both' ? undefined : focus} />
      <Inputs rec={rec} />
      <div className="card pad stack">
        <div className="h-md">สมมติฐานของโมเดล (เก็บไว้กับการวิเคราะห์นี้)</div>
        <dl className="kv">{(() => { const c = a.config; return [
          ['น้ำหนักแหล่งข้อมูล', `สถิติ ${c.weights.stats}, สถิติการพบกัน ${c.weights.h2h}, ตลาด ${c.weights.market} (ปรับสัดส่วนใหม่ตามแหล่งที่มี)`], ['ความได้เปรียบเจ้าบ้าน', String(c.homeAdvantage)],
          ['เพดานการปรับตามฟอร์ม / สนาม', `±${c.formWeight * 100}% / ±${c.venueWeight * 100}%`], ['สัดส่วน xG (เมื่อกรอก)', String(c.xgWeight)], ['การดึงเข้าหาค่าเฉลี่ย', `${c.shrinkK} นัดสมมติ`],
          ['ครึ่งชีวิตของสถิติการพบกัน', `${c.h2hHalfLifeYears} ปี`], ['Dixon-Coles ρ', String(c.rho)], ['วิธีหักค่าน้ำ', thVal(c.devig)], ['สร้างเมื่อ', new Date(a.generatedAt).toLocaleString('th-TH')],
        ].map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>); })()}</dl>
      </div>
    </Modal>
  );
}

function Inputs({ rec }: { rec: PredictionRecord }) {
  const x = rec.input;
  const show = (o: object) => Object.entries(o).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.some(Boolean)) && typeof v !== 'object').map(([k, v]) => [thKey(k), thVal(String(v))]);
  const block = (t: string, rows: string[][]) => rows.length ? <div key={t} className="mini"><div className="k">{t}</div><dl className="kv" style={{ marginTop: 6 }}>{rows.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd className="mono">{v}</dd></div>)}</dl></div> : null;
  const team = (t: typeof x.homeStats) => [...show(t), ...(t.form.some(Boolean) ? [['ฟอร์ม (ล่าสุดก่อน)', t.form.filter(Boolean).map((x) => (x === 'W' ? 'ช' : x === 'D' ? 'ส' : 'พ')).join(' ')]] : [])];
  const mk = (m: object) => Object.entries(m).flatMap(([w, s]) => (typeof s === 'object' && s ? show(s).map(([k, v]) => [`${thKey(w)} ${k}`, v]) : [[thKey(w), thVal(String(s))]]));
  return (
    <div className="card pad stack">
      <div className="h-md">ข้อมูลที่กรอกไว้เดิม</div>
      <div className="grid g3" style={{ alignItems: 'start' }}>
        {block('แมตช์', show(x.info))}{block(`สถิติ ${x.info.home}`, team(x.homeStats))}{block(`สถิติ ${x.info.away}`, team(x.awayStats))}
        {x.h2h.played && block(TERMS.h2h, x.h2h.matches.flatMap((m, i) => (m.hg !== null && m.ag !== null ? [[`#${i + 1} ${m.date || 'ไม่ระบุวันที่'}`, `${m.home === 'home' ? x.info.home : x.info.away} ${m.hg}–${m.ag} ${m.home === 'home' ? x.info.away : x.info.home}`]] : [])))}
        {block(TERMS.handicap, mk(x.ah))}{block(TERMS.overUnder, mk(x.ou))}{block('1X2', mk(x.x2))}{block('ข้อมูลเพิ่มเติม', show(x.extra))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- export
export function TextExport({ title, text, filename, mime, onClose }: { title: string; text: string; filename: string; mime: string; onClose: () => void }) {
  const { toast } = useUI();
  const download = () => {
    try {
      const url = URL.createObjectURL(new Blob([text], { type: mime }));
      const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000); toast('เริ่มดาวน์โหลดแล้ว', 'good');
    } catch { toast('ที่นี่ดาวน์โหลดไม่ได้ – กรุณาใช้ปุ่มคัดลอกแทน', 'warn'); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast('คัดลอกไปยังคลิปบอร์ดแล้ว', 'good'); } catch { toast('คัดลอกไม่ได้ – กรุณาเลือกข้อความแล้วคัดลอกด้วยตนเอง', 'warn'); } };
  return (
    <Modal title={title} onClose={onClose}>
      <div className="row"><button className="btn primary" onClick={download}><Icon n="download" s /> ดาวน์โหลด {filename}</button><button className="btn" onClick={() => void copy()}><Icon n="copy" s /> คัดลอก</button></div>
      <textarea className="ta mono" readOnly value={text} style={{ minHeight: 260, fontSize: 12 }} onFocus={(e) => e.currentTarget.select()} />
    </Modal>
  );
}
