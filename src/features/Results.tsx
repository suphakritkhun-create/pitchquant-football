import { useState, type ReactNode } from 'react';
import { fmtPct, signedLabel } from '../engine/odds';
import type { Analysis, AHPick, OUPick, PickBase } from '../engine/model';
import type { PredictionRecord } from '../engine/settlement';
import { useApp } from '../store';
import { Callout, Icon, ProbBar, Ring, Stat, TierBadge, TIER_CLASS, TIER_NOTE, sgn } from '../ui/kit';
import { GoalDist } from '../ui/charts';
import { buildMovementReport } from '../engine/movement';
import { extraMarkets } from '../engine/extras';
import { scoreMatrix } from '../engine/poisson';
import { fhOutcome } from '../engine/firstHalf';
import { NumField } from '../ui/kit';
import { CONF_LABEL_TH, fmtDateTh, RELIABILITY_TH, RISK_TH, TIER_TH } from '../i18n/th';

const relTh = (s: string) => (RELIABILITY_TH as Record<string, string>)[s] ?? s;

const DISCLAIMER = 'ทรรศนะเป็นเพียงการประเมินเชิงสถิติ ไม่ใช่ผลที่รับประกัน ความน่าจะเป็นขึ้นอยู่กับข้อมูลที่คุณกรอกและสมมติฐานของโมเดล การเดิมพันมีความเสี่ยงที่จะสูญเสียเงิน อย่าใช้เงินที่คุณรับความสูญเสียไม่ได้';

export function ResultsPage({ record }: { record: PredictionRecord }) {
  const { loadIntoForm, resetForm, setView, setTab, setDetailId } = useApp();
  return (
    <div className="stack-lg">
      <div className="row between no-print">
        <button className="btn" onClick={() => loadIntoForm(record.input, record.id)}><Icon n="edit" s /> แก้ไขข้อมูลที่กรอก</button>
        <div className="row">
          <button className="btn" onClick={() => { setView('summary'); setTab('history'); setDetailId(record.id); }}>บันทึกผล / ประวัติ</button>
          <button className="btn primary" onClick={resetForm}><Icon n="plus" s /> วิเคราะห์ใหม่</button>
        </div>
      </div>
      <ResultsBody record={record} />
    </div>
  );
}

