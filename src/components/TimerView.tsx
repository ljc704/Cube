import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  BellOff,
  Box,
  Calendar,
  Check,
  Copy,
  Eye,
  EyeOff,
  Flame,
  Maximize2,
  Medal,
  Mic,
  RefreshCw,
  RotateCcw,
  Settings,
  Share2,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CompRound,
  Penalty,
  PuzzleEvent,
  SolveRecord,
  TimerStripMetricKey,
} from '../types/cube';
import {
  announceInspection,
  announceJudgeReady,
  unlockInspectionAudio,
} from '../utils/inspectionAudio';
import { drawNextWcaScramble } from '../utils/scramblePool';
import { generateCompShareCard } from '../utils/shareCard';
import {
  calculateAoN,
  computeSessionStats,
  formatSolveDisplay,
  formatTime,
  getEffectiveTime,
} from '../utils/stats';
import {
  playAo5PbSound,
  playSinglePbSound,
  playTimerStartSound,
  playTimerStopSound,
  unlockTimerSound,
} from '../utils/timerSounds';
import { ConfirmModal } from './ConfirmModal';
import { ScrambleCube3D, ScramblePreview } from './CubeDiagram';
import { useOverlayBack } from '../hooks/useHistoryBack';

type TimerPhase = 'idle' | 'inspecting' | 'holding' | 'ready' | 'running' | 'stopped';

const DEFAULT_STRIP_METRICS: TimerStripMetricKey[] = ['pb', 'ao5', 'ao12', 'count'];

const STRIP_METRIC_OPTIONS: Array<{ key: TimerStripMetricKey; label: string }> = [
  { key: 'pb', label: '單次最佳 PB' },
  { key: 'ao5', label: '目前 Ao5' },
  { key: 'ao12', label: '目前 Ao12' },
  { key: 'ao25', label: '目前 Ao25' },
  { key: 'ao50', label: '目前 Ao50' },
  { key: 'ao100', label: '目前 Ao100' },
  { key: 'bestAo5', label: '最佳 Ao5' },
  { key: 'mean', label: '總平均 Avg' },
  { key: 'todayMean', label: '今日平均' },
  { key: 'todayCount', label: '今日轉數' },
  { key: 'stdDev', label: '穩定度 σ' },
  { key: 'count', label: '完成次數' },
];

interface TimerViewProps {
  event: PuzzleEvent;
  onChangeEvent: (ev: PuzzleEvent) => void;
  solves: SolveRecord[];
  compRounds: CompRound[];
  compSolveIds: string[];
  onUpdateCompSolveIds: React.Dispatch<React.SetStateAction<string[]>>;
  settings: AppSettings;
  cfopLearned: number;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddSolve: (solve: SolveRecord) => void;
  onAddCompRound: (round: CompRound) => void;
  onTogglePenalty: (id: string, penalty: Penalty) => void;
  onDeleteSolve: (id: string) => void;
  onRunningChange: (running: boolean) => void;
}

const HOLD_DELAY_MS = 300;

type Ao5PbTarget =
  | { kind: 'guaranteed'; prevBestAo5: number }
  | { kind: 'needed'; neededMs: number; prevBestAo5: number };

function computeAo5PbTarget(
  fourSolves: SolveRecord[],
  prevBestAo5: number | null
): Ao5PbTarget | null {
  if (fourSolves.length !== 4 || prevBestAo5 === null || !Number.isFinite(prevBestAo5)) {
    return null;
  }
  const vals = fourSolves
    .map((s) => {
      const t = getEffectiveTime(s);
      return t === null ? Infinity : t;
    })
    .sort((a, b) => a - b);

  // 2+ DNFs in first 4 solves -> Ao5 is guaranteed DNF
  if (!Number.isFinite(vals[2])) return null;

  const bpa = (vals[0] + vals[1] + vals[2]) / 3;
  if (bpa >= prevBestAo5) return null;

  const wpa = Number.isFinite(vals[3]) ? (vals[1] + vals[2] + vals[3]) / 3 : Infinity;
  if (wpa < prevBestAo5) {
    return { kind: 'guaranteed', prevBestAo5 };
  }

  const neededMs = 3 * prevBestAo5 - vals[1] - vals[2];
  if (!Number.isFinite(neededMs) || neededMs <= 0) return null;
  return { kind: 'needed', neededMs, prevBestAo5 };
}

function computeRoundMetrics(roundSolves: SolveRecord[]) {
  const valid = roundSolves
    .map((s) => getEffectiveTime(s))
    .filter((t): t is number => t !== null);
  const sb = valid.length > 0 ? Math.min(...valid) : null;
  const ao5 = roundSolves.length === 5 ? calculateAoN([...roundSolves].reverse(), 5) ?? null : undefined;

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

  let bpa: number | null | undefined;
  let wpa: number | null | undefined;
  if (roundSolves.length === 4) {
    const vals = roundSolves
      .map((s) => {
        const t = getEffectiveTime(s);
        return t === null ? Infinity : t;
      })
      .sort((a, b) => a - b);
    bpa = vals.slice(0, 3).every(Number.isFinite) ? (vals[0] + vals[1] + vals[2]) / 3 : null;
    wpa = vals.slice(1, 4).every(Number.isFinite) ? (vals[1] + vals[2] + vals[3]) / 3 : null;
  }

  return { sb, ao5, bestIdx, worstIdx, bpa, wpa };
}

