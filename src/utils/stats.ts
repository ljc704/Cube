import type { SolveRecord } from '../types/cube';

export function getEffectiveTime(solve: SolveRecord): number | null {
  if (solve.penalty === 'DNF') return null;
  if (solve.penalty === '+2') return solve.timeMs + 2000;
  return solve.timeMs;
}

export function formatTime(ms: number | null | undefined, showDNF = true): string {
  if (ms === null || ms === undefined) return showDNF ? 'DNF' : '—';
  if (!Number.isFinite(ms) || ms < 0) return '—';

  const totalCentis = Math.floor(ms / 10);
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);

  const centisStr = String(centis).padStart(2, '0');
  if (minutes > 0) {
    return `${minutes}:${String(seconds).padStart(2, '0')}.${centisStr}`;
  }
  return `${seconds}.${centisStr}`;
}

export function formatSolveDisplay(solve: SolveRecord): string {
  if (solve.penalty === 'DNF') return 'DNF';
  const eff = getEffectiveTime(solve);
  const base = formatTime(eff);
  return solve.penalty === '+2' ? `${base}+` : base;
}

/**
 * WCA trimmed average (AoN):
 * Drops the best ceil(N * 0.05) and worst ceil(N * 0.05) solves.
 * For N=5 or N=12, trims 1 best and 1 worst.
 * If more than `trim` DNFs exist in the window, returns null (DNF).
 */
export function calculateAoN(solves: SolveRecord[], n: number): number | null | undefined {
  if (solves.length < n) return undefined;
  const window = solves.slice(0, n);
  const trim = Math.max(1, Math.ceil(n * 0.05));

  const values = window.map((s) => {
    const t = getEffectiveTime(s);
    return t === null ? Infinity : t;
  });

  const dnfCount = values.filter((v) => !Number.isFinite(v)).length;
  if (dnfCount > trim) return null; // DNF average

  values.sort((a, b) => a - b);
  const middle = values.slice(trim, values.length - trim);
  const sum = middle.reduce((acc, v) => acc + v, 0);
  return sum / middle.length;
}

export interface SessionStats {
  count: number;
  validCount: number;
  dnfCount: number;
  bestSingle: number | null;
  worstSingle: number | null;
  mean: number | null;
  currentAo5: number | null | undefined;
  bestAo5: number | null | undefined;
  currentAo12: number | null | undefined;
  bestAo12: number | null | undefined;
}

/**
 * Solves array is ordered newest-first (index 0 is most recent).
 */
export function computeSessionStats(solves: SolveRecord[]): SessionStats {
  const count = solves.length;
  let dnfCount = 0;
  let bestSingle: number | null = null;
  let worstSingle: number | null = null;
  let sum = 0;
  let validCount = 0;

  for (const s of solves) {
    const t = getEffectiveTime(s);
    if (t === null) {
      dnfCount++;
    } else {
      validCount++;
      sum += t;
      if (bestSingle === null || t < bestSingle) bestSingle = t;
      if (worstSingle === null || t > worstSingle) worstSingle = t;
    }
  }

  const mean = validCount > 0 ? sum / validCount : null;
  const currentAo5 = calculateAoN(solves, 5);
  const currentAo12 = calculateAoN(solves, 12);

  let bestAo5: number | null | undefined = solves.length >= 5 ? null : undefined;
  if (solves.length >= 5) {
    for (let i = 0; i <= solves.length - 5; i++) {
      const ao = calculateAoN(solves.slice(i, i + 5), 5);
      if (ao !== null && ao !== undefined) {
        if (bestAo5 === null || bestAo5 === undefined || ao < bestAo5) {
          bestAo5 = ao;
        }
      }
    }
  }

  let bestAo12: number | null | undefined = solves.length >= 12 ? null : undefined;
  if (solves.length >= 12) {
    for (let i = 0; i <= solves.length - 12; i++) {
      const ao = calculateAoN(solves.slice(i, i + 12), 12);
      if (ao !== null && ao !== undefined) {
        if (bestAo12 === null || bestAo12 === undefined || ao < bestAo12) {
          bestAo12 = ao;
        }
      }
    }
  }

  return {
    count,
    validCount,
    dnfCount,
    bestSingle,
    worstSingle,
    mean,
    currentAo5,
    bestAo5,
    currentAo12,
    bestAo12,
  };
}
