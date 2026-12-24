/** Additional markets read from the SAME score matrix as every other probability (so they are mutually consistent). */
export interface Extras {
  home: number; draw: number; away: number;
  dc: { homeDraw: number; homeAway: number; drawAway: number };
  dnb: { home: number; away: number };
  cleanSheet: { home: number; away: number };
  teamOver05: { home: number; away: number }; teamOver15: { home: number; away: number };
  winBy: { home1: number; home2: number; home3plus: number; away1: number; away2: number; away3plus: number };
  over: Record<number, number>;
}
export function extraMarkets(m: number[][]): Extras {
  let home = 0, draw = 0, away = 0, csH = 0, csA = 0;
  const tH = [0, 0, 0], tA = [0, 0, 0]; // P(goals = 0), P(goals = 1), rest
  const w = { h1: 0, h2: 0, h3: 0, a1: 0, a2: 0, a3: 0 };
  const over: Record<number, number> = { 1.5: 0, 2.5: 0, 3.5: 0 };
  for (let i = 0; i < m.length; i++) for (let j = 0; j < m[i].length; j++) {
    const p = m[i][j];
    if (i > j) home += p; else if (i === j) draw += p; else away += p;
    if (j === 0) csH += p; if (i === 0) csA += p;
    tH[Math.min(i, 2)] += p; tA[Math.min(j, 2)] += p;
    const d = i - j;
    if (d === 1) w.h1 += p; else if (d === 2) w.h2 += p; else if (d >= 3) w.h3 += p; else if (d === -1) w.a1 += p; else if (d === -2) w.a2 += p; else if (d <= -3) w.a3 += p;
    for (const l of [1.5, 2.5, 3.5]) if (i + j > l) over[l] += p;
  }
  const n = home + draw + away || 1;
  return {
    home: home / n, draw: draw / n, away: away / n,
    dc: { homeDraw: (home + draw) / n, homeAway: (home + away) / n, drawAway: (draw + away) / n },
    dnb: { home: home / (home + away || 1), away: away / (home + away || 1) },
    cleanSheet: { home: csH / n, away: csA / n },
    teamOver05: { home: 1 - tH[0] / n, away: 1 - tA[0] / n }, teamOver15: { home: 1 - (tH[0] + tH[1]) / n, away: 1 - (tA[0] + tA[1]) / n },
    winBy: { home1: w.h1 / n, home2: w.h2 / n, home3plus: w.h3 / n, away1: w.a1 / n, away2: w.a2 / n, away3plus: w.a3 / n },
    over: { 1.5: over[1.5] / n, 2.5: over[2.5] / n, 3.5: over[3.5] / n },
  };
}
