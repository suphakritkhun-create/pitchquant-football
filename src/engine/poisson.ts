/** Poisson / Dixon-Coles score model. */

export function pmfArray(lambda: number, n: number): number[] {
  const out = new Array<number>(n + 1);
  let p = Math.exp(-lambda);
  out[0] = p;
  for (let k = 1; k <= n; k++) {
    p = (p * lambda) / k;
    out[k] = p;
  }
  return out;
}

export function poissonPmf(k: number, lambda: number): number {
  return pmfArray(lambda, k)[k];
}

function tau(i: number, j: number, lh: number, la: number, rho: number): number {
  if (i === 0 && j === 0) return Math.max(0, 1 - lh * la * rho);
  if (i === 0 && j === 1) return Math.max(0, 1 + lh * rho);
  if (i === 1 && j === 0) return Math.max(0, 1 + la * rho);
  if (i === 1 && j === 1) return Math.max(0, 1 - rho);
  return 1;
}

/**
 * Joint score matrix m[homeGoals][awayGoals]. Independent Poisson with an optional
 * Dixon-Coles low-score correction (rho), truncated at maxGoals and renormalised to sum to 1.
 */
export function scoreMatrix(lh: number, la: number, rho = 0, maxGoals = 12): number[][] {
  const ph = pmfArray(Math.max(lh, 1e-6), maxGoals);
  const pa = pmfArray(Math.max(la, 1e-6), maxGoals);
  const m: number[][] = [];
  let sum = 0;
  for (let i = 0; i <= maxGoals; i++) {
    const row: number[] = [];
    for (let j = 0; j <= maxGoals; j++) {
      let p = ph[i] * pa[j];
      if (rho) p *= tau(i, j, lh, la, rho);
      row.push(p);
      sum += p;
    }
    m.push(row);
  }
  for (const row of m) for (let j = 0; j < row.length; j++) row[j] /= sum;
  return m;
}

export function outcome1x2(m: number[][]): { home: number; draw: number; away: number } {
  let home = 0, draw = 0, away = 0;
  for (let i = 0; i < m.length; i++)
    for (let j = 0; j < m[i].length; j++) {
      if (i > j) home += m[i][j];
      else if (i === j) draw += m[i][j];
      else away += m[i][j];
    }
  return { home, draw, away };
}

export function bttsProb(m: number[][]): number {
  let p = 0;
  for (let i = 1; i < m.length; i++) for (let j = 1; j < m[i].length; j++) p += m[i][j];
  return p;
}

/** Distribution of total goals for 0..upTo-1, with the last bucket meaning "upTo or more". */
export function totalDistribution(m: number[][], upTo = 8): number[] {
  const out = new Array<number>(upTo + 1).fill(0);
  for (let i = 0; i < m.length; i++)
    for (let j = 0; j < m[i].length; j++) out[Math.min(i + j, upTo)] += m[i][j];
  return out;
}

export function topScores(m: number[][], k = 5): { home: number; away: number; p: number }[] {
  const all: { home: number; away: number; p: number }[] = [];
  for (let i = 0; i < m.length; i++) for (let j = 0; j < m[i].length; j++) all.push({ home: i, away: j, p: m[i][j] });
  return all.sort((a, b) => b.p - a.p).slice(0, k);
}
