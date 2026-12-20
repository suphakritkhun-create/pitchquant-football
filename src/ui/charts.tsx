/** Small dependency-free SVG charts. Responsive via viewBox; colours come from CSS variables. */
const W = 640, H = 240, M = { t: 14, r: 14, b: 30, l: 46 };

function niceStep(raw: number): number {
  const mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}
function niceRange(min: number, max: number): [number, number] {
  if (min === max) { min -= 1; max += 1; }
  const step = niceStep((max - min) / 4);
  return [Math.floor(min / step + 1e-9) * step, Math.ceil(max / step - 1e-9) * step];
}
const ticks = (lo: number, hi: number, n = 4) => {
  const step = niceStep((hi - lo) / n);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
};
const fmtTick = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2).replace(/\.?0+$/, '') || '0');

export function LineChart({ data, label, zero = true, fmt = fmtTick }: { data: { x: string; y: number }[]; label: string; zero?: boolean; fmt?: (v: number) => string }) {
  if (!data.length) return <Empty />;
  const ys = data.map((d) => d.y);
  const [lo, hi] = niceRange(Math.min(...ys, zero ? 0 : Infinity), Math.max(...ys, zero ? 0 : -Infinity));
  const ix = (i: number) => M.l + (data.length === 1 ? (W - M.l - M.r) / 2 : (i / (data.length - 1)) * (W - M.l - M.r));
  const iy = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * (H - M.t - M.b);
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${ix(i).toFixed(1)},${iy(d.y).toFixed(1)}`).join(' ');
  const area = `${path} L${ix(data.length - 1)},${iy(Math.max(lo, 0))} L${ix(0)},${iy(Math.max(lo, 0))} Z`;
  const last = data[data.length - 1];
  const every = Math.ceil(data.length / 6);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <defs><linearGradient id="lg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".35" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
      {ticks(lo, hi).map((t) => <g key={t}><line className="grid" x1={M.l} x2={W - M.r} y1={iy(t)} y2={iy(t)} /><text x={M.l - 8} y={iy(t) + 4} textAnchor="end">{fmt(t)}</text></g>)}
      {lo < 0 && hi > 0 && <line className="axis" x1={M.l} x2={W - M.r} y1={iy(0)} y2={iy(0)} strokeDasharray="4 4" />}
      <path d={area} fill="url(#lg1)" />
      <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 6px var(--accent))' }} />
      {data.map((d, i) => ((i % every === 0 && data.length - 1 - i >= every / 2) || i === data.length - 1) && <text key={i} x={ix(i)} y={H - 8} textAnchor="middle">{d.x}</text>)}
      <circle cx={ix(data.length - 1)} cy={iy(last.y)} r="4.5" fill="var(--accent)" />
      <text x={ix(data.length - 1)} y={iy(last.y) - 10} textAnchor="end" style={{ fill: 'var(--text)', fontWeight: 700 }}>{fmt(last.y)}</text>
    </svg>
  );
}

export function BarChart({ data, label, fmt = fmtTick, signed = true, max }: { data: { x: string; y: number; sub?: string; color?: string }[]; label: string; fmt?: (v: number) => string; signed?: boolean; max?: number }) {
  if (!data.length) return <Empty />;
  const ys = data.map((d) => d.y);
  const [lo, hi] = max !== undefined ? [0, max] : niceRange(Math.min(...ys, 0), Math.max(...ys, 0));
  const iy = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * (H - M.t - M.b);
  const bw = (W - M.l - M.r) / data.length;
  const every = Math.ceil(data.length / 10);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {ticks(lo, hi).map((t) => <g key={t}><line className="grid" x1={M.l} x2={W - M.r} y1={iy(t)} y2={iy(t)} /><text x={M.l - 8} y={iy(t) + 4} textAnchor="end">{fmt(t)}</text></g>)}
      {lo < 0 && <line className="axis" x1={M.l} x2={W - M.r} y1={iy(0)} y2={iy(0)} />}
      {data.map((d, i) => {
        const x = M.l + i * bw + bw * 0.15, w = Math.max(3, bw * 0.7), y0 = iy(0), y1 = iy(d.y);
        const col = d.color ? d.color : !signed ? 'var(--accent)' : d.y >= 0 ? 'var(--good)' : 'var(--bad)';
        return (
          <g key={i}>
            <rect x={x} y={Math.min(y0, y1)} width={w} height={Math.max(1.5, Math.abs(y1 - y0))} rx="3" fill={col} opacity=".9"><title>{`${d.x}: ${fmt(d.y)}${d.sub ? ' · ' + d.sub : ''}`}</title></rect>
            {(i % every === 0) && <text x={x + w / 2} y={H - 8} textAnchor="middle">{d.x}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function GroupedBars({ data, label, a, b }: { data: { x: string; a: number | null; b: number | null; n: number }[]; label: string; a: string; b: string }) {
  if (!data.length) return <Empty />;
  const bw = (W - M.l - M.r) / data.length;
  const iy = (v: number) => M.t + (1 - v) * (H - M.t - M.b);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {ticks(0, 1).map((t) => <g key={t}><line className="grid" x1={M.l} x2={W - M.r} y1={iy(t)} y2={iy(t)} /><text x={M.l - 8} y={iy(t) + 4} textAnchor="end">{(t * 100).toFixed(0)}%</text></g>)}
        {data.map((d, i) => {
          const x = M.l + i * bw + bw * 0.14, w = bw * 0.36;
          return (
            <g key={i}>
              {d.a !== null && <rect x={x} y={iy(d.a)} width={w} height={iy(0) - iy(d.a)} rx="3" fill="var(--blue)"><title>{`${a}: ${(d.a * 100).toFixed(1)}%`}</title></rect>}
              {d.b !== null && <rect x={x + w + 3} y={iy(d.b)} width={w} height={iy(0) - iy(d.b)} rx="3" fill="var(--accent)"><title>{`${b}: ${(d.b * 100).toFixed(1)}%`}</title></rect>}
              <text x={M.l + i * bw + bw / 2} y={H - 14} textAnchor="middle">{d.x}</text>
              <text x={M.l + i * bw + bw / 2} y={H - 2} textAnchor="middle" style={{ fill: 'var(--dim)' }}>n={d.n}</text>
            </g>
          );
        })}
      </svg>
      <div className="legend"><span style={{ ['--c' as string]: 'var(--blue)' }}>{a}</span><span style={{ ['--c' as string]: 'var(--accent)' }}>{b}</span></div>
    </div>
  );
}

export function CalibrationChart({ bins }: { bins: { lo: number; hi: number; n: number; avgPred: number; avgObs: number }[] }) {
  const S = 280, P = 34;
  const sx = (v: number) => P + v * (S - P - 12), sy = (v: number) => S - P - v * (S - P - 12);
  if (!bins.length) return <Empty />;
  const maxN = Math.max(...bins.map((b) => b.n));
  return (
    <svg className="chart" viewBox={`0 0 ${S} ${S}`} style={{ maxWidth: 360, margin: '0 auto' }} role="img" aria-label="การปรับเทียบ: ค่าที่ทำนายเทียบกับผลจริง">
      {ticks(0, 1).map((t) => <g key={t}><line className="grid" x1={sx(0)} x2={sx(1)} y1={sy(t)} y2={sy(t)} /><line className="grid" y1={sy(0)} y2={sy(1)} x1={sx(t)} x2={sx(t)} /><text x={sx(0) - 6} y={sy(t) + 4} textAnchor="end">{(t * 100).toFixed(0)}</text><text x={sx(t)} y={S - P + 16} textAnchor="middle">{(t * 100).toFixed(0)}</text></g>)}
      <line x1={sx(0)} y1={sy(0)} x2={sx(1)} y2={sy(1)} stroke="var(--dim)" strokeDasharray="4 4" />
      {bins.map((b) => <circle key={b.lo} cx={sx(b.avgPred)} cy={sy(b.avgObs)} r={4 + 8 * (b.n / maxN)} fill="var(--accent)" opacity=".75" stroke="var(--bg0)"><title>{`ทำนาย ${(b.avgPred * 100).toFixed(1)}% → ผลจริง ${(b.avgObs * 100).toFixed(1)}% (n=${b.n})`}</title></circle>)}
      <text x={S / 2} y={S - 2} textAnchor="middle">ความน่าจะเป็นที่ทำนาย (%)</text>
      <text x={10} y={S / 2} transform={`rotate(-90 10 ${S / 2})`} textAnchor="middle">สัดส่วนที่เกิดขึ้นจริง (%)</text>
    </svg>
  );
}

export function GoalDist({ dist, line }: { dist: number[]; line?: number }) {
  const max = Math.max(...dist);
  const bw = (W - M.l - M.r) / dist.length;
  const iy = (v: number) => M.t + (1 - v / (max * 1.15)) * (H - M.t - M.b);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="การกระจายความน่าจะเป็นของประตูรวม">
      {ticks(0, max * 1.15, 3).map((t) => <g key={t}><line className="grid" x1={M.l} x2={W - M.r} y1={iy(t)} y2={iy(t)} /><text x={M.l - 8} y={iy(t) + 4} textAnchor="end">{(t * 100).toFixed(0)}%</text></g>)}
      {dist.map((p, i) => {
        const x = M.l + i * bw + bw * 0.12, w = bw * 0.76;
        const over = line !== undefined && i > line;
        return (
          <g key={i}>
            <rect x={x} y={iy(p)} width={w} height={iy(0) - iy(p)} rx="4" fill={line === undefined ? 'var(--accent)' : over ? 'var(--accent)' : 'var(--accent2)'} opacity=".88"><title>{`${i === dist.length - 1 ? i + '+' : i} ประตู: ${(p * 100).toFixed(1)}%`}</title></rect>
            <text x={x + w / 2} y={H - 8} textAnchor="middle">{i === dist.length - 1 ? `${i}+` : i}</text>
          </g>
        );
      })}
      {line !== undefined && <text x={W - M.r} y={M.t + 8} textAnchor="end" style={{ fill: 'var(--text)' }}><tspan style={{ fill: 'var(--accent2)' }}>■</tspan> ต่ำ {line} · <tspan style={{ fill: 'var(--accent)' }}>■</tspan> สูง {line}</text>}
    </svg>
  );
}

function Empty() {
  return <div className="empty" style={{ padding: 28 }}>ยังไม่มีข้อมูลที่ตัดสินผลแล้วสำหรับแสดงกราฟ</div>;
}
