/**
 * In-memory 10,000-scramble non-repeating WCA 3x3x3 and 2x2x2 scramble generators.
 * Uses bijective full-period permutations over 10,000 distinct scrambles
 * without writing any scramble pool state to localStorage.
 */

import type { PuzzleEvent } from '../types/cube';

export const SCRAMBLE_POOL_SIZE = 10000;

const FACES_3X3 = ['U', 'D', 'L', 'R', 'F', 'B'] as const;
const FACES_2X2 = ['U', 'R', 'F'] as const;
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
    const face = FACES_3X3[Math.floor(rng() * 6)];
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

export function get2x2ScrambleAtIndex(index: number, cycleSeed = 20261226): string {
  const rng = mulberry32(cycleSeed ^ Math.imul(index + 1, 2246822519));
  const targetLen = 9 + Math.floor(rng() * 3); // 9–11 WCA-style U/R/F moves
  const moves: string[] = [];
  let prevFace = '';

  while (moves.length < targetLen) {
    const face = FACES_2X2[Math.floor(rng() * 3)];
    if (face === prevFace) continue;
    const mod = MODS[Math.floor(rng() * 3)];
    moves.push(`${face}${mod}`);
    prevFace = face;
  }

  return moves.join(' ');
}

let cursor3 = 0;
let offset3 = Math.floor(Math.random() * SCRAMBLE_POOL_SIZE);
let cycleSeed3 = (20261205 ^ Date.now()) >>> 0;

let cursor2 = 0;
let offset2 = Math.floor(Math.random() * SCRAMBLE_POOL_SIZE);
let cycleSeed2 = (20261226 ^ (Date.now() + 7919)) >>> 0;

export function drawNextWcaScramble(event: PuzzleEvent = '3x3'): string {
  if (event === '2x2') {
    const idx = (cursor2 * 4001 + offset2) % SCRAMBLE_POOL_SIZE;
    const scramble = get2x2ScrambleAtIndex(idx, cycleSeed2);
    cursor2++;
    if (cursor2 >= SCRAMBLE_POOL_SIZE) {
      cursor2 = 0;
      cycleSeed2 = (cycleSeed2 + 1013904223) >>> 0;
      offset2 = Math.floor(Math.random() * SCRAMBLE_POOL_SIZE);
    }
    return scramble;
  }

  const idx = (cursor3 * 3967 + offset3) % SCRAMBLE_POOL_SIZE;
  const scramble = getScrambleAtIndex(idx, cycleSeed3);
  cursor3++;
  if (cursor3 >= SCRAMBLE_POOL_SIZE) {
    cursor3 = 0;
    cycleSeed3 = (cycleSeed3 + 1013904223) >>> 0;
    offset3 = Math.floor(Math.random() * SCRAMBLE_POOL_SIZE);
  }
  return scramble;
}
