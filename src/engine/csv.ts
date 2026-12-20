import { betProfit, type PredictionRecord } from './settlement';

const recNet = (r: PredictionRecord) => betProfit(r.bets.ah) + betProfit(r.bets.ou);
const q = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCsv(list: PredictionRecord[]): string {
  const head = ['id', 'date', 'time', 'league', 'home', 'away', 'status', 'score', 'demo', 'draft', 'recommendation',
    'ah_pick', 'ah_odds', 'ah_est_prob', 'ah_ev', 'ah_confidence', 'ah_result', 'ah_stake', 'ah_profit',
    'ou_pick', 'ou_odds', 'ou_est_prob', 'ou_ev', 'ou_confidence', 'ou_result', 'ou_stake', 'ou_profit', 'net_profit'];
  const rows = list.map((r) => {
    const i = r.input.info, a = r.analysis, ah = a?.ah, ou = a?.ou;
    return [r.id, i.date, i.time, i.league, i.home, i.away, i.status, r.score.home !== null ? `${r.score.home}-${r.score.away}` : '', r.isDemo ? 'yes' : '', a ? '' : 'yes', a?.final.tier ?? '',
      ah ? `${ah.team} ${ah.hcpLabel}` : '', ah?.odds.toFixed(3) ?? '', ah ? ah.effProb.toFixed(4) : '', ah ? ah.ev.toFixed(4) : '', ah ? ah.confidence.toFixed(1) : '', r.bets.ah?.status ?? '', r.bets.ah?.stake ?? '', r.bets.ah ? betProfit(r.bets.ah).toFixed(3) : '',
      ou ? `${ou.side} ${ou.line}` : '', ou?.odds.toFixed(3) ?? '', ou ? ou.effProb.toFixed(4) : '', ou ? ou.ev.toFixed(4) : '', ou ? ou.confidence.toFixed(1) : '', r.bets.ou?.status ?? '', r.bets.ou?.stake ?? '', r.bets.ou ? betProfit(r.bets.ou).toFixed(3) : '', recNet(r).toFixed(3)];
  });
  return [head, ...rows].map((r) => r.map(q).join(',')).join('\n');
}
