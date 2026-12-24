import { useMemo, useRef, useState } from 'react';
import { DEFAULT_CONFIG } from '../engine/config';
import { analyse, InsufficientDataError } from '../engine/model';
import { analyseAH, analyseOU, analyseX2 } from '../engine/marketAnalysis';
import { AH_LINE_OPTIONS, fmtPct, ODDS_FORMATS, OU_LINE_OPTIONS, signedLabel, toDecimal } from '../engine/odds';
import { autoSettle, dedupeKey, newBets, type PredictionRecord } from '../engine/settlement';
import { deriveTeam, summarizeH2H, teamUsable, validateH2H, validateInput, validateTeam, type DerivedTeam } from '../engine/stats';
import type { AHSide, FormLetter, H2HMatch, MatchInput, OddsFormat, OUSide, Side, TeamStats, X2Side } from '../engine/types';
import { useApp } from '../store';
import { fmtDateTh, ODDS_FORMAT_TH, TERMS } from '../i18n/th';
import { uid } from '../storage';
import { exampleInput } from '../storage/demo';
import { Callout, Compare, Icon, NumField, ProbBar, Section, SelectField, Segmented, Stat, TextField, useUI, type SecStatus } from '../ui/kit';
import { ResultsPage } from './Results';
import { resultsFromRecords } from '../engine/hybrid/elo';
import type { RecentMatch } from '../engine/types';
import { eloRowsFromDB, matchesOf, teamKey, toRecent } from '../engine/teamdb';
import { emptyRecent } from '../engine/defaults';
import { analyseFirstHalf } from '../engine/firstHalf';
import { summarizeRecent, withDerivedStats, RECENT_MAX, type RecentSummary } from '../engine/recentStats';

const cfg = DEFAULT_CONFIG;
type SecKey = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

export function AnalysisPage() {
  const app = useApp();
  if (app.resultId) {
    const rec = app.records.find((r) => r.id === app.resultId);
    if (rec && rec.analysis) return <ResultsPage record={rec} />;
  }
  return <AnalysisForm />;
}

const filled = (...v: unknown[]) => v.some((x) => x !== null && x !== undefined && x !== '');
const allFilled = (...v: unknown[]) => v.every((x) => x !== null && x !== undefined && x !== '');

