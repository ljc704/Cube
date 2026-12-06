/**
 * Exact 3x3x3 Rubik's Cube simulator for:
 * - Accurate OLL / PLL / F2L SVG diagrams (by inverting algorithms from a solved state)
 * - WCA 3x3 scramble generation & 2D scramble state preview
 *
 * Facelet indexing (0..53):
 *   U: 0..8   (top-left to bottom-right looking at U with B on top, F on bottom)
 *   R: 9..17  (looking at R with U on top, F on left, B on right)
 *   F: 18..26 (looking at F with U on top, L on left, R on right)
 *   D: 27..35 (looking at D with F on top, B on bottom)
 *   L: 36..44 (looking at L with U on top, B on left, F on right)
 *   B: 45..53 (looking at B with U on top, R on left, L on right)
 */

export type FaceColor = 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
export type CubeState = FaceColor[];

export const FACE_OFFSET: Record<FaceColor, number> = {
  U: 0,
  R: 9,
  F: 18,
  D: 27,
  L: 36,
  B: 45,
};

export function createSolvedCube(): CubeState {
  const faces: FaceColor[] = ['U', 'R', 'F', 'D', 'L', 'B'];
  const state: FaceColor[] = [];
  for (const f of faces) {
    for (let i = 0; i < 9; i++) state.push(f);
  }
  return state;
}

function rotateFaceCW(s: CubeState, offset: number) {
  const t0 = s[offset + 0];
  const t1 = s[offset + 1];
  const t2 = s[offset + 2];
  const t3 = s[offset + 3];
  const t5 = s[offset + 5];
  const t6 = s[offset + 6];
  const t7 = s[offset + 7];
  const t8 = s[offset + 8];
  s[offset + 0] = t6;
  s[offset + 1] = t3;
  s[offset + 2] = t0;
  s[offset + 3] = t7;
  s[offset + 5] = t1;
  s[offset + 6] = t8;
  s[offset + 7] = t5;
  s[offset + 8] = t2;
}

function cycle4(s: CubeState, a: number, b: number, c: number, d: number) {
  const tmp = s[d];
  s[d] = s[c];
  s[c] = s[b];
  s[b] = s[a];
  s[a] = tmp;
}

// Basic clockwise 90-degree face turns
function moveU(s: CubeState) {
  rotateFaceCW(s, 0);
  // F top -> L top -> B top -> R top -> F top
  cycle4(s, 18, 36, 45, 9);
  cycle4(s, 19, 37, 46, 10);
  cycle4(s, 20, 38, 47, 11);
}

function moveD(s: CubeState) {
  rotateFaceCW(s, 27);
  // F bottom -> R bottom -> B bottom -> L bottom -> F bottom
  cycle4(s, 24, 15, 51, 42);
  cycle4(s, 25, 16, 52, 43);
  cycle4(s, 26, 17, 53, 44);
}

function moveR(s: CubeState) {
  rotateFaceCW(s, 9);
  // U right -> B left (reversed) -> D right -> F right -> U right
  cycle4(s, 2, 51, 29, 20);
  cycle4(s, 5, 48, 32, 23);
  cycle4(s, 8, 45, 35, 26);
}

function moveL(s: CubeState) {
  rotateFaceCW(s, 36);
  // U left -> F left -> D left -> B right (reversed) -> U left
  cycle4(s, 0, 18, 27, 53);
  cycle4(s, 3, 21, 30, 50);
  cycle4(s, 6, 24, 33, 47);
}

function moveF(s: CubeState) {
  rotateFaceCW(s, 18);
  // U bottom -> R left -> D top (reversed) -> L right (reversed) -> U bottom
  cycle4(s, 6, 9, 29, 44);
  cycle4(s, 7, 12, 28, 41);
  cycle4(s, 8, 15, 27, 38);
}

function moveB(s: CubeState) {
  rotateFaceCW(s, 45);
  // U top -> L left (reversed) -> D bottom (reversed) -> R right -> U top
  cycle4(s, 0, 42, 35, 11);
  cycle4(s, 1, 39, 34, 14);
  cycle4(s, 2, 36, 33, 17);
}

// Middle slice turns (M follows L, E follows D, S follows F)
function moveM(s: CubeState) {
  // U mid-col -> F mid-col -> D mid-col -> B mid-col (reversed) -> U mid-col
  cycle4(s, 1, 19, 28, 52);
  cycle4(s, 4, 22, 31, 49);
  cycle4(s, 7, 25, 34, 46);
}

