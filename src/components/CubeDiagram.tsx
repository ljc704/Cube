import React, { useMemo } from 'react';
import type { CfopAlgorithm } from '../types/cube';
import {
  applyAlgorithm,
  CFOP_COLORS,
  getCaseState,
  WCA_COLORS,
  type CubeState,
  type FaceColor,
} from '../utils/cubeEngine';

interface DiagramProps {
  algorithm: CfopAlgorithm;
  size?: number;
}

const UNORIENTED_FILL = '#334155';
const MUTED_F2L_FILL = '#475569';

/**
 * Top-down OLL diagram: 3x3 U face + 12 U-layer side bars showing yellow stickers.
 */
const OllSvg: React.FC<{ state: CubeState; size: number }> = ({ state, size }) => {
  const u = state.slice(0, 9);
  const topBar = [state[47], state[46], state[45]]; // B top (L->R)
  const bottomBar = [state[18], state[19], state[20]]; // F top (L->R)
  const leftBar = [state[36], state[37], state[38]]; // L top (B->F)
  const rightBar = [state[11], state[10], state[9]]; // R top (B->F)

  const cell = 22;
  const gap = 3;
  const pad = 12;
  const barThick = 6;
  const barGap = 3;

  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
      {/* Top side bars (B) */}
      {topBar.map((c, i) => (
        <rect
          key={`t-${i}`}
          x={pad + i * (cell + gap) + 2}
          y={pad - barGap - barThick}
          width={cell - 4}
          height={barThick}
          rx={2}
          fill={c === 'U' ? CFOP_COLORS.U : 'transparent'}
          stroke={c === 'U' ? '#B45309' : 'none'}
          strokeWidth={0.6}
        />
      ))}

      {/* Bottom side bars (F) */}
      {bottomBar.map((c, i) => (
        <rect
          key={`b-${i}`}
          x={pad + i * (cell + gap) + 2}
          y={pad + 3 * cell + 2 * gap + barGap}
          width={cell - 4}
          height={barThick}
          rx={2}
          fill={c === 'U' ? CFOP_COLORS.U : 'transparent'}
          stroke={c === 'U' ? '#B45309' : 'none'}
          strokeWidth={0.6}
        />
      ))}

      {/* Left side bars (L) */}
      {leftBar.map((c, i) => (
        <rect
          key={`l-${i}`}
          x={pad - barGap - barThick}
          y={pad + i * (cell + gap) + 2}
          width={barThick}
          height={cell - 4}
          rx={2}
          fill={c === 'U' ? CFOP_COLORS.U : 'transparent'}
          stroke={c === 'U' ? '#B45309' : 'none'}
          strokeWidth={0.6}
        />
      ))}

      {/* Right side bars (R) */}
      {rightBar.map((c, i) => (
        <rect
          key={`r-${i}`}
          x={pad + 3 * cell + 2 * gap + barGap}
          y={pad + i * (cell + gap) + 2}
          width={barThick}
          height={cell - 4}
          rx={2}
          fill={c === 'U' ? CFOP_COLORS.U : 'transparent'}
          stroke={c === 'U' ? '#B45309' : 'none'}
          strokeWidth={0.6}
        />
      ))}

      {/* 3x3 U face */}
      {u.map((c, idx) => {
        const row = Math.floor(idx / 3);
        const col = idx % 3;
        const isYellow = c === 'U';
        return (
          <rect
            key={idx}
            x={pad + col * (cell + gap)}
            y={pad + row * (cell + gap)}
            width={cell}
            height={cell}
            rx={3.5}
            fill={isYellow ? CFOP_COLORS.U : UNORIENTED_FILL}
            stroke={isYellow ? '#CA8A04' : '#1E293B'}
            strokeWidth={0.9}
          />
        );
      })}
    </svg>
  );
};

/**
 * Helper to compute PLL permutation arrows between U-layer pieces.
 * Returns directed segments [fromGridIdx, toGridIdx] for pieces not in their solved slot.
 */
