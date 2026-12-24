import { useEffect, useMemo, useRef, useState } from 'react';
import type { Res } from '../engine/baccarat';
import { consensus, TECHS, TECH_TH, techPick, type Tech } from '../engine/bacstrategy';
import { kv } from '../storage';

type Mode = 'consensus' | Tech;
const KEY = 'fap:v1:local:bacfloat2';
const NAME = { B: 'เจ้ามือ', P: 'ผู้เล่น' } as const;
const pct = (x: number | null) => (x === null ? '–' : (x * 100).toFixed(0) + '%');

function fireworks(canvas: HTMLCanvasElement, done: () => void) {
  const ctx = canvas.getContext('2d'); if (!ctx) return done();
  const W = (canvas.width = window.innerWidth), H = (canvas.height = window.innerHeight);
  type P = { x: number; y: number; vx: number; vy: number; life: number; c: string };
  const ps: P[] = []; const cols = ['#00f59b', '#7dffcf', '#b6ff3b', '#ffffff', '#00d4ff'];
  const burst = (x: number, y: number) => { for (let i = 0; i < 70; i++) { const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 5; ps.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, c: cols[i % cols.length] }); } };
  burst(W * 0.5, H * 0.35); setTimeout(() => burst(W * 0.25, H * 0.45), 250); setTimeout(() => burst(W * 0.75, H * 0.4), 450);
  const t0 = performance.now();
  const step = (t: number) => {
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'lighter';
    for (const p of ps) { p.x += p.vx; p.y += p.vy; p.vy += 0.07; p.vx *= 0.985; p.life -= 0.014; if (p.life > 0) { ctx.globalAlpha = p.life; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, 7); ctx.fill(); } }
    ctx.globalAlpha = 1;
    if (t - t0 < 2200) requestAnimationFrame(step); else { ctx.clearRect(0, 0, W, H); done(); }
  };
  requestAnimationFrame(step);
}

