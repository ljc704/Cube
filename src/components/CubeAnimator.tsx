import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Pause, Play, Repeat, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react';
import {
  applyMove,
  CFOP_COLORS,
  getCaseState,
  parseMoves,
  type CubeState,
} from '../utils/cubeEngine';

type SpeedOption = 0.5 | 0.75 | 1 | 1.5 | 2;
const SPEED_STEPS: SpeedOption[] = [0.5, 0.75, 1, 1.5, 2];

interface CubeAnimatorProps {
  algorithm: string;
  size?: number;
}

type Axis = 'x' | 'y' | 'z';
type Vec3 = [number, number, number];

interface MoveSpec {
  axis: Axis;
  layerFilter: (x: number, y: number, z: number) => boolean;
  angle: number; // radians for forward execution
  labelZh: string;
}

const BASE_DESC: Record<string, string> = {
  R: '右層',
  L: '左層',
  U: '頂層',
  D: '底層',
  F: '前層',
  B: '後層',
  r: '右兩層',
  Rw: '右兩層',
  l: '左兩層',
  Lw: '左兩層',
  u: '頂兩層',
  Uw: '頂兩層',
  d: '底兩層',
  Dw: '底兩層',
  f: '前兩層',
  Fw: '前兩層',
  b: '後兩層',
  Bw: '後兩層',
  M: '中層 M',
  E: '中層 E',
  S: '中層 S',
  x: '整體翻轉 x',
  y: '整體轉向 y',
  z: '整體傾斜 z',
};