function computePllArrows(state: CubeState): Array<[number, number]> {
  const arrows: Array<[number, number]> = [];

  // Corners: gridIdx -> [sideA, sideB] sticker indices -> solved color pair
  const cornerSlots: Array<{ grid: number; a: number; b: number; solved: [FaceColor, FaceColor] }> = [
    { grid: 0, a: 47, b: 36, solved: ['B', 'L'] }, // UBL
    { grid: 2, a: 45, b: 11, solved: ['B', 'R'] }, // UBR
    { grid: 6, a: 18, b: 38, solved: ['F', 'L'] }, // UFL
    { grid: 8, a: 20, b: 9, solved: ['F', 'R'] },  // UFR
  ];

  for (const slot of cornerSlots) {
    const colors = [state[slot.a], state[slot.b]].sort().join('');
    const target = cornerSlots.find((t) => [...t.solved].sort().join('') === colors);
    if (target && target.grid !== slot.grid) {
      arrows.push([slot.grid, target.grid]);
    }
  }

  // Edges: gridIdx -> side sticker index -> solved face color
  const edgeSlots: Array<{ grid: number; s: number; solved: FaceColor }> = [
    { grid: 1, s: 46, solved: 'B' }, // UB
    { grid: 3, s: 37, solved: 'L' }, // UL
    { grid: 5, s: 10, solved: 'R' }, // UR
    { grid: 7, s: 19, solved: 'F' }, // UF
  ];

  for (const slot of edgeSlots) {
    const color = state[slot.s];
    const target = edgeSlots.find((t) => t.solved === color);
    if (target && target.grid !== slot.grid) {
      arrows.push([slot.grid, target.grid]);
    }
  }

  return arrows;
}

/**
 * Top-down PLL diagram: 3x3 yellow U face + 12 colored side bars + permutation arrows.
 */
const PllSvg: React.FC<{ state: CubeState; size: number; idPrefix: string }> = ({
  state,
  size,
  idPrefix,
}) => {
  const topBar = [state[47], state[46], state[45]];
  const bottomBar = [state[18], state[19], state[20]];
  const leftBar = [state[36], state[37], state[38]];
  const rightBar = [state[11], state[10], state[9]];

  const cell = 22;
  const gap = 3;
  const pad = 12;
  const barThick = 6;
  const barGap = 3;

  const arrows = useMemo(() => computePllArrows(state), [state]);

  const centerOf = (gridIdx: number) => {
    const row = Math.floor(gridIdx / 3);
    const col = gridIdx % 3;
    return {
      x: pad + col * (cell + gap) + cell / 2,
      y: pad + row * (cell + gap) + cell / 2,
    };
  };

  // Deduplicate mutual 2-cycles into double-headed arrows
  const renderedPairs = new Set<string>();
  const markerId = `arrow-${idPrefix}`;

  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 10 10"
          refX="7.5"
          refY="5"
          markerWidth="4.8"
          markerHeight="4.8"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 8.5 5 L 0 8.8 z" fill="#141518" />
        </marker>
      </defs>

      {/* Side bars in exact colors */}
      {topBar.map((c, i) => (
        <rect
          key={`t-${i}`}
          x={pad + i * (cell + gap) + 1.5}
          y={pad - barGap - barThick}
          width={cell - 3}
          height={barThick}
          rx={2}
          fill={CFOP_COLORS[c]}
        />
      ))}
      {bottomBar.map((c, i) => (
        <rect
          key={`b-${i}`}
          x={pad + i * (cell + gap) + 1.5}
          y={pad + 3 * cell + 2 * gap + barGap}
          width={cell - 3}
          height={barThick}
          rx={2}
          fill={CFOP_COLORS[c]}
        />
      ))}
      {leftBar.map((c, i) => (
        <rect
          key={`l-${i}`}
          x={pad - barGap - barThick}
          y={pad + i * (cell + gap) + 1.5}
          width={barThick}
          height={cell - 3}
          rx={2}
          fill={CFOP_COLORS[c]}
        />
      ))}
      {rightBar.map((c, i) => (
        <rect
          key={`r-${i}`}
          x={pad + 3 * cell + 2 * gap + barGap}
          y={pad + i * (cell + gap) + 1.5}
          width={barThick}
          height={cell - 3}
          rx={2}
          fill={CFOP_COLORS[c]}
        />
      ))}

      {/* 3x3 Yellow U face */}
      {Array.from({ length: 9 }).map((_, idx) => {
        const row = Math.floor(idx / 3);
        const col = idx % 3;
        return (
          <rect
            key={idx}
            x={pad + col * (cell + gap)}
            y={pad + row * (cell + gap)}
            width={cell}
            height={cell}
            rx={3.5}
            fill={CFOP_COLORS.U}
            stroke="#CA8A04"
            strokeWidth={0.85}
          />
        );
      })}

      {/* Permutation arrows */}
      {arrows.map(([from, to], idx) => {
        const pairKey = [Math.min(from, to), Math.max(from, to)].join('-');
        const isMutual = arrows.some(([f2, t2]) => f2 === to && t2 === from);
        if (isMutual && renderedPairs.has(pairKey)) return null;
        if (isMutual) renderedPairs.add(pairKey);

        const p1 = centerOf(from);
        const p2 = centerOf(to);
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy) || 1;
        const shrinkStart = isMutual ? 6 : 4;
        const shrinkEnd = 6;
        const x1 = p1.x + (dx / dist) * shrinkStart;
        const y1 = p1.y + (dy / dist) * shrinkStart;
        const x2 = p2.x - (dx / dist) * shrinkEnd;
        const y2 = p2.y - (dy / dist) * shrinkEnd;

        return (
          <line
            key={`${from}-${to}-${idx}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke="#141518"
            strokeWidth={2.2}
            strokeLinecap="round"
            markerEnd={`url(#${markerId})`}
            markerStart={isMutual ? `url(#${markerId})` : undefined}
          />
        );
      })}
    </svg>
  );
};

