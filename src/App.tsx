import { useEffect, useMemo, useState } from 'react';
import { AnalysisPage } from './features/AnalysisForm';
import { SummaryPage, TextExport } from './features/Summary';
import { TeamsPage } from './features/Teams';
import { BaccaratPage } from './features/Baccarat';
import { exportBackup, importBackup } from './engine/teamdb';
import { AppProvider, useApp, type View } from './store';
import { localRepo, prefs, supabaseAuth, supabaseRepo, SUPABASE_CONFIGURED, type SbUser } from './storage';
import { Callout, Icon, SkeletonCards, TextField, UIProvider, useUI } from './ui/kit';
import { TERMS } from './i18n/th';
import type { PredictionRecord } from './engine/settlement';

type Session = { mode: 'local' } | { mode: 'supabase'; user: SbUser };

export default function App() {
  const [session, setSession] = useState<Session | null>(() => {
    if (!SUPABASE_CONFIGURED) return { mode: 'local' };
    const s = supabaseAuth.session();
    if (s) return { mode: 'supabase', user: s.user };
    return prefs.get('localChosen', false) ? { mode: 'local' } : null;
  });
  return (
    <UIProvider>
      {session ? <Authed session={session} onSignOut={async () => { if (session.mode === 'supabase') await supabaseAuth.signOut(); prefs.set('localChosen', false); setSession(SUPABASE_CONFIGURED ? null : { mode: 'local' }); }} /> : <AuthScreen onDone={setSession} />}
    </UIProvider>
  );
}

function AuthScreen({ onDone }: { onDone: (s: Session) => void }) {
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [mode, setMode] = useState<'in' | 'up'>('in');
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const submit = async () => {
    setBusy(true); setErr(''); setInfo('');
    try {
      if (mode === 'in') onDone({ mode: 'supabase', user: await supabaseAuth.signIn(email.trim(), pw) });
      else { const u = await supabaseAuth.signUp(email.trim(), pw); if (u) onDone({ mode: 'supabase', user: u }); else setInfo('กรุณาตรวจอีเมลเพื่อยืนยันบัญชี แล้วจึงเข้าสู่ระบบ'); }
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="authwrap"><div className="card authcard glow">
      <div className="brand" style={{ padding: 0 }}><div className="logo"><Icon n="ball" /></div><div><b>PITCHQUANT</b><small>วิเคราะห์ฟุตบอลเชิงสถิติ</small></div></div>
      <h1 className="h-lg">{mode === 'in' ? 'เข้าสู่ระบบ' : 'สร้างบัญชี'}</h1>
      <TextField label="อีเมล" type="email" value={email} onChange={setEmail} />
      <TextField label="รหัสผ่าน" type="password" value={pw} onChange={setPw} hint={mode === 'up' ? 'อย่างน้อย 6 ตัวอักษร' : undefined} />
      {err && <Callout tone="bad">{err}</Callout>}{info && <Callout tone="good">{info}</Callout>}
      <button className="btn primary" disabled={busy || !email || pw.length < 6} onClick={() => void submit()}>{busy ? <div className="spin" /> : mode === 'in' ? 'เข้าสู่ระบบ' : 'สมัครสมาชิก'}</button>
      <button className="btn ghost" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'ยังไม่มีบัญชี? สมัครสมาชิก' : 'มีบัญชีแล้ว? เข้าสู่ระบบ'}</button>
      <hr style={{ border: 0, borderTop: '1px solid var(--line)', width: '100%' }} />
      <button className="btn" onClick={() => { prefs.set('localChosen', true); onDone({ mode: 'local' }); }}>ใช้งานในโหมดตัวอย่างในเครื่อง</button>
      <div className="muted" style={{ fontSize: 12 }}>โหมดตัวอย่างในเครื่องเก็บข้อมูลไว้ในเบราว์เซอร์นี้เท่านั้น</div>
    </div></div>
  );
}