function AnalysisForm() {
  const { form, setForm, editingId, records, teamdb, save, setResultId, setEditingId, resetForm, loadIntoForm, draftSavedAt, setView } = useApp();
  const { toast, confirm } = useUI();
  const [open, setOpen] = useState<Record<SecKey, boolean>>({ A: true, B: false, C: false, D: false, E: false, F: false, G: false });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const home = form.info.home.trim() || TERMS.homeTeam, away = form.info.away.trim() || TERMS.awayTeam;

  // Team statistics are DERIVED from the two independent "last 10 matches" lists. This is the only stats the engine sees.
  const eff = useMemo(() => withDerivedStats(form), [form]);
  const sumH = useMemo(() => summarizeRecent(form.recent?.home), [form.recent?.home]);
  const sumA = useMemo(() => summarizeRecent(form.recent?.away), [form.recent?.away]);
  const dh = useMemo(() => deriveTeam(eff.homeStats), [eff.homeStats]);
  const da = useMemo(() => deriveTeam(eff.awayStats), [eff.awayStats]);
  const h2h = useMemo(() => summarizeH2H(form.h2h, form.info.date || null, cfg.h2hHalfLifeYears), [form.h2h, form.info.date]);
  const ahM = useMemo(() => analyseAH(form.ah, home, away, cfg.devig), [form.ah, home, away]);
  const ouM = useMemo(() => analyseOU(form.ou, cfg.devig), [form.ou]);
  const x2M = useMemo(() => analyseX2(form.x2, home, away, cfg.devig), [form.x2, home, away]);

  const statuses = useMemo((): Record<SecKey, SecStatus> => {
    const i = form.info;
    const hasErr = (t: TeamStats, l: string) => validateTeam(t, l).length > 0;
    const anyStat = (t: TeamStats) => filled(t.played, t.wins, t.draws, t.losses, t.gf, t.ga) || t.form.some(Boolean);
    const mk = (s: AHSide | OUSide | X2Side, req: unknown[]) => (allFilled(...req) ? 'complete' : filled(...Object.values(s)) ? 'partial' : 'empty');
    const st = (s: 'complete' | 'partial' | 'empty'): SecStatus => s;
    return {
      A: i.home.trim() && i.away.trim() && i.date && i.league.trim() ? 'complete' : filled(i.home, i.away, i.league, i.date) ? 'partial' : 'empty',
      B: hasErr(eff.homeStats, 'Home') || hasErr(eff.awayStats, 'Away') ? 'error' : teamUsable(dh) && teamUsable(da) ? 'complete' : anyStat(eff.homeStats) || anyStat(eff.awayStats) || sumH.entered > 0 || sumA.entered > 0 ? 'partial' : 'empty',
      C: !form.h2h.played ? 'optional' : validateH2H(form.h2h).length ? 'error' : (h2h?.n ?? 0) >= 5 ? 'complete' : (h2h?.n ?? 0) > 0 ? 'partial' : 'empty',
      D: st(mk(form.ah.current, [form.ah.current.line, form.ah.current.favOdds, form.ah.current.dogOdds])) === 'complete' && ahM.current ? 'complete' : filled(form.ah.current.line, form.ah.current.favOdds, form.ah.current.dogOdds, form.ah.opening.line) ? 'partial' : 'empty',
      E: ouM.current ? 'complete' : filled(form.ou.current.line, form.ou.current.over, form.ou.current.under, form.ou.opening.line) ? 'partial' : 'empty',
      F: x2M.current ? 'complete' : filled(form.x2.current.home, form.x2.current.draw, form.x2.current.away) ? 'partial' : 'empty',
      G: Object.values(form.extra).some((v) => v.trim()) ? 'complete' : 'optional',
    };
  }, [form, eff, sumH, sumA, dh, da, h2h, ahM, ouM, x2M]);

  const done = (['A', 'B', 'D', 'E', 'F'] as SecKey[]).filter((k) => statuses[k] === 'complete').length + (statuses.C === 'complete' || statuses.C === 'optional' ? 1 : 0);
  const toggle = (k: SecKey) => setOpen((o) => ({ ...o, [k]: !o[k] }));

  const up = <K extends keyof MatchInput>(k: K, patch: Partial<MatchInput[K]>) => setForm((p) => ({ ...p, [k]: { ...(p[k] as object), ...(patch as object) } }));
  const upMkt = (k: 'ah' | 'ou' | 'x2', which: 'opening' | 'current', patch: object) =>
    setForm((p) => ({ ...p, [k]: { ...p[k], [which]: { ...p[k][which], ...patch } } }) as MatchInput);

  /** Load a team's saved profile (matches strictly BEFORE the fixture date) into the form. Asks before overwriting typed data. */
  const useDb = async (side: 'home' | 'away') => {
    const name = side === 'home' ? form.info.home : form.info.away;
    const ms = matchesOf(teamdb, name, 10, form.info.date || undefined);
    if (!ms.length) { toast('ไม่มีผลการแข่งขันของทีมนี้ก่อนวันแข่งขันที่ระบุ', 'bad'); return; }
    const hasData = (form.recent?.[side] ?? []).some((m) => m.gf !== null || m.ga !== null);
    if (hasData && !(await confirm({ title: 'แทนที่ข้อมูลที่กรอกไว้หรือไม่?', message: `สถิติและผลล่าสุดของ ${name} ที่กรอกไว้แล้วจะถูกแทนที่ด้วยข้อมูลจากฐานข้อมูลทีม (${ms.length} นัด)`, confirmLabel: 'แทนที่' }))) return;
    const rec = [...toRecent(name, ms), ...emptyRecent()].slice(0, 10);
    setForm((p) => ({ ...p, recent: { ...(p.recent ?? { home: [], away: [] }), [side]: rec } }));
    toast(`ใช้ข้อมูล ${name} จากฐานข้อมูลทีม ${ms.length} นัดแล้ว`, 'good');
  };

  const run = async () => {
    const errs = validateInput(eff);
    setErrors(errs);
    if (errs.length) { toast(`มี ${errs.length} ข้อที่ต้องแก้ไขก่อนวิเคราะห์`, 'bad'); top.current?.scrollIntoView({ behavior: 'smooth' }); return; }
    setBusy(true);
    try {
      let a;
      try {
        // Hybrid model: Elo history = the user's own saved REAL results only (demo data excluded, the record being edited excluded).
        const history = [...resultsFromRecords(records.filter((r) => !r.isDemo && r.id !== editingId)), ...eloRowsFromDB(teamdb)];
        a = analyse(eff, DEFAULT_CONFIG, new Date(), { history });
        a.fh = analyseFirstHalf({ ftLambdaHome: a.lambda.home, ftLambdaAway: a.lambda.away, homeMs: matchesOf(teamdb, form.info.home, 10, form.info.date || undefined), awayMs: matchesOf(teamdb, form.info.away, 10, form.info.date || undefined), home: form.info.home, away: form.info.away, market: form.fh });
      }
      catch (e) {
        const msg = e instanceof InsufficientDataError ? e.message : `วิเคราะห์ไม่สำเร็จ: ${e instanceof Error ? e.message : e}`;
        setErrors([msg]); toast(msg, 'bad'); top.current?.scrollIntoView({ behavior: 'smooth' }); return;
      }
      if (a.quality.limited) {
        const ok = await confirm({ title: 'วิเคราะห์ด้วยข้อมูลจำกัดหรือไม่?', message: (<div><p>ความน่าเชื่อถือของข้อมูล {fmtPct(a.quality.score, 0)} ข้อมูลที่ขาดหรือไม่ครบ:</p><ul>{a.quality.missing.slice(0, 6).map((m) => <li key={m}>{m}</li>)}</ul><p>ผลลัพธ์จะถูกระบุชัดเจนว่าใช้ข้อมูลจำกัด และความมั่นใจจะถูกลดลง</p></div>), confirmLabel: 'วิเคราะห์ต่อ' });
        if (!ok) return;
      }
      const existing = editingId ? records.find((r) => r.id === editingId) : undefined;
      const dup = records.find((r) => dedupeKey(r.input) === dedupeKey(form) && r.id !== editingId);
      if (dup && !(await confirm({ title: 'อาจเป็นรายการซ้ำ', message: `${form.info.home} พบ ${form.info.away} วันที่ ${form.info.date ? fmtDateTh(form.info.date) : '(ไม่ระบุวันที่)'} มีอยู่ในประวัติแล้ว ต้องการบันทึกเป็นการวิเคราะห์แยกต่างหากหรือไม่?`, confirmLabel: 'บันทึกต่อ' }))) return;
      if (existing?.analysis && (Object.values(existing.bets).some((b) => b && b.manual) || Object.values(existing.bets).some((b) => b && b.status !== 'PENDING'))) {
        if (!(await confirm({ title: 'แทนที่ทรรศนะที่บันทึกไว้หรือไม่?', message: 'การวิเคราะห์ใหม่จะแทนที่ทรรศนะที่เก็บไว้ ระบบจะคำนวณผลตัดสินใหม่จากสกอร์ที่บันทึกไว้ และล้างค่าที่แก้ผลด้วยมือ', confirmLabel: 'วิเคราะห์ใหม่', danger: true }))) return;
      }
      const now = new Date().toISOString();
      const bets = newBets(a);
      for (const m of ['ah', 'ou'] as const) if (bets[m] && existing?.bets[m]) bets[m]!.stake = existing.bets[m]!.stake;
      const rec: PredictionRecord = autoSettle({
        id: existing?.id ?? uid(), createdAt: existing?.createdAt ?? now, updatedAt: now, isDemo: existing?.isDemo ?? false,
        input: JSON.parse(JSON.stringify(eff)), analysis: a, score: existing?.score ?? { home: null, away: null }, bets,
      });
      if (await save(rec)) { setEditingId(rec.id); setResultId(rec.id); toast('วิเคราะห์เสร็จแล้วและบันทึกลงประวัติของคุณ', 'good'); window.scrollTo({ top: 0 }); }
    } finally { setBusy(false); }
  };

  const saveDraft = async () => {
    if (!form.info.home.trim() && !form.info.away.trim()) { toast('กรุณากรอกชื่อทีมอย่างน้อยหนึ่งทีมเพื่อบันทึกฉบับร่าง', 'warn'); return; }
    const now = new Date().toISOString();
    const existing = editingId ? records.find((r) => r.id === editingId) : undefined;
    const rec: PredictionRecord = { id: existing?.id ?? uid(), createdAt: existing?.createdAt ?? now, updatedAt: now, isDemo: false, input: JSON.parse(JSON.stringify(form)), analysis: null, score: { home: null, away: null }, bets: { ah: null, ou: null } };
    if (await save(rec)) { setEditingId(rec.id); toast('บันทึกฉบับร่างแล้ว ดูได้ที่ สรุปทีเด็ด → ประวัติ', 'good'); }
  };

  const reset = async () => {
    if (await confirm({ title: 'ล้างฟอร์มหรือไม่?', message: 'ข้อมูลทั้งหมดที่กรอกในฟอร์มนี้จะถูกล้าง ประวัติที่บันทึกไว้จะไม่ได้รับผลกระทบ', confirmLabel: 'ล้างฟอร์ม', danger: true })) { resetForm(); setErrors([]); toast('ล้างฟอร์มแล้ว', 'info'); }
  };

  const editingAnalyzed = !!(editingId && records.find((r) => r.id === editingId)?.analysis);

  return (
    <div className="stack-lg page">
      <div ref={top} className="stack">
        <div className="row between">
          <div><div className="eyebrow">{TERMS.matchAnalysis}</div><h1 className="h-lg">{form.info.home || form.info.away ? `${home} พบ ${away}` : 'วิเคราะห์แมตช์ใหม่'}</h1></div>
          <div className="row">
            <button className="btn sm" onClick={() => { loadIntoForm(exampleInput(), null); toast('โหลดข้อมูลตัวอย่างแล้ว (ทีมสมมติ)', 'info'); }}><Icon n="sparkle" s /> โหลดตัวอย่าง</button>
            <button className="btn sm danger" onClick={reset}><Icon n="refresh" s /> ล้างฟอร์ม</button>
          </div>
        </div>
        <div className="card pad row" style={{ gap: 16 }}>
          <div style={{ flex: 1, minWidth: 'min(180px, 100%)' }}>
            <div className="row between"><span className="eyebrow">ความครบถ้วนของฟอร์ม</span><span className="mono muted">{done}/6 ส่วน</span></div>
            <div className="progress" style={{ marginTop: 8 }}><i style={{ width: `${(done / 6) * 100}%` }} /></div>
          </div>
          <div className="muted" style={{ fontSize: 12.5 }}>{draftSavedAt ? `บันทึกฉบับร่างอัตโนมัติเมื่อ ${new Date(draftSavedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}` : 'ระบบบันทึกฉบับร่างให้อัตโนมัติ'}</div>
        </div>
        <div className="stepper no-print" role="navigation" aria-label="ส่วนของฟอร์ม">
          {([['A', 'แมตช์'], ['B', 'สถิติ'], ['C', 'พบกัน'], ['D', 'ต่อรอง'], ['E', 'สูง/ต่ำ'], ['F', '1X2'], ['G', 'อื่น ๆ']] as [SecKey, string][]).map(([k, l]) => (
            <button key={k} type="button" className={'step' + (open[k] ? ' on' : '')} data-s={statuses[k]} onClick={() => { setOpen((o) => ({ ...o, [k]: true })); setTimeout(() => document.getElementById('sec-' + k)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }}>
              <i>{statuses[k] === 'complete' ? '✓' : k}</i>{l}
            </button>
          ))}
        </div>
        {editingAnalyzed && <Callout>คุณกำลังแก้ไขการวิเคราะห์ที่บันทึกไว้ การเปลี่ยนแปลงจะมีผลเมื่อกด <b>วิเคราะห์แมตช์</b> อีกครั้ง</Callout>}
        {errors.length > 0 && (
          <Callout tone="bad"><b>กรุณาแก้ไขรายการต่อไปนี้:</b><ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></Callout>
        )}
      </div>

      <div className="stack">
        <Section id="sec-A" letter="A" title="ข้อมูลแมตช์" subtitle="ทีม รายการแข่งขัน วันที่ และสถานะ" status={statuses.A} open={open.A} onToggle={() => toggle('A')}>
          <div className="grid g2">
            <TextField label={TERMS.homeTeam} value={form.info.home} onChange={(v) => up('info', { home: v })} placeholder="เช่น สโมสรเจ้าบ้าน" />
            <TextField label={TERMS.awayTeam} value={form.info.away} onChange={(v) => up('info', { away: v })} placeholder="เช่น สโมสรทีมเยือน" />
            <TextField label="ลีก / รายการแข่งขัน" value={form.info.league} onChange={(v) => up('info', { league: v })} />
            <SelectField label="ประเภทรายการ (ไม่บังคับ)" value={form.info.competition ?? ''} placeholder="ไม่ระบุ" onChange={(v) => up('info', { competition: v })} options={[{ value: 'league', label: 'ลีก' }, { value: 'cup', label: 'ถ้วย / น็อกเอาต์' }, { value: 'continental', label: 'ทวีป / ระดับนานาชาติ' }, { value: 'friendly', label: 'กระชับมิตร' }]} />
            <Segmented label="สถานะแมตช์" full value={form.info.status} onChange={(v) => up('info', { status: v })} options={[{ value: 'upcoming', label: 'ยังไม่แข่ง' }, { value: 'live', label: 'กำลังแข่ง', tone: 'neg' }, { value: 'finished', label: 'จบแล้ว', tone: 'amb' }]} />
            <TextField label="วันที่แข่งขัน" type="date" value={form.info.date} onChange={(v) => up('info', { date: v })} />
            <TextField label="เวลาแข่งขัน" type="time" value={form.info.time} onChange={(v) => up('info', { time: v })} />
          </div>
          <TextField label="บันทึกเพิ่มเติม (ไม่บังคับ)" area value={form.info.notes} onChange={(v) => up('info', { notes: v })} />
          <Callout>ทีมเจ้าบ้านคือ <b>{form.info.home || '…'}</b> (ทีมที่เล่นในสนามของตัวเอง) และทีมเยือนคือ <b>{form.info.away || '…'}</b> สถิติและราคาทั้งหมดด้านล่างจะตีความตามฝั่งนี้</Callout>
        </Section>

        <Section id="sec-B" letter="B" title="สถิติทีม" subtitle="ตัวเลขทั้งฤดูกาลหรือช่วงล่าสุดของแต่ละทีม" status={statuses.B} open={open.B} onToggle={() => toggle('B')}>
          {(['home', 'away'] as const).map((sd) => {
            const nm = sd === 'home' ? form.info.home : form.info.away;
            if (!nm.trim() || !teamdb.teams[teamKey(nm)]) return null;
            const n = matchesOf(teamdb, nm, 10, form.info.date || undefined).length;
            return <Callout key={sd}>พบ <b>{nm}</b> ในฐานข้อมูลทีม ({n} นัดก่อนวันแข่งขัน) <button className="btn sm" onClick={() => void useDb(sd)}>ใช้ข้อมูลจากฐานข้อมูลทีม</button></Callout>;
          })}
          <div className="grid g2" style={{ alignItems: 'start' }}>
            <TeamPanel title={home} side="home" t={eff.homeStats} d={dh} s={sumH} onChange={(p) => up('homeStats', p)} />
            <TeamPanel title={away} side="away" t={eff.awayStats} d={da} s={sumA} onChange={(p) => up('awayStats', p)} />
          </div>
          <Matchup home={home} away={away} dh={dh} da={da} />
          <div className="h-md" style={{ fontSize: 15 }}>ผลการแข่งขันล่าสุด 10 นัด (กรอกที่นี่ สถิติด้านบนจะคำนวณให้อัตโนมัติ)</div>
          <div className="grid g2" style={{ alignItems: 'start' }}>
            <RecentPanel title={home} side="home" list={form.recent?.home ?? []} s={sumH} onChange={(l) => setForm((p) => ({ ...p, recent: { ...(p.recent ?? { home: [], away: [] }), home: l } }))} />
            <RecentPanel title={away} side="away" list={form.recent?.away ?? []} s={sumA} onChange={(l) => setForm((p) => ({ ...p, recent: { ...(p.recent ?? { home: [], away: [] }), away: l } }))} />
          </div>
        </Section>

        <Section id="sec-C" letter="C" title="สถิติการพบกัน" subtitle="สูงสุด 5 นัดล่าสุด นัดใหม่มีน้ำหนักมากกว่า" status={statuses.C} open={open.C} onToggle={() => toggle('C')}>
          <Segmented label="สองทีมนี้เคยพบกันหรือไม่?" value={form.h2h.played ? 'yes' : 'no'} onChange={(v) => up('h2h', { played: v === 'yes' })} options={[{ value: 'yes', label: 'เคย' }, { value: 'no', label: 'ไม่เคย' }]} />
          {form.h2h.played && (
            <>
              <div className="stack">
                {form.h2h.matches.map((m, i) => (
                  <H2HPanel key={i} i={i} m={m} home={home} away={away} onChange={(p) => setForm((s) => ({ ...s, h2h: { ...s.h2h, matches: s.h2h.matches.map((x, j) => (j === i ? { ...x, ...p } : x)) } }))} />
                ))}
              </div>
              {h2h ? <H2HSummaryView s={h2h} home={home} away={away} /> : <Callout>กรอกประตูอย่างน้อยหนึ่งนัดเพื่อดูสรุปสถิติการพบกัน ช่องที่ไม่ใช้ให้เว้นว่างไว้</Callout>}
            </>
          )}
          {!form.h2h.played && <Callout>ข้ามสถิติการพบกัน โมเดลจะใช้เฉพาะสถิติทีมและราคาตลาด</Callout>}
        </Section>

        <Section id="sec-D" letter="D" title="ตลาดราคาต่อรอง" subtitle="ราคาเปิดและราคาปัจจุบัน ทีมต่อ และค่าน้ำ" status={statuses.D} open={open.D} onToggle={() => toggle('D')}>
          <FormatSelect value={form.ah.format} onChange={(v) => up('ah', { format: v })} />
          <div className="grid g2" style={{ alignItems: 'start' }}>
            <AHPanel title="ราคาต่อรองตอนเปิด" side={form.ah.opening} fmt={form.ah.format} home={home} away={away} onChange={(p) => upMkt('ah', 'opening', p)} />
            <AHPanel title="ราคาต่อรองปัจจุบัน" accent side={form.ah.current} fmt={form.ah.format} home={home} away={away} onChange={(p) => upMkt('ah', 'current', p)} />
          </div>
          <AHView m={ahM} home={home} away={away} />
        </Section>

        <Section id="sec-E" letter="E" title="ตลาดสูง/ต่ำ" subtitle="เส้นประตูและค่าน้ำ ราคาเปิดและราคาปัจจุบัน" status={statuses.E} open={open.E} onToggle={() => toggle('E')}>
          <FormatSelect value={form.ou.format} onChange={(v) => up('ou', { format: v })} />
          <div className="grid g2" style={{ alignItems: 'start' }}>
            <OUPanel title="ตลาดตอนเปิด" side={form.ou.opening} fmt={form.ou.format} onChange={(p) => upMkt('ou', 'opening', p)} />
            <OUPanel title="ตลาดปัจจุบัน" accent side={form.ou.current} fmt={form.ou.format} onChange={(p) => upMkt('ou', 'current', p)} />
          </div>
          <OUView m={ouM} />
          <div className="panel">
            <div className="ph">สูง/ต่ำครึ่งแรก (ไม่บังคับ)</div>
            <div className="muted" style={{ fontSize: 12.5 }}>ราคาเป็นเดซิมัลเท่านั้น ถ้าไม่กรอก ระบบจะแสดงความน่าจะเป็นครึ่งแรกอย่างเดียว ไม่ให้ทรรศนะ</div>
            <div className="grid g3">
              <SelectField label="เส้นประตูครึ่งแรก" value={form.fh?.line === null || form.fh?.line === undefined ? '' : String(form.fh.line)} placeholder="เลือกเส้น" onChange={(v) => up('fh', { line: Number(v) })} options={[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3].map((x) => ({ value: String(x), label: String(x) }))} />
              <NumField label="ค่าน้ำสูง (ครึ่งแรก)" value={form.fh?.over ?? null} onChange={(v) => up('fh', { over: v })} />
              <NumField label="ค่าน้ำต่ำ (ครึ่งแรก)" value={form.fh?.under ?? null} onChange={(v) => up('fh', { under: v })} />
            </div>
          </div>
        </Section>

        <Section id="sec-F" letter="F" title="ตลาด 1X2" subtitle="ราคาผลการแข่งขัน ราคาเปิดและราคาปัจจุบัน" status={statuses.F} open={open.F} onToggle={() => toggle('F')}>
          <FormatSelect value={form.x2.format} onChange={(v) => up('x2', { format: v })} />
          <div className="grid g2" style={{ alignItems: 'start' }}>
            <X2Panel title="ราคาเปิด" side={form.x2.opening} fmt={form.x2.format} onChange={(p) => upMkt('x2', 'opening', p)} />
            <X2Panel title="ราคาปัจจุบัน" accent side={form.x2.current} fmt={form.x2.format} onChange={(p) => upMkt('x2', 'current', p)} />
          </div>
          <X2View m={x2M} home={home} away={away} />
        </Section>

        <Section id="sec-G" letter="G" title="ข้อมูลเพิ่มเติมของแมตช์" subtitle="บริบทเพิ่มเติม (ไม่บังคับ) บันทึกไปพร้อมการวิเคราะห์" status={statuses.G} open={open.G} onToggle={() => toggle('G')}>
          <Callout>บันทึกเหล่านี้จะถูกเก็บไว้กับการวิเคราะห์ แต่โมเดล<b>ไม่ได้</b>แปลงเป็นตัวเลข ใช้เพื่อพิจารณาว่าผลเชิงสถิติยังสมเหตุสมผลหรือไม่</Callout>
          <div className="grid g2">
            {([['rotation', 'การหมุนเวียนตัวผู้เล่น'], ['unavailable', 'ผู้เล่นที่ไม่พร้อมลงเล่น (รายชื่อ)'], ['injuries', 'ผู้เล่นบาดเจ็บที่สำคัญ'], ['suspensions', 'ผู้เล่นที่โดนแบน'], ['lineups', 'ตัวจริงที่คาดการณ์'], ['motivation', 'แรงจูงใจของทีม'], ['congestion', 'โปรแกรมแข่งที่ถี่'], ['restDays', 'จำนวนวันพัก'], ['weather', 'สภาพอากาศ'], ['tactics', 'ข้อมูลแท็กติก'], ['managerChanges', 'การเปลี่ยนผู้จัดการทีม'], ['other', 'ข้อมูลอื่นที่เกี่ยวข้อง']] as const).map(([k, l]) => (
              <TextField key={k} label={l} area value={form.extra[k] ?? ''} onChange={(v) => up('extra', { [k]: v })} />
            ))}
          </div>
        </Section>
      </div>

      <div className="card pad glow stack">
        <div className="row between">
          <div><div className="h-md">พร้อมวิเคราะห์แล้วหรือยัง?</div><div className="muted" style={{ fontSize: 13 }}>ข้อมูลที่ไม่บังคับไม่ครบจะไม่ขวางการวิเคราะห์ แต่จะลดความน่าเชื่อถือของข้อมูลแทน</div></div>
          <div className="row">
            {!editingAnalyzed && <button className="btn" onClick={saveDraft}><Icon n="save" s /> บันทึกฉบับร่าง</button>}
            <button className="btn primary big" onClick={run} disabled={busy}>{busy ? <div className="spin" /> : <Icon n="bolt" />} วิเคราะห์แมตช์</button>
          </div>
        </div>
      </div>
      <button className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={() => setView('summary')}>ไปที่สรุปทีเด็ด →</button>
    </div>
  );
}

// ---------------------------------------------------------------- team panel
function TeamPanel({ title, side, t, d, s, onChange }: { title: string; side: Side; t: TeamStats; d: DerivedTeam; s: RecentSummary; onChange: (p: Partial<TeamStats>) => void }) {
  const pc = (x: number | null) => (x === null ? '–' : (x * 100).toFixed(0) + '%');
  const av = (x: number | null) => (x === null ? '–' : x.toFixed(2));
  const legacy = s.valid === 0 && t.played !== null;
  return (
    <div className="panel">
      <div className="ph"><span className={'dot' + (side === 'away' ? ' blue' : '')} /> {title} <span className="badge">{side === 'home' ? 'เจ้าบ้าน' : 'เยือน'}</span> <span className={'badge ' + (s.valid >= 5 ? 'good' : s.valid ? 'warn' : '')}>{s.valid}/{RECENT_MAX} นัด</span> <span className="badge">คำนวณอัตโนมัติ</span></div>
      {s.valid === 0 && !legacy && <div className="muted">ยังไม่มีผลการแข่งขัน กรอกผลล่าสุดด้านล่างเพื่อให้ระบบคำนวณสถิติ</div>}
      {legacy && <Callout>สถิตินี้เป็นข้อมูลเดิมที่บันทึกไว้ก่อนมีระบบคำนวณอัตโนมัติ กรอกผลล่าสุดด้านล่างเพื่อแทนที่ด้วยค่าที่คำนวณจากผลจริง</Callout>}
      {(s.valid > 0 || legacy) && (
        <div className="grid g3">
          <Stat k="แข่งแล้ว" v={t.played ?? '–'} />
          <Stat k="ชนะ / เสมอ / แพ้" v={`${t.wins ?? '–'} / ${t.draws ?? '–'} / ${t.losses ?? '–'}`} />
          <Stat k="อัตราชนะ" v={pc(s.valid ? s.winPct : d.winPct)} />
          <Stat k="ประตูได้ / เสีย" v={`${t.gf ?? '–'} / ${t.ga ?? '–'}`} />
          <Stat k="เฉลี่ยได้ / เสียต่อนัด" v={`${av(s.valid ? s.avgGf : d.gfPm)} / ${av(s.valid ? s.avgGa : d.gaPm)}`} />
          <Stat k="คะแนนที่ได้" v={s.valid ? s.points : t.wins !== null && t.draws !== null ? t.wins * 3 + t.draws : '–'} />
          {s.valid > 0 && <>
            <Stat k="ในบ้าน ช / ส / พ" v={`${s.home.w} / ${s.home.d} / ${s.home.l}`} d={`${s.home.n} นัด`} />
            <Stat k="นอกบ้าน ช / ส / พ" v={`${s.away.w} / ${s.away.d} / ${s.away.l}`} d={`${s.away.n} นัด`} />
            <Stat k="คลีนชีต" v={s.cleanSheets} /><Stat k="ยิงไม่ได้" v={s.failedToScore} />
            <Stat k="ทั้งสองทีมยิงได้" v={pc(s.bttsPct)} d={`${s.btts} นัด`} />
            <Stat k="สูง 1.5" v={pc(s.over15Pct)} /><Stat k="สูง 2.5" v={pc(s.over25Pct)} /><Stat k="ต่ำ 2.5" v={pc(s.under25Pct)} />
          </>}
        </div>
      )}
      {s.valid > 0 && s.unknownVenue > 0 && <div className="muted" style={{ fontSize: 12 }}>มี {s.unknownVenue} นัดที่ไม่ได้ระบุสนาม จึงนับในภาพรวมแต่ไม่นับในสถิติในบ้าน/นอกบ้าน</div>}
      {s.valid > 0 && s.valid < RECENT_MAX && <div className="muted" style={{ fontSize: 12 }}>ใช้ {s.valid} นัดที่กรอกครบ ค่าเฉลี่ยและเปอร์เซ็นต์คิดจากนัดเหล่านี้เท่านั้น ข้อมูลน้อยจึงมีความไม่แน่นอนสูง</div>}
      {s.valid > 0 && d.played !== null && d.winPct !== null && <ProbBar small parts={[{ label: 'ชนะ', p: d.winPct, color: 'var(--good)' }, { label: 'เสมอ', p: d.drawPct ?? 0, color: 'var(--warn)' }, { label: 'แพ้', p: d.lossPct ?? 0, color: 'var(--bad)' }]} />}
      <details>
        <summary className="muted" style={{ cursor: 'pointer', minHeight: 36 }}>ข้อมูลเสริมที่คำนวณไม่ได้จากผลการแข่งขัน (ไม่บังคับ)</summary>
        <div className="grid g3">
          {(['shots', 'shotsOnTarget'] as const).map((k) => <NumField key={k} label={k === 'shots' ? 'ยิงทั้งหมด' : 'ยิงตรงกรอบ'} int value={t[k] as number | null} onChange={(v) => onChange({ [k]: v } as Partial<TeamStats>)} />)}
          <NumField label="xG ต่อนัด" value={t.xg} onChange={(v) => onChange({ xg: v })} /><NumField label="xGA ต่อนัด" value={t.xga} onChange={(v) => onChange({ xga: v })} />
        </div>
      </details>
    </div>
  );
}

function Matchup({ home, away, dh, da }: { home: string; away: string; dh: DerivedTeam; da: DerivedTeam }) {
  const both = teamUsable(dh) && teamUsable(da);
  const mu = both ? (dh.gfPm! + dh.gaPm! + da.gfPm! + da.gaPm!) / 4 : null;
  const off = (d: DerivedTeam) => (mu && d.gfPm !== null ? (d.gfPm / mu) * 100 : null);
  const def = (d: DerivedTeam) => (mu && d.gaPm ? (mu / d.gaPm) * 100 : null);
  const pct = (x: number | null) => (x === null ? null : x * 100);
  return (
    <div className="panel">
      <div className="ph"><Icon n="chart" /> เปรียบเทียบสองทีม <span className="legend" style={{ marginLeft: 'auto' }}><span style={{ ['--c' as string]: 'var(--accent)' }}>{home}</span><span style={{ ['--c' as string]: 'var(--blue)' }}>{away}</span></span></div>
      <Compare label="อัตราชนะ %" l={pct(dh.winPct)} r={pct(da.winPct)} fmt={(x) => x.toFixed(0) + '%'} max={100} />
      <Compare label="ประตูได้ / นัด" l={dh.gfPm} r={da.gfPm} />
      <Compare label="ประตูเสีย / นัด" l={dh.gaPm} r={da.gaPm} />
      <Compare label="คะแนนในบ้าน/นอกบ้าน / นัด" l={dh.venuePpg} r={da.venuePpg} max={3} />
      <Compare label="คะแนนฟอร์ม" l={pct(dh.formRating)} r={pct(da.formRating)} fmt={(x) => x.toFixed(0)} max={100} />
      <Compare label="พลังบุก" l={off(dh)} r={off(da)} fmt={(x) => x.toFixed(0)} />
      <Compare label="พลังรับ" l={def(dh)} r={def(da)} fmt={(x) => x.toFixed(0)} />
      <div className="hint muted" style={{ fontSize: 12 }}>ดัชนีความแข็งแกร่ง: 100 = ค่าเฉลี่ยของสองทีม (พลังรับ: ยิ่งสูงยิ่งเสียประตูน้อย) {both ? '' : 'กรอกจำนวนนัด ประตูได้และประตูเสียของทั้งสองทีมเพื่อคำนวณ'}</div>
    </div>
  );
}

// ---------------------------------------------------------------------- Recent form (last 10)
function RecentPanel({ title, side, list, s, onChange }: { title: string; side: Side; list: RecentMatch[]; s: RecentSummary; onChange: (l: RecentMatch[]) => void }) {
  const set = (i: number, patch: Partial<RecentMatch>) => onChange(list.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const blankRow = (): RecentMatch => ({ date: '', opponent: '', venue: '', gf: null, ga: null, opp: null });
  return (
    <div className="panel">
      <div className="ph"><span className={'dot' + (side === 'away' ? ' blue' : '')} /> {title} <span className={'badge ' + (s.valid >= 5 ? 'good' : s.valid ? 'warn' : '')}>กรอกครบ {s.valid}/{RECENT_MAX} นัด</span></div>
      {s.entered > s.valid && <div className="muted" style={{ fontSize: 12 }}>มี {s.entered - s.valid} แถวที่กรอกไม่ครบ (ต้องมีประตูได้และเสียทั้งคู่) จึงยังไม่ถูกนับ</div>}
      <div className="stack">
        {list.slice(0, RECENT_MAX).map((m, i) => (
          <div key={i} className="grid g3" style={{ alignItems: 'end', paddingBottom: 8, borderBottom: '1px solid var(--line)' }}>
            <TextField label={`นัดที่ ${i + 1} วันที่`} type="date" value={m.date} onChange={(v) => set(i, { date: v })} />
            <SelectField label="สนาม" value={m.venue} placeholder="ไม่ระบุ" onChange={(v) => set(i, { venue: v as Side | '' })} options={[{ value: 'home', label: 'เหย้า' }, { value: 'away', label: 'เยือน' }]} />
            <TextField label="คู่แข่ง" value={m.opponent ?? ''} onChange={(v) => set(i, { opponent: v })} />
            <NumField label="ประตูได้" int value={m.gf} onChange={(v) => set(i, { gf: v })} />
            <NumField label="ประตูเสีย" int value={m.ga} onChange={(v) => set(i, { ga: v })} />
            <button type="button" className="btn sm" onClick={() => set(i, blankRow())} aria-label={`ล้างนัดที่ ${i + 1}`}><Icon n="trash" s /> ล้าง</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------- H2H
function H2HPanel({ i, m, home, away, onChange }: { i: number; m: H2HMatch; home: string; away: string; onChange: (p: Partial<H2HMatch>) => void }) {
  const names = { home, away };
  const h = m.home === 'home' ? home : away, a = m.home === 'home' ? away : home;
  const done = m.hg !== null && m.ag !== null;
  const res = !done ? 'กรอกประตู' : m.hg! === m.ag! ? 'เสมอ' : `${m.hg! > m.ag! ? h : a} ชนะ`;
  const opts = [{ value: 'home' as Side, label: names.home }, { value: 'away' as Side, label: names.away }];
  return (
    <div className="panel">
      <div className="ph">การพบกันนัดที่ {i + 1} <span className={'badge ' + (done ? 'good' : '')}>{res}</span></div>
      <div className="grid g3">
        <TextField label="วันที่แข่งขัน" type="date" value={m.date} onChange={(v) => onChange({ date: v })} />
        <SelectField label="ทีมเจ้าบ้าน (วันนั้น)" value={m.home} onChange={(v) => onChange({ home: v })} options={opts} />
        <SelectField label="ทีมเยือน (วันนั้น)" value={m.home === 'home' ? 'away' : 'home'} onChange={(v) => onChange({ home: v === 'home' ? 'away' : 'home' })} options={opts} />
        <NumField label={`ประตู ${h}`} int value={m.hg} onChange={(v) => onChange({ hg: v })} />
        <NumField label={`ประตู ${a}`} int value={m.ag} onChange={(v) => onChange({ ag: v })} />
        <div className="field"><label>ผลการแข่งขัน</label><input className="in ro" readOnly value={done ? `${h} ${m.hg}–${m.ag} ${a}` : '–'} /></div>
      </div>
    </div>
  );
}

function H2HSummaryView({ s, home, away }: { s: NonNullable<ReturnType<typeof summarizeH2H>>; home: string; away: string }) {
  return (
    <div className="panel">
      <div className="ph"><Icon n="chart" /> สรุปสถิติการพบกัน · {s.n} นัด</div>
      <ProbBar parts={[{ label: `${home} ชนะ`, p: s.homeWins / s.n, color: 'var(--accent)' }, { label: 'เสมอ', p: s.draws / s.n, color: 'var(--warn)' }, { label: `${away} ชนะ`, p: s.awayWins / s.n, color: 'var(--blue)' }]} />
      <div className="grid gauto">
        <Stat k="ชนะ / เสมอ / ชนะ" v={`${s.homeWins} / ${s.draws} / ${s.awayWins}`} />
        <Stat k="ประตูรวม" v={s.totalGoals} d={`เฉลี่ย ${s.avgGoals.toFixed(2)}`} />
        <Stat k="ทั้งสองทีมยิงได้ (BTTS)" v={fmtPct(s.bttsPct, 0)} />
        <Stat k="สูง 1.5" v={fmtPct(s.over15Pct, 0)} /><Stat k="สูง 2.5" v={fmtPct(s.over25Pct, 0)} /><Stat k="สูง 3.5" v={fmtPct(s.over35Pct, 0)} />
        <Stat k={`${home} เมื่อเล่นในบ้าน`} v={`ช ${s.homeTeamAtHome.w} ส ${s.homeTeamAtHome.d} พ ${s.homeTeamAtHome.l}`} d={`${s.homeTeamAtHome.n} นัด`} />
        <Stat k={`${home} เมื่อเล่นเยือน`} v={`ช ${s.homeTeamAway.w} ส ${s.homeTeamAway.d} พ ${s.homeTeamAway.l}`} d={`${s.homeTeamAway.n} นัด`} />
      </div>
      <div>
        <div className="lbl" style={{ marginBottom: 6 }}>น้ำหนักตามความใหม่ที่โมเดลใช้ (ครึ่งชีวิต {cfg.h2hHalfLifeYears} ปี)</div>
        <div className="stack" style={{ gap: 6 }}>
          {s.rows.map((r) => (
            <div key={r.index} className="row" style={{ flexWrap: 'nowrap', fontSize: 12.5 }}>
              <span className="mono muted" style={{ width: 82 }}>{r.date || 'ไม่ระบุวันที่'}</span>
              <div className="progress" style={{ flex: 1 }}><i style={{ width: `${r.weight * 100}%` }} /></div>
              <span className="mono" style={{ width: 44, textAlign: 'right' }}>{(r.weight * 100).toFixed(0)}%</span>
            </div>
          ))}
        </div>
        <div className="hint muted" style={{ fontSize: 12, marginTop: 6 }}>นัดที่เก่ากว่ามีน้ำหนักน้อยกว่า นัดที่ไม่ระบุวันที่จะถือว่าเก่า 3 ปี จำนวนตัวอย่างที่มีผลจริง: {s.effectiveN.toFixed(1)} จาก {s.n}</div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ markets
function FormatSelect({ value, onChange }: { value: OddsFormat; onChange: (v: OddsFormat) => void }) {
  return (
    <div className="grid g2" style={{ alignItems: 'end' }}>
      <SelectField label="รูปแบบราคาน้ำ" value={value} onChange={onChange} options={ODDS_FORMATS.map((f) => ({ value: f.value, label: f.label }))} hint={ODDS_FORMATS.find((f) => f.value === value)?.hint + ' · ระบบแปลงเป็นเดซิมัลภายใน'} />
    </div>
  );
}
const oddsErr = (v: number | null, f: OddsFormat) => (v !== null && toDecimal(v, f) === null ? `ราคาในรูปแบบ ${ODDS_FORMAT_TH[f]} ไม่ถูกต้อง` : undefined);
const negOK = (f: OddsFormat) => f !== 'decimal' && f !== 'hk';

function AHPanel({ title, side, fmt, home, away, onChange, accent }: { title: string; side: AHSide; fmt: OddsFormat; home: string; away: string; onChange: (p: Partial<AHSide>) => void; accent?: boolean }) {
  const fav = side.favorite === 'home' ? home : away, dog = side.favorite === 'home' ? away : home;
  return (
    <div className="panel">
      <div className="ph"><span className={'dot' + (accent ? '' : ' blue')} /> {title}</div>
      <SelectField label="เส้นราคาต่อรอง" value={side.line} placeholder="เลือกเส้นราคา" onChange={(v) => onChange({ line: v })} options={AH_LINE_OPTIONS} />
      <Segmented label="ทีมต่อ" full value={side.favorite} onChange={(v) => onChange({ favorite: v })} options={[{ value: 'home', label: home }, { value: 'away', label: away }]} />
      <div className="grid g2">
        <NumField label="ค่าน้ำทีมต่อ" neg={negOK(fmt)} value={side.favOdds} onChange={(v) => onChange({ favOdds: v })} error={oddsErr(side.favOdds, fmt)} />
        <NumField label="ค่าน้ำทีมรอง" neg={negOK(fmt)} value={side.dogOdds} onChange={(v) => onChange({ dogOdds: v })} error={oddsErr(side.dogOdds, fmt)} />
      </div>
      {side.line !== null && <div className="hint muted" style={{ fontSize: 12.5 }}>{fav} <b className="mono" style={{ color: 'var(--text)' }}>-{AH_LINE_OPTIONS.find((o) => o.value === side.line)?.label}</b> · {dog} <b className="mono" style={{ color: 'var(--text)' }}>+{AH_LINE_OPTIONS.find((o) => o.value === side.line)?.label}</b></div>}
    </div>
  );
}

const arrow = (s: string | null) => (s === 'shortening' ? <span className="badge good">▼ ราคาลดลง</span> : s === 'drifting' ? <span className="badge warn">▲ ราคาเพิ่มขึ้น</span> : s === 'unchanged' ? <span className="badge">ไม่เปลี่ยน</span> : <span className="badge">–</span>);
const dirBadge = (d: string, home: string, away: string) => <span className={'badge ' + (d === 'stable' ? '' : 'acc')}>{d === 'home' ? `→ ${home}` : d === 'away' ? `→ ${away}` : d === 'over' ? '→ สูง' : d === 'under' ? '→ ต่ำ' : 'ทรงตัว'}</span>;
const dec = (x: number | undefined | null, d = 3) => (x === null || x === undefined ? '–' : x.toFixed(d));

function AHView({ m, home, away }: { m: ReturnType<typeof analyseAH>; home: string; away: string }) {
  const lbl = (s: typeof m.current) => (s ? `${home} ${signedLabel(s.homeHcp)}` : '–');
  return (
    <div className="panel">
      <div className="ph"><Icon n="chart" /> วิเคราะห์การเคลื่อนไหวของตลาด</div>
      <div className="tbl-wrap"><table className="tbl"><thead><tr><th>รายการ</th><th>ตอนเปิด</th><th>ปัจจุบัน</th><th>การเปลี่ยนแปลง</th></tr></thead><tbody>
        <tr><td>เส้นราคาต่อรอง</td><td>{lbl(m.opening)}</td><td>{lbl(m.current)}</td><td>{m.lineShiftTowardHome === null ? '–' : Math.abs(m.lineShiftTowardHome) < 1e-9 ? 'ไม่เปลี่ยน' : `${Math.abs(m.lineShiftTowardHome)} ประตูไปทาง ${m.lineShiftTowardHome > 0 ? home : away}`}</td></tr>
        <tr><td>ค่าน้ำทีมต่อ (เดซิมัล)</td><td className="n">{dec(m.opening?.favDec)}</td><td className="n">{dec(m.current?.favDec)}</td><td>{m.favoriteSwitched ? <span className="badge warn">เปลี่ยนทีมต่อ</span> : <>{arrow(m.favOddsState)} {m.favOddsMove !== null && <span className="mono muted">{m.favOddsMove >= 0 ? '+' : ''}{m.favOddsMove.toFixed(3)}</span>}</>}</td></tr>
        <tr><td>ค่าน้ำทีมรอง (เดซิมัล)</td><td className="n">{dec(m.opening?.dogDec)}</td><td className="n">{dec(m.current?.dogDec)}</td><td>{m.favoriteSwitched ? '–' : <>{arrow(m.dogOddsState)} {m.dogOddsMove !== null && <span className="mono muted">{m.dogOddsMove >= 0 ? '+' : ''}{m.dogOddsMove.toFixed(3)}</span>}</>}</td></tr>
        <tr><td>โอกาสทำได้ตามราคาต่อรองของ {home} (หักค่าน้ำแล้ว)</td><td className="n">{fmtPct(m.opening?.pHome)}</td><td className="n">{fmtPct(m.current?.pHome)}</td><td className="mono">{m.homeProbChange === null ? '–' : `${m.homeProbChange >= 0 ? '+' : ''}${(m.homeProbChange * 100).toFixed(1)} จุด%`}</td></tr>
        <tr><td>ค่าน้ำของเจ้ามือ</td><td className="n">{fmtPct(m.opening?.margin)}</td><td className="n">{fmtPct(m.current?.margin)}</td><td>–</td></tr>
        <tr><td>ทิศทางของตลาด</td><td colSpan={3}>{dirBadge(m.direction, home, away)}</td></tr>
      </tbody></table></div>
      <div className="muted" style={{ fontSize: 13 }}>{m.summary}</div>
      {m.priceNotComparable && <div className="hint warn" style={{ fontSize: 12 }}>เส้นราคาขยับ ราคาตอนเปิดกับราคาปัจจุบันจึงเทียบกันตรง ๆ ไม่ได้</div>}
    </div>
  );
}

function OUPanel({ title, side, fmt, onChange, accent }: { title: string; side: OUSide; fmt: OddsFormat; onChange: (p: Partial<OUSide>) => void; accent?: boolean }) {
  return (
    <div className="panel">
      <div className="ph"><span className={'dot' + (accent ? '' : ' blue')} /> {title}</div>
      <SelectField label="เส้นประตู" value={side.line} placeholder="เลือกเส้นราคา" onChange={(v) => onChange({ line: v })} options={OU_LINE_OPTIONS} />
      <div className="grid g2">
        <NumField label="ค่าน้ำสูง" neg={negOK(fmt)} value={side.over} onChange={(v) => onChange({ over: v })} error={oddsErr(side.over, fmt)} />
        <NumField label="ค่าน้ำต่ำ" neg={negOK(fmt)} value={side.under} onChange={(v) => onChange({ under: v })} error={oddsErr(side.under, fmt)} />
      </div>
      {side.line !== null && <div className="hint muted" style={{ fontSize: 12.5 }}>{Math.round(side.line * 4) % 4 === 0 ? 'เส้นประตูเต็ม: ถ้าจบด้วยจำนวนประตูนี้พอดีจะเสมอ (คืนทุน)' : Math.round(side.line * 4) % 2 === 0 ? 'เส้นครึ่งประตู: ไม่มีโอกาสเสมอ' : `เส้นเสี้ยว: เงินเดิมพันถูกแบ่งระหว่าง ${side.line - 0.25} และ ${side.line + 0.25} (มีโอกาสชนะครึ่งหรือแพ้ครึ่ง)`}</div>}
    </div>
  );
}

function OUView({ m }: { m: ReturnType<typeof analyseOU> }) {
  const c = m.current, o = m.opening;
  return (
    <div className="panel">
      <div className="ph"><Icon n="chart" /> การคำนวณสูง/ต่ำ</div>
      <div className="tbl-wrap"><table className="tbl"><thead><tr><th>รายการ</th><th>ตอนเปิด</th><th>ปัจจุบัน</th><th>การเปลี่ยนแปลง</th></tr></thead><tbody>
        <tr><td>เส้นประตู</td><td className="n">{o?.line ?? '–'}</td><td className="n">{c?.line ?? '–'}</td><td>{m.lineMove === null ? '–' : m.lineMove === 0 ? 'ไม่เปลี่ยน' : `${m.lineMove > 0 ? '+' : ''}${m.lineMove}`}</td></tr>
        <tr><td>ค่าน้ำสูง (เดซิมัล)</td><td className="n">{dec(o?.overDec)}</td><td className="n">{dec(c?.overDec)}</td><td>{arrow(m.overState)}</td></tr>
        <tr><td>ค่าน้ำต่ำ (เดซิมัล)</td><td className="n">{dec(o?.underDec)}</td><td className="n">{dec(c?.underDec)}</td><td>{arrow(m.underState)}</td></tr>
        <tr><td>โอกาสสูง / ต่ำ (ก่อนหักค่าน้ำ)</td><td className="n">{o ? `${fmtPct(o.rawOver)} / ${fmtPct(o.rawUnder)}` : '–'}</td><td className="n">{c ? `${fmtPct(c.rawOver)} / ${fmtPct(c.rawUnder)}` : '–'}</td><td>–</td></tr>
        <tr><td>โอกาสสูง / ต่ำ (หักค่าน้ำแล้ว)</td><td className="n">{o ? `${fmtPct(o.pOver)} / ${fmtPct(o.pUnder)}` : '–'}</td><td className="n">{c ? `${fmtPct(c.pOver)} / ${fmtPct(c.pUnder)}` : '–'}</td><td className="mono">{m.pOverChange === null ? '–' : `${m.pOverChange >= 0 ? '+' : ''}${(m.pOverChange * 100).toFixed(1)} จุด% ทางสูง`}</td></tr>
        <tr><td>ค่าน้ำของเจ้ามือ</td><td className="n">{fmtPct(o?.margin)}</td><td className="n">{fmtPct(c?.margin)}</td><td>–</td></tr>
        <tr><td>ประตูรวมที่คาด (ตามตลาด)</td><td className="n">{dec(o?.expectedTotal, 2)}</td><td className="n">{dec(c?.expectedTotal, 2)}</td><td className="mono">{m.totalChange === null ? '–' : `${m.totalChange >= 0 ? '+' : ''}${m.totalChange.toFixed(2)}`}</td></tr>
        <tr><td>ทิศทางของตลาด</td><td colSpan={3}>{dirBadge(m.direction, '', '')}</td></tr>
      </tbody></table></div>
      <div className="muted" style={{ fontSize: 13 }}>{m.summary}</div>
      {c && <ProbBar small parts={[{ label: 'สูง', p: c.pOver, color: 'var(--accent)' }, { label: 'ต่ำ', p: c.pUnder, color: 'var(--accent2)' }]} />}
    </div>
  );
}

function X2Panel({ title, side, fmt, onChange, accent }: { title: string; side: X2Side; fmt: OddsFormat; onChange: (p: Partial<X2Side>) => void; accent?: boolean }) {
  return (
    <div className="panel">
      <div className="ph"><span className={'dot' + (accent ? '' : ' blue')} /> {title}</div>
      <div className="grid g3">
        <NumField label="เจ้าบ้านชนะ (1)" neg={negOK(fmt)} value={side.home} onChange={(v) => onChange({ home: v })} error={oddsErr(side.home, fmt)} />
        <NumField label="เสมอ (X)" neg={negOK(fmt)} value={side.draw} onChange={(v) => onChange({ draw: v })} error={oddsErr(side.draw, fmt)} />
        <NumField label="เยือนชนะ (2)" neg={negOK(fmt)} value={side.away} onChange={(v) => onChange({ away: v })} error={oddsErr(side.away, fmt)} />
      </div>
    </div>
  );
}

function X2View({ m, home, away }: { m: ReturnType<typeof analyseX2>; home: string; away: string }) {
  const c = m.current, o = m.opening;
  const labels = [home, 'เสมอ', away];
  const colors = ['var(--accent)', 'var(--warn)', 'var(--accent2)'];
  return (
    <div className="panel">
      <div className="ph"><Icon n="chart" /> ความน่าจะเป็น 1X2</div>
      {c ? (
        <>
          <div className="tbl-wrap"><table className="tbl"><thead><tr><th>ผล</th><th className="n">ก่อนหักค่าน้ำ (ปัจจุบัน)</th><th className="n">หักค่าน้ำแล้ว (ปัจจุบัน)</th><th className="n">หักค่าน้ำแล้ว (ตอนเปิด)</th><th className="n">การเปลี่ยนแปลง</th></tr></thead><tbody>
            {labels.map((l, i) => <tr key={l}><td>{l}</td><td className="n">{fmtPct(c.raw[i])}</td><td className="n">{fmtPct(c.probs[i])}</td><td className="n">{o ? fmtPct(o.probs[i]) : '–'}</td><td className="n">{m.change ? `${m.change[i] >= 0 ? '+' : ''}${(m.change[i] * 100).toFixed(1)} จุด%` : '–'}</td></tr>)}
            <tr><td>ค่าน้ำของเจ้ามือ</td><td className="n" colSpan={2}>{fmtPct(c.margin, 2)}</td><td className="n">{o ? fmtPct(o.margin, 2) : '–'}</td><td /></tr>
          </tbody></table></div>
          <ProbBar parts={labels.map((l, i) => ({ label: l, p: c.probs[i], color: colors[i] }))} />
          <div className="row"><span className="lbl">ทิศทางของตลาด</span>{dirBadge(m.direction, home, away)}</div>
          <div className="muted" style={{ fontSize: 13 }}>{m.summary}</div>
        </>
      ) : <div className="muted">{m.summary}</div>}
    </div>
  );
}