function moveE(s: CubeState) {
  // F mid-row -> R mid-row -> B mid-row -> L mid-row -> F mid-row
  cycle4(s, 21, 12, 48, 39);
  cycle4(s, 22, 13, 49, 40);
  cycle4(s, 23, 14, 50, 41);
}

function moveS(s: CubeState) {
  // U mid-row -> R mid-col -> D mid-row (reversed) -> L mid-col (reversed) -> U mid-row
  cycle4(s, 3, 10, 32, 43);
  cycle4(s, 4, 13, 31, 40);
  cycle4(s, 5, 16, 30, 37);
}

// Whole-cube rotations (x follows R, y follows U, z follows F)
function rotX(s: CubeState) {
  moveR(s);
  moveM(s);
  moveM(s);
  moveM(s);
  moveL(s);
  moveL(s);
  moveL(s);
}

function rotY(s: CubeState) {
  moveU(s);
  moveE(s);
  moveE(s);
  moveE(s);
  moveD(s);
  moveD(s);
  moveD(s);
}

function rotZ(s: CubeState) {
  moveF(s);
  moveS(s);
  moveB(s);
  moveB(s);
  moveB(s);
}

function applySingleCW(s: CubeState, base: string) {
  switch (base) {
    case 'U':
      moveU(s);
      break;
    case 'D':
      moveD(s);
      break;
    case 'R':
      moveR(s);
      break;
    case 'L':
      moveL(s);
      break;
    case 'F':
      moveF(s);
      break;
    case 'B':
      moveB(s);
      break;
    case 'M':
      moveM(s);
      break;
    case 'E':
      moveE(s);
      break;
    case 'S':
      moveS(s);
      break;
    case 'u':
    case 'Uw':
      moveU(s);
      moveE(s);
      moveE(s);
      moveE(s);
      break;
    case 'd':
    case 'Dw':
      moveD(s);
      moveE(s);
      break;
    case 'r':
    case 'Rw':
      moveR(s);
      moveM(s);
      moveM(s);
      moveM(s);
      break;
    case 'l':
    case 'Lw':
      moveL(s);
      moveM(s);
      break;
    case 'f':
    case 'Fw':
      moveF(s);
      moveS(s);
      break;
    case 'b':
    case 'Bw':
      moveB(s);
      moveS(s);
      moveS(s);
      moveS(s);
      break;
    case 'x':
      rotX(s);
      break;
    case 'y':
      rotY(s);
      break;
    case 'z':
      rotZ(s);
      break;
    default:
      break;
  }
}

