import { emptyH2H, emptyTeam } from './stats';
import type { MatchInput } from './types';

export const emptyInput = (): MatchInput => ({
  info: { home: '', away: '', league: '', date: '', time: '', status: 'upcoming', notes: '' },
  homeStats: emptyTeam(),
  awayStats: emptyTeam(),
  h2h: emptyH2H(),
  ah: {
    format: 'decimal',
    opening: { line: null, favorite: 'home', favOdds: null, dogOdds: null },
    current: { line: null, favorite: 'home', favOdds: null, dogOdds: null },
  },
  ou: { format: 'decimal', opening: { line: null, over: null, under: null }, current: { line: null, over: null, under: null } },
  x2: { format: 'decimal', opening: { home: null, draw: null, away: null }, current: { home: null, draw: null, away: null } },
  extra: { injuries: '', suspensions: '', lineups: '', motivation: '', congestion: '', restDays: '', weather: '', tactics: '', managerChanges: '', other: '' },
});