function getMoveSpec(move: string): MoveSpec {
  const m = move.match(/^([UDLRFB]w|[UDLRFBudlrfbMESxyz])(2'?|'2|'|2)?$/);
  const base = m?.[1] ?? 'U';
  const mod = m?.[2] ?? '';
  const mult = mod.includes('2') ? 2 : mod === "'" ? -1 : 1;
  const dirZh = mod.includes('2') ? '轉 180°' : mod === "'" ? '逆時針 90°' : '順時針 90°';
  const labelZh = `${BASE_DESC[base] ?? base} ${dirZh}`;

  const halfPi = Math.PI / 2;

  switch (base) {
    case 'R':
      return { axis: 'x', layerFilter: (x) => x === 1, angle: -halfPi * mult, labelZh };
    case 'L':
      return { axis: 'x', layerFilter: (x) => x === -1, angle: halfPi * mult, labelZh };
    case 'U':
      return { axis: 'y', layerFilter: (_, y) => y === 1, angle: -halfPi * mult, labelZh };
    case 'D':
      return { axis: 'y', layerFilter: (_, y) => y === -1, angle: halfPi * mult, labelZh };
    case 'F':
      return { axis: 'z', layerFilter: (_, __, z) => z === 1, angle: -halfPi * mult, labelZh };
    case 'B':
      return { axis: 'z', layerFilter: (_, __, z) => z === -1, angle: halfPi * mult, labelZh };
    case 'M':
      return { axis: 'x', layerFilter: (x) => x === 0, angle: halfPi * mult, labelZh };
    case 'E':
      return { axis: 'y', layerFilter: (_, y) => y === 0, angle: halfPi * mult, labelZh };
    case 'S':
      return { axis: 'z', layerFilter: (_, __, z) => z === 0, angle: -halfPi * mult, labelZh };
    case 'r':
    case 'Rw':
      return { axis: 'x', layerFilter: (x) => x >= 0, angle: -halfPi * mult, labelZh };
    case 'l':
    case 'Lw':
      return { axis: 'x', layerFilter: (x) => x <= 0, angle: halfPi * mult, labelZh };
    case 'u':
    case 'Uw':
      return { axis: 'y', layerFilter: (_, y) => y >= 0, angle: -halfPi * mult, labelZh };
    case 'd':
    case 'Dw':
      return { axis: 'y', layerFilter: (_, y) => y <= 0, angle: halfPi * mult, labelZh };
    case 'f':
    case 'Fw':
      return { axis: 'z', layerFilter: (_, __, z) => z >= 0, angle: -halfPi * mult, labelZh };
    case 'b':
    case 'Bw':
      return { axis: 'z', layerFilter: (_, __, z) => z <= 0, angle: halfPi * mult, labelZh };
    case 'x':
      return { axis: 'x', layerFilter: () => true, angle: -halfPi * mult, labelZh };
    case 'y':
      return { axis: 'y', layerFilter: () => true, angle: -halfPi * mult, labelZh };
    case 'z':
      return { axis: 'z', layerFilter: () => true, angle: -halfPi * mult, labelZh };
    default:
      return { axis: 'y', layerFilter: () => false, angle: 0, labelZh };
  }
}

function rotX([x, y, z]: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x, y * c - z * s, y * s + z * c];
}
function rotY([x, y, z]: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c + z * s, y, -x * s + z * c];
}
function rotZ([x, y, z]: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c, z];
}
function rotateByAxis(v: Vec3, axis: Axis, a: number): Vec3 {
  if (a === 0) return v;
  if (axis === 'x') return rotX(v, a);
  if (axis === 'y') return rotY(v, a);
  return rotZ(v, a);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

interface Quad3D {
  pts: Vec3[];
  fill: string;
  stroke: string;
  lineWidth: number;
  isMoving: boolean;
  depth: number;
}

function draw3DCube(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: CubeState,
  yaw: number,
  pitch: number,
  activeMove: MoveSpec | null,
  moveProgress: number
) {
  ctx.clearRect(0, 0, width, height);

  const quads: Quad3D[] = [];
  const half = 0.475; // cubie half-size (small gap for dark plastic seams)
  const sticker = 0.415; // sticker half-size
  const eps = 0.004;

  const cam = (p: Vec3): Vec3 => rotX(rotY(p, yaw), pitch);
  const fov = 7.2;
  const scale = Math.min(width, height) * 0.205;
  const cx = width / 2;
  const cy = height / 2;

  const project = ([x, y, z]: Vec3): [number, number] => {
    const f = fov / (fov - z);
    return [cx + x * scale * f, cy - y * scale * f];
  };

  const animAngle = activeMove ? activeMove.angle * easeInOutCubic(moveProgress) : 0;

  const faceDefs: Array<{
    normal: Vec3;
    u: Vec3;
    v: Vec3;
    check: (x: number, y: number, z: number) => boolean;
    colorIdx: (x: number, y: number, z: number) => number;
  }> = [
    {
      normal: [0, 1, 0],
      u: [1, 0, 0],
      v: [0, 0, 1],
      check: (_, y) => y === 1,
      colorIdx: (x, _, z) => (z + 1) * 3 + (x + 1),
    },
    {
      normal: [0, -1, 0],
      u: [1, 0, 0],
      v: [0, 0, -1],
      check: (_, y) => y === -1,
      colorIdx: (x, _, z) => 27 + (1 - z) * 3 + (x + 1),
    },
    {
      normal: [0, 0, 1],
      u: [1, 0, 0],
      v: [0, -1, 0],
      check: (_, __, z) => z === 1,
      colorIdx: (x, y) => 18 + (1 - y) * 3 + (x + 1),
    },
    {
      normal: [0, 0, -1],
      u: [-1, 0, 0],
      v: [0, -1, 0],
      check: (_, __, z) => z === -1,
      colorIdx: (x, y) => 45 + (1 - y) * 3 + (1 - x),
    },
    {
      normal: [1, 0, 0],
      u: [0, 0, -1],
      v: [0, -1, 0],
      check: (x) => x === 1,
      colorIdx: (_, y, z) => 9 + (1 - y) * 3 + (1 - z),
    },
    {
      normal: [-1, 0, 0],
      u: [0, 0, 1],
      v: [0, -1, 0],
      check: (x) => x === -1,
      colorIdx: (_, y, z) => 36 + (1 - y) * 3 + (z + 1),
    },
  ];

  const buildCorners = (
    center: Vec3,
    n: Vec3,
    u: Vec3,
    v: Vec3,
    dist: number,
    rad: number,
    inLayer: boolean
  ): Vec3[] => {
    const signs: Array<[number, number]> = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    return signs.map(([su, sv]) => {
      const raw: Vec3 = [
        center[0] + n[0] * dist + u[0] * su * rad + v[0] * sv * rad,
        center[1] + n[1] * dist + u[1] * su * rad + v[1] * sv * rad,
        center[2] + n[2] * dist + u[2] * su * rad + v[2] * sv * rad,
      ];
      const rotated = inLayer && activeMove ? rotateByAxis(raw, activeMove.axis, animAngle) : raw;
      return cam(rotated);
    });
  };

  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        if (x === 0 && y === 0 && z === 0) continue;
        const inLayer = activeMove ? activeMove.layerFilter(x, y, z) : false;

        for (const fd of faceDefs) {
          const nRot =
            inLayer && activeMove ? rotateByAxis(fd.normal, activeMove.axis, animAngle) : fd.normal;
          const nCam = cam(nRot);
          // Backface culling (camera sits at +z looking toward -z)
          if (nCam[2] <= -0.08) continue;

          // Dark plastic cubie face
          const bodyPts = buildCorners([x, y, z], fd.normal, fd.u, fd.v, half, half, inLayer);
          const bodyDepth = (bodyPts[0][2] + bodyPts[1][2] + bodyPts[2][2] + bodyPts[3][2]) / 4;
          quads.push({
            pts: bodyPts,
            fill: '#181A1F',
            stroke: inLayer && activeMove ? 'rgba(255,255,255,0.22)' : '#0E1013',
            lineWidth: 1,
            isMoving: inLayer,
            depth: bodyDepth,
          });

          // Colored exterior sticker
          if (fd.check(x, y, z)) {
            const color = CFOP_COLORS[state[fd.colorIdx(x, y, z)]];
            const stPts = buildCorners(
              [x, y, z],
              fd.normal,
              fd.u,
              fd.v,
              half + eps,
              sticker,
              inLayer
            );
            quads.push({
              pts: stPts,
              fill: color,
              stroke: 'rgba(15, 23, 42, 0.32)',
              lineWidth: 0.7,
              isMoving: inLayer,
              depth: bodyDepth + 0.015,
            });
          }
        }
      }
    }
  }

  // Painter's algorithm: farthest first
  quads.sort((a, b) => a.depth - b.depth);

  for (const q of quads) {
    const p0 = project(q.pts[0]);
    const p1 = project(q.pts[1]);
    const p2 = project(q.pts[2]);
    const p3 = project(q.pts[3]);

    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();

    ctx.fillStyle = q.fill;
    ctx.fill();
    ctx.strokeStyle = q.stroke;
    ctx.lineWidth = q.lineWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

const DEFAULT_YAW = -0.62; // ~ -35.5 deg
const DEFAULT_PITCH = 0.48; // ~ +27.5 deg

export const CubeAnimator: React.FC<CubeAnimatorProps> = ({ algorithm, size = 210 }) => {
  const moves = useMemo(() => parseMoves(algorithm), [algorithm]);

  const frames = useMemo<CubeState[]>(() => {
    const list: CubeState[] = [];
    let cur = getCaseState(algorithm);
    list.push([...cur]);
    for (const mv of moves) {
      cur = [...cur];
      applyMove(cur, mv);
      list.push(cur);
    }
    return list;
  }, [algorithm, moves]);

  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<SpeedOption>(1);
  const [abMode, setAbMode] = useState(false);
  const [loopStart, setLoopStart] = useState<number | null>(null);
  const [loopEnd, setLoopEnd] = useState<number | null>(null);
  const [yaw, setYaw] = useState(DEFAULT_YAW);
  const [pitch, setPitch] = useState(DEFAULT_PITCH);

  const hasValidLoop = abMode && loopStart !== null && loopEnd !== null;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ active: boolean; x: number; y: number; yaw: number; pitch: number }>({
    active: false,
    x: 0,
    y: 0,
    yaw: DEFAULT_YAW,
    pitch: DEFAULT_PITCH,
  });

  // Live animation state kept in ref for 60fps Canvas loop
  const animRef = useRef<{
    baseFrameIndex: number;
    targetStep: number;
    moveSpec: MoveSpec | null;
    startTime: number;
    duration: number;
    active: boolean;
  }>({
    baseFrameIndex: 0,
    targetStep: 0,
    moveSpec: null,
    startTime: 0,
    duration: 420,
    active: false,
  });

  const playingRef = useRef(false);
  const speedRef = useRef<SpeedOption>(1);
  const stepRef = useRef(0);
  const yawRef = useRef(DEFAULT_YAW);
  const pitchRef = useRef(DEFAULT_PITCH);
  const loopRangeRef = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  useEffect(() => {
    yawRef.current = yaw;
    pitchRef.current = pitch;
  }, [yaw, pitch]);
  useEffect(() => {
    loopRangeRef.current =
      hasValidLoop && loopStart !== null && loopEnd !== null
        ? { start: loopStart, end: loopEnd }
        : null;
  }, [hasValidLoop, loopStart, loopEnd]);

  // Reset when algorithm changes
  useEffect(() => {
    animRef.current.active = false;
    setStep(0);
    setPlaying(false);
    setAbMode(false);
    setLoopStart(null);
    setLoopEnd(null);
  }, [algorithm]);

  const startMoveTransition = useCallback(
    (fromStep: number, toStep: number) => {
      const dir = toStep > fromStep ? 1 : -1;
      const mvIdx = dir === 1 ? fromStep : toStep;
      const mvStr = moves[mvIdx];
      if (!mvStr) {
        setStep(toStep);
        return;
      }
      const spec = getMoveSpec(mvStr);
      const effectiveSpec: MoveSpec = dir === 1 ? spec : { ...spec, angle: -spec.angle };
      const isDouble = mvStr.includes('2');
      const baseDur = isDouble ? 540 : 400;

      animRef.current = {
        baseFrameIndex: fromStep,
        targetStep: toStep,
        moveSpec: effectiveSpec,
        startTime: performance.now(),
        duration: Math.round(baseDur / speedRef.current),
        active: true,
      };
    },
    [moves]
  );

  // Trigger next move automatically when playing (supports A–B segment looping)
  useEffect(() => {
    if (!playing) return;
    if (animRef.current.active) return;

    const range = loopRangeRef.current;
    if (range) {
      if (step < range.start) {
        setStep(range.start);
        return;
      }
      if (step >= range.end + 1) {
        const restartDelay = Math.max(240, Math.round(460 / speed));
        const id = window.setTimeout(() => {
          if (playingRef.current && !animRef.current.active && loopRangeRef.current) {
            setStep(loopRangeRef.current.start);
          }
        }, restartDelay);
        return () => window.clearTimeout(id);
      }
      const pauseMs = step === range.start ? 120 : Math.round(140 / speed);
      const id = window.setTimeout(() => {
        const activeRange = loopRangeRef.current;
        if (
          playingRef.current &&
          !animRef.current.active &&
          activeRange &&
          stepRef.current <= activeRange.end
        ) {
          startMoveTransition(stepRef.current, stepRef.current + 1);
        }
      }, pauseMs);
      return () => window.clearTimeout(id);
    }

    if (step >= moves.length) {
      setPlaying(false);
      return;
    }
    const pauseMs = step === 0 ? 120 : Math.round(140 / speed);
    const id = window.setTimeout(() => {
      if (playingRef.current && !animRef.current.active && stepRef.current < moves.length) {
        startMoveTransition(stepRef.current, stepRef.current + 1);
      }
    }, pauseMs);
    return () => window.clearTimeout(id);
  }, [playing, step, moves.length, speed, hasValidLoop, loopStart, loopEnd, startMoveTransition]);

  // 60fps Canvas render loop
  useEffect(() => {
    let rafId = 0;
    const render = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const targetPx = Math.round(size * dpr);
        if (canvas.width !== targetPx || canvas.height !== targetPx) {
          canvas.width = targetPx;
          canvas.height = targetPx;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          const a = animRef.current;
          if (a.active && a.moveSpec) {
            const rawT = Math.min(1, (now - a.startTime) / a.duration);
            const baseState = frames[a.baseFrameIndex] ?? frames[0];
            draw3DCube(ctx, size, size, baseState, yawRef.current, pitchRef.current, a.moveSpec, rawT);
            if (rawT >= 1) {
              a.active = false;
              setStep(a.targetStep);
              if (!loopRangeRef.current && a.targetStep >= moves.length) {
                setPlaying(false);
              }
            }
          } else {
            const curState = frames[Math.min(stepRef.current, frames.length - 1)] ?? frames[0];
            draw3DCube(ctx, size, size, curState, yawRef.current, pitchRef.current, null, 0);
          }

          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [frames, moves.length, size]);

  const handleTogglePlay = () => {
    if (playing) {
      setPlaying(false);
    } else {
      if (hasValidLoop && loopStart !== null && loopEnd !== null) {
        if (step < loopStart || step > loopEnd) {
          animRef.current.active = false;
          setStep(loopStart);
        }
      } else if (step >= moves.length) {
        animRef.current.active = false;
        setStep(0);
      }
      setPlaying(true);
    }
  };

  const handleStepForward = () => {
    setPlaying(false);
    if (animRef.current.active || step >= moves.length) return;
    startMoveTransition(step, step + 1);
  };

  const handleStepBack = () => {
    setPlaying(false);
    if (animRef.current.active || step <= 0) return;
    startMoveTransition(step, step - 1);
  };

  const handleCycleSpeed = () => {
    setSpeed((sp) => {
      const idx = SPEED_STEPS.indexOf(sp);
      return SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
    });
  };

  const handleToggleAbMode = () => {
    if (abMode) {
      setAbMode(false);
      setLoopStart(null);
      setLoopEnd(null);
      setPlaying(false);
    } else {
      setPlaying(false);
      animRef.current.active = false;
      setAbMode(true);
      setLoopStart(null);
      setLoopEnd(null);
    }
  };

  const handleTokenClick = (i: number) => {
    animRef.current.active = false;
    if (abMode) {
      if (loopStart === null || loopEnd !== null) {
        setPlaying(false);
        setLoopStart(i);
        setLoopEnd(null);
        setStep(i);
      } else {
        const a = Math.min(loopStart, i);
        const b = Math.max(loopStart, i);
        setLoopStart(a);
        setLoopEnd(b);
        setStep(a);
        setPlaying(true);
      }
      return;
    }
    setPlaying(false);
    setStep(i + 1);
  };

  const currentMoveStr = step > 0 ? moves[step - 1] : null;
  const currentMoveSpec = currentMoveStr ? getMoveSpec(currentMoveStr) : null;

  return (
    <div className="animator-box">
      <div className="animator-visual">
        <div
          className="animator-canvas-wrap"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = { active: true, x: e.clientX, y: e.clientY, yaw, pitch };
          }}
          onPointerMove={(e) => {
            if (!dragRef.current.active) return;
            const dx = e.clientX - dragRef.current.x;
            const dy = e.clientY - dragRef.current.y;
            setYaw(dragRef.current.yaw + dx * 0.012);
            setPitch(Math.max(-1.25, Math.min(1.25, dragRef.current.pitch + dy * 0.012)));
          }}
          onPointerUp={() => {
            dragRef.current.active = false;
          }}
          onPointerCancel={() => {
            dragRef.current.active = false;
          }}
          title="拖曳可 360° 旋轉檢視魔術方塊各面"
        >
          <canvas
            ref={canvasRef}
            style={{ width: size, height: size, display: 'block', cursor: 'grab' }}
            aria-label="3D 互動旋轉魔術方塊動畫"
          />
          <button
            type="button"
            className="animator-reset-cam"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              setYaw(DEFAULT_YAW);
              setPitch(DEFAULT_PITCH);
            }}
            title="重設 3D 視角"
          >
            <Compass size={12} />
            <span>重設視角</span>
          </button>
        </div>

        <div className="animator-meta">
          {currentMoveSpec && (
            <div className="animator-move-card">
              <span className="animator-move-big">{currentMoveStr}</span>
              <span className="animator-move-desc">{currentMoveSpec.labelZh}</span>
            </div>
          )}

          <span className="animator-step-label">
            步驟 {step} / {moves.length}
            {step === 0 ? ' · 可拖曳方塊轉動視角' : step === moves.length ? ' · 復原完成！' : ''}
          </span>

          <div className="animator-controls">
            <button
              type="button"
              className="anim-btn"
              onClick={() => {
                setPlaying(false);
                animRef.current.active = false;
                setStep(hasValidLoop && loopStart !== null ? loopStart : 0);
              }}
              title={hasValidLoop ? '回到 A 點' : '回到起始'}
              aria-label="回到起始"
            >
              <RotateCcw size={14} />
            </button>
            <button
              type="button"
              className="anim-btn"
              onClick={handleStepBack}
              disabled={step === 0}
              title="上一步（平滑倒轉）"
              aria-label="上一步"
            >
              <SkipBack size={14} />
            </button>
            <button
              type="button"
              className="anim-btn anim-btn--primary"
              onClick={handleTogglePlay}
              title={playing ? '暫停' : '播放 3D 動畫'}
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
              <span>{playing ? '暫停' : step >= moves.length && !hasValidLoop ? '重播' : '播放'}</span>
            </button>
            <button
              type="button"
              className="anim-btn"
              onClick={handleStepForward}
              disabled={step >= moves.length}
              title="下一步（平滑轉動）"
              aria-label="下一步"
            >
              <SkipForward size={14} />
            </button>
            <button
              type="button"
              className="anim-btn anim-btn--speed"
              onClick={handleCycleSpeed}
              title="切換播放速度（0.5x～2x）"
            >
              {speed}x
            </button>
            <button
              type="button"
              className={`anim-btn ${abMode ? 'anim-btn--active' : ''}`}
              onClick={handleToggleAbMode}
              title="A–B 片段循環：點選起點與終點步驟反覆慢動作重播"
            >
              <Repeat size={13} />
              <span>A–B</span>
            </button>
          </div>
        </div>
      </div>

      {/* A–B segment loop status bar */}
      {abMode && (
        <div className="animator-ab-bar">
          <span className="animator-ab-bar__text">
            {loopStart === null
              ? '請點選下方步驟作為起點 (A)'
              : loopEnd === null
                ? `已選起點 A（第 ${loopStart + 1} 步），請點選結束步驟 (B)`
                : `A–B 循環：第 ${loopStart + 1}–${loopEnd + 1} 步（共 ${loopEnd - loopStart + 1} 步）· 點步驟可重選`}
          </span>
          <button
            type="button"
            className="animator-ab-bar__close"
            onClick={handleToggleAbMode}
            title="關閉 A–B 循環"
          >
            <X size={13} />
            <span>結束循環</span>
          </button>
        </div>
      )}

      {/* Clickable move token strip */}
      <div className="move-tokens" aria-label="公式步驟列表">
        {moves.map((mv, i) => {
          const isCurrent = step === i + 1;
          const isDone = step > i + 1;
          const isLoopA = abMode && loopStart === i;
          const isLoopB = abMode && loopEnd === i;
          const isInLoop =
            hasValidLoop && loopStart !== null && loopEnd !== null && i >= loopStart && i <= loopEnd;
          return (
            <button
              key={`${mv}-${i}`}
              type="button"
              className={`move-token ${
                isCurrent ? 'move-token--current' : isDone ? 'move-token--done' : ''
              } ${isInLoop || isLoopA ? 'move-token--ab' : ''}`}
              onClick={() => handleTokenClick(i)}
            >
              {isLoopA && isLoopB ? (
                <span className="move-token__pin">A·B</span>
              ) : isLoopA ? (
                <span className="move-token__pin">A</span>
              ) : isLoopB ? (
                <span className="move-token__pin">B</span>
              ) : null}
              {mv}
            </button>
          );
        })}
      </div>
    </div>
  );
};