/** Floating next-hand window. Uses every earlier hand (this shoe + archived shoes) and the remaining-card probability. */
export function BacFloat({ seq, archive, pBanker, pTheo, onAdd }: { seq: Res[]; archive: Res[][]; pBanker: number | null; pTheo: number; onAdd: (r: Res) => void }) {
  const [mode, setMode] = useState<Mode>(() => { const v = kv.get(KEY + ':m'); return v && (v === 'consensus' || (TECHS as string[]).includes(v)) ? (v as Mode) : 'consensus'; });
  const [min, setMin] = useState(false);
  const [more, setMore] = useState(false);
  const [flash, setFlash] = useState<'hit' | 'miss' | 'push' | null>(null);
  const [fw, setFw] = useState(false);
  const cv = useRef<HTMLCanvasElement>(null);
  const cons = useMemo(() => consensus(archive, seq, pBanker), [archive, seq, pBanker]);
  const pick: 'B' | 'P' = mode === 'consensus' ? cons.pick : techPick(seq, mode, pBanker) ?? cons.pick;
  const abstain = mode !== 'consensus' && techPick(seq, mode, pBanker) === null;
  // score of the displayed mode over all recorded shoes (consensus is scored by replaying with the same voting rule on prefixes)
  const score = useMemo(() => {
    if (mode !== 'consensus') { const s = cons.scores[mode]; return { hits: s.hits, misses: s.misses, rate: s.rate }; }
    let hits = 0, misses = 0;
    const shoes = [...archive, seq];
    shoes.forEach((sh, si) => { for (let i = 0; i < sh.length; i++) { const r = sh[i]; if (r === 'T') continue; const c = consensus(archive.slice(0, si), sh.slice(0, i), null).pick; if (c === r) hits++; else misses++; } });
    return { hits, misses, rate: hits + misses ? hits / (hits + misses) : null };
  }, [mode, cons, archive, seq]);
  const shown = useRef<{ pick: 'B' | 'P'; len: number } | null>(null);
  useEffect(() => { kv.set(KEY + ':m', mode); }, [mode]);
  useEffect(() => {
    const prev = shown.current;
    if (prev && seq.length === prev.len + 1) {
      const r = seq[seq.length - 1];
      const res = r === 'T' ? 'push' : r === prev.pick ? 'hit' : 'miss';
      setFlash(res); const t = setTimeout(() => setFlash(null), 1800);
      if (res === 'hit' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) setFw(true);
      shown.current = { pick, len: seq.length }; return () => clearTimeout(t);
    }
    shown.current = { pick, len: seq.length };
  }, [seq.length]); // eslint-disable-line
  useEffect(() => { if (fw && cv.current) fireworks(cv.current, () => setFw(false)); }, [fw]);

  const col = pick === 'B' ? '#f87171' : '#38bdf8';
  const total = score.hits + score.misses;
  return (
    <>
      {fw && <canvas ref={cv} data-testid="bac-fireworks" style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: 90 }} aria-hidden />}
      <div data-testid="bac-float" className={'bacfloat' + (flash ? ' ' + flash : '') + (min ? ' min' : '')} role="region" aria-label="ตัวเลือกตาถัดไป">
        <div className="bf-head">
          <span>ตาถัดไป #{seq.length + 1}</span>
          <button type="button" className="bf-x" aria-label={min ? 'ขยาย' : 'ย่อ'} onClick={() => setMin((m) => !m)}>{min ? '▢' : '–'}</button>
        </div>
        {min ? <div className="bf-mini" style={{ color: col }}>{pick}</div> : (
          <>
            <div className="bf-row">
              <div className="bf-pick" data-testid="bac-float-pick" style={{ color: col, borderColor: col, boxShadow: `0 0 22px ${col}55` }}>
                <div className="bf-letter">{pick}</div><div className="bf-name">{NAME[pick]}</div>
              </div>
              <div className="bf-info">
                <div className="bf-flash" aria-live="polite">{flash === 'hit' ? '✓ ถูก!' : flash === 'miss' ? '✗ พลาด' : flash === 'push' ? 'เสมอ' : ' '}</div>
                <div data-testid="bac-float-score" className="bf-score">ถูก {score.hits} · พลาด {score.misses}<br />{pct(score.rate)} <span>({total} ตา)</span></div>
                <div className="bf-agree" data-testid="bac-float-agree">{mode === 'consensus' ? `เห็นตรงกัน ${cons.agree}/${cons.voters} เทคนิค` : abstain ? 'เทคนิคนี้ไม่มีสัญญาณ ใช้ฉันทามติ' : TECH_TH[mode]}</div>
              </div>
            </div>
            <select className="bf-sel" aria-label="เทคนิค" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
              <option value="consensus">ฉันทามติทุกเทคนิค (ถ่วงน้ำหนักจากประวัติคุณ)</option>
              {TECHS.map((t) => <option key={t} value={t}>{TECH_TH[t]}</option>)}
            </select>
            <div className="bf-btns">
              <button type="button" className="bfb B" onClick={() => onAdd('B')}>B ออก</button>
              <button type="button" className="bfb T" onClick={() => onAdd('T')}>เสมอ</button>
              <button type="button" className="bfb P" onClick={() => onAdd('P')}>P ออก</button>
            </div>
            <button type="button" className="bf-more" onClick={() => setMore((m) => !m)}>{more ? 'ซ่อนรายละเอียด' : 'ดูรายละเอียดทุกเทคนิค'}</button>
            {more && (
              <div className="bf-detail" data-testid="bac-float-detail">
                <table><thead><tr><th>เทคนิค</th><th>เลือก</th><th>ถูก</th></tr></thead><tbody>
                  {TECHS.map((t) => { const s = cons.scores[t]; const p = cons.picks[t]; return <tr key={t}><td>{TECH_TH[t]}</td><td style={{ color: p === 'B' ? '#f87171' : p === 'P' ? '#38bdf8' : undefined, fontWeight: 700 }}>{p ?? '–'}</td><td>{pct(s.rate)} <span>({s.hits + s.misses})</span></td></tr>; })}
                </tbody></table>
                <div className="bf-note">เค้าไพ่: {pBanker === null ? 'ยังไม่ได้ยืนยันไพ่ครบ ใช้ฐานทฤษฎี' : `ไพ่ที่เหลือให้เจ้ามือ ${(pBanker * 100).toFixed(2)}% ของ B+P (ทฤษฎี ${(pTheo * 100).toFixed(2)}%)`}</div>
              </div>
            )}
            <div className="bf-note">ตัวเลือกนี้ไม่ใช่การทำนายที่แม่นยำ ผลแต่ละตาเป็นอิสระต่อกัน ดูผลทดสอบกับสำรับจำลองในหน้านี้</div>
          </>
        )}
      </div>
    </>
  );
}