function Authed({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const repo = useMemo(() => (session.mode === 'supabase' ? supabaseRepo() : localRepo()), [session]);
  const userId = session.mode === 'supabase' ? session.user.id : 'local';
  const label = session.mode === 'supabase' ? session.user.email : 'ผู้ใช้โหมดตัวอย่าง';
  return <AppProvider repo={repo} userId={userId} userLabel={label} onSignOut={onSignOut}><Shell /></AppProvider>;
}

function Shell() {
  const { view, setView, records, repoMode, loading } = useApp();
  const [collapsed, setCollapsed] = useState(() => prefs.get('collapsed', false));
  const [accent, setAccent] = useState<string>(() => prefs.get('theme2', 'matrix'));
  const analysed = records.filter((r) => r.analysis).length;
  const pending = records.filter((r) => r.analysis && Object.values(r.bets).some((b) => b && b.status === 'PENDING')).length;
  useEffect(() => { document.documentElement.dataset.accent = accent; prefs.set('theme2', accent); }, [accent]);
  useEffect(() => { prefs.set('collapsed', collapsed); }, [collapsed]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [view]);
  const hasDemo = records.some((r) => r.isDemo);
  const nav: { v: View; label: string; icon: string; count?: number }[] = [
    { v: 'analysis', label: TERMS.matchAnalysis, icon: 'chart' }, { v: 'summary', label: TERMS.predictionsSummary, icon: 'history', count: records.length },
    { v: 'teams', label: 'ฐานข้อมูลทีม', icon: 'ball' }, { v: 'baccarat', label: 'บาคาร่า', icon: 'sparkle' },
  ];
  return (
    <div className={'app' + (collapsed ? ' collapsed' : '')}>
      <aside className="side" aria-label="เมนูหลัก">
        <div className="brand"><div className="logo"><Icon n="ball" /></div><div><b>PITCHQUANT</b><small>วิเคราะห์ฟุตบอลเชิงสถิติ</small></div></div>
        {nav.map((n) => (
          <button key={n.v} className={'navbtn' + (view === n.v ? ' on' : '')} aria-current={view === n.v ? 'page' : undefined} onClick={() => setView(n.v)} title={n.label}>
            <Icon n={n.icon} /><span>{n.label}</span>{n.count ? <span className="count">{n.count}</span> : null}
          </button>
        ))}
        <div className="side-foot"><button className="navbtn" onClick={() => setCollapsed(!collapsed)} aria-label="ย่อเมนู"><Icon n="panel" /><span>ย่อเมนู</span></button></div>
      </aside>
      <div className="main">
        <Header accent={accent} setAccent={setAccent} analysed={analysed} pending={pending} />
        {repoMode === 'local' && <div className="banner">{hasDemo ? 'มีข้อมูลตัวอย่างที่ระบุว่าเป็นข้อมูลสมมติ ' : ''}โหมดตัวอย่างในเครื่อง – ข้อมูลของคุณถูกเก็บไว้ในเบราว์เซอร์นี้เท่านั้น ไม่ได้ซิงก์ขึ้นคลาวด์</div>}
        <main className="content">
          {loading && !records.length ? <SkeletonCards n={2} /> : <div key={view} className="page">{view === 'analysis' ? <AnalysisPage /> : view === 'summary' ? <SummaryPage /> : view === 'teams' ? <TeamsPage /> : <BaccaratPage />}</div>}
          <div className="disclaimer">PITCHQUANT ประเมินเชิงสถิติจากข้อมูลที่คุณกรอกเองเท่านั้น ไม่ได้เชื่อมต่อกับข้อมูลสดใด ๆ และไม่มีสิ่งใดในแอปนี้รับประกันผลลัพธ์หรือเป็นคำแนะนำทางการเงิน</div>
        </main>
      </div>
      <nav className="bottomnav" aria-label="เมนูหลักบนมือถือ">
        {nav.map((n) => <button key={n.v} className={'navbtn' + (view === n.v ? ' on' : '')} onClick={() => setView(n.v)}><Icon n={n.icon} /><span>{n.v === 'analysis' ? 'วิเคราะห์' : n.v === 'summary' ? 'สรุปทีเด็ด' : n.v === 'teams' ? 'ทีม' : 'บาคาร่า'}</span></button>)}
      </nav>
    </div>
  );
}

const TITLES: Record<string, [string, string]> = { analysis: [TERMS.matchAnalysis, 'วิเคราะห์'], summary: [TERMS.predictionsSummary, 'สรุปทีเด็ด'], teams: ['ฐานข้อมูลทีมและผล 10 นัดล่าสุด', 'ทีม'], baccarat: ['บาคาร่า (แยกจากระบบฟุตบอล)', 'บาคาร่า'] };

function Header({ accent, setAccent, analysed, pending }: { accent: string; setAccent: (a: string) => void; analysed: number; pending: number }) {
  const app = useApp();
  const { confirm, toast } = useUI();
  const [now, setNow] = useState(new Date());
  const [menu, setMenu] = useState(false);
  const [exp, setExp] = useState<null | 'backup' | 'import'>(null);
  const [imp, setImp] = useState('');
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  const close = () => setMenu(false);
  const doImport = async () => {
    try {
      let j = JSON.parse(imp);
      if (j && j.app === 'pitchquant' && j.teamdb) {
        const r = importBackup(imp, app.teamdb);
        if (!r.ok) throw new Error(r.error);
        app.setTeamDB(r.db);
        const n2 = await app.importRecords(r.records as PredictionRecord[]);
        toast(`นำเข้าผลการแข่งขัน ${r.addedMatches} นัด (ซ้ำข้าม ${r.skippedDuplicates}, ไม่ถูกต้อง ${r.skippedInvalid}) และทรรศนะ ${n2} รายการ`, 'good'); setExp(null); setImp(''); return;
      }
      const arr: PredictionRecord[] = Array.isArray(j) ? j : j.records;
      if (!Array.isArray(arr)) throw new Error('ไม่พบรายการข้อมูลในไฟล์');
      const n = await app.importRecords(arr); toast(`นำเข้าข้อมูล ${n} รายการแล้ว`, 'good'); setExp(null); setImp('');
    } catch (e) { toast(`นำเข้าไม่สำเร็จ: ${e instanceof Error ? e.message : e}`, 'bad'); }
  };
  return (
    <header className="top">
      <b className="title"><span className="full">{TITLES[app.view][0]}</span><span className="short">{TITLES[app.view][1]}</span></b>
      <span className="clock">{now.toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} · {now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}</span>
      <span className="spacer" />
      <div className="kpi"><small>วิเคราะห์แล้ว</small><b>{analysed}</b></div>
      <div className="kpi pend"><small>รอผล</small><b>{pending}</b></div>
      <div style={{ position: 'relative' }}>
        <button className="avatar" aria-label="โปรไฟล์และการตั้งค่า" aria-expanded={menu} onClick={() => setMenu(!menu)}>{app.userLabel.slice(0, 1).toUpperCase()}</button>
        {menu && (<>
          <div style={{ position: 'fixed', inset: 0, zIndex: 35 }} onClick={close} />
          <div className="menu" role="menu">
            <div style={{ padding: '8px 12px' }}><b>{app.userLabel}</b><div className="muted" style={{ fontSize: 12 }}>{app.repoMode === 'local' ? 'โหมดตัวอย่างในเครื่อง (เก็บในเบราว์เซอร์)' : 'บัญชีคลาวด์ (Supabase)'}</div></div>
            <hr />
            <div className="lbl" style={{ padding: '4px 12px' }}>ธีมสี</div>
            <div className="swatches">{[['matrix', '#00f59b', 'เขียวดำ'], ['noir', '#e6edf7', 'ดำล้วน'], ['violet', '#a78bfa', 'ม่วง'], ['cyan', '#22d3ee', 'ฟ้าไซยาน'], ['emerald', '#19e59a', 'เขียวมรกต']].map(([k, c, th]) => <button key={k} className={'swatch' + (accent === k ? ' on' : '')} style={{ background: c }} aria-label={'ธีม' + th} onClick={() => setAccent(k)} />)}</div>
            <hr />
            <button onClick={() => { close(); void app.addDemo(); }}><Icon n="sparkle" s /> เพิ่มข้อมูลตัวอย่าง</button>
            <button onClick={() => { close(); void app.clearDemo(); }}><Icon n="trash" s /> ลบข้อมูลตัวอย่าง</button>
            <button onClick={() => { close(); setExp('backup'); }}><Icon n="download" s /> ส่งออกข้อมูลสำรอง (JSON)</button>
            <button onClick={() => { close(); setExp('import'); }}><Icon n="upload" s /> นำเข้าข้อมูลสำรอง</button>
            <hr />
            <button onClick={async () => { close(); if (await confirm({ title: 'ออกจากระบบหรือไม่?', message: 'คุณสามารถเข้าสู่ระบบกลับมาได้ทุกเมื่อ', confirmLabel: 'ออกจากระบบ' })) app.signOut(); }} disabled={app.repoMode === 'local' && !SUPABASE_CONFIGURED}><Icon n="logout" s /> ออกจากระบบ</button>
          </div></>)}
      </div>
      {exp === 'backup' && <TextExport title="ข้อมูลสำรอง (ทุกรายการ)" filename="pitchquant-backup.json" mime="application/json" text={exportBackup(app.teamdb, app.records)} onClose={() => setExp(null)} />}
      {exp === 'import' && (
        <div className="scrim" onClick={() => setExp(null)}><div className="modal" onClick={(e) => e.stopPropagation()}><div className="mh"><div className="h-md" style={{ flex: 1 }}>นำเข้าข้อมูลสำรอง</div><button className="iconbtn" aria-label="ปิดหน้าต่าง" onClick={() => setExp(null)}><Icon n="x" /></button></div>
          <div className="mb"><p className="muted">วางข้อมูลสำรอง JSON ที่ส่งออกจากแอปนี้ หรือเลือกไฟล์ รายการที่มีรหัสซ้ำจะถูกนำเข้าเป็นสำเนา</p>
            <input type="file" accept="application/json,.json" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setImp(await f.text()); }} />
            <textarea className="ta mono" style={{ minHeight: 200 }} value={imp} onChange={(e) => setImp(e.target.value)} placeholder="{ &quot;records&quot;: [ … ] }" />
            <button className="btn primary" disabled={!imp.trim()} onClick={() => void doImport()}>นำเข้า</button></div></div></div>
      )}
    </header>
  );
}
