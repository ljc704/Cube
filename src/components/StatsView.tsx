import React, { useMemo, useRef, useState } from 'react';
import { Download, Trash2, Trophy, Upload } from 'lucide-react';
import type { CompRound, Penalty, ProgressMap, SolveRecord } from '../types/cube';
import {
  calculateAoN,
  computeSessionStats,
  formatSolveDisplay,
  formatTime,
  getEffectiveTime,
} from '../utils/stats';

interface StatsViewProps {
  solves: SolveRecord[];
  compRounds: CompRound[];
  progress: ProgressMap;
  onTogglePenalty: (id: string, penalty: Penalty) => void;
  onDeleteSolve: (id: string) => void;
  onClearSolves: () => void;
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
      list.push({
        index: i + 1,
        timeMs: t,
        ao5: ao5 ?? null,
        ao12: ao12 ?? null,
        dateLabel: new Date(s.createdAt).toLocaleString('zh-TW', {
          month: 'numeric',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
      });
    }
    return list;
  }, [solves]);

  if (points.length < 2) {
    return (
      <div className="chart-empty">
        完成至少 2 次有效復原後，這裡會自動繪製你的成績趨勢圖（達 5 次解鎖 Ao5、12 次解鎖 Ao12 曲線）。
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

        {ao5Path && (
          <path d={ao5Path} fill="none" stroke="#16A34A" strokeWidth={2.2} strokeLinejoin="round" />
        )}

        {ao12Path && (
          <path d={ao12Path} fill="none" stroke="#D97706" strokeWidth={2.2} strokeLinejoin="round" />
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

export const StatsView: React.FC<StatsViewProps> = ({
  solves,
  compRounds,
  onTogglePenalty,
  onDeleteSolve,
  onClearSolves,
  onExportData,
  onImportData,
  onGoToTimer,
}) => {
  const stats = useMemo(() => computeSessionStats(solves), [solves]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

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

  return (
    <section className="stats-view">
      {/* KPI grid */}
      <div className="stats-kpi-grid">
        <div className="kpi-card">
          <span className="kpi-card__label">單次最佳 SB / PB</span>
          <strong className="kpi-card__value kpi-card__value--accent">
            {stats.bestSingle !== null ? formatTime(stats.bestSingle) : '—'}
          </strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-card__label">最佳 Ao5</span>
          <strong className="kpi-card__value">
            {stats.bestAo5 === undefined ? '—' : formatTime(stats.bestAo5)}
          </strong>
          <span className="kpi-card__sub">
            目前：{stats.currentAo5 === undefined ? '—' : formatTime(stats.currentAo5)}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-card__label">最佳 Ao12</span>
          <strong className="kpi-card__value">
            {stats.bestAo12 === undefined ? '—' : formatTime(stats.bestAo12)}
          </strong>
          <span className="kpi-card__sub">
            目前：{stats.currentAo12 === undefined ? '—' : formatTime(stats.currentAo12)}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-card__label">總平均 Mean</span>
          <strong className="kpi-card__value">
            {stats.mean !== null ? formatTime(stats.mean) : '—'}
          </strong>
          <span className="kpi-card__sub">
            有效 {stats.validCount} 次{stats.dnfCount > 0 ? ` · ${stats.dnfCount} DNF` : ''}
          </span>
        </div>
      </div>

      {/* Competition rounds history */}
      {compRounds.length > 0 && (
        <div className="panel-card">
          <div className="panel-card__header">
            <h2 className="panel-card__title comp-title-inline">
              <Trophy size={16} /> 比賽模式紀錄（WCA 5 轉 Ao5 / SB）
            </h2>
            <span className="panel-card__meta">共 {compRounds.length} 輪</span>
          </div>
          <div className="comp-history-list">
            {compRounds.map((r, idx) => (
              <div key={r.id} className="comp-history-row">
                <span className="solve-row__num">R{compRounds.length - idx}</span>
                <div className="comp-history-row__metrics">
                  <span>
                    Ao5 <strong>{formatTime(r.ao5)}</strong>
                  </span>
                  <span>
                    SB <strong className="text-green">{formatTime(r.sb)}</strong>
                  </span>
                  <span className="comp-history-row__times">
                    {r.solves.map((sv) => formatSolveDisplay(sv)).join(' · ')}
                  </span>
                </div>
                <span className="solve-row__date">
                  {new Date(r.completedAt).toLocaleString('zh-TW', {
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Trend chart card */}
      <div className="panel-card">
        <div className="panel-card__header">
          <h2 className="panel-card__title">成績進步曲線</h2>
          <span className="panel-card__meta">共 {solves.length} 筆紀錄</span>
        </div>
        <TrendChart solves={solves} />
      </div>

      {/* History list */}
      <div className="panel-card">
        <div className="panel-card__header">
          <h2 className="panel-card__title">歷史復原紀錄</h2>
          {solves.length > 0 && (
            <div className="panel-card__actions">
              {confirmClear ? (
                <div className="confirm-inline">
                  <span>確定清空全部成績？</span>
                  <button
                    type="button"
                    className="btn-danger-sm"
                    onClick={() => {
                      onClearSolves();
                      setConfirmClear(false);
                    }}
                  >
                    確定清空
                  </button>
                  <button
                    type="button"
                    className="btn-ghost-sm"
                    onClick={() => setConfirmClear(false)}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  id="btn-clear-solves"
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => setConfirmClear(true)}
                >
                  清空紀錄
                </button>
              )}
            </div>
          )}
        </div>

        {solves.length === 0 ? (
          <div className="empty-state empty-state--compact">
            <p>還沒有任何計時紀錄，完成復原後會自動計算 SB、Ao5 與 Ao12。</p>
            <button type="button" className="btn-primary" onClick={onGoToTimer}>
              前往計時器開始第一次復原
            </button>
          </div>
        ) : (
          <div className="solve-list">
            {solves.map((solve, idx) => {
              const solveNumber = solves.length - idx;
              const eff = getEffectiveTime(solve);
              const isPb = eff !== null && stats.bestSingle !== null && eff === stats.bestSingle;
              const isConfirming = confirmDeleteId === solve.id;

              return (
                <div key={solve.id} className="solve-row">
                  <span className="solve-row__num">#{solveNumber}</span>

                  <div className="solve-row__main">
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
                      {isPb && <span className="pb-chip">SB</span>}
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
                    {isConfirming ? (
                      <div className="confirm-inline">
                        <button
                          type="button"
                          className="btn-danger-sm"
                          onClick={() => {
                            onDeleteSolve(solve.id);
                            setConfirmDeleteId(null);
                          }}
                        >
                          確定刪除
                        </button>
                        <button
                          type="button"
                          className="btn-ghost-sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="penalty-btn penalty-btn--sm penalty-btn--ghost"
                        onClick={() => setConfirmDeleteId(solve.id)}
                        title="刪除紀錄"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Backup & Restore */}
      <div className="panel-card backup-card">
        <div>
          <h2 className="panel-card__title">資料備份與還原</h2>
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
    </section>
  );
};
