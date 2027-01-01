import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Eye,
  FileText,
  Flag,
  Flame,
  Medal,
  Minus,
  Scale,
  Share2,
  Trash2,
  TrendingDown,
  TrendingUp,
  Trophy,
  Upload,
} from 'lucide-react';
import { ALL_CFOP_ALGORITHMS } from '../data/cfop';
import type {
  CompRound,
  Penalty,
  ProgressMap,
  PuzzleEvent,
  SolveRecord,
} from '../types/cube';
import { computeTps, countReconstructionMoves } from '../utils/reconstruction';
import { generateOverviewShareCard } from '../utils/shareCard';
import {
  calculateAoN,
  computeSessionStats,
  formatSolveDisplay,
  formatTime,
  getEffectiveTime,
} from '../utils/stats';
import { AverageDetailModal, type AverageDetailData } from './AverageDetailModal';
import { ConfirmModal } from './ConfirmModal';
import { GithubBackupCard } from './GithubBackupCard';
import { SolveDetailModal } from './SolveDetailModal';
import type { CloudBackupPayload, GithubSyncConfig } from '../utils/githubSync';

interface StatsViewProps {
  event: PuzzleEvent;
  onChangeEvent: (ev: PuzzleEvent) => void;
  timePrecision: 2 | 3;
  solves: SolveRecord[];
  compRounds: CompRound[];
  progress: ProgressMap;
  ghConfig: GithubSyncConfig | null;
  ghSyncing: boolean;
  onUpdateGhConfig: (next: GithubSyncConfig | null) => void;
  onBuildPayload: () => CloudBackupPayload;
  onApplyPayload: (payload: CloudBackupPayload) => void;
  onSyncNow: (source?: 'manual' | 'auto') => Promise<void>;
  onTogglePenalty: (id: string, penalty: Penalty) => void;
  onUpdateSolve: (id: string, patch: Partial<SolveRecord>) => void;
  onDeleteSolve: (id: string) => void;
  onClearSolves: (event?: PuzzleEvent) => void;
  onExportData: () => void;
  onImportData: (file: File) => Promise<void>;
  onGoToTimer: () => void;
}

interface ChartPoint {
  index: number;
  timeMs: number;
  ao5: number | null;
  ao12: number | null;
  dateLabel: string;
  dayKey: string;
}

function formatDeltaSec(deltaMs: number): string {
  return (Math.abs(deltaMs) / 1000).toFixed(2);
}

