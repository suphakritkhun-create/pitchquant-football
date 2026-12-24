// Shared domain types. Pure data – no UI or storage concerns.

export type OddsFormat = 'decimal' | 'hk' | 'malay' | 'indo' | 'american';
export type Side = 'home' | 'away';
export type MatchStatus = 'upcoming' | 'live' | 'finished';
export type Num = number | null;
export type FormLetter = 'W' | 'D' | 'L' | '';

export interface MatchInfo {
  home: string;
  away: string;
  league: string;
  /** League / cup / friendly ... free text, optional. */
  competition?: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  status: MatchStatus;
  notes: string;
}

export interface TeamStats {
  played: Num;
  wins: Num;
  draws: Num;
  losses: Num;
  gf: Num;
  ga: Num;
  /** Home record for the home team, away record for the away team. */
  venueW: Num;
  venueD: Num;
  venueL: Num;
  /** Last five results, most recent first. */
  form: FormLetter[];
  cleanSheets: Num;
  failedToScore: Num;
  shots: Num;
  shotsOnTarget: Num;
  /** Per-match averages. Optional. */
  xg: Num;
  xga: Num;
}

/** One recent match of a team, entered manually (most recent first). Every field is optional. */
export interface RecentMatch {
  date: string;
  /** Opponent name (free text, optional). */
  opponent?: string;
  /** Venue of the team being described. */
  venue: Side | '';
  gf: Num;
  ga: Num;
  /** Opponent strength on a manual 1 (weak) – 5 (strong) scale. Never invented: null when unknown. */
  opp: Num;
}
export interface RecentInput { home: RecentMatch[]; away: RecentMatch[] }

export interface H2HMatch {
  date: string;
  /** Which of the two fixture teams was at home in that historical match. */
  home: Side;
  /** Goals scored by whoever was home / away on that day. */
  hg: Num;
  ag: Num;
}
export interface H2HInput {
  played: boolean;
  matches: H2HMatch[]; // exactly five panels
}

export interface AHSide {
  line: Num; // absolute handicap given by the favourite (0, 0.25, 0.5 ...)
  favorite: Side;
  favOdds: Num; // in the market's odds format
  dogOdds: Num;
}
export interface AHInput { format: OddsFormat; opening: AHSide; current: AHSide }

export interface OUSide { line: Num; over: Num; under: Num }
export interface OUInput { format: OddsFormat; opening: OUSide; current: OUSide }

export interface X2Side { home: Num; draw: Num; away: Num }
export interface X2Input { format: OddsFormat; opening: X2Side; current: X2Side }

export interface ExtraInfo {
  injuries: string;
  suspensions: string;
  lineups: string;
  motivation: string;
  congestion: string;
  restDays: string;
  weather: string;
  tactics: string;
  managerChanges: string;
  other: string;
  rotation?: string;
  unavailable?: string;
}

export interface MatchInput {
  info: MatchInfo;
  homeStats: TeamStats;
  awayStats: TeamStats;
  h2h: H2HInput;
  ah: AHInput;
  ou: OUInput;
  x2: X2Input;
  extra: ExtraInfo;
  /** Optional last-10 lists (home team / away team). Older saved records do not have it. */
  recent?: RecentInput;
  /** Optional first-half Over/Under market (decimal odds). */
  fh?: { line: Num; over: Num; under: Num };
}

export type Outcome5 = 'win' | 'halfWin' | 'push' | 'halfLoss' | 'loss';
export interface Dist5 { win: number; halfWin: number; push: number; halfLoss: number; loss: number }

export type SettleStatus = 'PENDING' | 'WIN' | 'HALF_WIN' | 'PUSH' | 'HALF_LOSS' | 'LOSS';
export type Tier = 'STRONG VALUE' | 'MODERATE VALUE' | 'LOW VALUE' | 'NO BET' | 'INSUFFICIENT DATA';
export type Risk = 'Low' | 'Medium' | 'High';