export function PickCard({ kind, title, headline, sub, p, children }: { kind: 'ah' | 'ou'; title: string; headline: string; sub: string; p: PickBase; children?: ReactNode }) {
  const d = p.dist;
  const [openAll, setOpenAll] = useState<boolean | null>(null);
  const tone = p.risk === 'Low' ? 'good' : p.risk === 'High' ? 'bad' : 'warn';
  return (
    <div className={'card pad pick pickcard ' + TIER_CLASS[p.tier]}>
      <div className="row between"><span className="eyebrow">{title}</span><TierBadge tier={p.tier} /></div>
      <div className="tiernote">{TIER_NOTE[p.tier]}</div>
      <div>
        <div className="hero-label">{kind === 'ah' ? 'ราคาต่อรองที่แนะนำ' : 'เส้นสูง/ต่ำที่แนะนำ'}</div>
        <div className="hero-pick">{headline}</div>
        <div className="hero-sub">{sub} · ค่าน้ำ <b className="mono" style={{ color: 'var(--text)' }}>{p.odds.toFixed(2)}</b></div>
      </div>
      <div className="rings">
        <div className="ringbox"><Ring value={p.effProb} label="โอกาสที่ประเมิน" size={104} /><div className="cap">โอกาสที่โมเดลประเมินว่าเดิมพันนี้ได้กำไร (ไม่รวมกรณีเสมอ)</div></div>
        <div className="ringbox"><Ring value={p.confidence / 100} label={CONF_LABEL_TH[p.confidenceLabel] ?? p.confidenceLabel} color="var(--accent2)" size={104} text={p.confidence.toFixed(0)} /><div className="cap">ความน่าเชื่อถือของข้อมูลและโมเดล <b>ไม่ใช่</b>โอกาสชนะ</div></div>
      </div>
      <div className="metrics">
        <div className={'metric ' + (p.ev > 0 ? 'ev-pos' : 'ev-neg')}><div className="k">ค่าคาดหวัง (EV)</div><div className={'v ' + (p.ev > 0 ? 'good' : 'bad')}>{sgn(p.ev * 100)}%</div><div className="d">ต่อหนึ่งหน่วยเดิมพัน</div></div>
        <div className="metric"><div className="k">ความเสี่ยง</div><div className={'v risk ' + tone}>{RISK_TH[p.risk] ?? p.risk}</div><div className="d">{p.risk === 'Low' ? 'ความมั่นใจสูง' : p.risk === 'High' ? 'ความมั่นใจต่ำ / เสี่ยงสูง' : 'ปานกลาง'}</div></div>
        <div className="metric"><div className="k">ค่าน้ำ</div><div className="v">{p.odds.toFixed(2)}</div><div className="d">เดซิมัล</div></div>
        <div className="metric"><div className="k">ราคาคุ้มทุน</div><div className="v">{p.fairOdds ? p.fairOdds.toFixed(2) : '–'}</div><div className="d">ราคายุติธรรม</div></div>
      </div>
      <div className="muted" style={{ fontSize: 12.5 }}>ช่วงความน่าจะเป็นที่ประเมินเมื่อข้อมูลมีความไม่แน่นอน: <b className="mono" style={{ color: 'var(--text)' }}>{fmtPct(p.probRange[0], 0)}–{fmtPct(p.probRange[1], 0)}</b> · ช่วง EV {sgn(p.evRange[0] * 100, 0)}% ถึง {sgn(p.evRange[1] * 100, 0)}%</div>
      <div>
        <div className="lbl" style={{ marginBottom: 6 }}>สัดส่วนผลลัพธ์ที่เป็นไปได้</div>
        <ProbBar parts={[
          { label: 'ชนะเต็ม', p: d.win, color: 'var(--good)' }, { label: 'ชนะครึ่ง', p: d.halfWin, color: '#86efac' }, { label: 'เสมอ (คืนทุน)', p: d.push, color: 'var(--dim)' },
          { label: 'แพ้ครึ่ง', p: d.halfLoss, color: '#fda4af' }, { label: 'แพ้เต็ม', p: d.loss, color: 'var(--bad)' }]} />
      </div>
      {children}
      <div>
        <div className="row between" style={{ marginBottom: 2 }}>
          <div className="lbl">เหตุผลการวิเคราะห์โดยละเอียด</div>
          <button className="btn ghost sm no-print" onClick={() => setOpenAll(openAll ? false : true)}>{openAll ? 'ยุบทั้งหมด' : 'ขยายทั้งหมด'}</button>
        </div>
        <div className="reason" key={String(openAll)}>
          {p.explanation.map((e, i) => (
            <details key={e.factor} open={openAll ?? i === 0}><summary>{e.factor}<Icon n="chev" s /></summary><p>{e.text}</p></details>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ResultsBody({ record, only }: { record: PredictionRecord; only?: 'ah' | 'ou' }) {
  const a = record.analysis as Analysis;
  const i = record.input.info;
  const ah = a.ah as AHPick | null, ou = a.ou as OUPick | null;
  const f = a.final;
  return (
    <div className="stack-lg print-area">
      <div className="card pad glow stack">
        <div className="row between">
          <div>
            <div className="eyebrow">{i.league || 'แมตช์'} · {fmtDateTh(i.date)} {i.time}</div>
            <h2 className="h-lg">{i.home} <span className="dim">พบ</span> {i.away}</h2>
          </div>
          <div className="row"><span className="badge" title="เวอร์ชันโมเดลที่ใช้วิเคราะห์">{a.modelVersion ?? 'pitchquant-1.0'}</span>{record.isDemo && <span className="badge demo">ข้อมูลตัวอย่าง</span>}{a.quality.limited && <span className="badge warn">ข้อมูลจำกัด</span>}<span className="badge">ความน่าเชื่อถือของข้อมูล {fmtPct(a.quality.score, 0)} · {relTh(f.reliabilityLabel)}</span></div>
        </div>
        {f.warnings.map((w) => <Callout key={w} tone="warn">{w}</Callout>)}
        {a.hybrid && <HybridPanel a={a} />}
        <MovementPanel a={a} home={i.home} away={i.away} />
        {a.fh && <FirstHalfCard a={a} record={record} />}
        <ExtraMarkets a={a} home={i.home} away={i.away} />
        <div className="grid g4">
          <Stat k="ประตูที่คาดหมาย" v={`${a.lambda.home.toFixed(2)} – ${a.lambda.away.toFixed(2)}`} d={`รวม ${a.lambda.total.toFixed(2)}`} />
          <Stat k="1X2 ตามโมเดล" v={<span style={{ fontSize: 15 }}>{fmtPct(a.model1x2.home, 0)} · {fmtPct(a.model1x2.draw, 0)} · {fmtPct(a.model1x2.away, 0)}</span>} />
          <Stat k="ทั้งสองทีมยิงได้ (โมเดล)" v={fmtPct(a.btts, 0)} />
          <Stat k="เส้นราคาที่เหมาะสมตามโมเดล" v={`${signedLabel(a.fairLines.ahHome)} / ${a.fairLines.goals}`} d="ราคาต่อรองเจ้าบ้าน / ประตู" />
        </div>
      </div>

      <div className={'grid ' + (only ? '' : 'g2')} style={{ alignItems: 'start' }}>
        {only === 'ou' ? null : ah ? (
          <PickCard kind="ah" title="ทรรศนะที่ 1 · ราคาต่อรอง" headline={`${ah.team} ${ah.hcpLabel}`} sub={`ฝั่ง${ah.side === 'home' ? 'เจ้าบ้าน' : 'เยือน'}ที่เส้นราคาปัจจุบัน`} p={ah}>
            <div className="muted" style={{ fontSize: 12.5 }}>ทางเลือกอีกฝั่ง: {ah.other.team} {signedLabel(ah.other.hcp)} ที่ {ah.other.odds.toFixed(2)} → ความน่าจะเป็น {fmtPct(ah.other.effProb)}, EV {sgn(ah.other.ev * 100)}%</div>
          </PickCard>
        ) : <div className="card pad"><div className="eyebrow">ทรรศนะที่ 1 · ราคาต่อรอง</div><p className="muted" style={{ marginTop: 8 }}>ยังไม่ได้กรอกตลาดราคาต่อรองปัจจุบันให้ครบ จึงแนะนำราคาต่อรองไม่ได้ ราคาต่อรองเจ้าบ้านที่เหมาะสมตามโมเดล: <b>{signedLabel(a.fairLines.ahHome)}</b>.</p></div>}
        {only === 'ah' ? null : ou ? (
          <PickCard kind="ou" title="ทรรศนะที่ 2 · สูง/ต่ำ" headline={`${ou.side === 'over' ? 'สูง' : 'ต่ำ'} ${ou.line}`} sub={ou.whole ? 'เส้นประตูเต็ม (มีโอกาสเสมอ)' : ou.quarter ? 'เส้นเสี้ยว (แบ่งเงินเดิมพัน)' : 'เส้นครึ่งประตู'} p={ou}>
            <div className="grid g2">
              <Stat k="ประตูรวมที่คาดหมาย" v={ou.expectedTotal.toFixed(2)} d={ou.marketTotal !== null ? `ตลาด ${ou.marketTotal.toFixed(2)}` : undefined} />
              <Stat k="โอกาสสูง / ต่ำ" v={`${fmtPct(ou.pOver, 0)} / ${fmtPct(ou.pUnder, 0)}`} d="ปรับกรณีเสมอแล้ว" />
            </div>
            <GoalDist dist={a.totalDist} line={ou.line} />
          </PickCard>
        ) : <div className="card pad"><div className="eyebrow">ทรรศนะที่ 2 · สูง/ต่ำ</div><p className="muted" style={{ marginTop: 8 }}>ยังไม่ได้กรอกตลาดสูง/ต่ำปัจจุบันให้ครบ ประตูรวมที่โมเดลคาด: <b>{a.lambda.total.toFixed(2)}</b> ประตู เส้นที่เหมาะสม ≈ {a.fairLines.goals}</p></div>}
      </div>

      <div className="card pad glow stack">
        <div className="row between"><div><div className="eyebrow">คำแนะนำสุดท้าย</div><div style={{ marginTop: 8 }}><TierBadge tier={f.tier} /></div></div><span className="badge">ความน่าเชื่อถือ: {relTh(f.reliabilityLabel)}</span></div>
        <p>{f.text}</p>
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>เปรียบเทียบ</th><th>ราคาต่อรอง</th><th>สูง/ต่ำ</th></tr></thead><tbody>
          <tr><td>ตัวเลือกที่ดีที่สุด</td><td>{ah ? `${ah.team} ${ah.hcpLabel} @ ${ah.odds.toFixed(2)}` : '–'}</td><td>{ou ? `${ou.side === 'over' ? 'สูง' : 'ต่ำ'} ${ou.line} @ ${ou.odds.toFixed(2)}` : '–'}</td></tr>
          <tr><td>ความน่าจะเป็นที่ประเมิน</td><td>{ah ? fmtPct(ah.effProb) : '–'}</td><td>{ou ? fmtPct(ou.effProb) : '–'}</td></tr>
          <tr><td>ค่าคาดหวัง (EV)</td><td className={ah && ah.ev > 0 ? 'good' : ''}>{ah ? `${sgn(ah.ev * 100)}%` : '–'}</td><td className={ou && ou.ev > 0 ? 'good' : ''}>{ou ? `${sgn(ou.ev * 100)}%` : '–'}</td></tr>
          <tr><td>ความมั่นใจของโมเดล</td><td>{ah ? ah.confidence.toFixed(0) : '–'}</td><td>{ou ? ou.confidence.toFixed(0) : '–'}</td></tr>
          <tr><td>ระดับความคุ้มค่า</td><td>{ah ? TIER_TH[ah.tier] : '–'}</td><td>{ou ? TIER_TH[ou.tier] : '–'}</td></tr>
          <tr><td>ตลาดที่ได้เปรียบเชิงสถิติมากกว่า</td><td colSpan={2}>{f.stronger === 'ah' ? 'ราคาต่อรอง' : f.stronger === 'ou' ? 'สูง/ต่ำ' : 'ไม่มี – ไม่มีตลาดใดผ่านเกณฑ์ความคุ้มค่า'}</td></tr>
        </tbody></table></div>
        <div className="disclaimer">{DISCLAIMER}</div>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card pad stack">
          <div className="h-md">คุณภาพข้อมูล · {fmtPct(a.quality.score, 0)}</div>
          {a.quality.components.map((c) => (
            <div key={c.label}><div className="row between" style={{ fontSize: 12.5 }}><span>{c.label}</span><span className="mono muted">{(c.have * 100).toFixed(0)}%</span></div><div className="progress"><i style={{ width: `${c.have * 100}%` }} /></div></div>
          ))}
          {a.quality.missing.length > 0 && <div className="muted" style={{ fontSize: 12.5 }}>ข้อมูลที่ขาดหรือไม่ครบ: {a.quality.missing.join('; ')}</div>}
        </div>
        <div className="card pad stack">
          <div className="h-md">โมเดลประตู</div>
          <div className="tbl-wrap"><table className="tbl"><thead><tr><th>แหล่งข้อมูล</th><th className="n">λ เจ้าบ้าน</th><th className="n">λ เยือน</th><th className="n">น้ำหนัก</th></tr></thead><tbody>
            {a.lambda.components.map((c) => <tr key={c.name}><td>{c.name}</td><td className="n">{c.home.toFixed(2)}</td><td className="n">{c.away.toFixed(2)}</td><td className="n">{(c.weight * 100).toFixed(0)}%</td></tr>)}
            <tr><td><b>ค่าที่ผสมแล้ว</b></td><td className="n">{a.lambda.home.toFixed(2)}</td><td className="n">{a.lambda.away.toFixed(2)}</td><td className="n">100%</td></tr>
          </tbody></table></div>
          <div className="muted" style={{ fontSize: 12.5 }}>สกอร์ที่เป็นไปได้มากที่สุด: {a.topScores.map((s) => `${s.home}-${s.away} (${fmtPct(s.p)})`).join(', ')}. ความไม่แน่นอนของข้อมูล ±{(a.uncertainty * 100).toFixed(0)}% ของประตูที่คาดหมาย{a.agreement !== null ? `; ความสอดคล้องระหว่างสถิติกับตลาด ${(a.agreement * 100).toFixed(0)}%` : ''}{a.marketFit ? `; ความคลาดเคลื่อนของการฟิตตลาด ${(a.marketFit.rmse * 100).toFixed(1)} จุด%` : ''}</div>
        </div>
      </div>
    </div>
  );
}

const CLASS_TH: Record<string, string> = { high: 'คุณภาพข้อมูลสูง', medium: 'คุณภาพข้อมูลปานกลาง', low: 'คุณภาพข้อมูลต่ำ', insufficient: 'ข้อมูลไม่เพียงพอ' };
const CLASS_TONE: Record<string, string> = { high: 'good', medium: 'warn', low: 'warn', insufficient: 'bad' };

/** Hybrid model transparency: data quality (separate from confidence), per-model weights, and missing inputs. */
function ExtraMarkets({ a, home, away }: { a: Analysis; home: string; away: string }) {
  const x = extraMarkets(scoreMatrix(a.lambda.home, a.lambda.away, a.config.rho, a.config.maxGoals));
  const p = (v: number) => (v * 100).toFixed(0) + '%';
  return (
    <div className="panel" data-testid="extra-markets">
      <div className="ph">ตลาดเพิ่มเติมจากโมเดล</div>
      <div className="muted" style={{ fontSize: 12.5 }}>คำนวณจากตารางสกอร์ชุดเดียวกัน จึงสอดคล้องกับผล 1X2 และสูง/ต่ำ เป็นความน่าจะเป็นของโมเดล ไม่ใช่ราคาตลาดและไม่ได้ยืนยันความแม่นยำ</div>
      <div className="grid g4">
        <Stat k="ไม่แพ้ (1X)" v={p(x.dc.homeDraw)} d={home} />
        <Stat k="ไม่แพ้ (X2)" v={p(x.dc.drawAway)} d={away} />
        <Stat k="ไม่เสมอ (12)" v={p(x.dc.homeAway)} />
        <Stat k="เสมอคืนทุน" v={`${p(x.dnb.home)} · ${p(x.dnb.away)}`} d="เจ้าบ้าน · เยือน" />
        <Stat k="ไม่เสียประตู" v={`${p(x.cleanSheet.home)} · ${p(x.cleanSheet.away)}`} d="เจ้าบ้าน · เยือน" />
        <Stat k="ทีมยิง 2+ ประตู" v={`${p(x.teamOver15.home)} · ${p(x.teamOver15.away)}`} d="เจ้าบ้าน · เยือน" />
        <Stat k="รวมสูง 1.5 / 2.5 / 3.5" v={<span style={{ fontSize: 15 }}>{p(x.over[1.5])} · {p(x.over[2.5])} · {p(x.over[3.5])}</span>} />
        <Stat k="ชนะ 3+ ประตู" v={`${p(x.winBy.home3plus)} · ${p(x.winBy.away3plus)}`} d="เจ้าบ้าน · เยือน" />
      </div>
    </div>
  );
}

function HybridPanel({ a }: { a: Analysis }) {
  const h = a.hybrid!;
  const [open, setOpen] = useState(false);
  const pc = (x: number | null) => (x === null ? '–' : (x * 100).toFixed(0) + '%');
  return (
    <div className="panel">
      <button type="button" className="ph" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        โมเดลผสม Hybrid 2.0 <span className={'badge ' + CLASS_TONE[h.dataClass]}>{CLASS_TH[h.dataClass]}</span>
        <span className="badge">ข้อมูลครบ {(h.completeness * 100).toFixed(0)}%</span> <span className="muted">{open ? '▲' : '▼'}</span>
      </button>
      <div className="muted" style={{ fontSize: 12.5 }}>
        ความครบถ้วนของข้อมูล ไม่เท่ากับความมั่นใจของโมเดล และไม่เท่ากับความน่าจะเป็น · เพดานความมั่นใจตามคุณภาพข้อมูลนี้ = {h.confidenceCap}
      </div>
      {h.singleModel && <Callout tone="warn">ผลนี้มาจากโมเดลเพียงตัวเดียว จึงยังไม่มีการเปรียบเทียบข้ามโมเดล ความมั่นใจถูกจำกัดไว้</Callout>}
      {h.dataClass === 'insufficient' && <Callout tone="bad">ข้อมูลไม่เพียงพอ ระบบจึงไม่ให้ทรรศนะ (ไม่เดาข้อมูลที่ขาด)</Callout>}
      {open && (
        <div className="stack">
          <div style={{ overflowX: 'auto' }}>
            <table className="tbl">
              <thead><tr><th>โมเดล</th><th>สถานะ</th><th>น้ำหนักจริง</th><th>เจ้าบ้าน</th><th>เสมอ</th><th>เยือน</th><th>สูง 2.5</th></tr></thead>
              <tbody>
                {h.components.map((c) => (
                  <tr key={c.key}>
                    <td>{c.name}</td>
                    <td>{c.eligible ? 'ใช้งาน' : <span className="muted">ไม่ใช้: {c.reason}</span>}</td>
                    <td className="mono">{c.eligible ? (c.weight * 100).toFixed(0) + '%' : '–'}</td>
                    <td className="mono">{pc(c.p1x2?.home ?? null)}</td><td className="mono">{pc(c.p1x2?.draw ?? null)}</td><td className="mono">{pc(c.p1x2?.away ?? null)}</td>
                    <td className="mono">{pc(c.pOver25)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {h.elo?.eligible && <div className="muted" style={{ fontSize: 12.5 }}>เรทติ้ง Elo: เจ้าบ้าน {h.elo.homeRating!.toFixed(0)} ({h.elo.homeGames} นัด) · เยือน {h.elo.awayRating!.toFixed(0)} ({h.elo.awayGames} นัด) · {h.eloInitialNote}</div>}
          {h.marketGap1x2 !== null && <div className="muted" style={{ fontSize: 12.5 }}>ส่วนต่างระหว่างโมเดลกับตลาด (1X2 รวมสัมบูรณ์): {(h.marketGap1x2 * 100).toFixed(1)} จุดเปอร์เซ็นต์</div>}
          {h.homeAdvantage && <div className="muted" style={{ fontSize: 12.5 }}>ความได้เปรียบเจ้าบ้าน ×{h.homeAdvantage.value.toFixed(2)} · {h.homeAdvantage.note}</div>}
          {h.oppStrength && <div className="muted" style={{ fontSize: 12.5 }}>ความแข็งแกร่งคู่แข่งใน 10 นัดหลังสุด: เติมจาก Elo เจ้าบ้าน {h.oppStrength.home.filled} / เยือน {h.oppStrength.away.filled} นัด · ผู้ใช้กรอกเอง {h.oppStrength.home.manual + h.oppStrength.away.manual} · ไม่ทราบ {h.oppStrength.home.unknown + h.oppStrength.away.unknown} (ค่าที่เติมมาจากผลที่บันทึกไว้ ไม่ใช่การเดา)</div>}
          <div className="muted" style={{ fontSize: 12.5 }}>Dixon-Coles: {h.dixonColes.applied ? 'ใช้' : 'ไม่ใช้'} · {h.dixonColes.reason}</div>
          {h.missing.length > 0 && (
            <div>
              <div className="lbl" style={{ marginBottom: 6 }}>ข้อมูลที่ขาด และผลกระทบ</div>
              <ul className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{h.missing.map((m) => <li key={m.label}><b>{m.label}</b> — {m.impact}</li>)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const STR_TH: Record<string, string> = { none: 'ไม่มีนัยสำคัญ', small: 'เล็กน้อย', moderate: 'ปานกลาง', large: 'มาก' };
const STR_TONE: Record<string, string> = { none: '', small: 'warn', moderate: 'warn', large: 'bad' };

/** Odds-movement interpretation with the exact input values behind every statement. */
function MovementPanel({ a, home, away }: { a: Analysis; home: string; away: string }) {
  const [open, setOpen] = useState(false);
  const rep = buildMovementReport(a.ahMove ?? null, a.ouMove ?? null, a.x2Move ?? null, {
    home, away, model1x2: a.model1x2,
    ahPick: a.ah ? { team: a.ah.team, modelProb: a.ah.effProb, marketProb: a.ah.marketProb } : null,
    ouPick: a.ou ? { side: a.ou.side, modelProb: a.ou.effProb, marketProb: a.ou.marketProb } : null,
  });
  if (!rep.hasData) return null;
  return (
    <div className="panel">
      <button type="button" className="ph" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        การเคลื่อนไหวของราคา <span className="badge">{rep.signals.length} สัญญาณ</span> <span className="muted">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="stack">
          {rep.signals.map((s) => (
            <div key={s.key} className="stack" style={{ gap: 4 }}>
              <div><b>{s.label}</b> {s.strength !== 'none' && <span className={'badge ' + STR_TONE[s.strength]}>ระดับ{STR_TH[s.strength]}</span>}</div>
              <ul className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>{s.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
            </div>
          ))}
          <div className="muted" style={{ fontSize: 12 }}>{rep.caveat}</div>
        </div>
      )}
    </div>
  );
}

const FH_SRC_TH: Record<string, string> = { data: 'จากสถิติครึ่งแรกจริง', blend: 'ผสมสถิติจริงกับค่าประมาณ', prior: 'ค่าประมาณเท่านั้น (ไม่ใช่ข้อมูลจริง)' };

/** First-half totals, clearly separated from full-time predictions. */
function FirstHalfCard({ a, record }: { a: Analysis; record: PredictionRecord }) {
  const fh = a.fh!;
  const { patch } = useApp();
  const [open, setOpen] = useState(false);
  const pc = (x: number) => (x * 100).toFixed(0) + '%';
  const ht = record.ht ?? { home: null, away: null };
  const out = fh.pick && fh.pick.tier !== 'INSUFFICIENT DATA' ? fhOutcome(fh.pick.side, fh.pick.line, ht) : null;
  return (
    <div className="panel">
      <button type="button" className="ph" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        ครึ่งแรก (แยกจากเต็มเวลา) <span className={'badge ' + (fh.insufficient ? 'bad' : fh.source === 'blend' ? 'warn' : 'good')}>{FH_SRC_TH[fh.source]}</span>
        {fh.pick && <span className="badge">{TIER_TH[fh.pick.tier] ?? fh.pick.tier}</span>} <span className="muted">{open ? '▲' : '▼'}</span>
      </button>
      <div className="muted" style={{ fontSize: 12.5 }}>ประตูครึ่งแรกที่คาด: เจ้าบ้าน {fh.lambdaHome.toFixed(2)} · เยือน {fh.lambdaAway.toFixed(2)} · รวม {fh.total.toFixed(2)}</div>
      {open && (
        <div className="stack">
          <Callout tone={fh.insufficient ? 'warn' : undefined}>{fh.sourceNote}</Callout>
          {fh.pick && <div>ตัวเลือกที่ได้ค่าคาดหวังสูงสุด: <b>{fh.pick.side === 'over' ? 'สูง' : 'ต่ำ'} {fh.pick.line}</b> @ {fh.pick.odds.toFixed(2)} · โอกาสที่ประเมิน {pc(fh.pick.prob)} · EV {(fh.pick.ev * 100).toFixed(1)}% {fh.insufficient && <span className="muted">(ข้อมูลไม่เพียงพอ จึงไม่แนะนำ)</span>}</div>}
          <div className="tbl-wrap"><table className="tbl"><thead><tr><th>เส้น</th><th className="n">สูง</th><th className="n">ต่ำ</th><th className="n">เสมอ (คืนทุน)</th><th className="n">ราคายุติธรรม สูง</th></tr></thead>
            <tbody>{fh.lines.map((l) => <tr key={l.line}><td>{l.line}</td><td className="n">{pc(l.pOver)}</td><td className="n">{pc(l.pUnder)}</td><td className="n">{l.pPush > 0 ? pc(l.pPush) : '–'}</td><td className="n">{l.fairOver ? l.fairOver.toFixed(2) : '–'}</td></tr>)}</tbody></table></div>
          {fh.pick && fh.pick.tier !== 'INSUFFICIENT DATA' && (
            <div className="grid g3" style={{ alignItems: 'end' }}>
              <NumField label="สกอร์ครึ่งแรก เจ้าบ้าน" int value={ht.home} onChange={(v) => void patch(record.id, (r) => ({ ...r, ht: { home: v, away: r.ht?.away ?? null } }))} />
              <NumField label="สกอร์ครึ่งแรก ทีมเยือน" int value={ht.away} onChange={(v) => void patch(record.id, (r) => ({ ...r, ht: { home: r.ht?.home ?? null, away: v } }))} />
              <div className="muted">{out ? `ผลครึ่งแรก: ${out === 'win' ? 'ชนะเต็ม' : out === 'halfWin' ? 'ชนะครึ่ง' : out === 'push' ? 'เสมอ (คืนทุน)' : out === 'halfLoss' ? 'แพ้ครึ่ง' : 'แพ้เต็ม'}` : 'กรอกสกอร์ครึ่งแรกเพื่อตัดสินผล'}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