const TrendChart: React.FC<{ solves: SolveRecord[] }> = ({ solves }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const points = useMemo<ChartPoint[]>(() => {
    const chrono = [...solves].reverse();
    const list: ChartPoint[] = [];
    for (let i = 0; i < chrono.length; i++) {
      const s = chrono[i];
      const t = getEffectiveTime(s);
      if (t === null) continue;
      const windowDesc = chrono.slice(0, i + 1).reverse();
      const ao5 = calculateAoN(windowDesc, 5);
      const ao12 = calculateAoN(windowDesc, 12);
      const d = new Date(s.createdAt);
      const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      list.push({
        index: i + 1,
        timeMs: t,
        ao5: ao5 ?? null,
        ao12: ao12 ?? null,
        dateLabel: d.toLocaleString('zh-TW', {
          month: 'numeric',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        dayKey,
      });
    }
    return list;
  }, [solves]);

  const progressTrend = useMemo(() => {
    const n = points.length;
    if (n < 2) return null;

    const meanX = (n - 1) / 2;
    const sumY = points.reduce((acc, p) => acc + p.timeMs, 0);
    const meanY = sumY / n;

    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      const dx = i - meanX;
      num += dx * (points[i].timeMs - meanY);
      den += dx * dx;
    }
    const slope = den > 0 ? num / den : 0;
    const startY = meanY - slope * meanX;
    const endY = startY + slope * (n - 1);
    const totalDeltaMs = endY - startY;
    const pctChange = startY > 0 ? (totalDeltaMs / startY) * 100 : 0;
    const direction: 'improved' | 'slower' | 'flat' =
      Math.abs(totalDeltaMs) < 150 ? 'flat' : totalDeltaMs < 0 ? 'improved' : 'slower';

    let recentSummary: { size: number; avgMs: number; diffVsMeanMs: number } | null = null;
    if (n >= 4) {
      const recentSize = n >= 10 ? 10 : n >= 6 ? 5 : Math.floor(n / 2);
      const recentSlice = points.slice(-recentSize);
      const recentAvg = recentSlice.reduce((acc, p) => acc + p.timeMs, 0) / recentSize;
      recentSummary = {
        size: recentSize,
        avgMs: recentAvg,
        diffVsMeanMs: recentAvg - meanY,
      };
    }

    let stageCompare: {
      labelFrom: string;
      labelTo: string;
      fromAvgMs: number;
      toAvgMs: number;
      deltaMs: number;
    } | null = null;

    const firstDayKey = points[0].dayKey;
    const lastDayKey = points[n - 1].dayKey;
    if (firstDayKey !== lastDayKey) {
      const firstDayPts = points.filter((p) => p.dayKey === firstDayKey);
      const lastDayPts = points.filter((p) => p.dayKey === lastDayKey);
      const fromAvgMs = firstDayPts.reduce((acc, p) => acc + p.timeMs, 0) / firstDayPts.length;
      const toAvgMs = lastDayPts.reduce((acc, p) => acc + p.timeMs, 0) / lastDayPts.length;
      stageCompare = {
        labelFrom: '首日',
        labelTo: '最近',
        fromAvgMs,
        toAvgMs,
        deltaMs: toAvgMs - fromAvgMs,
      };
    } else if (n >= 6) {
      const mid = Math.floor(n / 2);
      const firstHalf = points.slice(0, mid);
      const secondHalf = points.slice(mid);
      const fromAvgMs = firstHalf.reduce((acc, p) => acc + p.timeMs, 0) / firstHalf.length;
      const toAvgMs = secondHalf.reduce((acc, p) => acc + p.timeMs, 0) / secondHalf.length;
      stageCompare = {
        labelFrom: '前半',
        labelTo: '後半',
        fromAvgMs,
        toAvgMs,
        deltaMs: toAvgMs - fromAvgMs,
      };
    }

    return {
      startY,
      endY,
      totalDeltaMs,
      pctChange,
      direction,
      recentSummary,
      stageCompare,
    };
  }, [points]);

  if (points.length < 2) {
    return (
      <div className="chart-empty">
        完成至少 2 次有效復原後，這裡會自動繪製你的成績趨勢圖與進步分析（達 5 次解鎖 Ao5、12 次解鎖 Ao12 曲線）。
      </div>
    );
  }

  const width = 760;
  const height = 220;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const allValues = points.flatMap((p) =>
    [p.timeMs, p.ao5, p.ao12].filter((v): v is number => v !== null)
  );
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = Math.max(1000, rawMax - rawMin);
  const yMin = Math.max(0, rawMin - span * 0.12);
  const yMax = rawMax + span * 0.12;

  const xOf = (i: number) =>
    padL + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const yOf = (ms: number) => padT + innerH - ((ms - yMin) / (yMax - yMin)) * innerH;
  const clampY = (y: number) => Math.max(padT, Math.min(padT + innerH, y));

  const singlePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.timeMs).toFixed(1)}`)
    .join(' ');

  const buildAvgPath = (key: 'ao5' | 'ao12') => {
    let d = '';
    points.forEach((p, i) => {
      const val = p[key];
      if (val === null) return;
      d += `${d ? ' L ' : 'M '}${xOf(i).toFixed(1)} ${yOf(val).toFixed(1)}`;
    });
    return d;
  };

  const ao5Path = buildAvgPath('ao5');
  const ao12Path = buildAvgPath('ao12');

  const yTicks = [0, 0.33, 0.66, 1].map((t) => yMin + (yMax - yMin) * t);
  const hovered = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div className="chart-wrap">
      {progressTrend && (
        <div className="trend-summary-bar" aria-label="進步趨勢摘要">
          <span
            className={`trend-pill ${
              progressTrend.direction === 'improved'
                ? 'trend-pill--good'
                : progressTrend.direction === 'slower'
                  ? 'trend-pill--warn'
                  : 'trend-pill--flat'
            }`}
          >
            {progressTrend.direction === 'improved' ? (
              <TrendingDown size={14} />
            ) : progressTrend.direction === 'slower' ? (
              <TrendingUp size={14} />
            ) : (
              <Minus size={14} />
            )}
            <span>
              {progressTrend.direction === 'improved'
                ? `整體進步 ${formatDeltaSec(progressTrend.totalDeltaMs)}s（-${Math.abs(
                    progressTrend.pctChange
                  ).toFixed(1)}%）`
                : progressTrend.direction === 'slower'
                  ? `趨勢放慢 +${formatDeltaSec(progressTrend.totalDeltaMs)}s（+${Math.abs(
                      progressTrend.pctChange
                    ).toFixed(1)}%）`
                  : '整體成績趨勢持平'}
            </span>
          </span>

          {progressTrend.recentSummary && (
            <span
              className={`trend-pill ${
                progressTrend.recentSummary.diffVsMeanMs <= -50
                  ? 'trend-pill--good'
                  : progressTrend.recentSummary.diffVsMeanMs >= 50
                    ? 'trend-pill--warn'
                    : 'trend-pill--flat'
              }`}
            >
              <span>
                近 {progressTrend.recentSummary.size} 轉{' '}
                <strong>{formatTime(progressTrend.recentSummary.avgMs)}s</strong>
                {Math.abs(progressTrend.recentSummary.diffVsMeanMs) < 50
                  ? '（與平均持平）'
                  : progressTrend.recentSummary.diffVsMeanMs < 0
                    ? `（比平均快 ${formatDeltaSec(progressTrend.recentSummary.diffVsMeanMs)}s）`
                    : `（比平均慢 ${formatDeltaSec(progressTrend.recentSummary.diffVsMeanMs)}s）`}
              </span>
            </span>
          )}

          {progressTrend.stageCompare && (
            <span
              className={`trend-pill ${
                progressTrend.stageCompare.deltaMs <= -50
                  ? 'trend-pill--good'
                  : progressTrend.stageCompare.deltaMs >= 50
                    ? 'trend-pill--warn'
                    : 'trend-pill--flat'
              }`}
            >
              <span>
                {progressTrend.stageCompare.labelFrom}{' '}
                <strong>{formatTime(progressTrend.stageCompare.fromAvgMs)}s</strong> →{' '}
                {progressTrend.stageCompare.labelTo}{' '}
                <strong>{formatTime(progressTrend.stageCompare.toAvgMs)}s</strong>
                {Math.abs(progressTrend.stageCompare.deltaMs) >= 50
                  ? `（${progressTrend.stageCompare.deltaMs < 0 ? '-' : '+'}${formatDeltaSec(
                      progressTrend.stageCompare.deltaMs
                    )}s）`
                  : ''}
              </span>
            </span>
          )}
        </div>
      )}

      <div className="chart-legend">
        <span className="chart-legend__item">
          <i className="swatch swatch--single" /> 單次成績
        </span>
        {ao5Path && (
          <span className="chart-legend__item">
            <i className="swatch swatch--ao5" /> Ao5
          </span>
        )}
        {ao12Path && (
          <span className="chart-legend__item">
            <i className="swatch swatch--ao12" /> Ao12
          </span>
        )}
        {progressTrend && (
          <span className="chart-legend__item">
            <i className="swatch swatch--trend" /> 進步趨勢線
          </span>
        )}
        {hovered && (
          <span className="chart-tooltip-inline">
            #{hovered.index} · <strong>{formatTime(hovered.timeMs)}s</strong>
            {hovered.ao5 ? ` · Ao5 ${formatTime(hovered.ao5)}` : ''}
            <span> ({hovered.dateLabel})</span>
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="trend-svg"
        role="img"
        aria-label="魔術方塊成績趨勢圖"
      >
        {yTicks.map((ms, idx) => {
          const y = yOf(ms);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--border-subtle)"
                strokeDasharray="3 4"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="12"
                fill="var(--text-muted)"
                fontFamily="var(--font-mono)"
              >
                {formatTime(ms)}
              </text>
            </g>
          );
        })}

        <path
          d={singlePath}
          fill="none"
          stroke="var(--chart-single)"
          strokeWidth={1.75}
          strokeLinejoin="round"
        />

        {progressTrend && (
          <line
            x1={xOf(0)}
            y1={clampY(yOf(progressTrend.startY))}
            x2={xOf(points.length - 1)}
            y2={clampY(yOf(progressTrend.endY))}
            stroke="#2563EB"
            strokeWidth={2}
            strokeDasharray="6 4"
            strokeOpacity={0.85}
          />
        )}

        {ao5Path && (
          <path d={ao5Path} fill="none" stroke="#15803D" strokeWidth={2.2} strokeLinejoin="round" />
        )}

        {ao12Path && (
          <path d={ao12Path} fill="none" stroke="#B45309" strokeWidth={2.2} strokeLinejoin="round" />
        )}

        {points.map((p, i) => {
          const cx = xOf(i);
          const cy = yOf(p.timeMs);
          const isHovered = hoveredIdx === i;
          return (
            <g key={p.index}>
              <circle
                cx={cx}
                cy={cy}
                r={isHovered ? 5 : points.length > 40 ? 2.2 : 3.2}
                fill={isHovered ? 'var(--text-primary)' : 'var(--chart-single)'}
                stroke="var(--bg-card)"
                strokeWidth={1.5}
              />
              <circle
                cx={cx}
                cy={cy}
                r={12}
                fill="transparent"
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface DistBucket {
  sec: number;
  count: number;
  pct: number;
}

const DistributionChart: React.FC<{ solves: SolveRecord[] }> = ({ solves }) => {
  const [selectedSec, setSelectedSec] = useState<number | null>(null);

  const { buckets, maxCount, totalValid, modeBucket } = useMemo(() => {
    const counts = new Map<number, number>();
    let valid = 0;
    let minSec = Infinity;
    let maxSec = -Infinity;

    for (const s of solves) {
      const t = getEffectiveTime(s);
      if (t === null) continue;
      const sec = Math.floor(t / 1000);
      counts.set(sec, (counts.get(sec) ?? 0) + 1);
      valid += 1;
      if (sec < minSec) minSec = sec;
      if (sec > maxSec) maxSec = sec;
    }

    if (valid === 0) {
      return {
        buckets: [] as DistBucket[],
        maxCount: 0,
        totalValid: 0,
        modeBucket: null as DistBucket | null,
      };
    }

    const list: DistBucket[] = [];
    let best: DistBucket | null = null;
    let maxC = 0;

    for (let sec = minSec; sec <= maxSec; sec++) {
      const count = counts.get(sec) ?? 0;
      const item: DistBucket = {
        sec,
        count,
        pct: (count / valid) * 100,
      };
      list.push(item);
      if (count > maxC) {
        maxC = count;
        best = item;
      }
    }

    return { buckets: list, maxCount: maxC, totalValid: valid, modeBucket: best };
  }, [solves]);

  if (totalValid === 0) {
    return (
      <div className="chart-empty">
        完成至少 1 次有效復原後，這裡會以 1 秒為區間自動繪製你的成績分佈圖。
      </div>
    );
  }

  const activeBucket =
    selectedSec !== null ? (buckets.find((b) => b.sec === selectedSec) ?? null) : null;

  return (
    <div className="dist-wrap">
      <div className="dist-meta-bar">
        {modeBucket && (
          <span className="dist-meta-pill">
            最常落在 <strong>{modeBucket.sec}–{modeBucket.sec + 1}s</strong>（{modeBucket.count} 次 ·{' '}
            {modeBucket.pct.toFixed(1)}%）
          </span>
        )}
        {activeBucket && (
          <span className="chart-tooltip-inline">
            <strong>
              {activeBucket.sec}–{activeBucket.sec + 1}s
            </strong>{' '}
            · {activeBucket.count} 次（{activeBucket.pct.toFixed(1)}%）
          </span>
        )}
      </div>

      <div className="dist-scroll">
        <div
          className="dist-bars"
          role="img"
          aria-label="以 1 秒為區間的魔術方塊成績分佈直方圖"
          style={{
            minWidth: buckets.length > 14 ? `${buckets.length * 38}px` : undefined,
          }}
        >
          {buckets.map((b) => {
            const heightPct = maxCount > 0 ? (b.count / maxCount) * 100 : 0;
            const isMode = modeBucket !== null && b.count === maxCount && b.count > 0;
            const isActive = selectedSec === b.sec;
            return (
              <button
                key={b.sec}
                type="button"
                className={`dist-col ${isActive ? 'dist-col--active' : ''}`}
                onMouseEnter={() => setSelectedSec(b.sec)}
                onMouseLeave={() => setSelectedSec(null)}
                onClick={() => setSelectedSec((prev) => (prev === b.sec ? null : b.sec))}
                title={`${b.sec}–${b.sec + 1}s：${b.count} 次（${b.pct.toFixed(1)}%）`}
              >
                <span className={`dist-col__count ${b.count === 0 ? 'dist-col__count--zero' : ''}`}>
                  {b.count > 0 ? b.count : ''}
                </span>
                <div className="dist-col__track">
                  <div
                    className={`dist-col__bar ${isMode ? 'dist-col__bar--mode' : ''} ${
                      b.count === 0 ? 'dist-col__bar--empty' : ''
                    }`}
                    style={{ height: b.count > 0 ? `${Math.max(8, heightPct)}%` : '2px' }}
                  />
                </div>
                <span className="dist-col__label">{b.sec}s</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface SinglePbEvent {
  solve: SolveRecord;
  timeMs: number;
  deltaMs: number | null;
  createdAt: number;
}

interface Ao5PbEvent {
  id: string;
  timeMs: number;
  deltaMs: number | null;
  createdAt: number;
  solves: SolveRecord[];
}

const PbMilestonesCard: React.FC<{
  event: PuzzleEvent;
  solves: SolveRecord[];
  compRounds: CompRound[];
  onSelectSolve: (solveId: string) => void;
  onSelectAo5: (ev: Ao5PbEvent) => void;
}> = ({ event, solves, compRounds, onSelectSolve, onSelectAo5 }) => {
  const [timelineTab, setTimelineTab] = useState<'single' | 'ao5'>('single');
  const [expandedTimeline, setExpandedTimeline] = useState(false);

  const singleHistory = useMemo<SinglePbEvent[]>(() => {
    const chrono = [...solves].reverse();
    let best = Infinity;
    const list: SinglePbEvent[] = [];
    for (const s of chrono) {
      const t = getEffectiveTime(s);
      if (t !== null && t < best) {
        list.push({
          solve: s,
          timeMs: t,
          deltaMs: best === Infinity ? null : t - best,
          createdAt: s.createdAt,
        });
        best = t;
      }
    }
    return list.reverse();
  }, [solves]);

  const ao5History = useMemo<Ao5PbEvent[]>(() => {
    let best = Infinity;
    const list: Ao5PbEvent[] = [];
    const chrono = [...compRounds].reverse();
    for (const r of chrono) {
      if (r.ao5 !== null && Number.isFinite(r.ao5) && r.ao5 < best) {
        list.push({
          id: r.id,
          timeMs: r.ao5,
          deltaMs: best === Infinity ? null : r.ao5 - best,
          createdAt: r.completedAt,
          solves: r.solves,
        });
        best = r.ao5;
      }
    }
    return list.reverse();
  }, [compRounds]);

  const bestSingle = singleHistory[0]?.timeMs ?? null;
  const bestAo5 = ao5History[0]?.timeMs ?? null;

  const thresholds = useMemo(() => {
    if (event === '2x2') {
      return [10000, 7000, 5000, 4000, 3000, 2000];
    }
    if (bestSingle !== null && bestSingle >= 30000) {
      return [60000, 45000, 30000, 25000, 20000, 15000];
    }
    if (bestSingle !== null && bestSingle < 10000) {
      return [20000, 15000, 12000, 10000, 8000, 7000];
    }
    return [30000, 25000, 20000, 15000, 12000, 10000];
  }, [bestSingle, event]);

  const nextSingleMilestone =
    bestSingle !== null ? thresholds.find((ms) => bestSingle >= ms) ?? null : thresholds[0];
  const nextAo5Milestone =
    bestAo5 !== null ? thresholds.find((ms) => bestAo5 >= ms) ?? null : thresholds[0];

  if (singleHistory.length === 0) return null;

  const activeListLen = timelineTab === 'single' ? singleHistory.length : ao5History.length;
  const visibleCount = expandedTimeline ? activeListLen : 4;

  return (
    <div className="panel-card">
      <div className="panel-card__header">
        <h2 className="panel-card__title comp-title-inline">
          <Award size={16} /> PB 進化歷程 &amp; Sub-X 里程碑
        </h2>
        <span className="panel-card__meta">全部累計 · 破 PB {singleHistory.length} 次</span>
      </div>

      {/* Sub-X Milestone Grid */}
      <div className="milestone-grid" aria-label="Sub-X 里程碑">
        {thresholds.map((ms) => {
          const singleHit = bestSingle !== null && bestSingle < ms;
          const ao5Hit = bestAo5 !== null && bestAo5 < ms;
          const bothHit = singleHit && ao5Hit;
          return (
            <div
              key={ms}
              className={`milestone-card ${
                bothHit
                  ? 'milestone-card--complete'
                  : singleHit
                    ? 'milestone-card--single'
                    : ''
              }`}
            >
              <span className="milestone-card__title">Sub-{ms / 1000}</span>
              <div className="milestone-card__tags">
                <span className={`milestone-tag ${singleHit ? 'milestone-tag--hit' : ''}`}>
                  {singleHit && <Check size={11} />}
                  單次
                </span>
                <span className={`milestone-tag ${ao5Hit ? 'milestone-tag--hit' : ''}`}>
                  {ao5Hit && <Check size={11} />}
                  Ao5
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {(nextSingleMilestone !== null || nextAo5Milestone !== null) && (
        <div className="milestone-next-bar">
          <Flag size={13} />
          <span>
            下個里程碑：
            {bestSingle !== null && nextSingleMilestone !== null && (
              <>
                單次 <strong>Sub-{nextSingleMilestone / 1000}</strong>（還差{' '}
                <strong>{formatDeltaSec(bestSingle - nextSingleMilestone)}s</strong>）
              </>
            )}
            {bestSingle !== null &&
              nextSingleMilestone !== null &&
              bestAo5 !== null &&
              nextAo5Milestone !== null &&
              ' · '}
            {bestAo5 !== null && nextAo5Milestone !== null && (
              <>
                Ao5 <strong>Sub-{nextAo5Milestone / 1000}</strong>（還差{' '}
                <strong>{formatDeltaSec(bestAo5 - nextAo5Milestone)}s</strong>）
              </>
            )}
          </span>
        </div>
      )}

      {/* PB Evolution Timeline */}
      <div className="pb-timeline-section">
        <div className="pb-timeline-head">
          <div className="pb-timeline-tabs" role="tablist" aria-label="PB 歷程類型">
            <button
              type="button"
              role="tab"
              aria-selected={timelineTab === 'single'}
              className={`pb-tab-btn ${timelineTab === 'single' ? 'pb-tab-btn--active' : ''}`}
              onClick={() => {
                setTimelineTab('single');
                setExpandedTimeline(false);
              }}
            >
              單次 PB 歷程 ({singleHistory.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={timelineTab === 'ao5'}
              className={`pb-tab-btn ${timelineTab === 'ao5' ? 'pb-tab-btn--active' : ''}`}
              onClick={() => {
                setTimelineTab('ao5');
                setExpandedTimeline(false);
              }}
            >
              Ao5 PB 歷程 ({ao5History.length})
            </button>
          </div>
          {activeListLen > 4 && (
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() => setExpandedTimeline((prev) => !prev)}
            >
              {expandedTimeline ? '收合' : `展開全部 (${activeListLen})`}
            </button>
          )}
        </div>

        {timelineTab === 'single' ? (
          <div className="pb-timeline">
            {singleHistory.slice(0, visibleCount).map((item, idx) => {
              const dtStr = new Date(item.createdAt).toLocaleString('zh-TW', {
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <button
                  key={item.solve.id}
                  type="button"
                  className={`pb-timeline-row ${idx === 0 ? 'pb-timeline-row--latest' : ''}`}
                  onClick={() => onSelectSolve(item.solve.id)}
                  title="點擊檢視此 PB 復原的打亂圖與詳情"
                >
                  <span className="pb-timeline-dot" aria-hidden="true" />
                  <strong className="pb-timeline-time">{formatTime(item.timeMs)}</strong>
                  <span className="pb-timeline-delta">
                    {item.deltaMs !== null ? `-${formatDeltaSec(item.deltaMs)}s` : '首次紀錄'}
                  </span>
                  <span className="pb-timeline-scramble">{item.solve.scramble}</span>
                  <span className="pb-timeline-date">{dtStr}</span>
                  <ChevronRight size={14} className="kpi-card__arrow" />
                </button>
              );
            })}
          </div>
        ) : ao5History.length === 0 ? (
          <p className="pb-timeline-empty">完成至少 5 轉有效復原後，會在此記錄每次打破 Ao5 PB 的歷程。</p>
        ) : (
          <div className="pb-timeline">
            {ao5History.slice(0, visibleCount).map((item, idx) => {
              const dtStr = new Date(item.createdAt).toLocaleString('zh-TW', {
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`pb-timeline-row ${idx === 0 ? 'pb-timeline-row--latest' : ''}`}
                  onClick={() => onSelectAo5(item)}
                  title="點擊檢視這組 Ao5 PB 的 5 轉成績明細"
                >
                  <span className="pb-timeline-dot" aria-hidden="true" />
                  <strong className="pb-timeline-time">{formatTime(item.timeMs)}</strong>
                  <span className="pb-timeline-delta">
                    {item.deltaMs !== null ? `-${formatDeltaSec(item.deltaMs)}s` : '首次 Ao5'}
                  </span>
                  <span className="pb-timeline-scramble">
                    {item.solves.map((s) => formatSolveDisplay(s)).join(' · ')}
                  </span>
                  <span className="pb-timeline-date">{dtStr}</span>
                  <ChevronRight size={14} className="kpi-card__arrow" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

const SESSION_GAP_MS = 30 * 60 * 1000;

interface TimeSlotStat {
  id: string;
  label: string;
  range: string;
  count: number;
  avgMs: number | null;
}

interface WarmupBucketStat {
  id: string;
  label: string;
  sub: string;
  count: number;
  avgMs: number;
}

const PeakSessionCard: React.FC<{ solves: SolveRecord[] }> = ({ solves }) => {
  const analysis = useMemo(() => {
    const chronoValid = [...solves]
      .reverse()
      .map((s) => ({ solve: s, eff: getEffectiveTime(s) }))
      .filter((x): x is { solve: SolveRecord; eff: number } => x.eff !== null);

    if (chronoValid.length < 4) return null;

    const slotDefs = [
      { id: 'morning', label: '早上', range: '05–12 點', match: (h: number) => h >= 5 && h < 12 },
      { id: 'afternoon', label: '下午', range: '12–18 點', match: (h: number) => h >= 12 && h < 18 },
      { id: 'evening', label: '晚上', range: '18–23 點', match: (h: number) => h >= 18 && h < 23 },
      { id: 'night', label: '深夜', range: '23–05 點', match: (h: number) => h >= 23 || h < 5 },
    ];

    const slotSums = slotDefs.map(() => ({ sum: 0, count: 0 }));
    for (const item of chronoValid) {
      const hour = new Date(item.solve.createdAt).getHours();
      const idx = slotDefs.findIndex((d) => d.match(hour));
      if (idx >= 0) {
        slotSums[idx].sum += item.eff;
        slotSums[idx].count += 1;
      }
    }

    const timeSlots: TimeSlotStat[] = slotDefs.map((d, i) => ({
      id: d.id,
      label: d.label,
      range: d.range,
      count: slotSums[i].count,
      avgMs: slotSums[i].count > 0 ? slotSums[i].sum / slotSums[i].count : null,
    }));

    const qualifiedSlots = timeSlots.filter((s) => s.avgMs !== null && s.count >= 2);
    const poolSlots = qualifiedSlots.length > 0 ? qualifiedSlots : timeSlots.filter((s) => s.avgMs !== null);
    const bestSlot =
      poolSlots.length > 0
        ? poolSlots.reduce((best, cur) => ((cur.avgMs ?? Infinity) < (best.avgMs ?? Infinity) ? cur : best))
        : null;

    // Warm-up curve: split into sessions when gap > 30 mins
    const warmupDefs = [
      { id: '1-5', label: '第 1–5 轉', sub: '冷機起手', min: 1, max: 5 },
      { id: '6-10', label: '第 6–10 轉', sub: '暖身過渡', min: 6, max: 10 },
      { id: '11-20', label: '第 11–20 轉', sub: '進入狀態', min: 11, max: 20 },
      { id: '21-35', label: '第 21–35 轉', sub: '主力區間', min: 21, max: 35 },
      { id: '36+', label: '第 36+ 轉', sub: '長練耐力', min: 36, max: Infinity },
    ];
    const warmupSums = warmupDefs.map(() => ({ sum: 0, count: 0 }));

    let sessionCount = 0;
    let posInSession = 0;
    let prevTs: number | null = null;

    for (const item of chronoValid) {
      if (prevTs === null || item.solve.createdAt - prevTs > SESSION_GAP_MS) {
        sessionCount++;
        posInSession = 1;
      } else {
        posInSession++;
      }
      prevTs = item.solve.createdAt;

      const bIdx = warmupDefs.findIndex((b) => posInSession >= b.min && posInSession <= b.max);
      if (bIdx >= 0) {
        warmupSums[bIdx].sum += item.eff;
        warmupSums[bIdx].count += 1;
      }
    }

    const warmupBuckets: WarmupBucketStat[] = warmupDefs
      .map((d, i) => ({
        id: d.id,
        label: d.label,
        sub: d.sub,
        count: warmupSums[i].count,
        avgMs: warmupSums[i].count > 0 ? warmupSums[i].sum / warmupSums[i].count : 0,
      }))
      .filter((b) => b.count > 0);

    const bestWarmup =
      warmupBuckets.length >= 2
        ? warmupBuckets.reduce((best, cur) => (cur.avgMs < best.avgMs ? cur : best))
        : null;
    const coldAvgMs = warmupBuckets.find((b) => b.id === '1-5')?.avgMs ?? null;
    const minWarmupMs = warmupBuckets.length > 0 ? Math.min(...warmupBuckets.map((b) => b.avgMs)) : 0;
    const maxWarmupMs = warmupBuckets.length > 0 ? Math.max(...warmupBuckets.map((b) => b.avgMs)) : 0;

    return {
      timeSlots,
      bestSlot,
      warmupBuckets,
      bestWarmup,
      coldAvgMs,
      minWarmupMs,
      maxWarmupMs,
      sessionCount,
    };
  }, [solves]);

  if (!analysis) return null;

  const {
    timeSlots,
    bestSlot,
    warmupBuckets,
    bestWarmup,
    coldAvgMs,
    minWarmupMs,
    maxWarmupMs,
    sessionCount,
  } = analysis;

  return (
    <div className="panel-card">
      <div className="panel-card__header">
        <h2 className="panel-card__title comp-title-inline">
          <Clock size={16} /> 手感時段 &amp; 暖手曲線分析
        </h2>
        <span className="panel-card__meta">全部累計 · 共 {sessionCount} 場練習</span>
      </div>

      {/* Insight Banner */}
      {(bestSlot || bestWarmup) && (
        <div className="peak-insight-bar">
          <Flame size={14} />
          <span>
            {bestSlot && (
              <>
                「<strong>{bestSlot.label}</strong>」手感最佳（
                <strong>{formatTime(bestSlot.avgMs)}s</strong>）
              </>
            )}
            {bestSlot && bestWarmup && ' · '}
            {bestWarmup && (
              <>
                <strong>{bestWarmup.label}</strong> 表現最穩（
                <strong>{formatTime(bestWarmup.avgMs)}s</strong>
                {coldAvgMs !== null && bestWarmup.id !== '1-5' && bestWarmup.avgMs < coldAvgMs
                  ? `，比冷機快 ${formatDeltaSec(coldAvgMs - bestWarmup.avgMs)}s`
                  : ''}
                ）
              </>
            )}
          </span>
        </div>
      )}

      {/* Time-of-day 4-slot grid */}
      <div className="tod-grid" aria-label="各時段平均成績">
        {timeSlots.map((slot) => {
          const isBest = bestSlot !== null && slot.id === bestSlot.id;
          return (
            <div
              key={slot.id}
              className={`tod-card ${isBest ? 'tod-card--best' : ''} ${
                slot.count === 0 ? 'tod-card--empty' : ''
              }`}
            >
              <div className="tod-card__head">
                <span className="tod-card__label">{slot.label}</span>
                {isBest ? (
                  <span className="tod-card__badge">最佳</span>
                ) : (
                  <span className="tod-card__range">{slot.range}</span>
                )}
              </div>
              <strong className="tod-card__val">
                {slot.avgMs !== null ? formatTime(slot.avgMs) : '—'}
              </strong>
              <span className="tod-card__sub">
                {slot.count > 0 ? `${slot.count} 次` : '尚無紀錄'}
              </span>
            </div>
          );
        })}
      </div>

      {/* Warm-up progression bars */}
      {warmupBuckets.length >= 2 && (
        <div className="warmup-section">
          <div className="warmup-section__head">
            <span className="warmup-section__title">單場暖手曲線（以 30 分鐘間隔分場）</span>
          </div>
          <div className="warmup-list">
            {warmupBuckets.map((b) => {
              const isBest = bestWarmup !== null && b.id === bestWarmup.id;
              const deltaVsCold = coldAvgMs !== null && b.id !== '1-5' ? b.avgMs - coldAvgMs : null;
              const span = Math.max(500, maxWarmupMs - minWarmupMs);
              // Faster time gets a fuller green bar so peak stands out intuitively
              const fillPct =
                maxWarmupMs === minWarmupMs
                  ? 75
                  : Math.round(35 + ((maxWarmupMs - b.avgMs) / span) * 65);
              return (
                <div key={b.id} className="warmup-row">
                  <div className="warmup-row__meta">
                    <span className="warmup-row__label">{b.label}</span>
                    <span className="warmup-row__sub">{b.sub}</span>
                  </div>
                  <div className="warmup-row__track">
                    <div
                      className={`warmup-row__fill ${isBest ? 'warmup-row__fill--best' : ''}`}
                      style={{ width: `${Math.max(20, Math.min(100, fillPct))}%` }}
                    />
                  </div>
                  <div className="warmup-row__right">
                    <strong className="warmup-row__val">{formatTime(b.avgMs)}</strong>
                    {deltaVsCold !== null && Math.abs(deltaVsCold) >= 30 ? (
                      <span
                        className={`warmup-row__delta ${
                          deltaVsCold < 0 ? 'warmup-row__delta--fast' : 'warmup-row__delta--slow'
                        }`}
                      >
                        {deltaVsCold < 0 ? '-' : '+'}
                        {formatDeltaSec(deltaVsCold)}s
                      </span>
                    ) : (
                      <span className="warmup-row__count">{b.count} 次</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

interface TopAo5Entry {
  id: string;
  ao5: number;
  createdAt: number;
  solves: SolveRecord[];
  label: string;
}

const TopHallOfFameCard: React.FC<{
  solves: SolveRecord[];
  compRounds: CompRound[];
  onSelectSolve: (solveId: string) => void;
  onSelectAo5: (entry: TopAo5Entry) => void;
}> = ({ solves, compRounds, onSelectSolve, onSelectAo5 }) => {
  const top5Singles = useMemo(() => {
    return solves
      .map((s) => ({ solve: s, eff: getEffectiveTime(s) }))
      .filter((x): x is { solve: SolveRecord; eff: number } => x.eff !== null)
      .sort((a, b) => a.eff - b.eff || b.solve.createdAt - a.solve.createdAt)
      .slice(0, 5);
  }, [solves]);

  const top5Ao5s = useMemo<TopAo5Entry[]>(() => {
    return compRounds
      .map((r, idx) => ({ r, roundNum: compRounds.length - idx }))
      .filter((x) => x.r.ao5 !== null && Number.isFinite(x.r.ao5))
      .sort((a, b) => (a.r.ao5 as number) - (b.r.ao5 as number) || b.r.completedAt - a.r.completedAt)
      .slice(0, 5)
      .map(({ r, roundNum }) => ({
        id: r.id,
        ao5: r.ao5 as number,
        createdAt: r.completedAt,
        solves: r.solves,
        label: `比賽第 R${roundNum} 輪`,
      }));
  }, [compRounds]);

  if (top5Singles.length === 0) return null;

  const fmtDate = (ts: number) =>
    new Date(ts).toLocaleString('zh-TW', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

  return (
    <div className="panel-card">
      <div className="panel-card__header">
        <h2 className="panel-card__title comp-title-inline">
          <Medal size={16} /> 歷史 Top 5 榮譽殿堂
        </h2>
        <span className="panel-card__meta">全部累計 · 點擊可檢視詳情</span>
      </div>

      <div className="hof-grid">
        <div className="hof-col">
          <h3 className="hof-col__title">最速單次 Top 5</h3>
          <div className="hof-list">
            {top5Singles.map(({ solve, eff }, idx) => (
              <button
                key={solve.id}
                type="button"
                className="hof-row"
                onClick={() => onSelectSolve(solve.id)}
                title="點擊檢視打亂展開圖與解法詳情"
              >
                <span className={`hof-rank hof-rank--${idx + 1}`}>#{idx + 1}</span>
                <strong className="hof-row__time">{formatTime(eff)}</strong>
                {solve.penalty === '+2' && <span className="hof-row__tag">+2</span>}
                <span className="hof-row__sub">{solve.scramble}</span>
                <span className="hof-row__date">{fmtDate(solve.createdAt)}</span>
                <ChevronRight size={13} className="kpi-card__arrow" />
              </button>
            ))}
          </div>
        </div>

        <div className="hof-col">
          <h3 className="hof-col__title">最速 Ao5 Top 5</h3>
          {top5Ao5s.length === 0 ? (
            <p className="pb-timeline-empty">
              完成至少 1 輪 5 轉比賽後，會在此排行歷史最速 Ao5。
            </p>
          ) : (
            <div className="hof-list">
              {top5Ao5s.map((entry, idx) => (
                <button
                  key={entry.id}
                  type="button"
                  className="hof-row"
                  onClick={() => onSelectAo5(entry)}
                  title="點擊檢視此組 Ao5 的 5 轉明細"
                >
                  <span className={`hof-rank hof-rank--${idx + 1}`}>#{idx + 1}</span>
                  <strong className="hof-row__time">{formatTime(entry.ao5)}</strong>
                  <span className="hof-row__sub">
                    {entry.solves.map((s) => formatSolveDisplay(s)).join(' · ')}
                  </span>
                  <span className="hof-row__date">{fmtDate(entry.createdAt)}</span>
                  <ChevronRight size={13} className="kpi-card__arrow" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

function computeStdDevMs(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

interface PeriodBucketStats {
  count: number;
  validCount: number;
  mean: number | null;
  bestAo5: number | null;
  penaltyRate: number | null;
  plus2Count: number;
  dnfCount: number;
}

function summarizePeriod(solves: SolveRecord[], rounds: CompRound[]): PeriodBucketStats {
  const count = solves.length;
  let plus2Count = 0;
  let dnfCount = 0;
  const valid: number[] = [];
  for (const s of solves) {
    if (s.penalty === '+2') plus2Count++;
    if (s.penalty === 'DNF') dnfCount++;
    const eff = getEffectiveTime(s);
    if (eff !== null) valid.push(eff);
  }
  const mean = valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
  const roundAo5s = rounds
    .map((r) => r.ao5)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const bestAo5 =
    roundAo5s.length > 0
      ? Math.min(...roundAo5s)
      : (() => {
          const fallback = computeSessionStats(solves).bestAo5;
          return fallback === undefined ? null : fallback;
        })();
  const penaltyRate = count > 0 ? ((plus2Count + dnfCount) / count) * 100 : null;
  return { count, validCount: valid.length, mean, bestAo5, penaltyRate, plus2Count, dnfCount };
}

const PeriodCompareCard: React.FC<{
  solves: SolveRecord[];
  compRounds: CompRound[];
}> = ({ solves, compRounds }) => {
  const [period, setPeriod] = useState<'week' | 'month'>('week');

  const data = useMemo(() => {
    const now = new Date();
    let curStart = 0;
    let prevStart = 0;
    let prevEnd = 0;
    if (period === 'week') {
      const dow = (now.getDay() + 6) % 7; // Monday = 0
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow);
      curStart = start.getTime();
      prevStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7).getTime();
      prevEnd = curStart;
    } else {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      curStart = start.getTime();
      prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
      prevEnd = curStart;
    }

    const curSolves = solves.filter((s) => s.createdAt >= curStart);
    const prevSolves = solves.filter((s) => s.createdAt >= prevStart && s.createdAt < prevEnd);
    const curRounds = compRounds.filter((r) => r.completedAt >= curStart);
    const prevRounds = compRounds.filter(
      (r) => r.completedAt >= prevStart && r.completedAt < prevEnd
    );

    return {
      cur: summarizePeriod(curSolves, curRounds),
      prev: summarizePeriod(prevSolves, prevRounds),
      curLabel: period === 'week' ? '本週' : '本月',
      prevLabel: period === 'week' ? '上週' : '上月',
    };
  }, [compRounds, period, solves]);

  if (solves.length === 0) return null;

  const renderTimeDelta = (cur: number | null, prev: number | null) => {
    if (cur === null || prev === null) return <span className="cmp-delta cmp-delta--flat">—</span>;
    const diff = cur - prev;
    if (Math.abs(diff) < 10) return <span className="cmp-delta cmp-delta--flat">持平</span>;
    const sec = (Math.abs(diff) / 1000).toFixed(2);
    return diff < 0 ? (
      <span className="cmp-delta cmp-delta--good">快 {sec}s</span>
    ) : (
      <span className="cmp-delta cmp-delta--bad">慢 {sec}s</span>
    );
  };

  const renderCountDelta = (cur: number, prev: number) => {
    const diff = cur - prev;
    if (prev === 0 && cur === 0) return <span className="cmp-delta cmp-delta--flat">—</span>;
    if (diff === 0) return <span className="cmp-delta cmp-delta--flat">持平</span>;
    return (
      <span className={`cmp-delta ${diff > 0 ? 'cmp-delta--good' : 'cmp-delta--flat'}`}>
        {diff > 0 ? `+${diff}` : diff} 轉
      </span>
    );
  };

  const renderRateDelta = (cur: number | null, prev: number | null) => {
    if (cur === null || prev === null) return <span className="cmp-delta cmp-delta--flat">—</span>;
    const diff = cur - prev;
    if (Math.abs(diff) < 0.5) return <span className="cmp-delta cmp-delta--flat">持平</span>;
    return diff < 0 ? (
      <span className="cmp-delta cmp-delta--good">{diff.toFixed(1)}%</span>
    ) : (
      <span className="cmp-delta cmp-delta--bad">+{diff.toFixed(1)}%</span>
    );
  };

  return (
    <div className="panel-card">
      <div className="panel-card__header">
        <h2 className="panel-card__title comp-title-inline">
          <Scale size={16} /> 週期表現比較
        </h2>
        <div className="mini-seg" role="tablist" aria-label="比較週期">
          <button
            type="button"
            role="tab"
            aria-selected={period === 'week'}
            className={`mini-seg__btn ${period === 'week' ? 'mini-seg__btn--active' : ''}`}
            onClick={() => setPeriod('week')}
          >
            本週 vs 上週
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={period === 'month'}
            className={`mini-seg__btn ${period === 'month' ? 'mini-seg__btn--active' : ''}`}
            onClick={() => setPeriod('month')}
          >
            本月 vs 上月
          </button>
        </div>
      </div>

      <div className="period-cmp-grid">
        <div className="period-cmp-cell">
          <span className="period-cmp-cell__label">平均 Avg</span>
          <strong className="period-cmp-cell__val">
            {data.cur.mean !== null ? formatTime(data.cur.mean) : '—'}
          </strong>
          <div className="period-cmp-cell__foot">
            <span>
              {data.prevLabel}：{data.prev.mean !== null ? formatTime(data.prev.mean) : '—'}
            </span>
            {renderTimeDelta(data.cur.mean, data.prev.mean)}
          </div>
        </div>

        <div className="period-cmp-cell">
          <span className="period-cmp-cell__label">最佳 Ao5</span>
          <strong className="period-cmp-cell__val">
            {data.cur.bestAo5 !== null ? formatTime(data.cur.bestAo5) : '—'}
          </strong>
          <div className="period-cmp-cell__foot">
            <span>
              {data.prevLabel}：{data.prev.bestAo5 !== null ? formatTime(data.prev.bestAo5) : '—'}
            </span>
            {renderTimeDelta(data.cur.bestAo5, data.prev.bestAo5)}
          </div>
        </div>

        <div className="period-cmp-cell">
          <span className="period-cmp-cell__label">{data.curLabel}轉數</span>
          <strong className="period-cmp-cell__val">{data.cur.count}</strong>
          <div className="period-cmp-cell__foot">
            <span>
              {data.prevLabel}：{data.prev.count} 轉
            </span>
            {renderCountDelta(data.cur.count, data.prev.count)}
          </div>
        </div>

        <div className="period-cmp-cell">
          <span className="period-cmp-cell__label">+2 / DNF 失誤率</span>
          <strong className="period-cmp-cell__val">
            {data.cur.penaltyRate !== null ? `${data.cur.penaltyRate.toFixed(1)}%` : '—'}
          </strong>
          <div className="period-cmp-cell__foot">
            <span>
              {data.prevLabel}：
              {data.prev.penaltyRate !== null ? `${data.prev.penaltyRate.toFixed(1)}%` : '—'}
            </span>
            {renderRateDelta(data.cur.penaltyRate, data.prev.penaltyRate)}
          </div>
        </div>
      </div>
    </div>
  );
};

const ConsistencyCard: React.FC<{ solves: SolveRecord[] }> = ({ solves }) => {
  const analysis = useMemo(() => {
    const total = solves.length;
    if (total === 0) return null;

    const plus2 = solves.filter((s) => s.penalty === '+2').length;
    const dnf = solves.filter((s) => s.penalty === 'DNF').length;
    const clean = total - plus2 - dnf;

    const cleanPct = (clean / total) * 100;
    const plus2Pct = (plus2 / total) * 100;
    const dnfPct = (dnf / total) * 100;

    const allValid = solves
      .map((s) => getEffectiveTime(s))
      .filter((t): t is number => t !== null);
    const allStd = computeStdDevMs(allValid);

    const recentSlice = total >= 40 ? solves.slice(0, 20) : solves.slice(0, Math.ceil(total / 2));
    const earlierSlice = total >= 40 ? solves.slice(20) : solves.slice(Math.ceil(total / 2));
    const recentValid = recentSlice
      .map((s) => getEffectiveTime(s))
      .filter((t): t is number => t !== null);
    const earlierValid = earlierSlice
      .map((s) => getEffectiveTime(s))
      .filter((t): t is number => t !== null);

    const recentStd = computeStdDevMs(recentValid);
    const earlierStd = computeStdDevMs(earlierValid);
    const stdDelta = recentStd !== null && earlierStd !== null ? recentStd - earlierStd : null;

    return {
      total,
      clean,
      plus2,
      dnf,
      cleanPct,
      plus2Pct,
      dnfPct,
      allStd,
      stdDelta,
      recentCount: recentSlice.length,
    };
  }, [solves]);

  if (!analysis) return null;

  return (
    <div className="panel-card">
      <div className="panel-card__header">
        <h2 className="panel-card__title comp-title-inline">
          <Activity size={16} /> 穩定度與失誤分析
        </h2>
        <span className="panel-card__meta">共 {analysis.total} 筆</span>
      </div>

      <div
        className="consist-bar"
        role="img"
        aria-label={`乾淨完成率 ${analysis.cleanPct.toFixed(1)}%`}
      >
        {analysis.cleanPct > 0 && (
          <span
            className="consist-bar__seg consist-bar__seg--clean"
            style={{ width: `${analysis.cleanPct}%` }}
          />
        )}
        {analysis.plus2Pct > 0 && (
          <span
            className="consist-bar__seg consist-bar__seg--p2"
            style={{ width: `${analysis.plus2Pct}%` }}
          />
        )}
        {analysis.dnfPct > 0 && (
          <span
            className="consist-bar__seg consist-bar__seg--dnf"
            style={{ width: `${analysis.dnfPct}%` }}
          />
        )}
      </div>

      <div className="consist-grid">
        <div className="consist-item">
          <span className="consist-item__label">
            <i className="consist-dot consist-dot--clean" /> 乾淨無罰
          </span>
          <strong>{analysis.cleanPct.toFixed(1)}%</strong>
          <span className="consist-item__sub">{analysis.clean} 次</span>
        </div>
        <div className="consist-item">
          <span className="consist-item__label">
            <i className="consist-dot consist-dot--p2" /> +2 罰時率
          </span>
          <strong>{analysis.plus2Pct.toFixed(1)}%</strong>
          <span className="consist-item__sub">{analysis.plus2} 次</span>
        </div>
        <div className="consist-item">
          <span className="consist-item__label">
            <i className="consist-dot consist-dot--dnf" /> DNF 率
          </span>
          <strong>{analysis.dnfPct.toFixed(1)}%</strong>
          <span className="consist-item__sub">{analysis.dnf} 次</span>
        </div>
        <div className="consist-item">
          <span className="consist-item__label">標準差 σ</span>
          <strong>
            {analysis.allStd !== null ? `±${(analysis.allStd / 1000).toFixed(2)}s` : '—'}
          </strong>
          <span className="consist-item__sub">
            {analysis.stdDelta !== null ? (
              <span className={analysis.stdDelta <= 0 ? 'text-green' : 'text-danger'}>
                近 {analysis.recentCount} 轉 {analysis.stdDelta <= 0 ? '更穩 ' : '波動↑ '}
                {(Math.abs(analysis.stdDelta) / 1000).toFixed(2)}s
              </span>
            ) : (
              '累積更多轉數顯示趨勢'
            )}
          </span>
        </div>
      </div>
    </div>
  );
};

const InspectionAnalysisCard: React.FC<{ solves: SolveRecord[] }> = ({ solves }) => {
  const result = useMemo(() => {
    const withInsp = solves.filter(
      (s): s is SolveRecord & { inspectionMs: number } =>
        typeof s.inspectionMs === 'number' && Number.isFinite(s.inspectionMs)
    );
    if (withInsp.length === 0) return null;

    const buckets = [
      { key: 'fast', label: '快看 (< 8s)', min: 0, max: 8000, solves: [] as SolveRecord[] },
      { key: 'steady', label: '穩健 (8–12s)', min: 8000, max: 12000, solves: [] as SolveRecord[] },
      { key: 'late', label: '壓秒 (≥ 12s)', min: 12000, max: Infinity, solves: [] as SolveRecord[] },
    ];
    for (const s of withInsp) {
      const b = buckets.find((bk) => s.inspectionMs >= bk.min && s.inspectionMs < bk.max);
      if (b) b.solves.push(s);
    }

    const avgInspMs =
      withInsp.reduce((acc, s) => acc + s.inspectionMs, 0) / withInsp.length;

    const rows = buckets.map((b) => {
      const valid = b.solves
        .map((s) => getEffectiveTime(s))
        .filter((t): t is number => t !== null);
      const mean = valid.length > 0 ? valid.reduce((a, c) => a + c, 0) / valid.length : null;
      return {
        key: b.key,
        label: b.label,
        count: b.solves.length,
        validCount: valid.length,
        mean,
      };
    });

    const populated = rows.filter((r) => r.mean !== null && r.validCount >= 1);
    const bestBucket =
      populated.length >= 2
        ? populated.reduce((best, cur) =>
            (cur.mean ?? Infinity) < (best.mean ?? Infinity) ? cur : best
          )
        : null;

    return {
      totalLogged: withInsp.length,
      avgInspMs,
      rows,
      bestBucket,
    };
  }, [solves]);

  const maxMean = result ? Math.max(...result.rows.map((r) => r.mean ?? 0), 1) : 1;

  return (
    <div className="panel-card">
      <div className="panel-card__header">
        <h2 className="panel-card__title comp-title-inline">
          <Eye size={16} /> 觀察時間分析
        </h2>
        <span className="panel-card__meta">
          {result
            ? `已記錄 ${result.totalLogged} 筆 · 平均 ${(result.avgInspMs / 1000).toFixed(1)}s`
            : '自動記錄每次觀察秒數'}
        </span>
      </div>

      {!result ? (
        <p className="pb-timeline-empty">
          完成新的比賽復原後，系統會自動記錄你實際使用的觀察秒數，並比較「&lt; 8s / 8–12s / ≥ 12s」的平均成績差異。
        </p>
      ) : (
        <div className="insp-analysis">
          <div className="insp-rows">
            {result.rows.map((r) => {
              const isBest = result.bestBucket?.key === r.key;
              const pct = r.mean !== null ? Math.max(12, Math.round((r.mean / maxMean) * 100)) : 0;
              return (
                <div key={r.key} className={`insp-row ${isBest ? 'insp-row--best' : ''}`}>
                  <div className="insp-row__head">
                    <span className="insp-row__label">
                      {r.label}
                      {isBest && <span className="insp-best-pill">平均最快</span>}
                    </span>
                    <span className="insp-row__val">
                      <strong>{r.mean !== null ? formatTime(r.mean) : '—'}</strong>
                      <small>{r.count} 次</small>
                    </span>
                  </div>
                  <div className="insp-bar-track">
                    {pct > 0 && <span className="insp-bar-fill" style={{ width: `${pct}%` }} />}
                  </div>
                </div>
              );
            })}
          </div>
          {result.bestBucket && (
            <p className="insp-summary">
              目前觀察 <strong>{result.bestBucket.label}</strong> 時表現最佳（平均{' '}
              <strong>{formatTime(result.bestBucket.mean)}</strong>）。
            </p>
          )}
        </div>
      )}
    </div>
  );
};

function toLocalDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateChipLabel(dateKey: string, todayKey: string, yesterdayKey: string): string {
  if (dateKey === todayKey) return '今天';
  if (dateKey === yesterdayKey) return '昨天';
  const [y, m, d] = dateKey.split('-');
  const curYear = todayKey.slice(0, 4);
  return y === curYear ? `${Number(m)}/${Number(d)}` : `${y}/${Number(m)}/${Number(d)}`;
}

const DEFAULT_VISIBLE_SOLVES = 5;

export const StatsView: React.FC<StatsViewProps> = ({
  event,
  onChangeEvent,
  timePrecision,
  solves,
  compRounds,
  progress,
  ghConfig,
  ghSyncing,
  onUpdateGhConfig,
  onBuildPayload,
  onApplyPayload,
  onSyncNow,
  onTogglePenalty,
  onUpdateSolve,
  onDeleteSolve,
  onClearSolves,
  onExportData,
  onImportData,
  onGoToTimer,
}) => {
  const [selectedDate, setSelectedDate] = useState<string>('total');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SolveRecord | null>(null);
  const [selectedSolveId, setSelectedSolveId] = useState<string | null>(null);
  const [avgDetailSpec, setAvgDetailSpec] = useState<{
    title: string;
    subtitle?: string;
    solveIds: string[];
    fallbackSolves?: SolveRecord[];
    isCompetition?: boolean;
  } | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [showAllSolves, setShowAllSolves] = useState(false);

  const cfopLearnedCount = useMemo(
    () => ALL_CFOP_ALGORITHMS.filter((a) => progress[a.id]?.status === 'learned').length,
    [progress]
  );

  const eventSolves = useMemo(
    () => solves.filter((s) => (s.event ?? '3x3') === event),
    [event, solves]
  );

  const eventCompRounds = useMemo(
    () => compRounds.filter((r) => (r.event ?? '3x3') === event),
    [compRounds, event]
  );

  const competitionSolves = eventSolves;
  const activeSolves = eventSolves;

  const { todayKey, yesterdayKey } = useMemo(() => {
    const now = Date.now();
    return {
      todayKey: toLocalDateKey(now),
      yesterdayKey: toLocalDateKey(now - 86_400_000),
    };
  }, []);

  const availableDates = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of activeSolves) {
      const k = toLocalDateKey(s.createdAt);
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    for (const r of eventCompRounds) {
      const k = toLocalDateKey(r.completedAt);
      if (!map.has(k)) map.set(k, 0);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([key, count]) => ({ key, count }));
  }, [activeSolves, eventCompRounds]);

  const effectiveDate =
    selectedDate !== 'total' && availableDates.some((d) => d.key === selectedDate)
      ? selectedDate
      : 'total';

  const scopedSolves = useMemo(() => {
    if (effectiveDate === 'total') return activeSolves;
    return activeSolves.filter((s) => toLocalDateKey(s.createdAt) === effectiveDate);
  }, [activeSolves, effectiveDate]);

  const scopedCompRounds = useMemo(() => {
    if (effectiveDate === 'total') return eventCompRounds;
    return eventCompRounds.filter((r) => toLocalDateKey(r.completedAt) === effectiveDate);
  }, [effectiveDate, eventCompRounds]);

  const stats = useMemo(() => computeSessionStats(scopedSolves), [scopedSolves]);

  const { allTimeBestCompAo5, allTimeBestCompSingle } = useMemo(() => {
    const validAo5s = eventCompRounds
      .map((r) => r.ao5)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const validSingles = competitionSolves
      .map((s) => getEffectiveTime(s))
      .filter((t): t is number => t !== null);
    return {
      allTimeBestCompAo5: validAo5s.length > 0 ? Math.min(...validAo5s) : null,
      allTimeBestCompSingle: validSingles.length > 0 ? Math.min(...validSingles) : null,
    };
  }, [competitionSolves, eventCompRounds]);

  const bestSingleSolve = useMemo(() => {
    if (stats.bestSingle === null) return null;
    return scopedSolves.find((s) => getEffectiveTime(s) === stats.bestSingle) ?? null;
  }, [scopedSolves, stats.bestSingle]);

  const findBestAoNWindow = (listNewestFirst: SolveRecord[], n: number): SolveRecord[] | null => {
    if (listNewestFirst.length < n) return null;
    let bestVal = Infinity;
    let bestWindow: SolveRecord[] | null = null;
    for (let i = 0; i <= listNewestFirst.length - n; i++) {
      const slice = listNewestFirst.slice(i, i + n);
      const val = calculateAoN(slice, n);
      if (val !== null && val !== undefined && val < bestVal) {
        bestVal = val;
        bestWindow = [...slice].reverse(); // Chronological #1..#N
      }
    }
    return bestWindow;
  };

  const bestCompRound = useMemo(() => {
    let best: CompRound | null = null;
    for (const r of scopedCompRounds) {
      if (r.ao5 !== null && Number.isFinite(r.ao5)) {
        if (!best || (best.ao5 !== null && r.ao5 < best.ao5)) {
          best = r;
        }
      }
    }
    return best;
  }, [scopedCompRounds]);

  const bestCompRoundAo5 = useMemo(() => {
    if (bestCompRound && bestCompRound.ao5 !== null) return bestCompRound.ao5;
    return stats.bestAo5;
  }, [bestCompRound, stats.bestAo5]);

  const bestCompRollingAo5Window = useMemo(
    () => findBestAoNWindow(scopedSolves, 5),
    [scopedSolves]
  );

  const avgDetailData = useMemo<AverageDetailData | null>(() => {
    if (!avgDetailSpec) return null;
    const byId = new Map(solves.map((s) => [s.id, s]));
    const resolved = avgDetailSpec.solveIds
      .map((id, idx) => byId.get(id) ?? avgDetailSpec.fallbackSolves?.[idx])
      .filter((s): s is SolveRecord => Boolean(s));
    if (resolved.length === 0) return null;
    return {
      title: avgDetailSpec.title,
      subtitle: avgDetailSpec.subtitle,
      solves: resolved,
      isCompetition: avgDetailSpec.isCompetition,
      cfopLearned: cfopLearnedCount,
    };
  }, [avgDetailSpec, cfopLearnedCount, solves]);

  const selectedSolveIdx = useMemo(
    () => (selectedSolveId ? scopedSolves.findIndex((s) => s.id === selectedSolveId) : -1),
    [scopedSolves, selectedSolveId]
  );
  const selectedSolve = selectedSolveIdx >= 0 ? scopedSolves[selectedSolveIdx] : null;
  const selectedSolveNumber = selectedSolveIdx >= 0 ? scopedSolves.length - selectedSolveIdx : 0;
  const selectedSolveIsPb = useMemo(() => {
    if (!selectedSolve || stats.bestSingle === null) return false;
    const eff = getEffectiveTime(selectedSolve);
    return eff !== null && eff === stats.bestSingle;
  }, [selectedSolve, stats.bestSingle]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await onImportData(file);
      setImportFeedback('備份匯入成功！');
    } catch {
      setImportFeedback('匯入失敗：檔案格式不正確。');
    } finally {
      e.target.value = '';
      window.setTimeout(() => setImportFeedback(null), 3000);
    }
  };

  const scopeLabel =
    effectiveDate === 'total'
      ? 'Total'
      : formatDateChipLabel(effectiveDate, todayKey, yesterdayKey);

  const handleOpenBestAo5 = () => {
    if (bestCompRound) {
      setAvgDetailSpec({
        title: effectiveDate === 'total' ? '最佳比賽 Ao5' : `${scopeLabel} 最佳比賽 Ao5`,
        subtitle: new Date(bestCompRound.completedAt).toLocaleString('zh-TW', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        }),
        solveIds: bestCompRound.solves.map((s) => s.id),
        fallbackSolves: bestCompRound.solves,
        isCompetition: true,
      });
    } else if (bestCompRollingAo5Window) {
      setAvgDetailSpec({
        title: effectiveDate === 'total' ? '最佳比賽 Ao5' : `${scopeLabel} 最佳比賽 Ao5`,
        solveIds: bestCompRollingAo5Window.map((s) => s.id),
        fallbackSolves: bestCompRollingAo5Window,
        isCompetition: true,
      });
    }
  };

  const canOpenBestAo5 = Boolean(bestCompRound || bestCompRollingAo5Window);

  return (
    <section className="stats-view" data-precision={timePrecision}>
      {/* Event & Mode Switcher */}
      <div className="mode-bar">
        <div className="mode-bar__left">
          <div className="mode-switch" role="tablist" aria-label="魔方項目">
            <button
              id="stats-event-3x3"
              type="button"
              role="tab"
              aria-selected={event === '3x3'}
              className={`mode-switch__btn ${event === '3x3' ? 'mode-switch__btn--active' : ''}`}
              onClick={() => {
                onChangeEvent('3x3');
                setSelectedSolveId(null);
                setShowAllSolves(false);
              }}
            >
              <span>3×3</span>
            </button>
            <button
              id="stats-event-2x2"
              type="button"
              role="tab"
              aria-selected={event === '2x2'}
              className={`mode-switch__btn ${event === '2x2' ? 'mode-switch__btn--active' : ''}`}
              onClick={() => {
                onChangeEvent('2x2');
                setSelectedSolveId(null);
                setShowAllSolves(false);
              }}
            >
              <span>2×2</span>
            </button>
          </div>
        </div>
      </div>

      {/* Date / Total Scope Selector */}
      {availableDates.length > 0 && (
        <div className="stats-date-bar" role="tablist" aria-label="統計日期區間">
          <span className="stats-date-bar__icon" aria-hidden="true">
            <Calendar size={14} />
          </span>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveDate === 'total'}
            className={`stats-date-chip ${effectiveDate === 'total' ? 'stats-date-chip--active' : ''}`}
            onClick={() => {
              setSelectedDate('total');
              setSelectedSolveId(null);
              setShowAllSolves(false);
            }}
          >
            <span>Total</span>
            <span className="stats-date-chip__count">{activeSolves.length}</span>
          </button>
          {availableDates.map((d) => {
            const active = effectiveDate === d.key;
            return (
              <button
                key={d.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`stats-date-chip ${active ? 'stats-date-chip--active' : ''}`}
                onClick={() => {
                  setSelectedDate(d.key);
                  setSelectedSolveId(null);
                  setShowAllSolves(false);
                }}
              >
                <span>{formatDateChipLabel(d.key, todayKey, yesterdayKey)}</span>
                <span className="stats-date-chip__count">{d.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* KPI grid: PB/SB (Best), Ao5 Best, Avg, Count */}
      <div className="stats-kpi-grid">
        <button
          type="button"
          disabled={!bestSingleSolve}
          className={`kpi-card ${bestSingleSolve ? 'kpi-card--clickable' : ''}`}
          onClick={() => {
            if (bestSingleSolve) setSelectedSolveId(bestSingleSolve.id);
          }}
          title={bestSingleSolve ? '點擊檢視此最佳單次的打亂展開圖與詳情' : undefined}
        >
          <span className="kpi-card__head">
            <span className="kpi-card__label">最佳單次 SB / Best</span>
            {bestSingleSolve && <ChevronRight size={14} className="kpi-card__arrow" />}
          </span>
          <strong className="kpi-card__value kpi-card__value--accent">
            {stats.bestSingle !== null ? formatTime(stats.bestSingle) : '—'}
          </strong>
          <span className="kpi-card__sub">{effectiveDate === 'total' ? '全部累計' : scopeLabel}</span>
        </button>

        <button
          type="button"
          disabled={!canOpenBestAo5}
          className={`kpi-card ${canOpenBestAo5 ? 'kpi-card--clickable' : ''}`}
          onClick={handleOpenBestAo5}
          title={canOpenBestAo5 ? '點擊檢視這組 Ao5 的 5 轉成績明細' : undefined}
        >
          <span className="kpi-card__head">
            <span className="kpi-card__label">Ao5 Best</span>
            {canOpenBestAo5 && <ChevronRight size={14} className="kpi-card__arrow" />}
          </span>
          <strong className="kpi-card__value">
            {bestCompRoundAo5 === undefined ? '—' : formatTime(bestCompRoundAo5 ?? null)}
          </strong>
          <span className="kpi-card__sub">
            最近一輪：{scopedCompRounds[0] ? formatTime(scopedCompRounds[0].ao5) : '—'}
          </span>
        </button>

        <div className="kpi-card">
          <span className="kpi-card__label">平均 Avg</span>
          <strong className="kpi-card__value">
            {stats.mean !== null ? formatTime(stats.mean) : '—'}
          </strong>
          <span className="kpi-card__sub">
            有效 {stats.validCount} 次{stats.dnfCount > 0 ? ` · ${stats.dnfCount} DNF` : ''}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-card__label">次數 Count</span>
          <strong className="kpi-card__value">{scopedSolves.length}</strong>
          <span className="kpi-card__sub">完成 {scopedCompRounds.length} 輪比賽</span>
        </div>
      </div>

      {/* Long-term WCA Averages (Ao12 / Ao25 / Ao50 / Ao100) */}
      <div className="panel-card long-ao-panel">
        <div className="panel-card__header">
          <h2 className="panel-card__title">長週期平均（WCA 5% 去頭去尾）</h2>
          <span className="panel-card__meta">目前 / 最佳 PB</span>
        </div>
        <div className="long-ao-grid">
          {(
            [
              { n: 12, cur: stats.currentAo12, best: stats.bestAo12 },
              { n: 25, cur: stats.currentAo25, best: stats.bestAo25 },
              { n: 50, cur: stats.currentAo50, best: stats.bestAo50 },
              { n: 100, cur: stats.currentAo100, best: stats.bestAo100 },
            ] as const
          ).map(({ n, cur, best }) => {
            const unlocked = scopedSolves.length >= n;
            const remaining = Math.max(0, n - scopedSolves.length);
            const bestWin = unlocked && best !== null && best !== undefined ? findBestAoNWindow(scopedSolves, n) : null;
            return (
              <button
                key={n}
                type="button"
                disabled={!bestWin}
                className={`long-ao-card ${bestWin ? 'long-ao-card--clickable' : ''} ${
                  !unlocked ? 'long-ao-card--locked' : ''
                }`}
                onClick={() => {
                  if (!bestWin) return;
                  setAvgDetailSpec({
                    title: `最佳 Ao${n}`,
                    subtitle: effectiveDate === 'total' ? '全部累計' : scopeLabel,
                    solveIds: bestWin.map((s) => s.id),
                    fallbackSolves: bestWin,
                    isCompetition: false,
                  });
                }}
                title={bestWin ? `點擊檢視最佳 Ao${n} 的 ${n} 轉明細` : undefined}
              >
                <div className="long-ao-card__head">
                  <span className="long-ao-card__label">Ao{n}</span>
                  {bestWin && <ChevronRight size={13} className="kpi-card__arrow" />}
                </div>
                <strong className="long-ao-card__val">
                  {cur === undefined ? '—' : formatTime(cur)}
                </strong>
                <span className="long-ao-card__sub">
                  {unlocked
                    ? `最佳：${best === undefined ? '—' : formatTime(best)}`
                    : `還差 ${remaining} 轉`}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Period Compare (#7) & Consistency / Penalty Analysis (#8) */}
      <div className="stats-two-col">
        <PeriodCompareCard solves={activeSolves} compRounds={eventCompRounds} />
        <ConsistencyCard solves={scopedSolves} />
      </div>

      {/* Competition rounds history */}
      <div className="panel-card">
          <div className="panel-card__header">
            <h2 className="panel-card__title comp-title-inline">
              <Trophy size={16} /> 比賽模式紀錄（WCA 5 轉 Ao5 / SB）
            </h2>
            <span className="panel-card__meta">
              {scopedCompRounds.length > 3
                ? `最近 3 筆（共 ${scopedCompRounds.length} 輪）`
                : `共 ${scopedCompRounds.length} 輪`}
            </span>
          </div>
          {scopedCompRounds.length === 0 ? (
            <div className="empty-state empty-state--compact">
              <p>
                {effectiveDate === 'total'
                  ? '還沒有完成任何一輪 5 轉比賽，前往計時器切換至「比賽模式」即可開始。'
                  : `${scopeLabel} 沒有已完成的 5 轉比賽紀錄。`}
              </p>
              {effectiveDate === 'total' && (
                <button type="button" className="btn-primary" onClick={onGoToTimer}>
                  前往計時器開始比賽
                </button>
              )}
            </div>
          ) : (
            <div className="comp-history-list">
              {scopedCompRounds.slice(0, 3).map((r, idx) => {
                const roundNum = scopedCompRounds.length - idx;
                const dtLabel = new Date(r.completedAt).toLocaleString('zh-TW', {
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const isAllTimeAo5Pb =
                  r.ao5 !== null &&
                  allTimeBestCompAo5 !== null &&
                  r.ao5 === allTimeBestCompAo5;
                const isAllTimeSbOverallPb =
                  r.sb !== null &&
                  allTimeBestCompSingle !== null &&
                  r.sb === allTimeBestCompSingle;
                return (
                  <button
                    key={r.id}
                    type="button"
                    className="comp-history-row comp-history-row--clickable"
                    onClick={() =>
                      setAvgDetailSpec({
                        title: `比賽第 R${roundNum} 輪`,
                        subtitle: dtLabel,
                        solveIds: r.solves.map((s) => s.id),
                        fallbackSolves: r.solves,
                        isCompetition: true,
                      })
                    }
                    title={`點擊檢視第 R${roundNum} 輪 5 轉詳情`}
                  >
                    <span className="solve-row__num">R{roundNum}</span>
                    <div className="comp-history-row__metrics">
                      <span>
                        Ao5 <strong>{formatTime(r.ao5)}</strong>
                        {isAllTimeAo5Pb && <span className="comp-pb-pill">PB</span>}
                      </span>
                      <span>
                        SB <strong className="text-green">{formatTime(r.sb)}</strong>
                        {isAllTimeSbOverallPb && (
                          <span className="comp-pb-pill comp-pb-pill--gold">PB</span>
                        )}
                      </span>
                      <span className="comp-history-row__times">
                        {r.solves.map((sv) => formatSolveDisplay(sv)).join(' · ')}
                      </span>
                    </div>
                    <span className="solve-row__date">{dtLabel}</span>
                    <ChevronRight size={14} className="kpi-card__arrow" />
                  </button>
                );
              })}
            </div>
          )}
        </div>

      {/* Charts two-column dashboard row */}
      <div className="stats-two-col">
        {/* Trend chart card */}
        <div className="panel-card">
          <div className="panel-card__header">
            <h2 className="panel-card__title">
              比賽成績進步曲線
              {effectiveDate !== 'total' ? ` · ${scopeLabel}` : ''}
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="panel-card__meta">共 {scopedSolves.length} 筆</span>
              <button
                id="btn-share-stats-card"
                type="button"
                className="btn-secondary"
                style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                onClick={() => {
                  generateOverviewShareCard({ solves: scopedSolves, progress }).catch(() => {});
                }}
              >
                <Share2 size={13} />
                <span>分享戰績圖</span>
              </button>
            </div>
          </div>
          <TrendChart solves={scopedSolves} />
        </div>

        {/* 1-second interval distribution chart card */}
        <div className="panel-card">
          <div className="panel-card__header">
            <h2 className="panel-card__title">
              成績分佈圖（1 秒區間）
              {effectiveDate !== 'total' ? ` · ${scopeLabel}` : ''}
            </h2>
            <span className="panel-card__meta">有效 {stats.validCount} 次</span>
          </div>
          <DistributionChart solves={scopedSolves} />
        </div>
      </div>

      {/* Milestones & Peak Analysis two-column dashboard row */}
      <div className="stats-two-col">
        {/* PB Evolution Timeline & Sub-X Milestones */}
        <PbMilestonesCard
          event={event}
          solves={activeSolves}
          compRounds={eventCompRounds}
          onSelectSolve={(id) => setSelectedSolveId(id)}
          onSelectAo5={(ev) =>
            setAvgDetailSpec({
              title: '歷史比賽 Ao5 PB',
              subtitle: new Date(ev.createdAt).toLocaleString('zh-TW', {
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              }),
              solveIds: ev.solves.map((s) => s.id),
              fallbackSolves: ev.solves,
              isCompetition: true,
            })
          }
        />

        {/* Time-of-day & Warm-up Curve Analysis */}
        <PeakSessionCard solves={activeSolves} />
      </div>

      {/* Inspection Time Analysis (#9) */}
      <InspectionAnalysisCard solves={activeSolves} />

      {/* All-Time Top 5 Hall of Fame */}
      <TopHallOfFameCard
        solves={activeSolves}
        compRounds={eventCompRounds}
        onSelectSolve={(id) => setSelectedSolveId(id)}
        onSelectAo5={(entry) =>
          setAvgDetailSpec({
            title: entry.label,
            subtitle: new Date(entry.createdAt).toLocaleString('zh-TW', {
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            }),
            solveIds: entry.solves.map((s) => s.id),
            fallbackSolves: entry.solves,
            isCompetition: true,
          })
        }
      />

      {/* History list (compact top 5 by default) */}
      <div className="panel-card">
        <div className="panel-card__header">
          <h2 className="panel-card__title">
            比賽模式復原紀錄
            {effectiveDate !== 'total' ? ` · ${scopeLabel}` : ''}
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {scopedSolves.length > 0 && (
              <span className="panel-card__meta">
                {scopedSolves.length > DEFAULT_VISIBLE_SOLVES && !showAllSolves
                  ? `最近 ${DEFAULT_VISIBLE_SOLVES} 筆（共 ${scopedSolves.length} 筆）`
                  : `共 ${scopedSolves.length} 筆`}
              </span>
            )}
            {(activeSolves.length > 0 || compRounds.length > 0) && (
              <button
                id="btn-clear-solves"
                type="button"
                className="btn-ghost-sm"
                onClick={() => setClearModalOpen(true)}
              >
                清空比賽紀錄
              </button>
            )}
          </div>
        </div>

        {scopedSolves.length === 0 ? (
          <div className="empty-state empty-state--compact">
            <p>還沒有比賽模式的計時紀錄，完成比賽復原後會獨立統計 SB 與 Ao5。</p>
            <button type="button" className="btn-primary" onClick={onGoToTimer}>
              前往計時器開始復原
            </button>
          </div>
        ) : (
          <>
            <div className="solve-list">
              {(showAllSolves ? scopedSolves : scopedSolves.slice(0, DEFAULT_VISIBLE_SOLVES)).map(
                (solve, idx) => {
                  const solveNumber = scopedSolves.length - idx;
                  const eff = getEffectiveTime(solve);
                  const isBest =
                    eff !== null && stats.bestSingle !== null && eff === stats.bestSingle;
                  const reconMoves = solve.reconstruction
                    ? countReconstructionMoves(solve.reconstruction)
                    : 0;
                  const reconTps = reconMoves > 0 ? computeTps(reconMoves, eff) : null;

                  return (
                    <div key={solve.id} className="solve-row">
                      <span className="solve-row__num">#{solveNumber}</span>

                      <div
                        className="solve-row__main solve-row__main--clickable"
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedSolveId(solve.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedSolveId(solve.id);
                          }
                        }}
                        title="點擊檢視打亂圖與解法重建筆記"
                      >
                        <div className="solve-row__time-line">
                          <strong
                            className={`solve-row__time ${
                              solve.penalty === 'DNF'
                                ? 'solve-row__time--dnf'
                                : solve.penalty === '+2'
                                  ? 'solve-row__time--warn'
                                  : ''
                            }`}
                          >
                            {formatSolveDisplay(solve)}
                          </strong>
                          {isBest && <span className="pb-chip">SB</span>}
                          {solve.reconstruction && (
                            <span className="recon-chip">
                              重建
                              {reconMoves > 0
                                ? ` · ${reconMoves}步${reconTps !== null ? ` · ${reconTps.toFixed(2)} TPS` : ''}`
                                : ''}
                            </span>
                          )}
                          <span className="solve-row__date">
                            {new Date(solve.createdAt).toLocaleString('zh-TW', {
                              month: '2-digit',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="solve-row__scramble">{solve.scramble}</p>
                      </div>

                      <div className="solve-row__actions">
                        <button
                          type="button"
                          className={`penalty-btn penalty-btn--sm ${
                            solve.reconstruction ? 'penalty-btn--active-info' : 'penalty-btn--ghost'
                          }`}
                          onClick={() => setSelectedSolveId(solve.id)}
                          title="打亂展開圖與解法重建筆記"
                        >
                          <FileText size={14} />
                        </button>
                        <button
                          type="button"
                          className={`penalty-btn penalty-btn--sm ${
                            solve.penalty === '+2' ? 'penalty-btn--active-warn' : ''
                          }`}
                          onClick={() =>
                            onTogglePenalty(solve.id, solve.penalty === '+2' ? 'none' : '+2')
                          }
                        >
                          +2
                        </button>
                        <button
                          type="button"
                          className={`penalty-btn penalty-btn--sm ${
                            solve.penalty === 'DNF' ? 'penalty-btn--active-danger' : ''
                          }`}
                          onClick={() =>
                            onTogglePenalty(solve.id, solve.penalty === 'DNF' ? 'none' : 'DNF')
                          }
                        >
                          DNF
                        </button>
                        <button
                          type="button"
                          className="penalty-btn penalty-btn--sm penalty-btn--ghost"
                          onClick={() => setDeleteTarget(solve)}
                          title="刪除紀錄"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                }
              )}
            </div>
            {scopedSolves.length > DEFAULT_VISIBLE_SOLVES && (
              <button
                type="button"
                className="solve-list-toggle"
                onClick={() => setShowAllSolves((prev) => !prev)}
              >
                {showAllSolves ? (
                  <>
                    <ChevronUp size={15} />
                    <span>收合為最近 {DEFAULT_VISIBLE_SOLVES} 筆</span>
                  </>
                ) : (
                  <>
                    <ChevronDown size={15} />
                    <span>
                      顯示全部紀錄（還有 {scopedSolves.length - DEFAULT_VISIBLE_SOLVES} 筆）
                    </span>
                  </>
                )}
              </button>
            )}
          </>
        )}
      </div>

      {/* GitHub Cloud Backup (Private Gist) */}
      <GithubBackupCard
        config={ghConfig}
        syncing={ghSyncing}
        onUpdateConfig={onUpdateGhConfig}
        onBuildPayload={onBuildPayload}
        onApplyPayload={onApplyPayload}
        onSyncNow={onSyncNow}
      />

      {/* Local JSON Backup & Restore */}
      <div className="panel-card backup-card">
        <div>
          <h2 className="panel-card__title">本機 JSON 檔案備份</h2>
          <p className="backup-card__desc">
            所有 CFOP 學習進度、自訂公式與計時紀錄皆自動保存在本機瀏覽器中，也可隨時匯出 JSON 備份。
          </p>
          {importFeedback && <p className="backup-feedback">{importFeedback}</p>}
        </div>
        <div className="backup-card__btns">
          <button id="btn-export-json" type="button" className="btn-secondary" onClick={onExportData}>
            <Download size={15} />
            <span>匯出 JSON</span>
          </button>
          <button
            id="btn-import-json"
            type="button"
            className="btn-secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} />
            <span>匯入備份</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />
        </div>
      </div>

      {/* Average / Competition Round Detail Modal */}
      <AverageDetailModal
        data={avgDetailData}
        onClose={() => setAvgDetailSpec(null)}
        onSelectSolve={(solveId) => {
          setAvgDetailSpec(null);
          setSelectedSolveId(solveId);
        }}
        onTogglePenalty={onTogglePenalty}
      />

      {/* Solve Reconstruction Detail Modal */}
      <SolveDetailModal
        solve={selectedSolve}
        solveNumber={selectedSolveNumber}
        isPb={selectedSolveIsPb}
        onClose={() => setSelectedSolveId(null)}
        onSaveReconstruction={(id, reconstruction) =>
          onUpdateSolve(id, { reconstruction: reconstruction || undefined })
        }
        onTogglePenalty={onTogglePenalty}
      />

      {/* Delete single solve modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="確定要刪除這筆成績？"
        description={
          deleteTarget
            ? `刪除後將無法復原此筆復原成績（${formatSolveDisplay(deleteTarget)}）。`
            : ''
        }
        detail={deleteTarget?.scramble}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDeleteSolve(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />

      {/* Clear solves modal */}
      <ConfirmModal
        open={clearModalOpen}
        title={`確定要清空 ${event === '2x2' ? '2×2' : '3×3'} 比賽成績？`}
        description={`即將永久刪除 ${competitionSolves.length} 筆 ${event === '2x2' ? '2×2' : '3×3'} 復原紀錄與 ${eventCompRounds.length} 輪比賽紀錄（不會影響其他項目或 CFOP 進度）。`}
        confirmLabel="確定清空"
        onCancel={() => setClearModalOpen(false)}
        onConfirm={() => {
          onClearSolves(event);
          setClearModalOpen(false);
        }}
      />
    </section>
  );
};
