import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent as _KE, type ReactNode } from 'react';
import { TIER_NOTE_TH, TIER_TH } from '../i18n/th';

// ------------------------------------------------------------------ icons
const P: Record<string, string> = {
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  history: 'M9 4h6l1 2h3v14H5V6h3l1-2zM9 12h6M9 16h4',
  plus: 'M12 5v14M5 12h14', check: 'M5 12.5l4.5 4.5L19 7', x: 'M6 6l12 12M18 6L6 18',
  alert: 'M12 4l9 16H3L12 4zM12 10v4M12 17.5v.01', info: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 8v.01',
  chev: 'M6 9l6 6 6-6', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  copy: 'M9 9h11v11H9zM5 15V4h11', edit: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14', print: 'M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z',
  menu: 'M4 7h16M4 12h16M4 17h16', user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  ball: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 8l3.5 2.5-1.3 4h-4.4l-1.3-4L12 8zM12 3v5M20 10l-4.5.5M17 19l-2.8-4.5M7 19l2.8-4.5M4 10l4.5.5',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4', refresh: 'M20 12a8 8 0 10-2.3 5.7M20 5v7h-7',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6l1-7z', save: 'M5 4h12l2 2v14H5V4zM8 4v5h7V4M8 20v-6h8v6',
  panel: 'M4 5h16v14H4zM9 5v14', sparkle: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6z', copyd: 'M8 8h12v12H8zM4 16V4h12',
  logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9', upload: 'M12 16V5M7 9l5-5 5 5M5 20h14',
};
export function Icon({ n, s }: { n: string; s?: boolean }) {
  return (
    <svg className={'ico' + (s ? ' s' : '')} viewBox="0 0 24 24" aria-hidden="true">
      <path d={P[n] || P.info} />
    </svg>
  );
}

// -------------------------------------------------------- toasts + confirm
type ToastKind = 'good' | 'bad' | 'warn' | 'info';
interface ConfirmOpts { title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; cancelLabel?: string }
interface UIApi { toast: (msg: string, kind?: ToastKind) => void; confirm: (o: ConfirmOpts) => Promise<boolean> }
const UICtx = createContext<UIApi>({ toast: () => {}, confirm: async () => false });
export const useUI = () => useContext(UICtx);