/**
 * Isometric 3D-like F2L diagram showing U, F, and R faces.
 * Highlights the target FR-slot corner (D-F-R) and edge (F-R) in full color,
 * while muting unrelated Last Layer pieces.
 */
const F2lSvg: React.FC<{ state: CubeState; size: number }> = ({ state, size }) => {
  // Determine which sticker indices belong to the target FR pair (corner DFR & edge FR)
  const targetIndices = useMemo(() => {
    const set = new Set<number>();
    const corners: number[][] = [
      [0, 36, 47], [2, 11, 45], [6, 18, 38], [8, 9, 20],
      [27, 24, 44], [29, 15, 26], [33, 42, 53], [35, 17, 51],
    ];
    for (const c of corners) {
      const cols = c.map((i) => state[i]).sort().join('');
      if (cols === 'DFR') c.forEach((i) => set.add(i));
    }
    const edges: number[][] = [
      [1, 46], [3, 37], [5, 10], [7, 19],
      [23, 12], [21, 41], [48, 14], [50, 39],
      [28, 25], [30, 43], [32, 16], [34, 52],
    ];
    for (const e of edges) {
      const cols = e.map((i) => state[i]).sort().join('');
      if (cols === 'FR') e.forEach((i) => set.add(i));
    }
    return set;
  }, [state]);

  // Isometric projection helper: origin at center of cube top-front-right vertex
  // Cube coordinates: x in [0..3] (left->right), y in [0..3] (top->bottom), z in [0..3] (back->front)
  const cx = 48;
  const cy = 49;
  const step = 12.2;
  const cos30 = 0.866;
  const sin30 = 0.5;

  // Project 3D (x: -1.5..1.5 L->R, y: -1.5..1.5 D->U, z: -1.5..1.5 B->F)
  const proj = (x: number, y: number, z: number): [number, number] => {
    const px = cx + (x - z) * step * cos30;
    const py = cy + (x + z) * step * sin30 - y * step;
    return [px, py];
  };

  const polyPoints = (pts: Array<[number, number]>) =>
    pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  const getStickerFill = (stickerIdx: number, face: 'U' | 'F' | 'R'): string => {
    const color = state[stickerIdx];
    // Centers always show true color
    if (stickerIdx === 4 || stickerIdx === 22 || stickerIdx === 13) {
      return CFOP_COLORS[color];
    }
    // Target FR pair always vibrant
    if (targetIndices.has(stickerIdx)) {
      return CFOP_COLORS[color];
    }
    // Other solved F2L pieces on F/R bottom-left/bottom-right show subtle true color
    if (face === 'F' && (stickerIdx === 21 || stickerIdx === 24 || stickerIdx === 25)) {
      return CFOP_COLORS[color];
    }
    if (face === 'R' && (stickerIdx === 14 || stickerIdx === 16 || stickerIdx === 17)) {
      return CFOP_COLORS[color];
    }
    return MUTED_F2L_FILL;
  };

  const getStickerOpacity = (stickerIdx: number, face: 'U' | 'F' | 'R'): number => {
    if (targetIndices.has(stickerIdx)) return 1;
    if (stickerIdx === 4 || stickerIdx === 22 || stickerIdx === 13) return 0.92;
    if (
      (face === 'F' && (stickerIdx === 21 || stickerIdx === 24 || stickerIdx === 25)) ||
      (face === 'R' && (stickerIdx === 14 || stickerIdx === 16 || stickerIdx === 17))
    ) {
      return 0.55;
    }
    return 0.72;
  };

  const quads: Array<{ key: string; pts: string; fill: string; opacity: number; highlight: boolean }> = [];
  const inset = 0.08;

  // U face: y = 1.5, row 0..2 (B->F => z = -1.5..1.5), col 0..2 (L->R => x = -1.5..1.5)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c;
      const x0 = -1.5 + c + inset;
      const x1 = -1.5 + c + 1 - inset;
      const z0 = -1.5 + r + inset;
      const z1 = -1.5 + r + 1 - inset;
      quads.push({
        key: `u-${idx}`,
        pts: polyPoints([proj(x0, 1.5, z0), proj(x1, 1.5, z0), proj(x1, 1.5, z1), proj(x0, 1.5, z1)]),
        fill: getStickerFill(idx, 'U'),
        opacity: getStickerOpacity(idx, 'U'),
        highlight: targetIndices.has(idx),
      });
    }
  }

  // F face: z = 1.5, row 0..2 (U->D => y = 1.5..-1.5), col 0..2 (L->R => x = -1.5..1.5)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = 18 + r * 3 + c;
      const x0 = -1.5 + c + inset;
      const x1 = -1.5 + c + 1 - inset;
      const y0 = 1.5 - r - inset;
      const y1 = 1.5 - r - 1 + inset;
      quads.push({
        key: `f-${idx}`,
        pts: polyPoints([proj(x0, y0, 1.5), proj(x1, y0, 1.5), proj(x1, y1, 1.5), proj(x0, y1, 1.5)]),
        fill: getStickerFill(idx, 'F'),
        opacity: getStickerOpacity(idx, 'F'),
        highlight: targetIndices.has(idx),
      });
    }
  }

  // R face: x = 1.5, row 0..2 (U->D => y = 1.5..-1.5), col 0..2 (F->B => z = 1.5..-1.5)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = 9 + r * 3 + c;
      const z0 = 1.5 - c - inset;
      const z1 = 1.5 - c - 1 + inset;
      const y0 = 1.5 - r - inset;
      const y1 = 1.5 - r - 1 + inset;
      quads.push({
        key: `r-${idx}`,
        pts: polyPoints([proj(1.5, y0, z0), proj(1.5, y0, z1), proj(1.5, y1, z1), proj(1.5, y1, z0)]),
        fill: getStickerFill(idx, 'R'),
        opacity: getStickerOpacity(idx, 'R'),
        highlight: targetIndices.has(idx),
      });
    }
  }

  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
      {/* Dark cube body outline */}
      <polygon
        points={polyPoints([
          proj(-1.55, 1.55, -1.55),
          proj(1.55, 1.55, -1.55),
          proj(1.55, -1.55, -1.55),
          proj(1.55, -1.55, 1.55),
          proj(-1.55, -1.55, 1.55),
          proj(-1.55, 1.55, 1.55),
        ])}
        fill="#1E293B"
      />
      {quads.map((q) => (
        <polygon
          key={q.key}
          points={q.pts}
          fill={q.fill}
          fillOpacity={q.opacity}
          stroke={q.highlight ? '#0F172A' : '#1E293B'}
          strokeWidth={q.highlight ? 1.15 : 0.7}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
};

export const CubeDiagram: React.FC<DiagramProps> = React.memo(({ algorithm, size = 76 }) => {
  const state = useMemo(() => getCaseState(algorithm.algorithm), [algorithm.algorithm]);

  if (algorithm.category === 'OLL') {
    return <OllSvg state={state} size={size} />;
  }
  if (algorithm.category === 'PLL') {
    return <PllSvg state={state} size={size} idPrefix={algorithm.id} />;
  }
  return <F2lSvg state={state} size={size} />;
});

CubeDiagram.displayName = 'CubeDiagram';

/**
 * Crisp csTimer-style 2D unfolded cube net for visualizing the current WCA scramble (3x3 or 2x2).
 */
const CORNER_INDICES_2X2 = [0, 2, 6, 8] as const;

export const ScramblePreview: React.FC<{ scramble: string; event?: '3x3' | '2x2' }> = React.memo(
  ({ scramble, event = '3x3' }) => {
    const state = useMemo(() => applyAlgorithm(scramble), [scramble]);

    const faces: Array<{ offset: number; gx: number; gy: number }> = [
      { offset: 0, gx: 1, gy: 0 },  // U
      { offset: 36, gx: 0, gy: 1 }, // L
      { offset: 18, gx: 1, gy: 1 }, // F
      { offset: 9, gx: 2, gy: 1 },  // R
      { offset: 45, gx: 3, gy: 1 }, // B
      { offset: 27, gx: 1, gy: 2 }, // D
    ];

    const dim = event === '2x2' ? 2 : 3;
    const faceSize = 39;
    const cell = faceSize / dim;
    const faceGap = 5;
    const pad = 2;
    const totalW = 4 * faceSize + 3 * faceGap + pad * 2;
    const totalH = 3 * faceSize + 2 * faceGap + pad * 2;

    return (
      <svg
        width={totalW}
        height={totalH}
        viewBox={`0 0 ${totalW} ${totalH}`}
        aria-label={event === '2x2' ? '2×2 打亂展開圖' : '3×3 打亂展開圖'}
      >
        {faces.map(({ offset, gx, gy }) => {
          const fx = pad + gx * (faceSize + faceGap);
          const fy = pad + gy * (faceSize + faceGap);
          const stickerIndices =
            event === '2x2' ? CORNER_INDICES_2X2 : [0, 1, 2, 3, 4, 5, 6, 7, 8];
          return (
            <g key={offset}>
              {stickerIndices.map((sIdx, i) => {
                const r = Math.floor(i / dim);
                const c = i % dim;
                const color = WCA_COLORS[state[offset + sIdx]];
                return (
                  <rect
                    key={sIdx}
                    x={fx + c * cell}
                    y={fy + r * cell}
                    width={cell}
                    height={cell}
                    fill={color}
                    stroke="#1E293B"
                    strokeWidth={0.85}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>
    );
  }
);

ScramblePreview.displayName = 'ScramblePreview';

interface FaceDef3D {
  id: string;
  offset: number;
  normal: [number, number, number];
  origin: [number, number, number];
  uAxis: [number, number, number]; // col direction (left -> right)
  vAxis: [number, number, number]; // row direction (top -> bottom)
}

const CUBE_FACES_3D: FaceDef3D[] = [
  { id: 'U', offset: 0, normal: [0, 1, 0], origin: [-1.5, 1.5, -1.5], uAxis: [1, 0, 0], vAxis: [0, 0, 1] },
  { id: 'R', offset: 9, normal: [1, 0, 0], origin: [1.5, 1.5, 1.5], uAxis: [0, 0, -1], vAxis: [0, -1, 0] },
  { id: 'F', offset: 18, normal: [0, 0, 1], origin: [-1.5, 1.5, 1.5], uAxis: [1, 0, 0], vAxis: [0, -1, 0] },
  { id: 'D', offset: 27, normal: [0, -1, 0], origin: [-1.5, -1.5, 1.5], uAxis: [1, 0, 0], vAxis: [0, 0, -1] },
  { id: 'L', offset: 36, normal: [-1, 0, 0], origin: [-1.5, 1.5, -1.5], uAxis: [0, 0, 1], vAxis: [0, -1, 0] },
  { id: 'B', offset: 45, normal: [0, 0, -1], origin: [1.5, 1.5, -1.5], uAxis: [-1, 0, 0], vAxis: [0, -1, 0] },
];

export const ScrambleCube3D: React.FC<{
  scramble: string;
  event?: '3x3' | '2x2';
  size?: number;
  interactive?: boolean;
  yawDeg?: number;
  pitchDeg?: number;
  onRotate?: (yawDeg: number, pitchDeg: number) => void;
}> = React.memo(
  ({
    scramble,
    event = '3x3',
    size = 160,
    interactive = false,
    yawDeg = -34,
    pitchDeg = 26,
    onRotate,
  }) => {
    const state = useMemo(() => applyAlgorithm(scramble), [scramble]);
    const dragRef = React.useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

    const yaw = (yawDeg * Math.PI) / 180;
    const pitch = (pitchDeg * Math.PI) / 180;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const rotate = (x: number, y: number, z: number): [number, number, number] => {
      const rx = x * cosY + z * sinY;
      const rz1 = -x * sinY + z * cosY;
      const ry = y * cosP - rz1 * sinP;
      const rz = y * sinP + rz1 * cosP;
      return [rx, ry, rz];
    };

    const viewSize = 200;
    const cx = viewSize / 2;
    const cy = viewSize / 2;
    const fov = 9.5;
    const scale = 32;

    const project = (x: number, y: number, z: number): [number, number] => {
      const [rx, ry, rz] = rotate(x, y, z);
      const persp = fov / (fov - rz);
      return [cx + rx * scale * persp, cy - ry * scale * persp];
    };

    const ptStr = (pts: [number, number][]) =>
      pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');

    const dim = event === '2x2' ? 2 : 3;
    const step = 3 / dim;
    const inset = 0.09;
    const stickerIndices = event === '2x2' ? CORNER_INDICES_2X2 : [0, 1, 2, 3, 4, 5, 6, 7, 8];

    const visibleFaces = CUBE_FACES_3D.map((face) => {
      const [, , nz] = rotate(face.normal[0], face.normal[1], face.normal[2]);
      return { face, nz };
    })
      .filter((f) => f.nz > 0.02)
      .sort((a, b) => a.nz - b.nz);

    const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
      if (!interactive || !onRotate) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { x: e.clientX, y: e.clientY, yaw: yawDeg, pitch: pitchDeg };
    };

    const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
      if (!interactive || !onRotate || !dragRef.current) return;
      const dx = e.clientX - dragRef.current.x;
      const dy = e.clientY - dragRef.current.y;
      const nextYaw = dragRef.current.yaw + dx * 0.65;
      const nextPitch = Math.max(-75, Math.min(75, dragRef.current.pitch + dy * 0.55));
      onRotate(nextYaw, nextPitch);
    };

    const handlePointerUp = () => {
      dragRef.current = null;
    };

    return (
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        className={interactive ? 'cube-3d-svg cube-3d-svg--interactive' : 'cube-3d-svg'}
        aria-label={event === '2x2' ? '2×2 3D 打亂預覽' : '3×3 3D 打亂預覽'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {visibleFaces.map(({ face }) => {
          const cornerAt = (u: number, v: number): [number, number] =>
            project(
              face.origin[0] + face.uAxis[0] * u + face.vAxis[0] * v,
              face.origin[1] + face.uAxis[1] * u + face.vAxis[1] * v,
              face.origin[2] + face.uAxis[2] * u + face.vAxis[2] * v
            );

          const platePts = ptStr([
            cornerAt(-0.04, -0.04),
            cornerAt(3.04, -0.04),
            cornerAt(3.04, 3.04),
            cornerAt(-0.04, 3.04),
          ]);

          return (
            <g key={face.id}>
              <polygon points={platePts} fill="#18181B" stroke="#18181B" strokeWidth={2.2} strokeLinejoin="round" />
              {stickerIndices.map((sIdx, i) => {
                const r = Math.floor(i / dim);
                const c = i % dim;
                const u0 = c * step + inset;
                const u1 = (c + 1) * step - inset;
                const v0 = r * step + inset;
                const v1 = (r + 1) * step - inset;
                const color = WCA_COLORS[state[face.offset + sIdx]];
                return (
                  <polygon
                    key={sIdx}
                    points={ptStr([
                      cornerAt(u0, v0),
                      cornerAt(u1, v0),
                      cornerAt(u1, v1),
                      cornerAt(u0, v1),
                    ])}
                    fill={color}
                    stroke="#111827"
                    strokeWidth={0.9}
                    strokeLinejoin="round"
                  />
                );
              })}
            </g>
          );
        })}
      </svg>
    );
  }
);

ScrambleCube3D.displayName = 'ScrambleCube3D';
