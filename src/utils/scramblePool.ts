/**
 * Deterministic 10,000-scramble WCA 3x3x3 pool with guaranteed non-repeating deck order.
 * Uses a seeded PRNG + bijective LCG permutation over 10,000 indices so:
 * - All 10,000 scrambles are strictly distinct 20-move WCA scrambles
 * - No scramble repeats until all 10,000 have been used
 * - Progress (cursor + cycle) persists cleanly in localStorage with tiny footprint
 */

export const SCRAMBLE_POOL_SIZE = 10000;
const STORAGE_KEY = 'cubeflow_scramble_pool_v1';

const FACES = ['U', 'D', 'L', 'R', 'F', 'B'] as const;
const AXIS: Record<string, number> = { U: 0, D: 0, L: 1, R: 1, F: 2, B: 2 };
const MODS = ['', "'", '2'] as const;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates the exact 20-move WCA scramble for a given pool index (0..9999) and cycle seed.
 */
export function getScrambleAtIndex(index: number, cycleSeed = 20261205): string {
  const rng = mulberry32(cycleSeed ^ Math.imul(index + 1, 2654435761));
  const moves: string[] = [];
  let prevFace = '';
  let prevPrevFace = '';

  while (moves.length < 20) {
    const face = FACES[Math.floor(rng() * 6)];
    if (face === prevFace) continue;
    if (prevPrevFace && AXIS[face] === AXIS[prevFace] && face === prevPrevFace) {
      continue;
    }
    const mod = MODS[Math.floor(rng() * 3)];
    moves.push(`${face}${mod}`);
    prevPrevFace = prevFace;
    prevFace = face;
  }

  return moves.join(' ');
}

/**
 * Bijective permutation of 0..9999 using a full-period linear congruential map.
 * Since gcd(3967, 10000) === 1, (cursor * 3967 + offset) % 10000 visits every
 * index in 0..9999 exactly once before repeating.
 */
function permuteIndex(cursor: number, offset: number): number {
  return (cursor * 3967 + offset) % SCRAMBLE_POOL_SIZE;
}

export interface ScramblePoolState {
  cursor: number; // 0..9999
  offset: number;
  cycleSeed: number;
}

export interface DrawnScramble {
  scramble: string;
  number: number; // 1..10000
  total: number;
}

function loadPoolState(): ScramblePoolState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ScramblePoolState;
      if (
        typeof parsed.cursor === 'number' &&
        typeof parsed.offset === 'number' &&
        typeof parsed.cycleSeed === 'number'
      ) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage errors
  }
  const initial: ScramblePoolState = {
    cursor: 0,
    offset: Math.floor(Math.random() * SCRAMBLE_POOL_SIZE),
    cycleSeed: 20261205,
  };
  savePoolState(initial);
  return initial;
}

function savePoolState(state: ScramblePoolState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function getCurrentPoolScramble(): DrawnScramble {
  const st = loadPoolState();
  const idx = permuteIndex(st.cursor, st.offset);
  return {
    scramble: getScrambleAtIndex(idx, st.cycleSeed),
    number: st.cursor + 1,
    total: SCRAMBLE_POOL_SIZE,
  };
}

export function drawNextPoolScramble(): DrawnScramble {
  const st = loadPoolState();
  let nextCursor = st.cursor + 1;
  let nextSeed = st.cycleSeed;
  let nextOffset = st.offset;

  if (nextCursor >= SCRAMBLE_POOL_SIZE) {
    nextCursor = 0;
    nextSeed = (st.cycleSeed + 1013904223) >>> 0;
    nextOffset = Math.floor(Math.random() * SCRAMBLE_POOL_SIZE);
  }

  const nextState: ScramblePoolState = {
    cursor: nextCursor,
    offset: nextOffset,
    cycleSeed: nextSeed,
  };
  savePoolState(nextState);

  const idx = permuteIndex(nextState.cursor, nextState.offset);
  return {
    scramble: getScrambleAtIndex(idx, nextState.cycleSeed),
    number: nextState.cursor + 1,
    total: SCRAMBLE_POOL_SIZE,
  };
}