export const TimerView: React.FC<TimerViewProps> = ({
  event,
  onChangeEvent,
  solves,
  compRounds,
  compSolveIds,
  onUpdateCompSolveIds: setCompSolveIds,
  settings,
  cfopLearned,
  onUpdateSettings,
  onAddSolve,
  onAddCompRound,
  onTogglePenalty,
  onDeleteSolve,
  onRunningChange,
}) => {
  const [compRoundSaved, setCompRoundSaved] = useState(false);
  const [showCompResultModal, setShowCompResultModal] = useState(false);
  const [copiedCompResult, setCopiedCompResult] = useState(false);

  const [scramble, setScramble] = useState<string>(() => drawNextWcaScramble(event));
  const [phase, setPhase] = useState<TimerPhase>('idle');
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [inspectionElapsedMs, setInspectionElapsedMs] = useState<number>(0);
  const [copiedScramble, setCopiedScramble] = useState(false);
  const [justHitPb, setJustHitPb] = useState(false);
  const [justHitAo5Pb, setJustHitAo5Pb] = useState(false);
  const [stopPop, setStopPop] = useState(false);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [selectedCompSlot, setSelectedCompSlot] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SolveRecord | null>(null);
  const deleteModalOpen = Boolean(deleteTarget);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [editingStripIdx, setEditingStripIdx] = useState<number | null>(null);
  const [scrambleStepIdx, setScrambleStepIdx] = useState<number | null>(null);
  const [scrambleViewMode, setScrambleViewMode] = useState<'2d' | '3d'>('2d');
  const [scrambleModalOpen, setScrambleModalOpen] = useState(false);
  const [hoverMoveIdx, setHoverMoveIdx] = useState<number | null>(null);
  const [cube3dAngles, setCube3dAngles] = useState<{ yaw: number; pitch: number }>({
    yaw: -34,
    pitch: 26,
  });
  const [judgeReadyFlash, setJudgeReadyFlash] = useState(false);

  useEffect(() => {
    setScrambleStepIdx(null);
  }, [scramble]);

  const phaseRef = useRef<TimerPhase>('idle');
  const timerPadRef = useRef<HTMLDivElement | null>(null);
  const settingsMenuRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!settingsMenuOpen && editingStripIdx === null) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (settingsMenuOpen && settingsMenuRef.current && !settingsMenuRef.current.contains(target)) {
        setSettingsMenuOpen(false);
      }
      if (editingStripIdx !== null && stripRef.current && !stripRef.current.contains(target)) {
        setEditingStripIdx(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsMenuOpen(false);
        setEditingStripIdx(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [editingStripIdx, settingsMenuOpen]);
  const startTimeRef = useRef<number>(0);
  const inspectionStartRef = useRef<number>(0);
  const inspectionDurationRef = useRef<number | undefined>(undefined);
  const stopPopTimeoutRef = useRef<number | null>(null);
  const inspectionPenaltyRef = useRef<Penalty>('none');
  const inspectionAlertsRef = useRef<{ s8: boolean; s12: boolean; p2: boolean; dnf: boolean }>({
    s8: false,
    s12: false,
    p2: false,
    dnf: false,
  });
  const holdTimeoutRef = useRef<number | null>(null);
  const judgeReadyTimeoutRef = useRef<number | null>(null);
  const judgeReadyFlashTimeoutRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const scrambleRef = useRef<string>(scramble);
  const compModalOpenedAtRef = useRef<number>(0);
  const compCompleteAtRef = useRef<number>(0);

  // Keep screen awake while inspecting/running
  useEffect(() => {
    const shouldWake = phase === 'running' || phase === 'inspecting';
    if (!shouldWake || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;

    let lock: WakeLockSentinel | null = null;
    let active = true;

    const acquire = async () => {
      try {
        lock = await navigator.wakeLock.request('screen');
        if (!active && lock) {
          await lock.release();
        }
      } catch {
        // Ignore unsupported or denied wake lock
      }
    };

    acquire();
    const onVis = () => {
      if (document.visibilityState === 'visible' && active) acquire();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      if (lock) {
        lock.release().catch(() => {});
      }
    };
  }, [phase]);

  // Suppress mobile/tablet long-press context menu (Back/Reload/Share) & text selection on timer pad
  useEffect(() => {
    const el = timerPadRef.current;
    if (!el) return;
    const blockEvent = (e: Event) => {
      e.preventDefault();
    };
    const blockTouchStart = (e: TouchEvent) => {
      if (e.target instanceof Element && e.target.closest('.scramble-corner-float')) return;
      e.preventDefault();
    };
    el.addEventListener('contextmenu', blockEvent, { passive: false });
    el.addEventListener('selectstart', blockEvent, { passive: false });
    el.addEventListener('touchstart', blockTouchStart, { passive: false });
    return () => {
      el.removeEventListener('contextmenu', blockEvent);
      el.removeEventListener('selectstart', blockEvent);
      el.removeEventListener('touchstart', blockTouchStart);
    };
  }, []);

  useEffect(() => {
    scrambleRef.current = scramble;
  }, [scramble]);

  const setPhaseSync = useCallback(
    (next: TimerPhase) => {
      phaseRef.current = next;
      setPhase(next);
      onRunningChange(
        next === 'inspecting' || next === 'running' || next === 'holding' || next === 'ready'
      );
    },
    [onRunningChange]
  );

  const prevEventRef = useRef<PuzzleEvent>(event);
  useEffect(() => {
    if (prevEventRef.current !== event) {
      prevEventRef.current = event;
      setScramble(drawNextWcaScramble(event));
      setElapsedMs(0);
      setJustHitPb(false);
      setJustHitAo5Pb(false);
      setSelectedCompSlot(null);
      setCompRoundSaved(false);
      setShowCompResultModal(false);
    }
  }, [event]);

  const eventSolves = useMemo(
    () => solves.filter((s) => (s.event ?? '3x3') === event),
    [event, solves]
  );

  const eventCompRounds = useMemo(
    () => compRounds.filter((r) => (r.event ?? '3x3') === event),
    [compRounds, event]
  );

  const modeSolves = eventSolves;

  const stats = useMemo(() => computeSessionStats(modeSolves), [modeSolves]);

  const compSolves = useMemo(() => {
    const byId = new Map(eventSolves.map((s) => [s.id, s]));
    return compSolveIds
      .map((id) => byId.get(id))
      .filter((s): s is SolveRecord => Boolean(s));
  }, [compSolveIds, eventSolves]);

  const latestSolve = compSolves[compSolves.length - 1] ?? null;

  const compMetrics = useMemo(() => computeRoundMetrics(compSolves), [compSolves]);
  const compComplete = compSolves.length >= 5;

  const compPbStatus = useMemo(() => {
    const curIds = new Set(compSolves.map((s) => s.id));

    // Previous best competition Ao5 (excluding current round if already saved)
    const prevRounds = eventCompRounds.filter(
      (r) => !(r.solves.length === 5 && r.solves.every((s) => curIds.has(s.id)))
    );
    const prevValidAo5s = prevRounds
      .map((r) => r.ao5)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const prevBestAo5 = prevValidAo5s.length > 0 ? Math.min(...prevValidAo5s) : null;

    // Previous best competition single (excluding current round's solves)
    const prevCompSingles = modeSolves
      .filter((s) => !curIds.has(s.id))
      .map((s) => getEffectiveTime(s))
      .filter((t): t is number => t !== null);
    const prevBestSingle = prevCompSingles.length > 0 ? Math.min(...prevCompSingles) : null;

    const curAo5 = compMetrics.ao5;
    const isAo5NewPb =
      compComplete &&
      curAo5 !== undefined &&
      curAo5 !== null &&
      (prevBestAo5 === null || curAo5 < prevBestAo5);
    const isAo5TiePb =
      compComplete &&
      curAo5 !== undefined &&
      curAo5 !== null &&
      prevBestAo5 !== null &&
      curAo5 === prevBestAo5;

    const curSb = compMetrics.sb;
    const isSbNewOverallPb =
      curSb !== null && (prevBestSingle === null || curSb < prevBestSingle);
    const isSbTieOverallPb =
      curSb !== null && prevBestSingle !== null && curSb === prevBestSingle;

    return {
      isAo5NewPb,
      isAo5TiePb,
      isSbNewOverallPb,
      isSbTieOverallPb,
      prevBestAo5,
    };
  }, [compComplete, compMetrics.ao5, compMetrics.sb, compSolves, eventCompRounds, modeSolves]);

  const ao5HistoryRank = useMemo<{ text: string; isTop5: boolean } | null>(() => {
    const cur = compMetrics.ao5;
    if (!compComplete || cur === undefined || cur === null) return null;
    const curIds = new Set(compSolves.map((x) => x.id));
    const prev = eventCompRounds
      .filter((r) => !(r.solves.length === 5 && r.solves.every((x) => curIds.has(x.id))))
      .map((r) => r.ao5)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const total = prev.length + 1;
    if (total < 2) return null;
    const rank = prev.filter((v) => v < cur).length + 1;
    const topPct = Math.max(1, Math.min(100, Math.round((rank / total) * 100)));
    if (rank <= 5 && (rank === 1 || total >= 6)) {
      return { text: `歷史第 ${rank} 名`, isTop5: true };
    }
    return {
      text: topPct <= 25 ? `歷史前 ${topPct}%（第 ${rank}/${total} 名）` : `歷史前 ${topPct}%`,
      isTop5: false,
    };
  }, [compComplete, compMetrics.ao5, compSolves, eventCompRounds]);

  const ao5PbTarget = useMemo<Ao5PbTarget | null>(() => {
    if (compSolves.length !== 4) return null;
    return computeAo5PbTarget(compSolves, compPbStatus.prevBestAo5);
  }, [compPbStatus.prevBestAo5, compSolves]);

  const sideMetrics = useMemo(() => {
    const now = new Date();
    const todayY = now.getFullYear();
    const todayM = now.getMonth();
    const todayD = now.getDate();

    const isToday = (ts: number) => {
      const dt = new Date(ts);
      return dt.getFullYear() === todayY && dt.getMonth() === todayM && dt.getDate() === todayD;
    };

    const validTimes: number[] = [];
    const todaySolves: SolveRecord[] = [];
    const todayValidTimes: number[] = [];

    for (const s of modeSolves) {
      const eff = getEffectiveTime(s);
      if (eff !== null) validTimes.push(eff);
      if (isToday(s.createdAt)) {
        todaySolves.push(s);
        if (eff !== null) todayValidTimes.push(eff);
      }
    }

    const todayCount = todaySolves.length;
    const todayMean =
      todayValidTimes.length > 0
        ? todayValidTimes.reduce((a, b) => a + b, 0) / todayValidTimes.length
        : null;
    const todayBest = todayValidTimes.length > 0 ? Math.min(...todayValidTimes) : null;

    const todayRounds = eventCompRounds.filter((r) => isToday(r.completedAt));
    const todayRoundsCount = todayRounds.length;
    const todayCompAo5Vals = todayRounds
      .map((r) => r.ao5)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const todayBestAo5 =
      todayCompAo5Vals.length > 0 ? Math.min(...todayCompAo5Vals) : null;

    let stdDevMs: number | null = null;
    if (validTimes.length >= 2) {
      const mean = validTimes.reduce((a, b) => a + b, 0) / validTimes.length;
      const variance =
        validTimes.reduce((acc, v) => acc + (v - mean) ** 2, 0) / validTimes.length;
      stdDevMs = Math.sqrt(variance);
    }

    const recent5Valid = modeSolves
      .slice(0, 5)
      .map((s) => getEffectiveTime(s))
      .filter((t): t is number => t !== null);
    const recent5Best = recent5Valid.length > 0 ? Math.min(...recent5Valid) : null;
    const recent5Worst = recent5Valid.length > 0 ? Math.max(...recent5Valid) : null;

    const compAo5Vals = eventCompRounds
      .map((r) => r.ao5)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const bestCompAo5 = compAo5Vals.length > 0 ? Math.min(...compAo5Vals) : null;
    const bestAo5 = bestCompAo5;

    return {
      todayCount,
      todayRoundsCount,
      todayMean,
      todayBest,
      todayBestAo5,
      stdDevMs,
      bestAo5,
      bestCompAo5,
      recent5Best,
      recent5Worst,
    };
  }, [eventCompRounds, modeSolves]);

  const scrambleMoves = useMemo(
    () => scramble.trim().split(/\s+/).filter(Boolean),
    [scramble]
  );
  const scrambleMoveCount = scrambleMoves.length;
  const previewIdx = hoverMoveIdx ?? scrambleStepIdx;
  const previewScramble =
    previewIdx !== null ? scrambleMoves.slice(0, previewIdx + 1).join(' ') : scramble;

  const hotStreak = useMemo(() => {
    if (stats.mean === null || stats.validCount < 5) return 0;
    let streak = 0;
    for (const s of modeSolves) {
      const eff = getEffectiveTime(s);
      if (eff === null || eff >= stats.mean) break;
      streak++;
    }
    return streak;
  }, [modeSolves, stats.mean, stats.validCount]);

  const latestVsMean = useMemo<{
    tone: 'fast' | 'slow' | 'even';
    text: string;
  } | null>(() => {
    if (!latestSolve || elapsedMs <= 0 || stats.mean === null || stats.validCount < 2) return null;
    const eff = getEffectiveTime(latestSolve);
    if (eff === null) return null;
    const diff = eff - stats.mean;
    const absSec = (Math.abs(diff) / 1000).toFixed(2);
    if (Math.abs(diff) < 30) {
      return { tone: 'even', text: '與平均持平' };
    }
    if (diff < 0) {
      return { tone: 'fast', text: `比平均快 -${absSec}s` };
    }
    return { tone: 'slow', text: `比平均慢 +${absSec}s` };
  }, [elapsedMs, latestSolve, stats.mean, stats.validCount]);

  const latestHistoryRank = useMemo<{
    rank: number;
    total: number;
    topPct: number;
    isTop5: boolean;
    tone: 'top5' | 'good' | 'mid' | 'low';
    text: string;
  } | null>(() => {
    if (!latestSolve || elapsedMs <= 0) return null;
    const latestEff = getEffectiveTime(latestSolve);
    if (latestEff === null) return null;

    const validTimes = modeSolves
      .map((s) => getEffectiveTime(s))
      .filter((t): t is number => t !== null);
    const total = validTimes.length;
    if (total < 2) return null;

    const fasterCount = validTimes.filter((t) => t < latestEff).length;
    const rank = fasterCount + 1;
    const topPct = Math.max(1, Math.min(100, Math.round((rank / total) * 100)));
    const isTop5 = rank <= 5 && (rank === 1 || total >= 6);

    if (isTop5) {
      return {
        rank,
        total,
        topPct,
        isTop5: true,
        tone: 'top5',
        text: `歷史第 ${rank} 名`,
      };
    }

    const tone: 'good' | 'mid' | 'low' =
      topPct <= 25 ? 'good' : topPct <= 60 ? 'mid' : 'low';
    return {
      rank,
      total,
      topPct,
      isTop5: false,
      tone,
      text:
        topPct <= 25
          ? `歷史前 ${topPct}%（第 ${rank}/${total} 名）`
          : `歷史前 ${topPct}%`,
    };
  }, [elapsedMs, latestSolve, modeSolves]);

  const stripMetrics = useMemo<TimerStripMetricKey[]>(() => {
    const saved = settings.timerStripMetrics;
    if (Array.isArray(saved) && saved.length === 4) return saved;
    return DEFAULT_STRIP_METRICS;
  }, [settings.timerStripMetrics]);

  const getStripMetricDisplay = (key: TimerStripMetricKey): { label: string; value: string } => {
    switch (key) {
      case 'pb':
        return {
          label: '單次最佳 PB',
          value: stats.bestSingle !== null ? formatTime(stats.bestSingle) : '—',
        };
      case 'ao5':
        return {
          label: '目前 Ao5',
          value: stats.currentAo5 === undefined ? '—' : formatTime(stats.currentAo5),
        };
      case 'ao12':
        return {
          label: '目前 Ao12',
          value: stats.currentAo12 === undefined ? '—' : formatTime(stats.currentAo12),
        };
      case 'ao25':
        return {
          label: '目前 Ao25',
          value: stats.currentAo25 === undefined ? '—' : formatTime(stats.currentAo25),
        };
      case 'ao50':
        return {
          label: '目前 Ao50',
          value: stats.currentAo50 === undefined ? '—' : formatTime(stats.currentAo50),
        };
      case 'ao100':
        return {
          label: '目前 Ao100',
          value: stats.currentAo100 === undefined ? '—' : formatTime(stats.currentAo100),
        };
      case 'bestAo5':
        return {
          label: '最佳 Ao5',
          value: sideMetrics.bestAo5 !== null ? formatTime(sideMetrics.bestAo5) : '—',
        };
      case 'mean':
        return {
          label: '總平均 Avg',
          value: stats.mean !== null ? formatTime(stats.mean) : '—',
        };
      case 'todayMean':
        return {
          label: '今日平均',
          value: sideMetrics.todayMean !== null ? formatTime(sideMetrics.todayMean) : '—',
        };
      case 'todayCount':
        return {
          label: '今日轉數',
          value: String(sideMetrics.todayCount),
        };
      case 'stdDev':
        return {
          label: '穩定度 σ',
          value: sideMetrics.stdDevMs !== null ? `±${(sideMetrics.stdDevMs / 1000).toFixed(2)}` : '—',
        };
      case 'count':
      default:
        return {
          label: '完成次數',
          value: String(stats.count),
        };
    }
  };

  const handleSelectStripMetric = (slotIdx: number, nextKey: TimerStripMetricKey) => {
    const next = [...stripMetrics];
    next[slotIdx] = nextKey;
    onUpdateSettings({ timerStripMetrics: next });
    setEditingStripIdx(null);
  };

  // Save completed 5-solve competition round & open summary modal automatically
  useEffect(() => {
    if (compSolves.length === 5 && !compRoundSaved) {
      const alreadyInHistory = eventCompRounds.some(
        (r) => r.solves.length === 5 && r.solves.every((s, idx) => s.id === compSolves[idx]?.id)
      );
      setCompRoundSaved(true);
      if (!alreadyInHistory) {
        setShowCompResultModal(true);
        onAddCompRound({
          id: `round-${Date.now()}`,
          solves: compSolves,
          ao5: compMetrics.ao5 ?? null,
          sb: compMetrics.sb,
          completedAt: Date.now(),
          event,
        });
      }
    }
  }, [compMetrics.ao5, compMetrics.sb, compRoundSaved, compSolves, event, eventCompRounds, onAddCompRound]);

  const clearJudgeReady = useCallback(() => {
    if (judgeReadyTimeoutRef.current !== null) {
      window.clearTimeout(judgeReadyTimeoutRef.current);
      judgeReadyTimeoutRef.current = null;
    }
    if (judgeReadyFlashTimeoutRef.current !== null) {
      window.clearTimeout(judgeReadyFlashTimeoutRef.current);
      judgeReadyFlashTimeoutRef.current = null;
    }
    setJudgeReadyFlash(false);
  }, []);

  const clearTimers = useCallback(() => {
    clearJudgeReady();
    if (holdTimeoutRef.current !== null) {
      window.clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (stopPopTimeoutRef.current !== null) {
      window.clearTimeout(stopPopTimeoutRef.current);
      stopPopTimeoutRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, [clearJudgeReady]);

  useEffect(() => clearTimers, [clearTimers]);

  const effectiveInspection = true;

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

    const voiceOn = settings.inspectionVoice ?? true;

    if (
      phase === 'inspecting' ||
      (effectiveInspection && (phase === 'holding' || phase === 'ready') && inspectionStartRef.current > 0)
    ) {
      const tick = () => {
        const ms = performance.now() - inspectionStartRef.current;
        setInspectionElapsedMs(ms);
        const alerts = inspectionAlertsRef.current;
        if (ms >= 8000 && !alerts.s8) {
          alerts.s8 = true;
          if (voiceOn) announceInspection('8s');
        }
        if (ms >= 12000 && !alerts.s12) {
          alerts.s12 = true;
          if (voiceOn) announceInspection('12s');
        }
        if (ms >= 17000) {
          inspectionPenaltyRef.current = 'DNF';
          if (!alerts.dnf) {
            alerts.dnf = true;
            if (voiceOn) announceInspection('dnf');
          }
        } else if (ms >= 15000) {
          inspectionPenaltyRef.current = '+2';
          if (!alerts.p2) {
            alerts.p2 = true;
            if (voiceOn) announceInspection('+2');
          }
        } else {
          inspectionPenaltyRef.current = 'none';
        }
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
      return () => {
        if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      };
    }
  }, [effectiveInspection, phase, settings.inspectionVoice]);

  const cancelTiming = useCallback(() => {
    clearTimers();
    inspectionStartRef.current = 0;
    inspectionDurationRef.current = undefined;
    inspectionPenaltyRef.current = 'none';
    setInspectionElapsedMs(0);
    setElapsedMs(0);
    setJustHitPb(false);
    setJustHitAo5Pb(false);
    setStopPop(false);
    setScramble(drawNextWcaScramble(event));
    setPhaseSync('idle');
    setCancelledNotice(true);
    window.setTimeout(() => setCancelledNotice(false), 2200);
  }, [clearTimers, event, setPhaseSync]);

  const soundEffectsOn = settings.soundEffects ?? true;

  const stopSolve = useCallback(() => {
    const finalMs = Math.max(10, Math.round(performance.now() - startTimeRef.current));
    clearTimers();
    setElapsedMs(finalMs);
    setPhaseSync('stopped');
    setStopPop(true);
    stopPopTimeoutRef.current = window.setTimeout(() => {
      stopPopTimeoutRef.current = null;
      setStopPop(false);
    }, 340);

    const penalty = inspectionPenaltyRef.current;
    const prevBest = stats.bestSingle;
    const eff = penalty === 'DNF' ? null : penalty === '+2' ? finalMs + 2000 : finalMs;
    const hitSinglePb = eff !== null && (prevBest === null || eff < prevBest);
    setJustHitPb(hitSinglePb);

    const newSolve: SolveRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timeMs: finalMs,
      penalty,
      scramble: scrambleRef.current,
      createdAt: Date.now(),
      mode: 'competition',
      event,
      inspectionMs: inspectionDurationRef.current,
    };

    let hitAo5Pb = false;
    if (compSolves.length === 4) {
      const nextRound = [...compSolves, newSolve];
      const nextAo5 = calculateAoN([...nextRound].reverse(), 5);
      const prevValidAo5s = eventCompRounds
        .map((r) => r.ao5)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const prevBestAo5 = prevValidAo5s.length > 0 ? Math.min(...prevValidAo5s) : null;
      hitAo5Pb =
        nextAo5 !== undefined &&
        nextAo5 !== null &&
        (prevBestAo5 === null || nextAo5 < prevBestAo5);
      setJustHitAo5Pb(hitAo5Pb);
    } else {
      setJustHitAo5Pb(false);
    }

    if (soundEffectsOn) {
      if (hitAo5Pb) playAo5PbSound();
      else if (hitSinglePb) playSinglePbSound();
      else playTimerStopSound();
    }

    onAddSolve(newSolve);
    setCompSolveIds((prev) => (prev.length < 5 ? [...prev, newSolve.id] : prev));

    inspectionStartRef.current = 0;
    inspectionDurationRef.current = undefined;
    inspectionPenaltyRef.current = 'none';
    setInspectionElapsedMs(0);
    setScramble(drawNextWcaScramble(event));
  }, [
    clearTimers,
    compSolves,
    event,
    eventCompRounds,
    onAddSolve,
    setCompSolveIds,
    setPhaseSync,
    soundEffectsOn,
    stats.bestSingle,
  ]);

  const holdDelayMs = settings.holdDelayMs ?? HOLD_DELAY_MS;
  const timePrecision: 2 | 3 = settings.timePrecision === 3 ? 3 : 2;
  const dimThirdDecimal = settings.dimThirdDecimal ?? true;
  const judgeVoiceOn = settings.judgeVoice ?? true;

  const beginHold = useCallback(() => {
    if (compComplete || deleteModalOpen || showCompResultModal || scrambleModalOpen) return;
    setCancelledNotice(false);
    clearJudgeReady();
    const cur = phaseRef.current;
    if (cur === 'running') {
      stopSolve();
      return;
    }
    if (cur === 'holding' || cur === 'ready') return;
    if (soundEffectsOn) unlockTimerSound();

    if (effectiveInspection && cur === 'idle') {
      setJustHitPb(false);
      setJustHitAo5Pb(false);
      if (settings.inspectionVoice ?? true) unlockInspectionAudio();
      inspectionAlertsRef.current = { s8: false, s12: false, p2: false, dnf: false };
      inspectionStartRef.current = performance.now();
      inspectionDurationRef.current = undefined;
      inspectionPenaltyRef.current = 'none';
      setInspectionElapsedMs(0);
      setPhaseSync('inspecting');
      return;
    }

    setJustHitPb(false);
    setJustHitAo5Pb(false);
    if (holdDelayMs === 0) {
      setPhaseSync('ready');
      return;
    }
    setPhaseSync('holding');
    holdTimeoutRef.current = window.setTimeout(() => {
      if (phaseRef.current === 'holding') {
        setPhaseSync('ready');
      }
    }, holdDelayMs);
  }, [
    clearJudgeReady,
    compComplete,
    deleteModalOpen,
    effectiveInspection,
    holdDelayMs,
    scrambleModalOpen,
    setPhaseSync,
    settings.inspectionVoice,
    showCompResultModal,
    soundEffectsOn,
    stopSolve,
  ]);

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
      if (inspectionStartRef.current > 0) {
        inspectionDurationRef.current = Math.max(
          0,
          Math.round(performance.now() - inspectionStartRef.current)
        );
      } else {
        inspectionDurationRef.current = undefined;
      }
      startTimeRef.current = performance.now();
      setElapsedMs(0);
      setPhaseSync('running');
      if (soundEffectsOn) playTimerStartSound();
    }
  }, [setPhaseSync, soundEffectsOn]);

  const handleNextScramble = useCallback(() => {
    if (phaseRef.current === 'running') return;
    setScramble(drawNextWcaScramble(event));
  }, [event]);

  const handleStartNewRound = useCallback(() => {
    clearJudgeReady();
    setCompSolveIds([]);
    setCompRoundSaved(false);
    setShowCompResultModal(false);
    setSelectedCompSlot(null);
    setElapsedMs(0);
    setJustHitPb(false);
    setJustHitAo5Pb(false);
    setScramble(drawNextWcaScramble(event));
  }, [clearJudgeReady, event, setCompSolveIds]);

  useEffect(() => {
    if (deleteModalOpen || showCompResultModal || scrambleModalOpen || compComplete) {
      clearJudgeReady();
    }
  }, [clearJudgeReady, compComplete, deleteModalOpen, scrambleModalOpen, showCompResultModal]);

  useEffect(() => {
    if (showCompResultModal) {
      compModalOpenedAtRef.current = performance.now();
    }
  }, [showCompResultModal]);

  useEffect(() => {
    if (compComplete) {
      compCompleteAtRef.current = performance.now();
    }
  }, [compComplete]);

  // Keyboard: ESC cancels; Space holds/starts; Enter/N starts next round (after 1s); 2 (+2), D (DNF), Backspace (delete), Alt+Right (next scramble); any key stops
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (deleteModalOpen) return;
      if (isTypingTarget(e.target)) return;

      if (scrambleModalOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          setScrambleModalOpen(false);
        }
        return;
      }

      const noMods = !e.ctrlKey && !e.metaKey && !e.altKey;
      const isNextRoundKey = noMods && (e.code === 'Enter' || e.code === 'KeyN');

      if (showCompResultModal) {
        if (e.code === 'Escape') {
          e.preventDefault();
          setShowCompResultModal(false);
        } else if (isNextRoundKey) {
          e.preventDefault();
          if (performance.now() - compModalOpenedAtRef.current >= 1000) {
            handleStartNewRound();
          }
        }
        return;
      }

      // ESC cancels running/inspecting/holding/ready; when idle/stopped, zeroes display to 0.00 like Stackmat Reset and says "Ready?" after 1s
      if (e.code === 'Escape') {
        const cur = phaseRef.current;
        if (cur === 'running' || cur === 'inspecting' || cur === 'holding' || cur === 'ready') {
          e.preventDefault();
          cancelTiming();
        } else if (scrambleStepIdx !== null) {
          e.preventDefault();
          setScrambleStepIdx(null);
        } else if (selectedCompSlot !== null) {
          e.preventDefault();
          setSelectedCompSlot(null);
        } else if (!settingsMenuOpen && editingStripIdx === null) {
          e.preventDefault();
          if (e.repeat) return;
          clearJudgeReady();
          setElapsedMs(0);
          setJustHitPb(false);
          setJustHitAo5Pb(false);
          setCancelledNotice(false);
          setPhaseSync('idle');
          if (judgeVoiceOn && !compComplete) {
            unlockInspectionAudio();
            judgeReadyTimeoutRef.current = window.setTimeout(() => {
              judgeReadyTimeoutRef.current = null;
              if (phaseRef.current !== 'idle') return;
              announceJudgeReady();
              setJudgeReadyFlash(true);
              judgeReadyFlashTimeoutRef.current = window.setTimeout(() => {
                judgeReadyFlashTimeoutRef.current = null;
                setJudgeReadyFlash(false);
              }, 2000);
            }, 1000);
          }
        }
        return;
      }

      if (phaseRef.current === 'running') {
        e.preventDefault();
        stopSolve();
        return;
      }

      if (compComplete && isNextRoundKey) {
        e.preventDefault();
        if (performance.now() - compCompleteAtRef.current >= 1000) {
          handleStartNewRound();
        }
        return;
      }

      // Power-user hotkeys when idle/stopped
      const curPhase = phaseRef.current;
      if (curPhase === 'idle' || curPhase === 'stopped') {
        if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'ArrowRight') {
          e.preventDefault();
          handleNextScramble();
          return;
        }
        if (noMods && e.code === 'ArrowRight' && scrambleMoves.length > 0) {
          e.preventDefault();
          setScrambleStepIdx((prev) => {
            if (prev === null) return 0;
            return prev + 1 < scrambleMoves.length ? prev + 1 : null;
          });
          return;
        }
        if (noMods && e.code === 'ArrowLeft' && scrambleStepIdx !== null) {
          e.preventDefault();
          setScrambleStepIdx((prev) => (prev !== null && prev > 0 ? prev - 1 : null));
          return;
        }
        if (noMods && latestSolve && !e.repeat) {
          if (e.code === 'Digit2' || e.code === 'Numpad2') {
            e.preventDefault();
            onTogglePenalty(latestSolve.id, latestSolve.penalty === '+2' ? 'none' : '+2');
            return;
          }
          if (e.code === 'KeyD') {
            e.preventDefault();
            onTogglePenalty(latestSolve.id, latestSolve.penalty === 'DNF' ? 'none' : 'DNF');
            return;
          }
          if (e.code === 'Backspace' || e.code === 'Delete') {
            e.preventDefault();
            setDeleteTarget(latestSolve);
            return;
          }
        }
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        beginHold();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (deleteModalOpen || showCompResultModal || scrambleModalOpen) return;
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
  }, [
    beginHold,
    cancelTiming,
    clearJudgeReady,
    compComplete,
    deleteModalOpen,
    editingStripIdx,
    handleNextScramble,
    handleStartNewRound,
    judgeVoiceOn,
    latestSolve,
    onTogglePenalty,
    releaseHold,
    scrambleModalOpen,
    scrambleMoves.length,
    scrambleStepIdx,
    selectedCompSlot,
    setPhaseSync,
    settingsMenuOpen,
    showCompResultModal,
    stopSolve,
  ]);

  const handleCopyScramble = async () => {
    try {
      await navigator.clipboard.writeText(scramble);
      setCopiedScramble(true);
      window.setTimeout(() => setCopiedScramble(false), 1600);
    } catch {
      // Ignore
    }
  };

  const handleCopyCompResult = async () => {
    const timesList = compSolves
      .map((sv, idx) => {
        const t = formatSolveDisplay(sv);
        return idx === compMetrics.bestIdx || idx === compMetrics.worstIdx ? `(${t})` : t;
      })
      .join(', ');
    const text = `CubeFlow WCA 5轉成績\nAo5: ${formatTime(compMetrics.ao5)} | SB: ${formatTime(compMetrics.sb)}\n明細: ${timesList}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCompResult(true);
      window.setTimeout(() => setCopiedCompResult(false), 1800);
    } catch {
      // Ignore
    }
  };

  const isInspecting =
    phase === 'inspecting' ||
    (inspectionStartRef.current > 0 && (phase === 'holding' || phase === 'ready'));
  const inspectionRemaining = Math.ceil((15000 - inspectionElapsedMs) / 1000);

  let mainDisplay = formatTime(elapsedMs, false, timePrecision);
  if (phase === 'idle' && latestSolve && elapsedMs > 0) {
    mainDisplay = formatSolveDisplay(latestSolve, timePrecision);
  } else if (phase === 'idle' && elapsedMs === 0) {
    mainDisplay = timePrecision === 3 ? '0.000' : '0.00';
  }
  if (isInspecting) {
    if (inspectionElapsedMs >= 17000) mainDisplay = 'DNF';
    else if (inspectionElapsedMs >= 15000) mainDisplay = '+2';
    else mainDisplay = String(Math.max(1, inspectionRemaining));
  }

  const isRunning = phase === 'running';
  const isHolding = phase === 'holding';
  const isReady = phase === 'ready';
  const isZenFullscreen = isRunning || isInspecting;

  useOverlayBack(showCompResultModal, () => setShowCompResultModal(false), 'comp-result-modal');
  useOverlayBack(scrambleModalOpen, () => setScrambleModalOpen(false), 'scramble-preview-modal');
  useOverlayBack(isZenFullscreen, cancelTiming, 'timer-zen');

  const handlePadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    beginHold();
  };

  const handlePadPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    releaseHold();
  };

  const statusHint = (() => {
    if (cancelledNotice) return '已按 ESC 取消本次計時（未記錄成績，已換下一組打亂）';
    if (compComplete) return '本輪 5 轉比賽已完成！可開始下一輪比賽';
    if (isReady) return '放開開始計時！（按 ESC 取消）';
    if (isHolding) return '繼續按住...（按 ESC 取消）';
    if (isRunning) return '點擊任意處或按任意鍵停止 · 按 ESC 取消計時';
    if (isInspecting) return '觀察中 — 長按空白鍵或螢幕開始復原（按 ESC 取消）';
    return effectiveInspection
      ? '按空白鍵或點擊開始 15 秒 WCA 觀察（隨時按 ESC 取消）'
      : '長按空白鍵或下方區域蓄力，變綠後放開計時（按 ESC 取消）';
  })();

  return (
    <section className={`timer-view ${isZenFullscreen ? 'timer-view--focus' : ''}`}>
      {/* Mode & Event Switcher */}
      <div className="mode-bar">
        <div className="mode-bar__left">
          <div className="mode-switch" role="tablist" aria-label="魔方項目">
            <button
              id="event-3x3"
              type="button"
              role="tab"
              aria-selected={event === '3x3'}
              className={`mode-switch__btn ${event === '3x3' ? 'mode-switch__btn--active' : ''}`}
              onClick={() => onChangeEvent('3x3')}
            >
              <span>3×3</span>
            </button>
            <button
              id="event-2x2"
              type="button"
              role="tab"
              aria-selected={event === '2x2'}
              className={`mode-switch__btn ${event === '2x2' ? 'mode-switch__btn--active' : ''}`}
              onClick={() => onChangeEvent('2x2')}
            >
              <span>2×2</span>
            </button>
          </div>
        </div>

        <div className="comp-bar-right">
          <span className="comp-progress-tag">
            {compComplete ? '本輪已完成 (5/5)' : `第 ${compSolves.length + 1} / 5 轉 · 15s 觀察`}
          </span>
          {compComplete && (
            <button
              type="button"
              className="icon-chip icon-chip--active"
              onClick={() => setShowCompResultModal(true)}
            >
              <Trophy size={13} />
              <span>查看結算</span>
            </button>
          )}
        </div>
      </div>

      {/* Competition Round Panel */}
      <div className="comp-panel">
          <div className="comp-slots">
            {[0, 1, 2, 3, 4].map((slotIdx) => {
              const sv = compSolves[slotIdx];
              const isCurrent = !compComplete && slotIdx === compSolves.length;
              const isTrimmed =
                compComplete && (slotIdx === compMetrics.bestIdx || slotIdx === compMetrics.worstIdx);
              const isSelected = Boolean(sv) && selectedCompSlot === slotIdx;
              const valStr = sv ? formatSolveDisplay(sv) : '—';
              return (
                <button
                  key={slotIdx}
                  type="button"
                  disabled={!sv}
                  className={`comp-slot ${sv ? 'comp-slot--clickable' : ''} ${
                    isCurrent ? 'comp-slot--current' : ''
                  } ${isTrimmed ? 'comp-slot--trimmed' : ''} ${
                    isSelected ? 'comp-slot--selected' : ''
                  }`}
                  onClick={() =>
                    setSelectedCompSlot((prev) => (prev === slotIdx ? null : slotIdx))
                  }
                  title={sv ? `點擊修改第 #${slotIdx + 1} 轉狀態（正常 / +2 / DNF / 刪除）` : undefined}
                >
                  <span className="comp-slot__idx">#{slotIdx + 1}</span>
                  <strong
                    className={`comp-slot__val ${
                      sv?.penalty === 'DNF'
                        ? 'solve-row__time--dnf'
                        : sv?.penalty === '+2'
                          ? 'solve-row__time--warn'
                          : ''
                    }`}
                  >
                    {isTrimmed && sv ? `(${valStr})` : valStr}
                  </strong>
                </button>
              );
            })}
          </div>

          {selectedCompSlot !== null && compSolves[selectedCompSlot] && (() => {
            const target = compSolves[selectedCompSlot];
            return (
              <div className="comp-slot-editor" role="region" aria-label="修改比賽單次狀態">
                <span className="comp-slot-editor__info">
                  第 #{selectedCompSlot + 1} 轉 · <strong>{formatSolveDisplay(target)}</strong>
                </span>
                <div className="comp-slot-editor__btns">
                  <button
                    type="button"
                    className={`penalty-btn penalty-btn--sm ${
                      target.penalty === 'none' ? 'penalty-btn--active-info' : ''
                    }`}
                    onClick={() => onTogglePenalty(target.id, 'none')}
                  >
                    正常
                  </button>
                  <button
                    type="button"
                    className={`penalty-btn penalty-btn--sm ${
                      target.penalty === '+2' ? 'penalty-btn--active-warn' : ''
                    }`}
                    onClick={() =>
                      onTogglePenalty(target.id, target.penalty === '+2' ? 'none' : '+2')
                    }
                  >
                    +2
                  </button>
                  <button
                    type="button"
                    className={`penalty-btn penalty-btn--sm ${
                      target.penalty === 'DNF' ? 'penalty-btn--active-danger' : ''
                    }`}
                    onClick={() =>
                      onTogglePenalty(target.id, target.penalty === 'DNF' ? 'none' : 'DNF')
                    }
                  >
                    DNF
                  </button>
                  <button
                    type="button"
                    className="penalty-btn penalty-btn--sm penalty-btn--ghost"
                    onClick={() => setDeleteTarget(target)}
                    title="刪除此筆比賽成績"
                  >
                    <Trash2 size={14} />
                  </button>
                  <button
                    type="button"
                    className="penalty-btn penalty-btn--sm penalty-btn--ghost"
                    onClick={() => setSelectedCompSlot(null)}
                    aria-label="關閉編輯列"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            );
          })()}

          <div className="comp-summary">
            <div className="comp-metric">
              <span className="comp-metric__label">
                本輪 Ao5
                {(compPbStatus.isAo5NewPb || compPbStatus.isAo5TiePb) && (
                  <span className="comp-pb-pill">
                    {compPbStatus.isAo5NewPb ? 'NEW PB' : '追平 PB'}
                  </span>
                )}
                {ao5HistoryRank && (
                  <span
                    className={`comp-pb-pill comp-rank-pill ${
                      ao5HistoryRank.isTop5 ? '' : 'comp-rank-pill--plain'
                    }`}
                  >
                    {ao5HistoryRank.text}
                  </span>
                )}
              </span>
              <strong className="comp-metric__value comp-metric__value--primary">
                {compMetrics.ao5 === undefined ? '—' : formatTime(compMetrics.ao5)}
              </strong>
            </div>
            <div className="comp-metric">
              <span className="comp-metric__label">
                本輪 SB (單次最佳)
                {(compPbStatus.isSbNewOverallPb || compPbStatus.isSbTieOverallPb) && (
                  <span className="comp-pb-pill comp-pb-pill--gold">
                    {compPbStatus.isSbNewOverallPb ? 'NEW PB' : '追平 PB'}
                  </span>
                )}
              </span>
              <strong className="comp-metric__value comp-metric__value--green">
                {compMetrics.sb !== null ? formatTime(compMetrics.sb) : '—'}
              </strong>
            </div>
            <div className="comp-summary__mid">
              <div
                className="comp-metric"
                style={compSolves.length === 4 ? undefined : { visibility: 'hidden' }}
                aria-hidden={compSolves.length !== 4}
              >
                <span className="comp-metric__label">預估範圍 (BPA / WPA)</span>
                <strong className="comp-metric__sub">
                  {compSolves.length === 4
                    ? `${formatTime(compMetrics.bpa)} / ${formatTime(compMetrics.wpa)}`
                    : '—'}
                </strong>
              </div>
              {compSolves.length === 4 && ao5PbTarget && (
                <div className="comp-metric comp-metric--pb-target">
                  <span className="comp-metric__label">
                    破 Ao5 PB（目前 {formatTime(ao5PbTarget.prevBestAo5)}）
                  </span>
                  <strong className="comp-metric__pb-val">
                    {ao5PbTarget.kind === 'guaranteed'
                      ? '已鎖定破 PB！'
                      : `第 5 轉 < ${formatTime(ao5PbTarget.neededMs)}`}
                  </strong>
                </div>
              )}
            </div>
            <button
              id="btn-new-comp-round"
              type="button"
              className={compComplete ? 'btn-primary' : 'btn-secondary'}
              onClick={handleStartNewRound}
              title={compComplete ? '開始下一輪比賽' : '重設目前未完成的本輪'}
            >
              {compComplete ? (
                <>
                  <span>下一輪比賽</span>
                  <ArrowRight size={14} />
                </>
              ) : (
                <>
                  <RotateCcw size={14} />
                  <span>重設本輪</span>
                </>
              )}
            </button>
          </div>
      </div>

      {/* Scramble bar */}
      <div className="scramble-card">
        <div className="scramble-card__header">
          <span className="scramble-card__label">
            {event === '2x2' ? '2×2×2 WCA 打亂公式' : '3×3×3 WCA 打亂公式'}
          </span>
          <div className="scramble-card__actions">
            <div className="scramble-settings-wrap" ref={settingsMenuRef}>
              <button
                id="btn-timer-settings"
                type="button"
                className={`icon-chip ${settingsMenuOpen ? 'icon-chip--active' : ''}`}
                onClick={() => setSettingsMenuOpen((prev) => !prev)}
                aria-expanded={settingsMenuOpen}
                title="計時器設定選單"
              >
                <Settings size={14} />
                <span>設定</span>
              </button>

              {settingsMenuOpen && (
                <div className="scramble-settings-menu" role="menu" aria-label="計時器設定">
                  <button
                    id="btn-toggle-voice"
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={settings.inspectionVoice ?? true}
                    className={`settings-menu-row ${
                      (settings.inspectionVoice ?? true) ? 'settings-menu-row--on' : ''
                    }`}
                    onClick={() => {
                      const next = !(settings.inspectionVoice ?? true);
                      if (next) unlockInspectionAudio();
                      onUpdateSettings({ inspectionVoice: next });
                    }}
                  >
                    {(settings.inspectionVoice ?? true) ? (
                      <Volume2 size={15} />
                    ) : (
                      <VolumeX size={15} />
                    )}
                    <span className="settings-menu-row__label">8 / 12 秒語音提醒</span>
                    <span className="settings-switch" aria-hidden="true" />
                  </button>

                  <button
                    id="btn-toggle-judge"
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={judgeVoiceOn}
                    className={`settings-menu-row ${judgeVoiceOn ? 'settings-menu-row--on' : ''}`}
                    onClick={() => {
                      const next = !judgeVoiceOn;
                      if (next) {
                        unlockInspectionAudio();
                        announceJudgeReady();
                      }
                      onUpdateSettings({ judgeVoice: next });
                    }}
                  >
                    <Mic size={15} />
                    <span className="settings-menu-row__label">ESC 歸零裁判 Ready?</span>
                    <span className="settings-switch" aria-hidden="true" />
                  </button>

                  <button
                    id="btn-toggle-sfx"
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={soundEffectsOn}
                    className={`settings-menu-row ${soundEffectsOn ? 'settings-menu-row--on' : ''}`}
                    onClick={() => {
                      const next = !soundEffectsOn;
                      if (next) {
                        unlockTimerSound();
                        playTimerStopSound();
                      }
                      onUpdateSettings({ soundEffects: next });
                    }}
                  >
                    {soundEffectsOn ? <Bell size={15} /> : <BellOff size={15} />}
                    <span className="settings-menu-row__label">停錶與破 PB 音效</span>
                    <span className="settings-switch" aria-hidden="true" />
                  </button>

                  <button
                    id="btn-toggle-blind"
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={settings.hideTimeWhileRunning}
                    className={`settings-menu-row ${
                      settings.hideTimeWhileRunning ? 'settings-menu-row--on' : ''
                    }`}
                    onClick={() =>
                      onUpdateSettings({ hideTimeWhileRunning: !settings.hideTimeWhileRunning })
                    }
                  >
                    <EyeOff size={15} />
                    <span className="settings-menu-row__label">計時中隱藏秒數</span>
                    <span className="settings-switch" aria-hidden="true" />
                  </button>

                  <button
                    id="btn-toggle-preview"
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={settings.showScramblePreview}
                    className={`settings-menu-row ${
                      settings.showScramblePreview ? 'settings-menu-row--on' : ''
                    }`}
                    onClick={() =>
                      onUpdateSettings({ showScramblePreview: !settings.showScramblePreview })
                    }
                  >
                    {settings.showScramblePreview ? <Eye size={15} /> : <EyeOff size={15} />}
                    <span className="settings-menu-row__label">顯示打亂展開圖</span>
                    <span className="settings-switch" aria-hidden="true" />
                  </button>

                  <div className="settings-menu-hold" role="group" aria-label="蓄力延遲時間">
                    <span className="settings-menu-hold__label">蓄力延遲</span>
                    <div className="settings-hold-pills">
                      {(
                        [
                          { ms: 0, label: '0ms' },
                          { ms: 300, label: '0.3s' },
                          { ms: 550, label: '0.55s' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.ms}
                          type="button"
                          className={`settings-hold-btn ${
                            holdDelayMs === opt.ms ? 'settings-hold-btn--active' : ''
                          }`}
                          onClick={() => onUpdateSettings({ holdDelayMs: opt.ms })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="settings-menu-hold" role="group" aria-label="計時器顯示精度">
                    <span className="settings-menu-hold__label">計時器精度</span>
                    <div className="settings-hold-pills">
                      {(
                        [
                          { p: 2, label: '0.01s' },
                          { p: 3, label: '0.001s' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.p}
                          id={`btn-precision-${opt.p}`}
                          type="button"
                          className={`settings-hold-btn ${
                            timePrecision === opt.p ? 'settings-hold-btn--active' : ''
                          }`}
                          onClick={() => onUpdateSettings({ timePrecision: opt.p })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {timePrecision === 3 && (
                    <button
                      id="btn-toggle-dim-ms3"
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={dimThirdDecimal}
                      className={`settings-menu-row ${
                        dimThirdDecimal ? 'settings-menu-row--on' : ''
                      }`}
                      onClick={() => onUpdateSettings({ dimThirdDecimal: !dimThirdDecimal })}
                    >
                      <Eye size={15} />
                      <span className="settings-menu-row__label">第三位淡色顯示</span>
                      <span className="settings-switch" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>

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
              onClick={handleNextScramble}
              title="換一組新的打亂公式（Alt + →）"
            >
              <RefreshCw size={14} />
              <span>換一組</span>
            </button>
          </div>
        </div>

        <p
          className={`scramble-text ${scrambleStepIdx !== null ? 'scramble-text--stepping' : ''}`}
          id="current-scramble"
          title="點擊任一步或按 ← / → 鍵逐步高亮核對打亂"
        >
          {scrambleMoves.map((mv, idx) => {
            const isDone = scrambleStepIdx !== null && idx < scrambleStepIdx;
            const isCurrent = scrambleStepIdx === idx;
            return (
              <button
                key={`${idx}-${mv}`}
                type="button"
                className={`scramble-move ${isDone ? 'scramble-move--done' : ''} ${
                  isCurrent ? 'scramble-move--active' : ''
                }`}
                onClick={() => setScrambleStepIdx((prev) => (prev === idx ? null : idx))}
                onMouseEnter={() => setHoverMoveIdx(idx)}
                onMouseLeave={() => setHoverMoveIdx(null)}
                onFocus={() => setHoverMoveIdx(idx)}
                onBlur={() => setHoverMoveIdx(null)}
              >
                {mv}
              </button>
            );
          })}
        </p>
      </div>

      {/* Main interactive timer pad + symmetric left & right desktop side stacks */}
      <div className="timer-stage">
        {!isZenFullscreen && (
          <div className="left-side-stack">
            <aside className="side-stat-card" aria-label="今日統計">
              <div className="recent-side-card__head">
                <span className="recent-side-card__title">
                  <Calendar size={13} />
                  <span>今日統計</span>
                </span>
                <span className="recent-side-card__count">
                  {sideMetrics.todayRoundsCount} 輪
                </span>
              </div>
              <div className="side-mini-grid side-mini-grid--bare">
                <div className="side-mini-cell">
                  <span className="side-mini-cell__label">今日轉數</span>
                  <strong className="side-mini-cell__val">{sideMetrics.todayCount}</strong>
                </div>
                <div className="side-mini-cell">
                  <span className="side-mini-cell__label">今日平均</span>
                  <strong className="side-mini-cell__val">
                    {sideMetrics.todayMean !== null ? formatTime(sideMetrics.todayMean) : '—'}
                  </strong>
                </div>
                <div className="side-mini-cell">
                  <span className="side-mini-cell__label">今日最佳</span>
                  <strong className="side-mini-cell__val">
                    {sideMetrics.todayBest !== null ? formatTime(sideMetrics.todayBest) : '—'}
                  </strong>
                </div>
                <div className="side-mini-cell">
                  <span className="side-mini-cell__label">今日 Ao5</span>
                  <strong className="side-mini-cell__val">
                    {sideMetrics.todayBestAo5 !== null ? formatTime(sideMetrics.todayBestAo5) : '—'}
                  </strong>
                </div>
              </div>
            </aside>

            <aside className="side-stat-card" aria-label="總計與 PB">
              <div className="recent-side-card__head">
                <span className="recent-side-card__title">
                  <Trophy size={13} />
                  <span>總計 &amp; PB</span>
                </span>
                <span className="recent-side-card__count">
                  {eventCompRounds.length} 輪
                </span>
              </div>
              <div className="side-mini-grid side-mini-grid--bare">
                <div className="side-mini-cell">
                  <span className="side-mini-cell__label">單次 PB</span>
                  <strong className="side-mini-cell__val side-mini-cell__val--pb">
                    {stats.bestSingle !== null ? formatTime(stats.bestSingle) : '—'}
                  </strong>
                </div>
                <div className="side-mini-cell">
                  <span className="side-mini-cell__label">Ao5 PB</span>
                  <strong className="side-mini-cell__val side-mini-cell__val--ao5">
                    {sideMetrics.bestAo5 !== null ? formatTime(sideMetrics.bestAo5) : '—'}
                  </strong>
                </div>
                <div className="side-mini-cell">
                  <span className="side-mini-cell__label">總平均</span>
                  <strong className="side-mini-cell__val">
                    {stats.mean !== null ? formatTime(stats.mean) : '—'}
                  </strong>
                </div>
                <div className="side-mini-cell">
                  <span className="side-mini-cell__label">總轉數</span>
                  <strong className="side-mini-cell__val">{modeSolves.length}</strong>
                </div>
              </div>
            </aside>
          </div>
        )}

        <div
          ref={timerPadRef}
          id="timer-pad"
          role="button"
          tabIndex={0}
          aria-label="魔術方塊計時區"
          className={`timer-pad ${isZenFullscreen ? 'timer-pad--running' : ''} ${
            isReady
              ? 'timer-pad--ready'
              : isHolding
                ? 'timer-pad--holding'
                : isInspecting && inspectionElapsedMs >= 12000
                  ? 'timer-pad--warn'
                  : ''
          }`}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handlePadPointerDown}
          onPointerUp={handlePadPointerEnd}
          onPointerCancel={handlePadPointerEnd}
        >
          {/* Stackmat-style dual LED readiness indicator */}
          <div
            className={`stackmat-leds ${
              isReady
                ? 'stackmat-leds--ready'
                : isHolding
                  ? 'stackmat-leds--holding'
                  : isRunning
                    ? 'stackmat-leds--running'
                    : isInspecting
                      ? 'stackmat-leds--inspecting'
                      : ''
            }`}
            aria-hidden="true"
          >
            <span className="stackmat-led" />
            <span className="stackmat-led-bar" />
            <span className="stackmat-led" />
          </div>

          {judgeReadyFlash && !isRunning && !isHolding && !isReady && (
            <span className="judge-ready-badge">
              <Mic size={12} /> 裁判：Ready?
            </span>
          )}

          {(justHitPb || justHitAo5Pb || ao5PbTarget) &&
            !isZenFullscreen &&
            !isHolding &&
            !isReady && (
              <div className="pb-badge-row">
                {justHitPb && <span className="pb-badge">NEW PB</span>}
                {justHitAo5Pb && (
                  <span className="pb-badge pb-badge--ao5">NEW Ao5 PB！</span>
                )}
                {ao5PbTarget && (
                  <span className="pb-badge pb-badge--target">
                    {ao5PbTarget.kind === 'guaranteed'
                      ? '本輪已鎖定破 Ao5 PB！'
                      : `第 5 轉 < ${formatTime(ao5PbTarget.neededMs)} 破 Ao5 PB`}
                  </span>
                )}
              </div>
            )}
          <div
            className={`timer-digits ${
              isRunning && settings.hideTimeWhileRunning ? 'timer-digits--blind' : ''
            } ${stopPop ? 'timer-digits--pop' : ''}`}
            id="timer-display"
          >
            {isRunning && settings.hideTimeWhileRunning
              ? '計時中'
              : (() => {
                  if (timePrecision === 3 && dimThirdDecimal) {
                    const m = mainDisplay.match(/^(\d+(?::\d{2})?\.\d{2})(\d)(\+?)$/);
                    if (m) {
                      return (
                        <>
                          {m[1]}
                          <span className="timer-digits__ms3">{m[2]}</span>
                          {m[3]}
                        </>
                      );
                    }
                  }
                  return mainDisplay;
                })()}
          </div>
          {(latestVsMean ||
            latestHistoryRank ||
            hotStreak >= 2 ||
            (elapsedMs > 0 && latestSolve?.inspectionMs !== undefined)) &&
            !isZenFullscreen &&
            !isHolding &&
            !isReady && (
              <div className="timer-sub-pills">
                {latestHistoryRank && (
                  <span
                    className={`timer-rank-pill timer-rank-pill--${latestHistoryRank.tone}`}
                    title={`在目前 ${latestHistoryRank.total} 次有效復原中排第 ${latestHistoryRank.rank} 名`}
                  >
                    {latestHistoryRank.isTop5 && <Medal size={13} />}
                    <span>{latestHistoryRank.text}</span>
                  </span>
                )}
                {latestVsMean && (
                  <span className={`timer-diff-pill timer-diff-pill--${latestVsMean.tone}`}>
                    {latestVsMean.text}
                  </span>
                )}
                {elapsedMs > 0 && latestSolve?.inspectionMs !== undefined && (
                  <span
                    className="timer-insp-pill"
                    title="本次復原實際使用的 WCA 觀察秒數"
                  >
                    觀察 {(latestSolve.inspectionMs / 1000).toFixed(1)}s
                  </span>
                )}
                {hotStreak >= 2 && (
                  <span className="timer-streak-pill" title="連續快於個人總平均的復原次數">
                    <Flame size={13} />
                    <span>連 {hotStreak} 轉快於平均</span>
                  </span>
                )}
              </div>
            )}
          {!isZenFullscreen && (
            <p className={`timer-hint ${cancelledNotice ? 'timer-hint--cancel' : ''}`}>
              {statusHint}
            </p>
          )}
        </div>

        {!isZenFullscreen && (
          <div className="right-side-stack">
            {settings.showScramblePreview && (
              <aside className="scramble-side-card" aria-label="打亂預覽">
                <div className="scramble-side-card__head">
                  <span className="scramble-side-card__label">
                    {event === '2x2' ? '2×2' : '3×3'} · {scrambleMoveCount}步
                  </span>
                  <div className="scramble-side-card__tools">
                    <button
                      type="button"
                      className={`scramble-dim-btn ${
                        scrambleViewMode === '3d' ? 'scramble-dim-btn--active' : ''
                      }`}
                      onClick={() =>
                        setScrambleViewMode((prev) => (prev === '2d' ? '3d' : '2d'))
                      }
                      title={scrambleViewMode === '2d' ? '切換 3D 立體預覽' : '切換 2D 展開圖'}
                    >
                      {scrambleViewMode === '2d' ? '3D' : '2D'}
                    </button>
                    <button
                      type="button"
                      className="scramble-dim-btn"
                      onClick={() => setScrambleModalOpen(true)}
                      title="放大檢視打亂圖與 360° 旋轉"
                      aria-label="放大檢視打亂圖"
                    >
                      <Maximize2 size={12} />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  className="scramble-preview-trigger"
                  onClick={() => setScrambleModalOpen(true)}
                  title="點擊放大檢視（支援 2D 展開圖與 360° 3D 旋轉）"
                >
                  {scrambleViewMode === '2d' ? (
                    <ScramblePreview scramble={previewScramble} event={event} />
                  ) : (
                    <ScrambleCube3D
                      scramble={previewScramble}
                      event={event}
                      size={132}
                      yawDeg={cube3dAngles.yaw}
                      pitchDeg={cube3dAngles.pitch}
                    />
                  )}
                </button>
                {previewIdx !== null && (
                  <div className="scramble-preview-caption">
                    第 {previewIdx + 1}/{scrambleMoveCount} 步（{scrambleMoves[previewIdx]}）後的狀態
                  </div>
                )}
              </aside>
            )}

            <aside className="side-info-card" aria-label="最近比賽紀錄">
              <div className="recent-side-card__head">
                <span className="recent-side-card__title">
                  <Trophy size={13} />
                  <span>最近比賽</span>
                </span>
                <span className="recent-side-card__count">{eventCompRounds.length} 輪</span>
              </div>
              {eventCompRounds.length === 0 ? (
                <p className="side-info-card__empty">完成 5 轉比賽後顯示近 3 輪 Ao5</p>
              ) : (
                <div className="side-round-list">
                  {eventCompRounds.slice(0, 3).map((r, idx) => {
                    const rNum = eventCompRounds.length - idx;
                    const isBestAo5 =
                      r.ao5 !== null &&
                      sideMetrics.bestCompAo5 !== null &&
                      r.ao5 === sideMetrics.bestCompAo5;
                    return (
                      <div key={r.id} className="side-round-row">
                        <span className="side-round-row__num">R{rNum}</span>
                        <strong className="side-round-row__ao5">
                          {formatTime(r.ao5)}
                        </strong>
                        {isBestAo5 && <span className="recent-side-row__pb">PB</span>}
                        <span className="side-round-row__sb">
                          SB {formatTime(r.sb)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </aside>
          </div>
        )}
      </div>

      {/* Quick actions for the latest solve (Delete opens ConfirmModal) */}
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
                title="標記 +2（快捷鍵：2）"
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
                title="標記 DNF（快捷鍵：D）"
              >
                DNF
              </button>
              <button
                id="btn-latest-delete"
                type="button"
                className="penalty-btn penalty-btn--ghost"
                onClick={() => setDeleteTarget(latestSolve)}
                title="刪除此筆紀錄（快捷鍵：Backspace）"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </>
        ) : (
          <span className="latest-actions__meta">完成第一次復原後，可在此快速標記 +2 或 DNF</span>
        )}
      </div>

      {/* Customizable Live stats strip */}
      <div className="timer-stats-strip" ref={stripRef}>
        {stripMetrics.map((metricKey, slotIdx) => {
          const { label, value } = getStripMetricDisplay(metricKey);
          const isOpen = editingStripIdx === slotIdx;
          return (
            <div key={slotIdx} className="mini-stat-slot">
              <button
                id={`btn-strip-slot-${slotIdx}`}
                type="button"
                className={`mini-stat mini-stat--clickable ${isOpen ? 'mini-stat--active' : ''}`}
                onClick={() => setEditingStripIdx((prev) => (prev === slotIdx ? null : slotIdx))}
                title="點擊自訂此格要顯示的統計指標"
              >
                <span className="mini-stat__label">{label}</span>
                <strong className="mini-stat__value">{value}</strong>
              </button>

              {isOpen && (
                <div className="mini-stat-picker" role="menu" aria-label={`自訂第 ${slotIdx + 1} 格指標`}>
                  <div className="mini-stat-picker__title">選擇顯示指標</div>
                  <div className="mini-stat-picker__list">
                    {STRIP_METRIC_OPTIONS.map((opt) => {
                      const selected = opt.key === metricKey;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          className={`mini-stat-option ${selected ? 'mini-stat-option--active' : ''}`}
                          onClick={() => handleSelectStripMetric(slotIdx, opt.key)}
                        >
                          <span>{opt.label}</span>
                          {selected && <Check size={13} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Delete Confirmation Modal */}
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
          if (deleteTarget) {
            onDeleteSolve(deleteTarget.id);
            setCompSolveIds((prev) => prev.filter((id) => id !== deleteTarget.id));
            if (latestSolve && deleteTarget.id === latestSolve.id) {
              setElapsedMs(0);
              setJustHitPb(false);
            }
            setSelectedCompSlot(null);
          }
          setDeleteTarget(null);
        }}
      />

      {/* Competition 5-Solve Summary Modal */}
      {showCompResultModal && compSolves.length === 5 && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowCompResultModal(false)}
        >
          <div className="modal-card modal-card--wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header">
              <div className="confirm-title-wrap">
                <span className="comp-trophy-badge" aria-hidden="true">
                  <Trophy size={18} />
                </span>
                <div>
                  <h3 className="modal-card__title" style={{ margin: 0 }}>
                    本輪 5 轉比賽結算
                  </h3>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowCompResultModal(false)}
                aria-label="關閉"
              >
                <X size={18} />
              </button>
            </div>

            <div className="comp-modal-hero">
              <div className="comp-modal-stat">
                <span className="comp-modal-stat__label">本輪 Ao5</span>
                <strong className="comp-modal-stat__val">
                  {formatTime(compMetrics.ao5 ?? null)}
                </strong>
                {(compPbStatus.isAo5NewPb || compPbStatus.isAo5TiePb) && (
                  <span className="comp-modal-pb-banner">
                    {compPbStatus.isAo5NewPb ? 'NEW Ao5 PB！' : '追平 Ao5 PB'}
                  </span>
                )}
                {ao5HistoryRank && (
                  <span className="comp-modal-rank">{ao5HistoryRank.text}</span>
                )}
              </div>
              <div className="comp-modal-stat">
                <span className="comp-modal-stat__label">本輪 SB（單次最佳）</span>
                <strong className="comp-modal-stat__val comp-modal-stat__val--green">
                  {compMetrics.sb !== null ? formatTime(compMetrics.sb) : '—'}
                </strong>
                {(compPbStatus.isSbNewOverallPb || compPbStatus.isSbTieOverallPb) && (
                  <span className="comp-modal-pb-banner comp-modal-pb-banner--gold">
                    {compPbStatus.isSbNewOverallPb ? 'NEW PB' : '追平 PB'}
                  </span>
                )}
              </div>
            </div>

            <div className="comp-modal-list">
              {compSolves.map((sv, idx) => {
                const isBest = idx === compMetrics.bestIdx;
                const isWorst = idx === compMetrics.worstIdx;
                const tStr = formatSolveDisplay(sv);
                return (
                  <div
                    key={sv.id}
                    className={`comp-modal-row ${isBest || isWorst ? 'comp-modal-row--trimmed' : ''}`}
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
                    <div className="comp-modal-row__actions">
                      <button
                        type="button"
                        className={`penalty-btn penalty-btn--sm ${
                          sv.penalty === '+2' ? 'penalty-btn--active-warn' : ''
                        }`}
                        onClick={() =>
                          onTogglePenalty(sv.id, sv.penalty === '+2' ? 'none' : '+2')
                        }
                      >
                        +2
                      </button>
                      <button
                        type="button"
                        className={`penalty-btn penalty-btn--sm ${
                          sv.penalty === 'DNF' ? 'penalty-btn--active-danger' : ''
                        }`}
                        onClick={() =>
                          onTogglePenalty(sv.id, sv.penalty === 'DNF' ? 'none' : 'DNF')
                        }
                      >
                        DNF
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="modal-card__footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  generateCompShareCard({
                    ao5: compMetrics.ao5 ?? null,
                    sb: compMetrics.sb,
                    solves: compSolves,
                    bestIdx: compMetrics.bestIdx,
                    worstIdx: compMetrics.worstIdx,
                    cfopLearned,
                  }).catch(() => {});
                }}
              >
                <Share2 size={14} />
                <span>產生戰績圖</span>
              </button>
              <button type="button" className="btn-secondary" onClick={handleCopyCompResult}>
                {copiedCompResult ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedCompResult ? '已複製成績' : '複製文字'}</span>
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={handleStartNewRound}
                title="開始下一輪"
              >
                <span>下一輪</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scramble Zoom & Interactive 3D Preview Modal */}
      {scrambleModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="打亂放大預覽"
          onClick={() => setScrambleModalOpen(false)}
        >
          <div className="modal-card scramble-zoom-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header">
              <div className="confirm-title-wrap">
                <Box size={18} />
                <h3 className="modal-card__title" style={{ margin: 0 }}>
                  {event === '2x2' ? '2×2 打亂預覽' : '3×3 打亂預覽'}
                </h3>
              </div>
              <div className="scramble-zoom-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={scrambleViewMode === '2d'}
                  className={`pb-tab-btn ${scrambleViewMode === '2d' ? 'pb-tab-btn--active' : ''}`}
                  onClick={() => setScrambleViewMode('2d')}
                >
                  2D 展開圖
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scrambleViewMode === '3d'}
                  className={`pb-tab-btn ${scrambleViewMode === '3d' ? 'pb-tab-btn--active' : ''}`}
                  onClick={() => setScrambleViewMode('3d')}
                >
                  3D 立體旋轉
                </button>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setScrambleModalOpen(false)}
                aria-label="關閉"
              >
                <X size={18} />
              </button>
            </div>

            <div className="scramble-zoom-stage">
              {scrambleViewMode === '2d' ? (
                <div className="scramble-zoom-2d">
                  <ScramblePreview scramble={previewScramble} event={event} />
                </div>
              ) : (
                <div className="scramble-zoom-3d">
                  <ScrambleCube3D
                    scramble={scramble}
                    event={event}
                    size={260}
                    interactive
                    yawDeg={cube3dAngles.yaw}
                    pitchDeg={cube3dAngles.pitch}
                    onRotate={(yaw, pitch) => setCube3dAngles({ yaw, pitch })}
                  />
                  <div className="scramble-zoom-3d__controls">
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setCube3dAngles({ yaw: -34, pitch: 26 })}
                    >
                      前右視角 (UFR)
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setCube3dAngles({ yaw: 146, pitch: -24 })}
                    >
                      翻看背面 (DBL)
                    </button>
                  </div>
                  <p className="scramble-zoom-hint">可用滑鼠或手指直接拖曳 360° 旋轉檢視六面</p>
                </div>
              )}
            </div>

            <p className="scramble-zoom-formula">{scramble}</p>
          </div>
        </div>
      )}
    </section>
  );
};
