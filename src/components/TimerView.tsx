import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  RotateCcw,
  Timer as TimerIcon,
  Trash2,
  Trophy,
} from 'lucide-react';
import type { AppSettings, CompRound, Penalty, SolveRecord } from '../types/cube';
import { generateScramble } from '../utils/cubeEngine';
import {
  calculateAoN,
  computeSessionStats,
  formatSolveDisplay,
  formatTime,
  getEffectiveTime,
} from '../utils/stats';
import { ScramblePreview } from './CubeDiagram';

type TimerPhase = 'idle' | 'inspecting' | 'holding' | 'ready' | 'running' | 'stopped';
type TimerMode = 'practice' | 'competition';

interface TimerViewProps {
  solves: SolveRecord[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddSolve: (solve: SolveRecord) => void;
  onAddCompRound: (round: CompRound) => void;
  onTogglePenalty: (id: string, penalty: Penalty) => void;
  onDeleteSolve: (id: string) => void;
  onRunningChange: (running: boolean) => void;
}

const HOLD_DELAY_MS = 300;

function computeRoundMetrics(roundSolves: SolveRecord[]) {
  const valid = roundSolves
    .map((s) => getEffectiveTime(s))
    .filter((t): t is number => t !== null);
  const sb = valid.length > 0 ? Math.min(...valid) : null;

  // Ao5 when 5 solves done
  const ao5 = roundSolves.length === 5 ? calculateAoN([...roundSolves].reverse(), 5) ?? null : undefined;

  // Find trimmed best & worst indices when 5 solves done
  let bestIdx = -1;
  let worstIdx = -1;
  if (roundSolves.length === 5) {
    const vals = roundSolves.map((s) => {
      const t = getEffectiveTime(s);
      return t === null ? Infinity : t;
    });
    let minV = Infinity;
    let maxV = -1;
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
  }

  // BPA & WPA after 4 solves
  let bpa: number | null | undefined;
  let wpa: number | null | undefined;
  if (roundSolves.length === 4) {
    const vals = roundSolves.map((s) => {
      const t = getEffectiveTime(s);
      return t === null ? Infinity : t;
    });
    vals.sort((a, b) => a - b);
    // Best possible 5th solve = 0 (dropped as best, so middle 3 are vals[0], vals[1], vals[2])
    bpa =
      vals.slice(0, 3).every(Number.isFinite)
        ? (vals[0] + vals[1] + vals[2]) / 3
        : null;
    // Worst possible 5th solve = DNF (dropped as worst, so middle 3 are vals[1], vals[2], vals[3])
    wpa =
      vals.slice(1, 4).every(Number.isFinite)
        ? (vals[1] + vals[2] + vals[3]) / 3
        : null;
  }

  return { sb, ao5, bestIdx, worstIdx, bpa, wpa };
}

export const TimerView: React.FC<TimerViewProps> = ({
  solves,
  settings,
  onUpdateSettings,
  onAddSolve,
  onAddCompRound,
  onTogglePenalty,
  onDeleteSolve,
  onRunningChange,
}) => {
  const [mode, setMode] = useState<TimerMode>('practice');
  const [compSolveIds, setCompSolveIds] = useState<string[]>([]);
  const [compRoundSaved, setCompRoundSaved] = useState(false);

  const [scramble, setScramble] = useState<string>(() => generateScramble(20));
  const [phase, setPhase] = useState<TimerPhase>('idle');
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [inspectionElapsedMs, setInspectionElapsedMs] = useState<number>(0);
  const [copiedScramble, setCopiedScramble] = useState(false);
  const [justHitPb, setJustHitPb] = useState(false);
  const [confirmDeleteLatest, setConfirmDeleteLatest] = useState(false);

  const phaseRef = useRef<TimerPhase>('idle');
  const startTimeRef = useRef<number>(0);
  const inspectionStartRef = useRef<number>(0);
  const inspectionPenaltyRef = useRef<Penalty>('none');
  const holdTimeoutRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const scrambleRef = useRef<string>(scramble);

  useEffect(() => {
    scrambleRef.current = scramble;
  }, [scramble]);

  const setPhaseSync = useCallback(
    (next: TimerPhase) => {
      phaseRef.current = next;
      setPhase(next);
      onRunningChange(next === 'running' || next === 'holding' || next === 'ready');
    },
    [onRunningChange]
  );

  const stats = useMemo(() => computeSessionStats(solves), [solves]);
  const latestSolve = solves[0] ?? null;

  // Map competition round IDs to live SolveRecord objects (reflecting +2/DNF/delete changes!)
  const compSolves = useMemo(() => {
    const byId = new Map(solves.map((s) => [s.id, s]));
    return compSolveIds
      .map((id) => byId.get(id))
      .filter((s): s is SolveRecord => Boolean(s));
  }, [compSolveIds, solves]);

  const compMetrics = useMemo(() => computeRoundMetrics(compSolves), [compSolves]);
  const compComplete = mode === 'competition' && compSolves.length >= 5;

  // Save completed 5-solve competition round once
  useEffect(() => {
    if (mode === 'competition' && compSolves.length === 5 && !compRoundSaved) {
      setCompRoundSaved(true);
      onAddCompRound({
        id: `round-${Date.now()}`,
        solves: compSolves,
        ao5: compMetrics.ao5 ?? null,
        sb: compMetrics.sb,
        completedAt: Date.now(),
      });
    }
  }, [compMetrics.ao5, compMetrics.sb, compRoundSaved, compSolves, mode, onAddCompRound]);

  const clearTimers = useCallback(() => {
    if (holdTimeoutRef.current !== null) {
      window.clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const effectiveInspection = mode === 'competition' ? true : settings.inspectionEnabled;

  useEffect(() => {
    if (phase === 'running') {
      const tick = () => {
        setElapsedMs(performance.now() - startTimeRef.current);
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
      return () => {
        if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      };
    }

    if (
      phase === 'inspecting' ||
      (effectiveInspection && (phase === 'holding' || phase === 'ready') && inspectionStartRef.current > 0)
    ) {
      const tick = () => {
        const ms = performance.now() - inspectionStartRef.current;
        setInspectionElapsedMs(ms);
        if (ms >= 17000) inspectionPenaltyRef.current = 'DNF';
        else if (ms >= 15000) inspectionPenaltyRef.current = '+2';
        else inspectionPenaltyRef.current = 'none';
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
      return () => {
        if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      };
    }
  }, [effectiveInspection, phase]);

  const stopSolve = useCallback(() => {
    const finalMs = Math.max(10, Math.round(performance.now() - startTimeRef.current));
    clearTimers();
    setElapsedMs(finalMs);
    setPhaseSync('stopped');
    setConfirmDeleteLatest(false);

    const penalty = inspectionPenaltyRef.current;
    const prevBest = stats.bestSingle;
    const eff = penalty === 'DNF' ? null : penalty === '+2' ? finalMs + 2000 : finalMs;
    setJustHitPb(eff !== null && (prevBest === null || eff < prevBest));

    const newSolve: SolveRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timeMs: finalMs,
      penalty,
      scramble: scrambleRef.current,
      createdAt: Date.now(),
    };
    onAddSolve(newSolve);
    if (mode === 'competition') {
      setCompSolveIds((prev) => (prev.length < 5 ? [...prev, newSolve.id] : prev));
    }

    inspectionStartRef.current = 0;
    inspectionPenaltyRef.current = 'none';
    setInspectionElapsedMs(0);
    setScramble(generateScramble(20));
  }, [clearTimers, mode, onAddSolve, setPhaseSync, stats.bestSingle]);

  const beginHold = useCallback(() => {
    if (compComplete) return;
    const cur = phaseRef.current;
    if (cur === 'running') {
      stopSolve();
      return;
    }
    if (cur === 'holding' || cur === 'ready') return;

    if (effectiveInspection && cur === 'idle') {
      setJustHitPb(false);
      inspectionStartRef.current = performance.now();
      inspectionPenaltyRef.current = 'none';
      setInspectionElapsedMs(0);
      setPhaseSync('inspecting');
      return;
    }

    setJustHitPb(false);
    setPhaseSync('holding');
    holdTimeoutRef.current = window.setTimeout(() => {
      if (phaseRef.current === 'holding') {
        setPhaseSync('ready');
      }
    }, HOLD_DELAY_MS);
  }, [compComplete, effectiveInspection, setPhaseSync, stopSolve]);

  const releaseHold = useCallback(() => {
    const cur = phaseRef.current;
    if (cur === 'stopped') {
      setPhaseSync('idle');
      return;
    }
    if (cur === 'holding') {
      if (holdTimeoutRef.current !== null) {
        window.clearTimeout(holdTimeoutRef.current);
        holdTimeoutRef.current = null;
      }
      setPhaseSync(inspectionStartRef.current > 0 ? 'inspecting' : 'idle');
      return;
    }
    if (cur === 'ready') {
      if (holdTimeoutRef.current !== null) {
        window.clearTimeout(holdTimeoutRef.current);
        holdTimeoutRef.current = null;
      }
      startTimeRef.current = performance.now();
      setElapsedMs(0);
      setPhaseSync('running');
    }
  }, [setPhaseSync]);

  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      if (phaseRef.current === 'running') {
        e.preventDefault();
        stopSolve();
        return;
      }

      if (e.code === 'Escape' && phaseRef.current === 'inspecting') {
        e.preventDefault();
        clearTimers();
        inspectionStartRef.current = 0;
        inspectionPenaltyRef.current = 'none';
        setInspectionElapsedMs(0);
        setPhaseSync('idle');
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        beginHold();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        releaseHold();
      } else if (phaseRef.current === 'stopped') {
        setPhaseSync('idle');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [beginHold, clearTimers, releaseHold, setPhaseSync, stopSolve]);

  const handleStartNewRound = () => {
    setCompSolveIds([]);
    setCompRoundSaved(false);
    setElapsedMs(0);
    setJustHitPb(false);
    setScramble(generateScramble(20));
  };

  const handleRegenerateScramble = () => {
    if (phase === 'running') return;
    setScramble(generateScramble(20));
  };

  const handleCopyScramble = async () => {
    try {
      await navigator.clipboard.writeText(scramble);
      setCopiedScramble(true);
      window.setTimeout(() => setCopiedScramble(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const isInspecting =
    phase === 'inspecting' ||
    (inspectionStartRef.current > 0 && (phase === 'holding' || phase === 'ready'));
  const inspectionRemaining = Math.ceil((15000 - inspectionElapsedMs) / 1000);

  let mainDisplay = formatTime(elapsedMs, false);
  if (phase === 'idle' && latestSolve && elapsedMs > 0) {
    mainDisplay = formatSolveDisplay(latestSolve);
  } else if (phase === 'idle' && elapsedMs === 0) {
    mainDisplay = '0.00';
  }
  if (isInspecting) {
    if (inspectionElapsedMs >= 17000) mainDisplay = 'DNF';
    else if (inspectionElapsedMs >= 15000) mainDisplay = '+2';
    else mainDisplay = String(Math.max(1, inspectionRemaining));
  }

  const isRunning = phase === 'running';
  const isHolding = phase === 'holding';
  const isReady = phase === 'ready';

  const statusHint = (() => {
    if (compComplete) return '本輪 5 轉比賽已完成！點擊上方「下一輪比賽」開始新回合';
    if (isReady) return '放開開始計時！';
    if (isHolding) return '繼續按住...';
    if (isRunning) return '點擊任意處或按任意鍵停止';
    if (isInspecting) return '觀察中 — 長按空白鍵或螢幕開始復原（ESC 取消）';
    return effectiveInspection
      ? '按空白鍵或點擊開始 15 秒 WCA 觀察'
      : '長按空白鍵或下方區域蓄力，變綠後放開計時';
  })();

  return (
    <section className={`timer-view ${isRunning ? 'timer-view--focus' : ''}`}>
      {/* Mode Switcher */}
      <div className="mode-bar">
        <div className="mode-switch" role="tablist" aria-label="計時模式">
          <button
            id="mode-practice"
            type="button"
            role="tab"
            aria-selected={mode === 'practice'}
            className={`mode-switch__btn ${mode === 'practice' ? 'mode-switch__btn--active' : ''}`}
            onClick={() => setMode('practice')}
          >
            <TimerIcon size={14} />
            <span>自由練習</span>
          </button>
          <button
            id="mode-competition"
            type="button"
            role="tab"
            aria-selected={mode === 'competition'}
            className={`mode-switch__btn ${mode === 'competition' ? 'mode-switch__btn--active' : ''}`}
            onClick={() => setMode('competition')}
          >
            <Trophy size={14} />
            <span>比賽模式 (Ao5 / SB)</span>
          </button>
        </div>

        {mode === 'competition' && (
          <span className="comp-progress-tag">
            {compComplete ? '本輪已完成 (5/5)' : `第 ${compSolves.length + 1} / 5 轉 · WCA 15s 觀察`}
          </span>
        )}
      </div>

      {/* Competition Round Panel */}
      {mode === 'competition' && (
        <div className="comp-panel">
          <div className="comp-slots">
            {[0, 1, 2, 3, 4].map((slotIdx) => {
              const sv = compSolves[slotIdx];
              const isCurrent = !compComplete && slotIdx === compSolves.length;
              const isTrimmed =
                compComplete && (slotIdx === compMetrics.bestIdx || slotIdx === compMetrics.worstIdx);
              const valStr = sv ? formatSolveDisplay(sv) : '—';
              return (
                <div
                  key={slotIdx}
                  className={`comp-slot ${isCurrent ? 'comp-slot--current' : ''} ${
                    isTrimmed ? 'comp-slot--trimmed' : ''
                  }`}
                >
                  <span className="comp-slot__idx">#{slotIdx + 1}</span>
                  <strong className="comp-slot__val">
                    {isTrimmed && sv ? `(${valStr})` : valStr}
                  </strong>
                </div>
              );
            })}
          </div>

          <div className="comp-summary">
            <div className="comp-metric">
              <span className="comp-metric__label">本輪 Ao5</span>
              <strong className="comp-metric__value comp-metric__value--primary">
                {compMetrics.ao5 === undefined ? '—' : formatTime(compMetrics.ao5)}
              </strong>
            </div>
            <div className="comp-metric">
              <span className="comp-metric__label">本輪 SB (單次最佳)</span>
              <strong className="comp-metric__value comp-metric__value--green">
                {compMetrics.sb !== null ? formatTime(compMetrics.sb) : '—'}
              </strong>
            </div>
            {compSolves.length === 4 && (
              <div className="comp-metric">
                <span className="comp-metric__label">預估範圍 (BPA / WPA)</span>
                <strong className="comp-metric__sub">
                  {formatTime(compMetrics.bpa)} / {formatTime(compMetrics.wpa)}
                </strong>
              </div>
            )}
            <button
              id="btn-new-comp-round"
              type="button"
              className={compComplete ? 'btn-primary' : 'btn-secondary'}
              onClick={handleStartNewRound}
            >
              <RotateCcw size={14} />
              <span>{compComplete ? '下一輪比賽' : '重設本輪'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Scramble bar */}
      <div className="scramble-card">
        <div className="scramble-card__header">
          <span className="scramble-card__label">3×3×3 WCA 打亂公式</span>
          <div className="scramble-card__actions">
            {mode === 'practice' && (
              <button
                id="btn-toggle-inspection"
                type="button"
                className={`icon-chip ${settings.inspectionEnabled ? 'icon-chip--active' : ''}`}
                onClick={() => onUpdateSettings({ inspectionEnabled: !settings.inspectionEnabled })}
                title="15 秒 WCA 觀察倒數"
              >
                <TimerIcon size={14} />
                <span>15s 觀察</span>
              </button>
            )}
            <button
              id="btn-toggle-preview"
              type="button"
              className={`icon-chip ${settings.showScramblePreview ? 'icon-chip--active' : ''}`}
              onClick={() => onUpdateSettings({ showScramblePreview: !settings.showScramblePreview })}
              title="顯示或隱藏打亂展開圖"
            >
              {settings.showScramblePreview ? <Eye size={14} /> : <EyeOff size={14} />}
              <span>展開圖</span>
            </button>
            <button
              id="btn-copy-scramble"
              type="button"
              className="icon-chip"
              onClick={handleCopyScramble}
              title="複製打亂公式"
            >
              {copiedScramble ? <Check size={14} /> : <Copy size={14} />}
            </button>
            <button
              id="btn-new-scramble"
              type="button"
              className="icon-chip"
              onClick={handleRegenerateScramble}
              title="產生新的打亂公式"
            >
              <RefreshCw size={14} />
              <span>換一組</span>
            </button>
          </div>
        </div>

        <p className="scramble-text" id="current-scramble">
          {scramble}
        </p>

        {settings.showScramblePreview && (
          <div className="scramble-preview-wrap">
            <ScramblePreview scramble={scramble} />
          </div>
        )}
      </div>

      {/* Main interactive timer pad */}
      <div
        id="timer-pad"
        role="button"
        tabIndex={0}
        aria-label="魔術方塊計時區"
        className={`timer-pad ${
          isReady
            ? 'timer-pad--ready'
            : isHolding
              ? 'timer-pad--holding'
              : isRunning
                ? 'timer-pad--running'
                : isInspecting && inspectionElapsedMs >= 12000
                  ? 'timer-pad--warn'
                  : ''
        }`}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          e.preventDefault();
          beginHold();
        }}
        onPointerUp={(e) => {
          e.preventDefault();
          releaseHold();
        }}
        onPointerCancel={() => {
          if (phaseRef.current === 'holding') releaseHold();
        }}
      >
        {justHitPb && !isRunning && !isHolding && !isReady && (
          <span className="pb-badge">NEW SB / PB 個人最佳！</span>
        )}
        <div className="timer-digits" id="timer-display">
          {mainDisplay}
        </div>
        <p className="timer-hint">{statusHint}</p>
      </div>

      {/* Quick actions for the latest solve (with confirmation on delete!) */}
      <div className="latest-actions">
        {latestSolve ? (
          <>
            <span className="latest-actions__meta">
              最近一次：<strong>{formatSolveDisplay(latestSolve)}</strong>
            </span>
            <div className="latest-actions__btns">
              <button
                id="btn-latest-plus2"
                type="button"
                className={`penalty-btn ${latestSolve.penalty === '+2' ? 'penalty-btn--active-warn' : ''}`}
                onClick={() =>
                  onTogglePenalty(latestSolve.id, latestSolve.penalty === '+2' ? 'none' : '+2')
                }
              >
                +2
              </button>
              <button
                id="btn-latest-dnf"
                type="button"
                className={`penalty-btn ${latestSolve.penalty === 'DNF' ? 'penalty-btn--active-danger' : ''}`}
                onClick={() =>
                  onTogglePenalty(latestSolve.id, latestSolve.penalty === 'DNF' ? 'none' : 'DNF')
                }
              >
                DNF
              </button>

              {confirmDeleteLatest ? (
                <div className="confirm-inline">
                  <button
                    id="btn-latest-confirm-delete"
                    type="button"
                    className="btn-danger-sm"
                    onClick={() => {
                      onDeleteSolve(latestSolve.id);
                      setCompSolveIds((prev) => prev.filter((id) => id !== latestSolve.id));
                      setElapsedMs(0);
                      setJustHitPb(false);
                      setConfirmDeleteLatest(false);
                    }}
                  >
                    確定刪除
                  </button>
                  <button
                    type="button"
                    className="btn-ghost-sm"
                    onClick={() => setConfirmDeleteLatest(false)}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  id="btn-latest-delete"
                  type="button"
                  className="penalty-btn penalty-btn--ghost"
                  onClick={() => setConfirmDeleteLatest(true)}
                  title="刪除此筆紀錄"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </>
        ) : (
          <span className="latest-actions__meta">完成第一次復原後，可在此快速標記 +2 或 DNF</span>
        )}
      </div>

      {/* Live stats strip */}
      <div className="timer-stats-strip">
        <div className="mini-stat">
          <span className="mini-stat__label">單次最佳 SB</span>
          <strong className="mini-stat__value">
            {stats.bestSingle !== null ? formatTime(stats.bestSingle) : '—'}
          </strong>
        </div>
        <div className="mini-stat">
          <span className="mini-stat__label">目前 Ao5</span>
          <strong className="mini-stat__value">
            {stats.currentAo5 === undefined ? '—' : formatTime(stats.currentAo5)}
          </strong>
        </div>
        <div className="mini-stat">
          <span className="mini-stat__label">目前 Ao12</span>
          <strong className="mini-stat__value">
            {stats.currentAo12 === undefined ? '—' : formatTime(stats.currentAo12)}
          </strong>
        </div>
        <div className="mini-stat">
          <span className="mini-stat__label">完成次數</span>
          <strong className="mini-stat__value">{stats.count}</strong>
        </div>
      </div>
    </section>
  );
};
