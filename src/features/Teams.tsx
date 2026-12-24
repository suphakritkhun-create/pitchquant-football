import { useMemo, useState } from 'react';
import { addMatch, matchesOf, removeMatch, summarizeTeam, teamKey, updateMatch, type MatchDraft, type MatchRecord } from '../engine/teamdb';
import { fmtDateTh } from '../i18n/th';
import { useApp } from '../store';
import { Callout, Icon, NumField, Stat, TextField, useUI } from '../ui/kit';

const blank = (team = ''): MatchDraft => ({ date: '', home: team, away: '', hg: null, ag: null, htHome: null, htAway: null, competition: '' });
const pc = (x: number | null) => (x === null ? '–' : (x * 100).toFixed(0) + '%');
const av = (x: number | null) => (x === null ? '–' : x.toFixed(2));

/** Live summary of up to 10 latest completed matches, derived only from the stored match records. */
export function TeamSummaryPanel({ team, ms }: { team: string; ms: MatchRecord[] }) {
  const s = summarizeTeam(team, ms);
  if (!s.n) return <div className="muted">ยังไม่มีผลการแข่งขันของทีมนี้ในฐานข้อมูล</div>;
  return (
    <div className="stack">
      <div className="h-md" style={{ fontSize: 15 }}>{team} — ผล {s.n} นัดล่าสุด {s.n < 10 && <span className="badge warn">ยังไม่ครบ 10 นัด</span>}</div>
      <div className="grid gauto">
        <Stat k="ชนะ / เสมอ / แพ้" v={`${s.wins} / ${s.draws} / ${s.losses}`} />
        <Stat k="เจ้าบ้าน ช/ส/พ" v={`${s.home.w} / ${s.home.d} / ${s.home.l}`} d={`${s.home.n} นัด`} />
        <Stat k="เยือน ช/ส/พ" v={`${s.away.w} / ${s.away.d} / ${s.away.l}`} d={`${s.away.n} นัด`} />
        <Stat k="ประตูได้ / เสีย" v={`${s.gf} / ${s.ga}`} d={`เฉลี่ย ${av(s.avgGf)} / ${av(s.avgGa)}`} />
        <Stat k="คลีนชีต" v={s.cleanSheets} /><Stat k="ยิงไม่ได้" v={s.failedToScore} />
        <Stat k="ทั้งสองทีมยิงได้" v={pc(s.bttsPct)} d={`${s.btts} นัด`} />
        <Stat k="สูง 1.5" v={pc(s.over15Pct)} /><Stat k="สูง 2.5" v={pc(s.over25Pct)} /><Stat k="สูง 3.5" v={pc(s.over35Pct)} />
        <Stat k="ต่ำ 2.5" v={pc(s.under25Pct)} /><Stat k="ต่ำ 3.5" v={pc(s.under35Pct)} />
        <Stat k="คะแนนที่ได้" v={s.points} /><Stat k="อัตราชนะ" v={pc(s.winPct)} />
        <Stat k="ผลงานในบ้าน" v={pc(s.homePerfPct)} d="คะแนนที่ได้ / เต็ม" /><Stat k="ผลงานนอกบ้าน" v={pc(s.awayPerfPct)} d="คะแนนที่ได้ / เต็ม" />
      </div>
    </div>
  );
}