export function UIProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: ToastKind }[]>([]);
  const [dlg, setDlg] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const idRef = useRef(1);
  const toast = useCallback((msg: string, kind: ToastKind = 'info') => {
    const id = idRef.current++;
    setToasts((t) => [...t.slice(-3), { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'bad' ? 7000 : 4200);
  }, []);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setDlg({ ...o, resolve })), []);
  const api = useMemo(() => ({ toast, confirm }), [toast, confirm]);
  const close = (v: boolean) => { dlg?.resolve(v); setDlg(null); };
  useEffect(() => {
    if (!dlg) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { dlg.resolve(false); setDlg(null); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [dlg]);
  return (
    <UICtx.Provider value={api}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={'toast ' + t.kind}>
            <Icon n={t.kind === 'good' ? 'check' : t.kind === 'info' ? 'info' : 'alert'} />
            <div style={{ flex: 1 }}>{t.msg}</div>
            <button className="iconbtn" style={{ width: 28, height: 28, border: 0 }} aria-label="ปิดการแจ้งเตือน" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}><Icon n="x" s /></button>
          </div>
        ))}
      </div>
      {dlg && (
        <div className="scrim" onClick={() => close(false)}>
          <div className="modal sm" role="alertdialog" aria-modal="true" aria-label={dlg.title} onClick={(e) => e.stopPropagation()}>
            <div className="mb">
              <div className={'dlg-ic' + (dlg.danger ? ' danger' : '')}><Icon n={dlg.danger ? 'alert' : 'info'} /></div>
              <h3 className="h-md">{dlg.title}</h3>
              <div className="muted" style={{ fontSize: 14 }}>{dlg.message}</div>
              <div className="dlg-actions">
                <button className="btn" onClick={() => close(false)}>{dlg.cancelLabel || 'ยกเลิก'}</button>
                <button className={'btn ' + (dlg.danger ? 'danger' : 'primary')} autoFocus onClick={() => close(true)}>{dlg.confirmLabel || 'ยืนยัน'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </UICtx.Provider>
  );
}

export function Modal({ title, onClose, children, actions }: { title: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true">
        <div className="mh">
          <div style={{ flex: 1, minWidth: 0 }} className="h-md">{title}</div>
          {actions}
          <button className="iconbtn no-print" aria-label="ปิดหน้าต่าง" onClick={onClose}><Icon n="x" /></button>
        </div>
        <div className="mb">{children}</div>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- inputs
const parseNum = (t: string): number | null => (t === '' || t === '-' || t === '.' || t === '-.' ? null : Number.isFinite(Number(t)) ? Number(t) : null);

export function NumField({ label, value, onChange, int, neg, hint, error, placeholder, suffix }: {
  label: string; value: number | null; onChange: (v: number | null) => void; int?: boolean; neg?: boolean; hint?: string; error?: string; placeholder?: string; suffix?: string;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => { if (parseNum(text) !== value) setText(value === null ? '' : String(value)); /* eslint-disable-next-line */ }, [value]);
  const re = int ? (neg ? /^-?\d*$/ : /^\d*$/) : neg ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/;
  return (
    <div className="field">
      <label>{label}{suffix ? ` (${suffix})` : ''}</label>
      <input className={'in mono' + (error ? ' bad' : '')} inputMode={int ? 'numeric' : neg ? 'text' : 'decimal'} autoComplete="off" value={text} placeholder={placeholder ?? '–'}
        onChange={(e) => { const t = e.target.value.replace(',', '.'); if (!re.test(t)) return; setText(t); onChange(parseNum(t)); }} />
      {error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function TextField({ label, value, onChange, placeholder, type = 'text', hint, error, area }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; hint?: string; error?: string; area?: boolean;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {area ? <textarea className="ta" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        : <input className={'in' + (error ? ' bad' : '')} type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
      {error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function SelectField<T extends string | number>({ label, value, onChange, options, placeholder, hint }: {
  label: string; value: T | null; onChange: (v: T) => void; options: { value: T; label: string }[]; placeholder?: string; hint?: string;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      <select className="sel" value={value === null ? '' : String(value)} onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value); if (o) onChange(o.value);
      }}>
        {placeholder !== undefined && <option value="" disabled>{placeholder}</option>}
        {options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
      </select>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, full, label }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; tone?: 'neg' | 'amb' | 'blu' }[]; full?: boolean; label?: string;
}) {
  return (
    <div className="field">
      {label && <label>{label}</label>}
      <div className={'seg' + (full ? ' full' : '')} role="group" aria-label={label}>
        {options.map((o) => (
          <button type="button" key={o.value} className={(value === o.value ? 'on ' : '') + (o.tone || '')} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- sections
export type SecStatus = 'complete' | 'partial' | 'empty' | 'error' | 'optional';
const STATUS_BADGE: Record<SecStatus, [string, string]> = {
  complete: ['good', 'ครบแล้ว'], partial: ['warn', 'ต้องเพิ่มข้อมูล'], empty: ['', 'ยังว่าง'], error: ['bad', 'ต้องแก้ไข'], optional: ['blue', 'ไม่บังคับ'],
};
export function Section({ id, letter, title, subtitle, status, open, onToggle, children }: {
  id?: string; letter: string; title: string; subtitle?: string; status: SecStatus; open: boolean; onToggle: () => void; children: ReactNode;
}) {
  const [cls, txt] = STATUS_BADGE[status];
  const badge = (c: string) => (
    <span className={`badge ${cls} ${c}`}>{status === 'complete' && <Icon n="check" s />}{status === 'error' && <Icon n="alert" s />}{txt}</span>
  );
  return (
    <section id={id} data-s={status} className={'card sec' + (open ? ' open' : '')}>
      <button type="button" className="sec-h" onClick={onToggle} aria-expanded={open}>
        <span className="sec-letter" data-s={status}>{status === 'complete' ? <Icon n="check" s /> : status === 'error' ? <Icon n="alert" s /> : letter}</span>
        <span className="grow"><span className="t">{title}</span>{subtitle && <span className="s">{subtitle}</span>}{badge('sec-badge sec-badge-m')}</span>
        {badge('sec-badge-d')}
        <span className="chev"><Icon n="chev" /></span>
      </button>
      {open && <div className="sec-body">{children}</div>}
    </section>
  );
}

/** Horizontally scrollable tab list with edge fades/arrows that show when more tabs are off-screen. */
export function ScrollTabs<T extends string>({ tabs, value, onChange, label }: { tabs: { key: T; label: string }[]; value: T; onChange: (k: T) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ l: false, r: false });
  const measure = useCallback(() => {
    const el = ref.current; if (!el) return;
    setEdge({ l: el.scrollLeft > 4, r: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    measure();
    const el = ref.current; if (!el) return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el); window.addEventListener('resize', measure);
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
  }, [measure]);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && ref.current) { const c = ref.current; c.scrollTo({ left: el.offsetLeft - (c.clientWidth - el.offsetWidth) / 2, behavior: 'smooth' }); }
  }, [value]);
  const onKey = (e: _KE) => {
    const i = tabs.findIndex((t) => t.key === value);
    if (e.key === 'ArrowRight') onChange(tabs[(i + 1) % tabs.length].key);
    else if (e.key === 'ArrowLeft') onChange(tabs[(i - 1 + tabs.length) % tabs.length].key);
  };
  return (
    <div className={'tabs-wrap no-print' + (edge.l ? ' can-l' : '') + (edge.r ? ' can-r' : '')}>
      <span className="tabs-arrow l" aria-hidden="true"><Icon n="chev" /></span>
      <div className="tabs-scroll" role="tablist" aria-label={label} ref={ref} onScroll={measure} onKeyDown={onKey}>
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={value === t.key} tabIndex={value === t.key ? 0 : -1} className={'tab' + (value === t.key ? ' on' : '')} onClick={() => onChange(t.key)}>{t.label}</button>
        ))}
      </div>
      <span className="tabs-arrow r" aria-hidden="true"><Icon n="chev" /></span>
    </div>
  );
}

export function EmptyState({ icon, title, children, actions }: { icon: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="card empty"><div className="eic"><Icon n={icon} /></div><div className="h-md">{title}</div>{children && <p>{children}</p>}{actions && <div className="row" style={{ justifyContent: 'center' }}>{actions}</div>}</div>
  );
}

export function SkeletonCards({ n = 3 }: { n?: number }) {
  return (
    <div className="stack" role="status" aria-label="กำลังโหลด">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card pad stack"><div className="skel" style={{ height: 20, width: '55%' }} /><div className="skel" style={{ height: 13, width: '35%' }} /><div className="grid g2"><div className="skel" style={{ height: 96 }} /><div className="skel" style={{ height: 96 }} /></div></div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- data viz
export function ProbBar({ parts, small }: { parts: { label: string; p: number; color: string }[]; small?: boolean }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className={'pbar' + (small ? ' sm' : '')} role="img" aria-label={parts.map((x) => `${x.label} ${(x.p * 100).toFixed(1)}%`).join(', ')}>
        {parts.map((x) => <i key={x.label} style={{ width: `${Math.max(0, x.p) * 100}%`, background: x.color }} />)}
      </div>
      <div className="legend">
        {parts.map((x) => <span key={x.label} style={{ ['--c' as string]: x.color }}>{x.label} <b className="mono" style={{ color: 'var(--text)' }}>{(x.p * 100).toFixed(1)}%</b></span>)}
      </div>
    </div>
  );
}

export function Ring({ value, label, color = 'var(--accent)', size = 112, text }: { value: number; label: string; color?: string; size?: number; text?: string }) {
  const r = size / 2 - 9, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, value));
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={`${label} ${(v * 100).toFixed(0)}%`}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="8" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${c * v} ${c}`} style={{ filter: `drop-shadow(0 0 6px ${color})`, transition: 'stroke-dasharray .6s' }} />
      </svg>
      <div className="c"><b>{text ?? `${(v * 100).toFixed(0)}%`}</b><small>{label}</small></div>
    </div>
  );
}

export function Compare({ label, l, r, fmt = (x) => x.toFixed(2), max }: { label: string; l: number | null; r: number | null; fmt?: (x: number) => string; max?: number }) {
  const m = max ?? Math.max(l ?? 0, r ?? 0, 1e-9);
  const w = (x: number | null) => (x === null ? 0 : Math.max(0, Math.min(100, (x / m) * 100)));
  return (
    <div className="cmp">
      <div className="cs l"><b>{l === null ? '–' : fmt(l)}</b><div className="track"><i style={{ width: `${w(l)}%`, background: 'var(--accent)' }} /></div></div>
      <div className="mid">{label}</div>
      <div className="cs"><b>{r === null ? '–' : fmt(r)}</b><div className="track"><i style={{ width: `${w(r)}%`, background: 'var(--blue)' }} /></div></div>
    </div>
  );
}

export const Stat = ({ k, v, d, tone, big }: { k: string; v: ReactNode; d?: ReactNode; tone?: 'good' | 'bad' | 'warn'; big?: boolean }) => (
  <div className={'stat' + (big ? ' big' : '')}><div className="k">{k}</div><div className={'v ' + (tone || '')}>{v}</div>{d && <div className="d">{d}</div>}</div>
);

export function Callout({ tone, children, icon }: { tone?: 'warn' | 'bad' | 'good'; children: ReactNode; icon?: string }) {
  return <div className={'callout ' + (tone || '')} role={tone === 'bad' ? 'alert' : undefined}><Icon n={icon || (tone === 'good' ? 'check' : tone ? 'alert' : 'info')} /><div style={{ flex: 1, minWidth: 0 }}>{children}</div></div>;
}

export const TIER_CLASS: Record<string, string> = { 'STRONG VALUE': 't3', 'MODERATE VALUE': 't2', 'LOW VALUE': 't1', 'NO BET': 't0', 'INSUFFICIENT DATA': 't0' };
export const TIER_GLYPH: Record<string, string> = { 'STRONG VALUE': '▲▲▲', 'MODERATE VALUE': '▲▲', 'LOW VALUE': '▲', 'NO BET': '⊘', 'INSUFFICIENT DATA': '?' };
export const TIER_NOTE: Record<string, string> = TIER_NOTE_TH;
export const tierText = (tier: string) => (TIER_TH as Record<string, string>)[tier] ?? tier;
export const TierBadge = ({ tier }: { tier: string }) => <span className={'tier ' + TIER_CLASS[tier]}><span className="g" aria-hidden="true">{TIER_GLYPH[tier]}</span>{tierText(tier)}</span>;
export const TierChip = ({ tier }: { tier: string }) => <span className={'tierchip ' + TIER_CLASS[tier]}><span aria-hidden="true">{TIER_GLYPH[tier]}</span>{tierText(tier)}</span>;

export function Spinner({ label }: { label?: string }) {
  return <div className="row muted" role="status"><div className="spin" /> {label || 'กำลังโหลด…'}</div>;
}

export const sgn = (x: number, d = 1) => `${x >= 0 ? '+' : ''}${x.toFixed(d)}`;
export const money = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}`;
