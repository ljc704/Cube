import React, { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import {
  applyMove,
  CFOP_COLORS,
  getCaseState,
  parseMoves,
  type CubeState,
} from '../utils/cubeEngine';

interface CubeAnimatorProps {
  algorithm: string;
  size?: number;
}

const IsoCubeSvg: React.FC<{ state: CubeState; size: number; activeMove?: string }> = ({
  state,
  size,
  activeMove,
}) => {
  const cx = 64;
  const cy = 66;
  const step = 16.5;
  const cos30 = 0.866;
  const sin30 = 0.5;
  const inset = 0.075;

  const proj = (x: number, y: number, z: number): [number, number] => [
    cx + (x - z) * step * cos30,
    cy + (x + z) * step * sin30 - y * step,
  ];
  const pts = (arr: Array<[number, number]>) =>
    arr.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  const quads: Array<{ key: string; points: string; fill: string }> = [];

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const x0 = -1.5 + c + inset;
      const x1 = -1.5 + c + 1 - inset;
      const z0 = -1.5 + r + inset;
      const z1 = -1.5 + r + 1 - inset;
      quads.push({
        key: `u-${r}-${c}`,
        points: pts([proj(x0, 1.5, z0), proj(x1, 1.5, z0), proj(x1, 1.5, z1), proj(x0, 1.5, z1)]),
        fill: CFOP_COLORS[state[r * 3 + c]],
      });

      const y0 = 1.5 - r - inset;
      const y1 = 1.5 - r - 1 + inset;
      quads.push({
        key: `f-${r}-${c}`,
        points: pts([proj(x0, y0, 1.5), proj(x1, y0, 1.5), proj(x1, y1, 1.5), proj(x0, y1, 1.5)]),
        fill: CFOP_COLORS[state[18 + r * 3 + c]],
      });

      const rz0 = 1.5 - c - inset;
      const rz1 = 1.5 - c - 1 + inset;
      quads.push({
        key: `r-${r}-${c}`,
        points: pts([proj(1.5, y0, rz0), proj(1.5, y0, rz1), proj(1.5, y1, rz1), proj(1.5, y1, rz0)]),
        fill: CFOP_COLORS[state[9 + r * 3 + c]],
      });
    }
  }

  return (
    <div className="animator-stage">
      <svg width={size} height={size} viewBox="0 0 128 128" aria-label="3D 魔術方塊動畫">
        <polygon
          points={pts([
            proj(-1.56, 1.56, -1.56),
            proj(1.56, 1.56, -1.56),
            proj(1.56, -1.56, -1.56),
            proj(1.56, -1.56, 1.56),
            proj(-1.56, -1.56, 1.56),
            proj(-1.56, 1.56, 1.56),
          ])}
          fill="#141518"
        />
        {quads.map((q) => (
          <polygon
            key={q.key}
            points={q.points}
            fill={q.fill}
            stroke="#141518"
            strokeWidth={1.1}
            strokeLinejoin="round"
          />
        ))}
      </svg>
      {activeMove && (
        <span className="animator-move-badge" key={activeMove}>
          {activeMove}
        </span>
      )}
    </div>
  );
};

export const CubeAnimator: React.FC<CubeAnimatorProps> = ({ algorithm, size = 148 }) => {
  const moves = useMemo(() => parseMoves(algorithm), [algorithm]);

  // Precompute all states from step 0 (unsolved case) to step N (solved)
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
  const [speed, setSpeed] = useState<0.5 | 1 | 1.5>(1);

  // Reset when formula changes
  useEffect(() => {
    setStep(0);
    setPlaying(false);
  }, [algorithm]);

  // Playback timer
  useEffect(() => {
    if (!playing) return;
    if (step >= moves.length) {
      setPlaying(false);
      return;
    }
    const intervalMs = Math.round(620 / speed);
    const id = window.setTimeout(() => {
      setStep((s) => {
        if (s + 1 >= moves.length) {
          setPlaying(false);
          return moves.length;
        }
        return s + 1;
      });
    }, intervalMs);
    return () => window.clearTimeout(id);
  }, [playing, step, moves.length, speed]);

  const handleTogglePlay = () => {
    if (playing) {
      setPlaying(false);
    } else {
      if (step >= moves.length) setStep(0);
      setPlaying(true);
    }
  };

  const currentFrame = frames[Math.min(step, frames.length - 1)] ?? frames[0];
  const currentMove = step > 0 ? moves[step - 1] : undefined;

  return (
    <div className="animator-box">
      <div className="animator-visual">
        <IsoCubeSvg state={currentFrame} size={size} activeMove={currentMove} />
        <div className="animator-meta">
          <span className="animator-step-label">
            步驟 {step} / {moves.length}
            {step === 0 ? '（起始狀態）' : step === moves.length ? '（完成！）' : ''}
          </span>
          <div className="animator-controls">
            <button
              type="button"
              className="anim-btn"
              onClick={() => {
                setPlaying(false);
                setStep(0);
              }}
              title="回到起始"
              aria-label="回到起始"
            >
              <RotateCcw size={14} />
            </button>
            <button
              type="button"
              className="anim-btn"
              onClick={() => {
                setPlaying(false);
                setStep((s) => Math.max(0, s - 1));
              }}
              disabled={step === 0}
              title="上一步"
              aria-label="上一步"
            >
              <SkipBack size={14} />
            </button>
            <button
              type="button"
              className="anim-btn anim-btn--primary"
              onClick={handleTogglePlay}
              title={playing ? '暫停' : '播放動畫'}
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
              <span>{playing ? '暫停' : step >= moves.length ? '重播' : '播放'}</span>
            </button>
            <button
              type="button"
              className="anim-btn"
              onClick={() => {
                setPlaying(false);
                setStep((s) => Math.min(moves.length, s + 1));
              }}
              disabled={step >= moves.length}
              title="下一步"
              aria-label="下一步"
            >
              <SkipForward size={14} />
            </button>
            <button
              type="button"
              className="anim-btn anim-btn--speed"
              onClick={() => setSpeed((sp) => (sp === 1 ? 1.5 : sp === 1.5 ? 0.5 : 1))}
              title="切換播放速度"
            >
              {speed}x
            </button>
          </div>
        </div>
      </div>

      {/* Clickable move token strip */}
      <div className="move-tokens" aria-label="公式步驟列表">
        {moves.map((mv, i) => {
          const isCurrent = step === i + 1;
          const isDone = step > i + 1;
          return (
            <button
              key={`${mv}-${i}`}
              type="button"
              className={`move-token ${
                isCurrent ? 'move-token--current' : isDone ? 'move-token--done' : ''
              }`}
              onClick={() => {
                setPlaying(false);
                setStep(i + 1);
              }}
            >
              {mv}
            </button>
          );
        })}
      </div>
    </div>
  );
};