export function parseMoves(alg: string): string[] {
  const cleaned = alg.replace(/[()[\],]/g, ' ').trim();
  if (!cleaned) return [];
  const matches = cleaned.match(/([UDLRFB]w|[UDLRFBudlrfbMESxyz])(2'?|'2|'|2)?/g);
  return matches ?? [];
}

export function invertMove(move: string): string {
  const m = move.match(/^([UDLRFB]w|[UDLRFBudlrfbMESxyz])(2'?|'2|'|2)?$/);
  if (!m) return move;
  const base = m[1];
  const mod = m[2] ?? '';
  if (mod.includes('2')) return `${base}2`;
  if (mod === "'") return base;
  return `${base}'`;
}

export function invertAlgorithm(alg: string): string {
  return parseMoves(alg).reverse().map(invertMove).join(' ');
}

const MIRROR_BASE: Record<string, { base: string; flipDir: boolean }> = {
  R: { base: 'L', flipDir: true },
  L: { base: 'R', flipDir: true },
  r: { base: 'l', flipDir: true },
  l: { base: 'r', flipDir: true },
  Rw: { base: 'Lw', flipDir: true },
  Lw: { base: 'Rw', flipDir: true },
  U: { base: 'U', flipDir: true },
  D: { base: 'D', flipDir: true },
  F: { base: 'F', flipDir: true },
  B: { base: 'B', flipDir: true },
  u: { base: 'u', flipDir: true },
  d: { base: 'd', flipDir: true },
  f: { base: 'f', flipDir: true },
  b: { base: 'b', flipDir: true },
  Uw: { base: 'Uw', flipDir: true },
  Dw: { base: 'Dw', flipDir: true },
  Fw: { base: 'Fw', flipDir: true },
  Bw: { base: 'Bw', flipDir: true },
  M: { base: 'M', flipDir: false },
  E: { base: 'E', flipDir: true },
  S: { base: 'S', flipDir: true },
  x: { base: 'x', flipDir: false },
  y: { base: 'y', flipDir: true },
  z: { base: 'z', flipDir: true },
};

export function mirrorAlgorithm(alg: string): string {
  return parseMoves(alg)
    .map((move) => {
      const m = move.match(/^([UDLRFB]w|[UDLRFBudlrfbMESxyz])(2'?|'2|'|2)?$/);
      if (!m) return move;
      const spec = MIRROR_BASE[m[1]];
      if (!spec) return move;
      const mod = m[2] ?? '';
      if (mod.includes('2')) return `${spec.base}2`;
      if (!spec.flipDir) return `${spec.base}${mod}`;
      return mod === "'" ? spec.base : `${spec.base}'`;
    })
    .join(' ');
}

export function applyMove(state: CubeState, move: string): CubeState {
  const m = move.match(/^([UDLRFB]w|[UDLRFBudlrfbMESxyz])(2'?|'2|'|2)?$/);
  if (!m) return state;
  const base = m[1];
  const mod = m[2] ?? '';
  const times = mod.includes('2') ? 2 : mod === "'" ? 3 : 1;
  for (let i = 0; i < times; i++) {
    applySingleCW(state, base);
  }
  return state;
}

export function applyAlgorithm(alg: string, initial?: CubeState): CubeState {
  const state = initial ? [...initial] : createSolvedCube();
  const moves = parseMoves(alg);
  for (const mv of moves) {
    applyMove(state, mv);
  }
  return state;
}

/**
 * Computes the pre-solve case state for a CFOP algorithm by inverting it
 * from a solved cube. Also normalizes cube orientation so that the D-center
 * stays on D (and U-center stays on U) in case the algorithm contains x/y/z or wide moves.
 */
export function getCaseState(alg: string): CubeState {
  const inv = invertAlgorithm(alg);
  const state = applyAlgorithm(inv);
  // Re-orient so 'U' center is on U (index 4) and 'F' center is on F (index 22)
  return normalizeOrientation(state);
}

/**
 * Re-orients the whole cube so the 'U' center is on U and 'F' center is on F
 * without changing the relative positions of stickers.
 */
export function normalizeOrientation(state: CubeState): CubeState {
  const s = [...state];
  // Put U-center on U (index 4)
  if (s[4] !== 'U') {
    if (s[22] === 'U') applyMove(s, 'x');
    else if (s[49] === 'U') applyMove(s, "x'");
    else if (s[31] === 'U') applyMove(s, 'x2');
    else if (s[40] === 'U') applyMove(s, 'z');
    else if (s[13] === 'U') applyMove(s, "z'");
  }
  // Put F-center on F (index 22) by rotating around U/D (y)
  for (let i = 0; i < 4; i++) {
    if (s[22] === 'F') break;
    applyMove(s, 'y');
  }
  return s;
}

/**
 * Generates a WCA-style 20-move 3x3x3 scramble.
 * Avoids consecutive moves on the same face and redundant opposite-face triplets (e.g. R L R).
 */
const FACES = ['U', 'D', 'L', 'R', 'F', 'B'] as const;
const AXIS: Record<string, number> = { U: 0, D: 0, L: 1, R: 1, F: 2, B: 2 };
const MODS = ['', "'", '2'] as const;

export function generateScramble(length = 20): string {
  const moves: string[] = [];
  let prevFace = '';
  let prevPrevFace = '';

  while (moves.length < length) {
    const face = FACES[Math.floor(Math.random() * FACES.length)];
    if (face === prevFace) continue;
    if (prevPrevFace && AXIS[face] === AXIS[prevFace] && face === prevPrevFace) {
      continue;
    }
    const mod = MODS[Math.floor(Math.random() * MODS.length)];
    moves.push(`${face}${mod}`);
    prevPrevFace = prevFace;
    prevFace = face;
  }

  return moves.join(' ');
}

export const CFOP_COLORS: Record<FaceColor, string> = {
  U: '#FACC15', // Yellow top (Last Layer)
  D: '#FFFFFF', // White bottom (Cross)
  F: '#22C55E', // Green front
  B: '#3B82F6', // Blue back
  R: '#EF4444', // Red right
  L: '#F97316', // Orange left
};

export const WCA_COLORS: Record<FaceColor, string> = {
  U: '#FFFFFF', // White top
  D: '#FACC15', // Yellow bottom
  F: '#22C55E', // Green front
  B: '#3B82F6', // Blue back
  R: '#EF4444', // Red right
  L: '#F97316', // Orange left
};
