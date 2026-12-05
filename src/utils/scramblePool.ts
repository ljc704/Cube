/**
 * In-memory 10,000-scramble non-repeating WCA 3x3x3 generator.
 * Uses a bijective full-period permutation over 10,000 distinct 20-move scrambles
 * without writing any scramble pool state to localStorage.
 */

export const SCRAMBLE_POOL_SIZE = 10000;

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

let cursor = 0;
let offset = Math.floor(Math.random() * SCRAMBLE_POOL_SIZE);
let cycleSeed = (20261205 ^ Date.now()) >>> 0;

export function drawNextWcaScramble(): string {
  const idx = (cursor * 3967 + offset) % SCRAMBLE_POOL_SIZE;
  const scramble = getScrambleAtIndex(idx, cycleSeed);
  cursor++;
  if (cursor >= SCRAMBLE_POOL_SIZE) {
    cursor = 0;
    cycleSeed = (cycleSeed + 1013904223) >>> 0;
    offset = Math.floor(Math.random() * SCRAMBLE_POOL_SIZE);
  }
  return scramble;
}
