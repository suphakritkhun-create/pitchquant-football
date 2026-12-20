import { useMemo, useState } from 'react';
import { backtest, MIN_SAMPLE, type Group } from '../engine/backtest';
import { fmtPct } from '../engine/odds';
import { entriesOf, monthly, profitSeries, summarize, type Market, type Summary } from '../engine/settlement';
import { useApp } from '../store';
import { BarChart, CalibrationChart, GroupedBars, LineChart } from '../ui/charts';
import { Callout, ProbBar, SelectField, Stat, TextField, money } from '../ui/kit';

function useEntries() {
  const { records } = useApp();
  const [f, setF] = useState({ from: '', to: '', market: 'all' as Market | 'all', rec: false });
  const entries = useMemo(() => entriesOf(records, { from: f.from, to: f.to, market: f.market, onlyRecommended: f.rec }), [records, f]);
  const filters = (
    <div className="card pad no-print">
      <div className="grid g4" style={{ alignItems: 'end' }}>
        <TextField label="ตั้งแต่วันที่" type="date" value={f.from} onChange={(v) => setF({ ...f, from: v })} />
        <TextField label="ถึงวันที่" type="date" value={f.to} onChange={(v) => setF({ ...f, to: v })} />
        <SelectField label="ตลาด" value={f.market} onChange={(v) => setF({ ...f, market: v })} options={[{ value: 'all', label: 'ทุกตลาด' }, { value: 'ah', label: 'ราคาต่อรอง' }, { value: 'ou', label: 'สูง/ต่ำ' }]} />
        <label className="row" style={{ minHeight: 44 }}><input type="checkbox" checked={f.rec} onChange={(e) => setF({ ...f, rec: e.target.checked })} /> <span className="muted" style={{ fontSize: 13 }}>เฉพาะทรรศนะที่โมเดลแนะนำ (ไม่รวม ไม่แนะนำให้เล่น)</span></label>
      </div>
    </div>
  );
  return { entries, filters, records };
}

const MarketCard = ({ title, s }: { title: string; s: Summary }) => (
  <div className="card pad stack">
    <div className="h-md">{title}</div>
    <div className="grid g3">
      <Stat k="ตัดสินผลแล้ว / รอผล" v={`${s.settled} / ${s.pending}`} />
      <Stat k="Net P/L" v={s.settled ? money(s.net) : '–'} tone={s.settled ? (s.net >= 0 ? 'good' : 'bad') : undefined} d="หน่วย" />
      <Stat k="ROI" v={s.roi === null ? '–' : fmtPct(s.roi)} tone={s.roi === null ? undefined : s.roi >= 0 ? 'good' : 'bad'} />
    </div>
    {s.settled > 0 && <ProbBar small parts={[{ label: `ชนะเต็ม ${s.win}`, p: s.win / s.settled, color: 'var(--good)' }, { label: `ชนะครึ่ง ${s.halfWin}`, p: s.halfWin / s.settled, color: '#86efac' }, { label: `เสมอ ${s.push}`, p: s.push / s.settled, color: 'var(--dim)' }, { label: `แพ้ครึ่ง ${s.halfLoss}`, p: s.halfLoss / s.settled, color: '#fda4af' }, { label: `แพ้เต็ม ${s.loss}`, p: s.loss / s.settled, color: 'var(--bad)' }]} />}
    <div className="muted" style={{ fontSize: 12.5 }}>ความแม่นยำจริง (ไม่รวมเสมอ ผลครึ่งถ่วงน้ำหนัก): {s.accuracy === null ? '–' : fmtPct(s.accuracy)} · ความมั่นใจเฉลี่ยที่ประเมิน {s.avgConfidence === null ? '–' : s.avgConfidence.toFixed(0)}</div>
  </div>
);

