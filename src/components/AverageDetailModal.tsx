import React, { useMemo, useState } from 'react';
import { Check, Copy, Share2, Trophy, X } from 'lucide-react';
import { useOverlayBack } from '../hooks/useHistoryBack';
import type { Penalty, SolveRecord } from '../types/cube';
import { generateCompShareCard } from '../utils/shareCard';
import { calculateAoN, formatSolveDisplay, formatTime, getEffectiveTime } from '../utils/stats';

export interface AverageDetailData {
  title: string;
  subtitle?: string;
  solves: SolveRecord[]; // Chronological order (#1 .. #N)
  isCompetition?: boolean;
  cfopLearned?: number;
}

interface AverageDetailModalProps {
  data: AverageDetailData | null;
  onClose: () => void;
  onSelectSolve: (solveId: string) => void;
  onTogglePenalty: (id: string, penalty: Penalty) => void;
}

function getTrimmedIndices(solves: SolveRecord[]): { bestIdx: number; worstIdx: number } {
  if (solves.length < 3) return { bestIdx: -1, worstIdx: -1 };
  const vals = solves.map((s) => {
    const t = getEffectiveTime(s);
    return t === null ? Infinity : t;
  });
  let minV = Infinity;
  let maxV = -1;
  let bestIdx = -1;
  let worstIdx = -1;
  vals.forEach((v, i) => {
    if (v < minV) {
      minV = v;
      bestIdx = i;
    }
    if (v >= maxV) {
      maxV = v;
      worstIdx = i;
    }
  });
  return { bestIdx, worstIdx };
}

export const AverageDetailModal: React.FC<AverageDetailModalProps> = ({
  data,
  onClose,
  onSelectSolve,
  onTogglePenalty,
}) => {
  const [copied, setCopied] = useState(false);

  useOverlayBack(Boolean(data), onClose, 'avg-detail-modal');

  const metrics = useMemo(() => {
    if (!data || data.solves.length === 0) {
      return { avg: null as number | null, best: null as number | null, bestIdx: -1, worstIdx: -1 };
    }
    const n = data.solves.length;
    const avg = calculateAoN([...data.solves].reverse(), n) ?? null;
    const valid = data.solves
      .map((s) => getEffectiveTime(s))
      .filter((t): t is number => t !== null);
    const best = valid.length > 0 ? Math.min(...valid) : null;
    const { bestIdx, worstIdx } = getTrimmedIndices(data.solves);
    return { avg, best, bestIdx, worstIdx };
  }, [data]);

  if (!data) return null;

  const isAo5 = data.solves.length === 5;

  const handleCopyText = async () => {
    const listStr = data.solves
      .map((sv, idx) => {
        const t = formatSolveDisplay(sv);
        return idx === metrics.bestIdx || idx === metrics.worstIdx ? `(${t})` : t;
      })
      .join(', ');
    const lines = [
      `CubeFlow ${data.title}`,
      `${isAo5 ? 'Ao5' : `Ao${data.solves.length}`}: ${formatTime(metrics.avg)} | ${
        data.isCompetition ? 'SB' : '最佳單次'
      }: ${formatTime(metrics.best)}`,
      `明細: ${listStr}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={data.title}
      onClick={onClose}
    >
      <div className="modal-card modal-card--wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-card__header">
          <div className="confirm-title-wrap">
            <span className="comp-trophy-badge" aria-hidden="true">
              <Trophy size={18} />
            </span>
            <div>
              <h3 className="modal-card__title" style={{ margin: 0 }}>
                {data.title}
              </h3>
              {data.subtitle && <p className="modal-card__sub">{data.subtitle}</p>}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="關閉">
            <X size={18} />
          </button>
        </div>

        <div className="comp-modal-hero">
          <div className="comp-modal-stat">
            <span className="comp-modal-stat__label">
              {isAo5 ? 'Ao5 平均' : `Ao${data.solves.length} 平均`}
            </span>
            <strong className="comp-modal-stat__val">{formatTime(metrics.avg)}</strong>
          </div>
          <div className="comp-modal-stat">
            <span className="comp-modal-stat__label">
              {data.isCompetition ? '本輪 SB（單次最佳）' : '區間最佳單次'}
            </span>
            <strong className="comp-modal-stat__val comp-modal-stat__val--green">
              {metrics.best !== null ? formatTime(metrics.best) : '—'}
            </strong>
          </div>
        </div>

        <div className="comp-modal-list">
          {data.solves.map((sv, idx) => {
            const isBest = idx === metrics.bestIdx;
            const isWorst = idx === metrics.worstIdx;
            const tStr = formatSolveDisplay(sv);
            return (
              <div
                key={sv.id}
                className={`comp-modal-row comp-modal-row--clickable ${
                  isBest || isWorst ? 'comp-modal-row--trimmed' : ''
                }`}
                onClick={() => onSelectSolve(sv.id)}
                title="點擊檢視打亂展開圖與解法重建筆記"
              >
                <span className="comp-modal-row__idx">#{idx + 1}</span>
                <strong
                  className={`comp-modal-row__time ${
                    sv.penalty === 'DNF'
                      ? 'solve-row__time--dnf'
                      : sv.penalty === '+2'
                        ? 'solve-row__time--warn'
                        : ''
                  }`}
                >
                  {isBest || isWorst ? `(${tStr})` : tStr}
                </strong>
                <span className="comp-modal-row__scramble">{sv.scramble}</span>
                {isBest && <span className="trim-tag trim-tag--best">最速剔除</span>}
                {isWorst && <span className="trim-tag trim-tag--worst">最慢剔除</span>}
                <div
                  className="comp-modal-row__actions"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className={`penalty-btn penalty-btn--sm ${
                      sv.penalty === '+2' ? 'penalty-btn--active-warn' : ''
                    }`}
                    onClick={() => onTogglePenalty(sv.id, sv.penalty === '+2' ? 'none' : '+2')}
                  >
                    +2
                  </button>
                  <button
                    type="button"
                    className={`penalty-btn penalty-btn--sm ${
                      sv.penalty === 'DNF' ? 'penalty-btn--active-danger' : ''
                    }`}
                    onClick={() => onTogglePenalty(sv.id, sv.penalty === 'DNF' ? 'none' : 'DNF')}
                  >
                    DNF
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="modal-card__footer">
          {data.isCompetition && isAo5 && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                generateCompShareCard({
                  ao5: metrics.avg,
                  sb: metrics.best,
                  solves: data.solves,
                  bestIdx: metrics.bestIdx,
                  worstIdx: metrics.worstIdx,
                  cfopLearned: data.cfopLearned ?? 0,
                }).catch(() => {});
              }}
            >
              <Share2 size={14} />
              <span>產生戰績圖</span>
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={handleCopyText}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{copied ? '已複製成績' : '複製明細'}</span>
          </button>
          <button type="button" className="btn-primary" onClick={onClose}>
            <span>關閉</span>
          </button>
        </div>
      </div>
    </div>
  );
};