export function TeamsPage() {
  const { teamdb, setTeamDB } = useApp();
  const { toast, confirm } = useUI();
  const [team, setTeam] = useState('');
  const [draft, setDraft] = useState<MatchDraft>(blank());
  const [editing, setEditing] = useState<string | null>(null);
  const [errs, setErrs] = useState<string[]>([]);
  const names = useMemo(() => Object.values(teamdb.teams).map((t) => t.name).sort((a, b) => a.localeCompare(b)), [teamdb]);
  const known = !!team.trim() && !!teamdb.teams[teamKey(team)];
  const all = useMemo(() => (team.trim() ? matchesOf(teamdb, team, 500) : []), [teamdb, team]);
  const last10 = all.slice(0, 10);

  const submit = () => {
    const r = editing ? updateMatch(teamdb, editing, draft) : addMatch(teamdb, draft);
    if (r.status !== 'added') { setErrs(r.errors); toast(r.status === 'duplicate' ? 'ผลการแข่งขันนี้มีอยู่แล้ว' : 'ข้อมูลไม่ถูกต้อง', 'bad'); return; }
    setTeamDB(r.db); setErrs([]); setEditing(null); setDraft(blank(team)); toast(editing ? 'แก้ไขผลการแข่งขันแล้ว' : 'บันทึกผลการแข่งขันแล้ว', 'good');
  };
  const edit = (m: MatchRecord) => { setEditing(m.id); setErrs([]); setDraft({ date: m.date, home: m.home, away: m.away, hg: m.hg, ag: m.ag, htHome: m.htHome, htAway: m.htAway, competition: m.competition }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const del = async (m: MatchRecord) => {
    if (!(await confirm({ title: 'ลบผลการแข่งขันนี้หรือไม่?', message: `${m.home} ${m.hg}–${m.ag} ${m.away} (${fmtDateTh(m.date)}) จะถูกลบออกจากทั้งสองทีม`, confirmLabel: 'ลบ', danger: true }))) return;
    setTeamDB(removeMatch(teamdb, m.id)); toast('ลบผลการแข่งขันแล้ว', 'good');
  };
  const up = (p: Partial<MatchDraft>) => setDraft((d) => ({ ...d, ...p }));

  return (
    <div className="stack-lg">
      <Callout>บันทึกผลที่แข่งจบแล้วเพียงครั้งเดียว ระบบจะนำไปใช้กับทั้งสองทีมและคำนวณสรุป 10 นัดล่าสุดให้อัตโนมัติ ผลเดียวกันจะไม่ถูกเก็บซ้ำ ข้อมูลอยู่ในเบราว์เซอร์ของคุณ และสำรองได้จากเมนูโปรไฟล์ (ส่งออก/นำเข้า JSON)</Callout>
      <div className="card pad stack">
        <div className="h-md">{editing ? 'แก้ไขผลการแข่งขัน' : 'เพิ่มผลการแข่งขันที่จบแล้ว'}</div>
        {errs.length > 0 && <Callout tone="bad">{errs.map((e) => <div key={e}>{e}</div>)}</Callout>}
        <div className="grid g3">
          <TextField label="วันที่แข่งขัน" type="date" value={draft.date} onChange={(v) => up({ date: v })} />
          <TextField label="ทีมเจ้าบ้าน" value={draft.home} onChange={(v) => up({ home: v })} />
          <TextField label="ทีมเยือน" value={draft.away} onChange={(v) => up({ away: v })} />
          <NumField label="ประตูเจ้าบ้าน (เต็มเวลา)" int value={draft.hg} onChange={(v) => up({ hg: v })} />
          <NumField label="ประตูทีมเยือน (เต็มเวลา)" int value={draft.ag} onChange={(v) => up({ ag: v })} />
          <TextField label="รายการแข่งขัน (ไม่บังคับ)" value={draft.competition ?? ''} onChange={(v) => up({ competition: v })} />
          <NumField label="ครึ่งแรก เจ้าบ้าน (ไม่บังคับ)" int value={draft.htHome ?? null} onChange={(v) => up({ htHome: v })} />
          <NumField label="ครึ่งแรก ทีมเยือน (ไม่บังคับ)" int value={draft.htAway ?? null} onChange={(v) => up({ htAway: v })} />
        </div>
        <div className="row">
          <button className="btn primary" onClick={submit}><Icon n={editing ? 'save' : 'plus'} s /> {editing ? 'บันทึกการแก้ไข' : 'เพิ่มผลการแข่งขัน'}</button>
          {editing && <button className="btn" onClick={() => { setEditing(null); setDraft(blank(team)); setErrs([]); }}>ยกเลิกการแก้ไข</button>}
        </div>
      </div>

      <div className="card pad stack">
        <div className="h-md">ดูทีม</div>
        <TextField label="ชื่อทีม" value={team} onChange={setTeam} placeholder="พิมพ์หรือเลือกทีมที่เคยบันทึกไว้" />
        {names.length > 0 && <div className="row" style={{ flexWrap: 'wrap' }}>{names.slice(0, 40).map((n) => <button key={n} className={'chip' + (teamKey(n) === teamKey(team) ? ' on' : '')} onClick={() => { setTeam(n); if (!editing) setDraft((d) => ({ ...d, home: d.home || n })); }}>{n}</button>)}</div>}
        {team.trim() && !known && <div className="muted">ยังไม่มีทีมนี้ในฐานข้อมูล เพิ่มผลการแข่งขันด้านบนเพื่อสร้างโปรไฟล์ทีม</div>}
        {known && <>
          <div className="muted" style={{ fontSize: 12.5 }}>แหล่งข้อมูล: ผลที่คุณบันทึกเอง {all.length} นัด · อัปเดตล่าสุด {fmtDateTh(teamdb.teams[teamKey(team)].updatedAt.slice(0, 10))}</div>
          <TeamSummaryPanel team={team} ms={last10} />
          <div className="h-md" style={{ fontSize: 15 }}>รายการผลการแข่งขัน (10 นัดล่าสุดถูกนำไปคำนวณ)</div>
          <div className="tbl-wrap"><table className="tbl"><thead><tr><th>วันที่</th><th>เจ้าบ้าน</th><th className="n">สกอร์</th><th>ทีมเยือน</th><th className="n">ครึ่งแรก</th><th /></tr></thead>
            <tbody>{all.map((m, i) => (
              <tr key={m.id} style={i >= 10 ? { opacity: .55 } : undefined}><td>{fmtDateTh(m.date)}</td><td>{m.home}</td><td className="n mono">{m.hg}–{m.ag}</td><td>{m.away}</td><td className="n mono">{m.htHome === null ? '–' : `${m.htHome}–${m.htAway}`}</td>
                <td><button className="btn sm" onClick={() => edit(m)} aria-label="แก้ไข"><Icon n="edit" s /></button> <button className="btn sm" onClick={() => void del(m)} aria-label="ลบ"><Icon n="trash" s /></button></td></tr>
            ))}</tbody></table></div>
        </>}
      </div>
    </div>
  );
}