export function Dashboard() {
  const { entries, filters, records } = useEntries();
  const all = summarize(entries), ah = summarize(entries.filter((e) => e.market === 'ah')), ou = summarize(entries.filter((e) => e.market === 'ou'));
  const series = profitSeries(entries), months = monthly(entries);
  const analysed = records.filter((r) => r.analysis).length;
  const buckets = (['0–40', '40–55', '55–70', '70–100'] as const).map((b) => {
    const [lo, hi] = b.split('–').map(Number);
    const es = entries.filter((e) => e.pick.confidence >= lo && e.pick.confidence < (hi === 100 ? 101 : hi));
    const s = summarize(es);
    return { x: b, a: s.settled ? s.avgProb : null, b: s.accuracy, n: s.settled };
  }).filter((x) => x.n > 0);
  return (
    <div className="stack-lg">
      {filters}
      {!records.length && <Callout>ยังไม่มีข้อมูล วิเคราะห์ฟุตบอลสักคู่ หรือเพิ่มข้อมูลตัวอย่างที่ระบุชัดเจนว่าเป็นข้อมูลสมมติจากเมนูโปรไฟล์</Callout>}
      <div className="grid g4">
        <Stat big k="วิเคราะห์ไปแล้ว" v={analysed} d={`ฉบับร่าง ${records.length - analysed} รายการ`} />
        <Stat big k="ทรรศนะที่ตัดสินผลแล้ว" v={all.settled} d={`รอผล ${all.pending} รายการ (ไม่นับรวม)`} />
        <Stat big k="กำไร/ขาดทุนสุทธิ" v={all.settled ? money(all.net) : '–'} tone={all.settled ? (all.net >= 0 ? 'good' : 'bad') : undefined} d={`วางเดิมพัน ${all.stake.toFixed(2)} หน่วย`} />
        <Stat big k="ROI" v={all.roi === null ? '–' : fmtPct(all.roi)} tone={all.roi === null ? undefined : all.roi >= 0 ? 'good' : 'bad'} />
        <Stat k="ชนะเต็ม / ชนะครึ่ง" v={`${all.win} / ${all.halfWin}`} />
        <Stat k="เสมอ (คืนทุน)" v={all.push} />
        <Stat k="แพ้ครึ่ง / แพ้เต็ม" v={`${all.halfLoss} / ${all.loss}`} />
        <Stat k="ความแม่นยำจริง · ความมั่นใจที่ประเมิน" v={`${all.accuracy === null ? '–' : fmtPct(all.accuracy, 0)} · ${all.avgConfidence === null ? '–' : all.avgConfidence.toFixed(0)}`} />
      </div>
      <div className="grid g2"><MarketCard title="ผลงานราคาต่อรอง" s={ah} /><MarketCard title="ผลงานสูง/ต่ำ" s={ou} /></div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card pad stack"><div className="h-md">ผลงานตามช่วงเวลา</div><div className="muted" style={{ fontSize: 12.5 }}>กำไรสะสม (หน่วย) ตามวันแข่งขัน</div><LineChart label="กำไรสะสมตามช่วงเวลา" data={series.map((s) => ({ x: s.date.slice(5), y: +s.cum.toFixed(3) }))} /></div>
        <div className="card pad stack"><div className="h-md">กำไรขาดทุนรายการ</div><div className="muted" style={{ fontSize: 12.5 }}>แต่ละแท่งคือหนึ่งรายการที่ตัดสินผลแล้ว เรียงตามวันที่</div><BarChart label="กำไรขาดทุนรายการที่ตัดสินผลแล้ว" data={series.map((s) => ({ x: s.date.slice(5), y: +s.net.toFixed(3) }))} /></div>
        <div className="card pad stack"><div className="h-md">ผลงานรายเดือน</div><div className="muted" style={{ fontSize: 12.5 }}>กำไรสุทธิรายเดือน (หน่วย)</div><BarChart label="กำไรสุทธิรายเดือน" data={months.map((m) => ({ x: m.month, y: +m.net.toFixed(3), sub: `${m.n} รายการ, ROI ${m.roi === null ? '–' : fmtPct(m.roi, 0)}` }))} /></div>
        <div className="card pad stack"><div className="h-md">ความมั่นใจเทียบกับผลจริง</div><div className="muted" style={{ fontSize: 12.5 }}>แบ่งตามช่วงความมั่นใจ: ความมั่นใจเฉลี่ยที่โมเดลประเมินไว้ล่วงหน้า เทียบกับความแม่นยำจริงย้อนหลัง</div><GroupedBars label="ความมั่นใจที่ประเมินเทียบกับความแม่นยำจริง แบ่งตามช่วงความมั่นใจ" a="ที่ประเมิน" b="ผลจริง" data={buckets} /></div>
        <div className="card pad stack"><div className="h-md">ความแม่นยำราคาต่อรอง</div><AccBar s={ah} /></div>
        <div className="card pad stack"><div className="h-md">ความแม่นยำสูง/ต่ำ</div><AccBar s={ou} /></div>
      </div>
      <div className="disclaimer">ทรรศนะที่รอผลจะไม่ถูกนับเป็นผลลัพธ์ ผลงานในอดีตไม่ได้รับประกันผลในอนาคต</div>
    </div>
  );
}

