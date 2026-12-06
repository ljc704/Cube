import React, { useMemo, useRef, useState } from 'react';
import { Download, Flame, Target, Trash2, Trophy, Upload } from 'lucide-react';
import type { AppSettings, CompRound, Penalty, ProgressMap, SolveRecord } from '../types/cube';
import {
  calculateAoN,
  computeSessionStats,
  formatSolveDisplay,
  formatTime,
  getEffectiveTime,
} from '../utils/stats';
import { ConfirmModal } from './ConfirmModal';
import { GithubBackupCard } from './GithubBackupCard';
import type { CloudBackupPayload, GithubSyncConfig } from '../utils/githubSync';

interface StatsViewProps {
  solves: SolveRecord[];
  compRounds: CompRound[];
  progress: ProgressMap;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  ghConfig: GithubSyncConfig | null;
  ghSyncing: boolean;
  onUpdateGhConfig: (next: GithubSyncConfig | null) => void;
  onBuildPayload: () => CloudBackupPayload;
  onApplyPayload: (payload: CloudBackupPayload) => void;
  onSyncNow: (source?: 'manual' | 'auto') => Promise<void>;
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

const TARGET_OPTIONS = [10, 12, 15, 20, 25, 30] as const;

function dateKeyLocal(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const PracticeHeatmap: React.FC<{ solves: SolveRecord[] }> = ({ solves }) => {
  const { cells, streak, todayCount } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of solves) {
      const k = dateKeyLocal(s.createdAt);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayKey = dateKeyLocal(today.getTime());
    const tCount = counts.get(todayKey) ?? 0;

    // Calculate consecutive day streak
    let st = 0;
    const cursor = new Date(today);
    if (tCount === 0) cursor.setDate(cursor.getDate() - 1);
    while (true) {
      const k = dateKeyLocal(cursor.getTime());
      if ((counts.get(k) ?? 0) > 0) {
        st++;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }

    // Build last 84 days (12 weeks)
    const list: Array<{ key: string; count: number; level: number }> = [];
    for (let i = 83; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = dateKeyLocal(d.getTime());
      const c = counts.get(key) ?? 0;
      const level = c === 0 ? 0 : c <= 3 ? 1 : c <= 10 ? 2 : c <= 25 ? 3 : 4;
      list.push({ key, count: c, level });
    }
    return { cells: list, streak: st, todayCount: tCount };
  }, [solves]);

  return (
    <div className="panel-card">
      <div className="panel-card__header">
        <h2 className="panel-card__title comp-title-inline">
          <Flame size={16} /> 練習打卡熱力圖（近 12 週）
        </h2>
        <div className="heatmap-summary">
          <span>
            連續 <strong>{streak}</strong> 天
          </span>
          <span>
            今日 <strong>{todayCount}</strong> 轉
          </span>
        </div>
      </div>

      <div className="heatmap-grid" role="img" aria-label="近 12 週練習熱力圖">
        {cells.map((c) => (
          <span
            key={c.key}
            className={`heatmap-cell heatmap-cell--l${c.level}`}
            title={`${c.key}：${c.count} 次復原`}
          />
        ))}
      </div>
    </div>
  );
};

const TimeDistribution: React.FC<{
  solves: SolveRecord[];
  targetSec: number;
  onChangeTarget: (sec: number) => void;
}> = ({ solves, targetSec, onChangeTarget }) => {
  const { buckets, maxCount, hitRate, hitCount, validCount } = useMemo(() => {
    const valid = solves
      .map((s) => getEffectiveTime(s))
      .filter((t): t is number => t !== null);

    const defs = [
      { label: '<10s', min: 0, max: 10000 },
      { label: '10-15s', min: 10000, max: 15000 },
      { label: '15-20s', min: 15000, max: 20000 },
      { label: '20-25s', min: 20000, max: 25000 },
      { label: '25-30s', min: 25000, max: 30000 },
      { label: '30s+', min: 30000, max: Infinity },
    ];

    const bs = defs.map((d) => ({
      ...d,
      count: valid.filter((t) => t >= d.min && t < d.max).length,
    }));

    const mx = Math.max(1, ...bs.map((b) => b.count));
    const hits = valid.filter((t) => t < targetSec * 1000).length;
    const rate = valid.length > 0 ? Math.round((hits / valid.length) * 100) : 0;

    return {
      buckets: bs,
      maxCount: mx,
      hitRate: rate,
      hitCount: hits,
      validCount: valid.length,
    };
  }, [solves, targetSec]);

  return (
    <div className="panel-card">
      <div className="panel-card__header">
        <h2 className="panel-card__title comp-title-inline">
          <Target size={16} /> 秒數區間分布與 Sub-{targetSec} 目標
        </h2>
        <div className="sub-target-pills">
          {TARGET_OPTIONS.map((sec) => (
            <button
              key={sec}
              type="button"
              className={`sub-pill ${targetSec === sec ? 'sub-pill--active' : ''}`}
              onClick={() => onChangeTarget(sec)}
            >
              Sub-{sec}
            </button>
          ))}
        </div>
      </div>

      {validCount === 0 ? (
        <p className="gh-history__empty">尚無有效復原紀錄，完成計時後即可檢視各秒數區間分布。</p>
      ) : (
        <div className="dist-wrap">
          <div className="sub-rate-row">
            <span>
              Sub-{targetSec} 達標率：<strong>{hitRate}%</strong>（{hitCount} / {validCount} 次）
            </span>
            <div className="progress-track" style={{ maxWidth: 220 }}>
              <div className="progress-fill progress-fill--learned" style={{ width: `${hitRate}%` }} />
            </div>
          </div>

          <div className="dist-bars">
            {buckets.map((b) => {
              const pct = Math.round((b.count / maxCount) * 100);
              const isUnderTarget = b.max <= targetSec * 1000;
              return (
                <div key={b.label} className="dist-bar-col">
                  <span className="dist-bar-count">{b.count || ''}</span>
                  <div className="dist-bar-track">
                    <div
                      className={`dist-bar-fill ${isUnderTarget ? 'dist-bar-fill--hit' : ''}`}
                      style={{ height: `${b.count > 0 ? Math.max(8, pct) : 0}%` }}
                    />
                  </div>
                  <span className="dist-bar-label">{b.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const StatsView: React.FC<StatsViewProps> = ({
  solves,
  compRounds,
  settings,
  onUpdateSettings,
  ghConfig,
  ghSyncing,
  onUpdateGhConfig,
  onBuildPayload,
  onApplyPayload,
  onSyncNow,
  onTogglePenalty,
  onDeleteSolve,
  onClearSolves,
  onExportData,
  onImportData,
  onGoToTimer,
}) => {
  const stats = useMemo(() => computeSessionStats(solves), [solves]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SolveRecord | null>(null);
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
          <span className="kpi-card__label">單次最佳 PB</span>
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

      {/* Practice Heatmap & Sub-X Distribution */}
      <div className="analytics-two-col">
        <PracticeHeatmap solves={solves} />
        <TimeDistribution
          solves={solves}
          targetSec={settings.targetSubSeconds || 20}
          onChangeTarget={(sec) => onUpdateSettings({ targetSubSeconds: sec })}
        />
      </div>

      {/* History list */}
      <div className="panel-card">
        <div className="panel-card__header">
          <h2 className="panel-card__title">歷史復原紀錄</h2>
          {solves.length > 0 && (
            <button
              id="btn-clear-solves"
              type="button"
              className="btn-ghost-sm"
              onClick={() => setClearModalOpen(true)}
            >
              清空全部紀錄
            </button>
          )}
        </div>

        {solves.length === 0 ? (
          <div className="empty-state empty-state--compact">
            <p>還沒有任何計時紀錄，完成復原後會自動計算 PB、Ao5 與 Ao12。</p>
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
                      {isPb && <span className="pb-chip">PB</span>}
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
            })}
          </div>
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

      {/* Clear all solves modal */}
      <ConfirmModal
        open={clearModalOpen}
        title="確定要清空全部成績？"
        description={`即將永久刪除全部 ${solves.length} 筆復原紀錄與 ${compRounds.length} 輪比賽紀錄（不會影響你的 CFOP 公式進度）。`}
        confirmLabel="確定清空"
        onCancel={() => setClearModalOpen(false)}
        onConfirm={() => {
          onClearSolves();
          setClearModalOpen(false);
        }}
      />
    </section>
  );
};