const AccBar = ({ s }: { s: Summary }) => s.settled === 0 ? <div className="empty" style={{ padding: 24 }}>ยังไม่มีรายการที่ตัดสินผลแล้ว</div> : (
  <><div className="row" style={{ gap: 24 }}><Stat big k="ความแม่นยำ (ผลจริง)" v={s.accuracy === null ? '–' : fmtPct(s.accuracy, 0)} /><Stat k="ความมั่นใจเฉลี่ย (ที่ประเมิน)" v={s.avgProb === null ? '–' : fmtPct(s.avgProb, 0)} /></div>
    <BarChart signed={false} max={Math.max(1, s.win, s.halfWin, s.push, s.halfLoss, s.loss)} label="จำนวนผลลัพธ์" fmt={(v) => String(Math.round(v))} data={([['ชนะ', s.win, 'var(--good)'], ['ชนะครึ่ง', s.halfWin, '#86efac'], ['เสมอ', s.push, 'var(--dim)'], ['แพ้ครึ่ง', s.halfLoss, '#fda4af'], ['แพ้', s.loss, 'var(--bad)']] as [string, number, string][]).map(([x, y, color]) => ({ x, y, color }))} /></>
);

export function Validation() {
  const { entries, filters } = useEntries();
  const b = useMemo(() => backtest(entries), [entries]);
  return (
    <div className="stack-lg">
      {filters}
      <Callout tone={b.sufficient ? undefined : 'warn'}><b>{b.sufficient ? 'การประเมินผล' : 'หลักฐานยังไม่พอ'}.</b> {b.verdict}</Callout>
      <div className="grid g4">
        <Stat big k="ตัดสินผลแล้ว (ไม่รวมเสมอ)" v={`${b.n}`} d={`ต้องมี ${MIN_SAMPLE}+ รายการจึงจะมีนัยสำคัญ`} />
        <Stat big k="ความแม่นยำของทรรศนะ (ผลจริง)" v={b.accuracy === null ? '–' : fmtPct(b.accuracy)} d={b.accuracyCI ? `ช่วงความเชื่อมั่น 95% ของอัตราถูก ${fmtPct(b.accuracyCI[0], 0)}–${fmtPct(b.accuracyCI[1], 0)}` : undefined} />
        <Stat big k="Brier score" v={b.brier === null ? '–' : b.brier.toFixed(4)} d={b.marketBrier !== null ? `ตลาด ${b.marketBrier.toFixed(4)} · เดาสุ่ม 0.2500` : 'ยิ่งต่ำยิ่งดี'} />
        <Stat big k="Log loss" v={b.logLoss === null ? '–' : b.logLoss.toFixed(4)} d="เดาสุ่ม 0.6931" />
        <Stat k="ROI" v={b.roi === null ? '–' : fmtPct(b.roi)} tone={b.roi === null ? undefined : b.roi >= 0 ? 'good' : 'bad'} d={`สุทธิ ${money(b.net)} จากเดิมพัน ${b.stake.toFixed(1)} หน่วย`} />
        <Stat k="ช่องว่างการสอบเทียบ (ECE)" v={b.ece === null ? '–' : `${(b.ece * 100).toFixed(1)} pp`} d="ค่าเฉลี่ย |ที่ประเมิน − ผลจริง|" />
      </div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card pad stack"><div className="h-md">การสอบเทียบ (Calibration)</div><div className="muted" style={{ fontSize: 12.5 }}>จุดที่อยู่บนเส้นทแยงมุมหมายความว่าความมั่นใจที่ประเมินตรงกับความแม่นยำจริง ขนาดวงกลมคือขนาดตัวอย่าง</div>
          <CalibrationChart bins={b.calibration} />
          {b.calibration.length > 0 && <div className="tbl-wrap"><table className="tbl"><thead><tr><th>ช่วงที่ประเมิน</th><th className="n">n</th><th className="n">ความมั่นใจเฉลี่ย (ที่ประเมิน)</th><th className="n">ความแม่นยำ (ผลจริง)</th></tr></thead><tbody>{b.calibration.map((c) => <tr key={c.lo}><td>{(c.lo * 100).toFixed(0)}–{(c.hi * 100).toFixed(0)}%</td><td className="n">{c.n}</td><td className="n">{fmtPct(c.avgPred)}</td><td className="n">{fmtPct(c.avgObs)}</td></tr>)}</tbody></table></div>}
        </div>
        <div className="stack">
          <GroupTable title="ผลงานแบ่งตามช่วงความมั่นใจ" g={b.byConfidence} />
          <GroupTable title="ผลงานแบ่งตามราคาต่อรอง (ฝั่งที่เลือก)" g={b.byAHLine} />
          <GroupTable title="ผลงานแบ่งตามราคาสูง/ต่ำ" g={b.byOULine} />
        </div>
      </div>
      <div className="disclaimer">การประเมินผลอ่านเฉพาะทรรศนะที่บันทึกไว้ ไม่แก้ไขและไม่ป้อนกลับไปยังการสร้างทรรศนะ คะแนนความแม่นยำ: ชนะ 1, ชนะครึ่ง 0.75, แพ้ครึ่ง 0.25, แพ้ 0 ไม่รวมเสมอ ผลงานในอดีตไม่ได้รับประกันผลในอนาคต</div>
    </div>
  );
}

function GroupTable({ title, g }: { title: string; g: Group[] }) {
  return (
    <div className="card pad stack"><div className="h-md">{title}</div>
      {g.length ? <div className="tbl-wrap"><table className="tbl"><thead><tr><th>กลุ่ม</th><th className="n">n</th><th className="n">แม่นยำ (จริง)</th><th className="n">มั่นใจ (ประเมิน)</th><th className="n">ROI</th></tr></thead><tbody>
        {g.map((x) => <tr key={x.key}><td>{x.key}</td><td className="n">{x.n}</td><td className="n">{fmtPct(x.accuracy, 0)}</td><td className="n">{fmtPct(x.avgPred, 0)}</td><td className="n">{fmtPct(x.roi, 0)}</td></tr>)}
      </tbody></table></div> : <div className="muted">ยังไม่มีข้อมูลที่ตัดสินผลแล้ว</div>}
      {g.some((x) => x.n < 10) && g.length > 0 && <div className="muted" style={{ fontSize: 12 }}>กลุ่มที่มีผลน้อยกว่า 10 รายการ มีตัวอย่างน้อยเกินกว่าจะสรุปผลได้</div>}
    </div>
  );
}
