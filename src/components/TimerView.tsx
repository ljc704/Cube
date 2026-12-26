import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Hand,
  Lock,
  RefreshCw,
  RotateCcw,
  Share2,
  Timer as TimerIcon,
  Trash2,
  Trophy,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppSettings, CompRound, Penalty, PuzzleEvent, SolveRecord } from '../types/cube';
import { announceInspection, unlockInspectionAudio } from '../utils/inspectionAudio';
import { drawNextWcaScramble } from '../utils/scramblePool';
import { generateCompShareCard } from '../utils/shareCard';
import {
  calculateAoN,
  computeSessionStats,
  formatSolveDisplay,
  formatTime,
  getEffectiveTime,
} from '../utils/stats';
import { ConfirmModal } from './ConfirmModal';
import { ScramblePreview } from './CubeDiagram';
import { useOverlayBack } from '../hooks/useHistoryBack';

type TimerPhase = 'idle' | 'inspecting' | 'holding' | 'ready' | 'running' | 'stopped';
type TimerMode = 'practice' | 'competition';

interface TimerViewProps {
  event: PuzzleEvent;
  onChangeEvent: (ev: PuzzleEvent) => void;
  solves: SolveRecord[];
  compRounds: CompRound[];
  compSolveIds: string[];
  onUpdateCompSolveIds: React.Dispatch<React.SetStateAction<string[]>>;
  settings: AppSettings;
  cfopLearned: number;
  kioskLocked: boolean;
  onToggleKiosk: () => void;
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
  kioskLocked,
  onToggleKiosk,
  onUpdateSettings,
  onAddSolve,
  onAddCompRound,
  onTogglePenalty,
  onDeleteSolve,
  onRunningChange,
}) => {
  const [mode, setMode] = useState<TimerMode>('competition');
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
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [selectedCompSlot, setSelectedCompSlot] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SolveRecord | null>(null);
  const deleteModalOpen = Boolean(deleteTarget);
  const [leftHandDown, setLeftHandDown] = useState(false);
  const [rightHandDown, setRightHandDown] = useState(false);
  const [unlockHolding, setUnlockHolding] = useState(false);

  const phaseRef = useRef<TimerPhase>('idle');
  const timerPadRef = useRef<HTMLDivElement | null>(null);
  const unlockTimeoutRef = useRef<number | null>(null);
  const leftPointersRef = useRef<Set<number>>(new Set());
  const rightPointersRef = useRef<Set<number>>(new Set());
  const pointerSideRef = useRef<Map<number, 'left' | 'right'>>(new Map());
  const startTimeRef = useRef<number>(0);
  const inspectionStartRef = useRef<number>(0);
  const inspectionPenaltyRef = useRef<Penalty>('none');
  const inspectionAlertsRef = useRef<{ s8: boolean; s12: boolean; p2: boolean; dnf: boolean }>({
    s8: false,
    s12: false,
    p2: false,
    dnf: false,
  });
  const holdTimeoutRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const scrambleRef = useRef<string>(scramble);

  const isTabletMode = Boolean(settings.tabletStackmatMode);

  const cancelUnlockHold = useCallback(() => {
    if (unlockTimeoutRef.current !== null) {
      window.clearTimeout(unlockTimeoutRef.current);
      unlockTimeoutRef.current = null;
    }
    setUnlockHolding(false);
  }, []);

  const startUnlockHold = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      cancelUnlockHold();
      setUnlockHolding(true);
      unlockTimeoutRef.current = window.setTimeout(() => {
        unlockTimeoutRef.current = null;
        setUnlockHolding(false);
        onToggleKiosk();
      }, 650);
    },
    [cancelUnlockHold, onToggleKiosk]
  );

  useEffect(() => {
    return () => {
      if (unlockTimeoutRef.current !== null) {
        window.clearTimeout(unlockTimeoutRef.current);
      }
    };
  }, []);

  // Keep screen awake on tablets when Stackmat / Kiosk mode is enabled or while inspecting/running
  useEffect(() => {
    const shouldWake = isTabletMode || kioskLocked || phase === 'running' || phase === 'inspecting';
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
  }, [isTabletMode, kioskLocked, phase]);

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

  const modeSolves = useMemo(
    () =>
      eventSolves.filter((s) =>
        mode === 'competition' ? s.mode === 'competition' : s.mode !== 'competition'
      ),
    [eventSolves, mode]
  );

  const stats = useMemo(() => computeSessionStats(modeSolves), [modeSolves]);

  const compSolves = useMemo(() => {
    const byId = new Map(eventSolves.map((s) => [s.id, s]));
    return compSolveIds
      .map((id) => byId.get(id))
      .filter((s): s is SolveRecord => Boolean(s));
  }, [compSolveIds, eventSolves]);

  const latestSolve =
    mode === 'competition' ? (compSolves[compSolves.length - 1] ?? null) : (modeSolves[0] ?? null);

  const compMetrics = useMemo(() => computeRoundMetrics(compSolves), [compSolves]);
  const compComplete = mode === 'competition' && compSolves.length >= 5;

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
    };
  }, [compComplete, compMetrics.ao5, compMetrics.sb, compSolves, eventCompRounds, modeSolves]);

  // Save completed 5-solve competition round & open summary modal automatically
  useEffect(() => {
    if (mode === 'competition' && compSolves.length === 5 && !compRoundSaved) {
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
  }, [compMetrics.ao5, compMetrics.sb, compRoundSaved, compSolves, event, eventCompRounds, mode, onAddCompRound]);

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

  const resetHandPointers = useCallback(() => {
    leftPointersRef.current.clear();
    rightPointersRef.current.clear();
    pointerSideRef.current.clear();
    setLeftHandDown(false);
    setRightHandDown(false);
  }, []);

  const cancelTiming = useCallback(() => {
    clearTimers();
    resetHandPointers();
    inspectionStartRef.current = 0;
    inspectionPenaltyRef.current = 'none';
    setInspectionElapsedMs(0);
    setElapsedMs(0);
    setJustHitPb(false);
    setJustHitAo5Pb(false);
    setScramble(drawNextWcaScramble(event));
    setPhaseSync('idle');
    setCancelledNotice(true);
    window.setTimeout(() => setCancelledNotice(false), 2200);
  }, [clearTimers, event, resetHandPointers, setPhaseSync]);

  const stopSolve = useCallback(() => {
    const finalMs = Math.max(10, Math.round(performance.now() - startTimeRef.current));
    clearTimers();
    setElapsedMs(finalMs);
    setPhaseSync('stopped');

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
      mode,
      event,
    };

    if (mode === 'competition') {
      if (compSolves.length === 4) {
        const nextRound = [...compSolves, newSolve];
        const nextAo5 = calculateAoN([...nextRound].reverse(), 5);
        const prevValidAo5s = eventCompRounds
          .map((r) => r.ao5)
          .filter((v): v is number => v !== null && Number.isFinite(v));
        const prevBestAo5 = prevValidAo5s.length > 0 ? Math.min(...prevValidAo5s) : null;
        setJustHitAo5Pb(
          nextAo5 !== undefined &&
            nextAo5 !== null &&
            (prevBestAo5 === null || nextAo5 < prevBestAo5)
        );
      } else {
        setJustHitAo5Pb(false);
      }
    } else {
      const nextSolves = [newSolve, ...modeSolves];
      const nextAo5 = calculateAoN(nextSolves, 5);
      const prevBestAo5 = stats.bestAo5;
      setJustHitAo5Pb(
        nextAo5 !== undefined &&
          nextAo5 !== null &&
          (prevBestAo5 === undefined || prevBestAo5 === null || nextAo5 < prevBestAo5)
      );
    }

    onAddSolve(newSolve);
    if (mode === 'competition') {
      setCompSolveIds((prev) => (prev.length < 5 ? [...prev, newSolve.id] : prev));
    }

    inspectionStartRef.current = 0;
    inspectionPenaltyRef.current = 'none';
    setInspectionElapsedMs(0);
    setScramble(drawNextWcaScramble(event));
  }, [
    clearTimers,
    compSolves,
    event,
    eventCompRounds,
    mode,
    modeSolves,
    onAddSolve,
    setCompSolveIds,
    setPhaseSync,
    stats.bestAo5,
    stats.bestSingle,
  ]);

  const beginHold = useCallback(() => {
    if (compComplete || deleteModalOpen || showCompResultModal) return;
    setCancelledNotice(false);
    const cur = phaseRef.current;
    if (cur === 'running') {
      stopSolve();
      return;
    }
    if (cur === 'holding' || cur === 'ready') return;

    if (effectiveInspection && cur === 'idle') {
      setJustHitPb(false);
      setJustHitAo5Pb(false);
      if (settings.inspectionVoice ?? true) unlockInspectionAudio();
      inspectionAlertsRef.current = { s8: false, s12: false, p2: false, dnf: false };
      inspectionStartRef.current = performance.now();
      inspectionPenaltyRef.current = 'none';
      setInspectionElapsedMs(0);
      setPhaseSync('inspecting');
      return;
    }

    setJustHitPb(false);
    setJustHitAo5Pb(false);
    setPhaseSync('holding');
    holdTimeoutRef.current = window.setTimeout(() => {
      if (phaseRef.current === 'holding') {
        setPhaseSync('ready');
      }
    }, HOLD_DELAY_MS);
  }, [compComplete, deleteModalOpen, effectiveInspection, setPhaseSync, showCompResultModal, stopSolve]);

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

  // Keyboard: Escape cancels timing at ANY active state; Spacebar holds/starts; any other key stops
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (deleteModalOpen) return;
      if (showCompResultModal) {
        if (e.code === 'Escape') setShowCompResultModal(false);
        return;
      }
      if (isTypingTarget(e.target)) return;

      // ESC cancels running, inspecting, holding, or ready without recording a solve!
      if (e.code === 'Escape') {
        const cur = phaseRef.current;
        if (cur === 'running' || cur === 'inspecting' || cur === 'holding' || cur === 'ready') {
          e.preventDefault();
          cancelTiming();
        }
        return;
      }

      if (phaseRef.current === 'running') {
        e.preventDefault();
        stopSolve();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        beginHold();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (deleteModalOpen || showCompResultModal) return;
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
  }, [beginHold, cancelTiming, deleteModalOpen, releaseHold, setPhaseSync, showCompResultModal, stopSolve]);

  const handleStartNewRound = () => {
    setCompSolveIds([]);
    setCompRoundSaved(false);
    setShowCompResultModal(false);
    setSelectedCompSlot(null);
    setElapsedMs(0);
    setJustHitPb(false);
    setJustHitAo5Pb(false);
    setScramble(drawNextWcaScramble(event));
  };

  const handleNextScramble = () => {
    if (phase === 'running') return;
    setScramble(drawNextWcaScramble(event));
  };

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
  const isZenFullscreen = isRunning || isInspecting;

  useOverlayBack(showCompResultModal, () => setShowCompResultModal(false), 'comp-result-modal');
  useOverlayBack(isZenFullscreen, cancelTiming, 'timer-zen');

  const handlePadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();

    if (!isTabletMode) {
      beginHold();
      return;
    }

    if (compComplete || deleteModalOpen || showCompResultModal) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const side: 'left' | 'right' = e.clientX < rect.left + rect.width / 2 ? 'left' : 'right';
    pointerSideRef.current.set(e.pointerId, side);
    if (side === 'left') {
      leftPointersRef.current.add(e.pointerId);
      setLeftHandDown(true);
    } else {
      rightPointersRef.current.add(e.pointerId);
      setRightHandDown(true);
    }

    const bothDown = leftPointersRef.current.size > 0 && rightPointersRef.current.size > 0;
    const cur = phaseRef.current;

    if (cur === 'running') {
      // Real Stackmat: both hands slapping down stops the timer
      if (bothDown) {
        stopSolve();
      }
      return;
    }

    // Start 15s inspection on first tap if inspection is enabled and we're idle
    if (effectiveInspection && cur === 'idle') {
      beginHold();
      return;
    }

    // Both hands down starts 300ms hold-to-ready
    if (bothDown && (cur === 'idle' || cur === 'inspecting')) {
      beginHold();
    }
  };

  const handlePadPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isTabletMode) {
      releaseHold();
      return;
    }

    const side = pointerSideRef.current.get(e.pointerId);
    pointerSideRef.current.delete(e.pointerId);
    if (side === 'left') {
      leftPointersRef.current.delete(e.pointerId);
      setLeftHandDown(leftPointersRef.current.size > 0);
    } else if (side === 'right') {
      rightPointersRef.current.delete(e.pointerId);
      setRightHandDown(rightPointersRef.current.size > 0);
    }

    const bothDown = leftPointersRef.current.size > 0 && rightPointersRef.current.size > 0;
    const anyDown = leftPointersRef.current.size > 0 || rightPointersRef.current.size > 0;
    const cur = phaseRef.current;

    if (cur === 'stopped') {
      if (!anyDown) setPhaseSync('idle');
      return;
    }
    if (cur === 'holding' && !bothDown) {
      releaseHold();
      return;
    }
    if (cur === 'ready' && !bothDown) {
      releaseHold();
    }
  };

  const statusHint = (() => {
    if (cancelledNotice) return '已按 ESC 取消本次計時（未記錄成績，已換下一組打亂）';
    if (compComplete) return '本輪 5 轉比賽已完成！可查看結算或開始下一輪比賽';
    if (isReady) return isTabletMode ? '雙手放開開始計時！' : '放開開始計時！（按 ESC 取消）';
    if (isHolding) return isTabletMode ? '雙手保持按住...' : '繼續按住...（按 ESC 取消）';
    if (isRunning) return '點擊任意處或按任意鍵停止 · 按 ESC 取消計時';
    if (isInspecting) return '觀察中 — 長按空白鍵或螢幕開始復原（按 ESC 取消）';
    if (isTabletMode) {
      if (leftHandDown && !rightHandDown) return '左手已就位，請放上右手';
      if (rightHandDown && !leftHandDown) return '右手已就位，請放上左手';
      return effectiveInspection
        ? '平板雙手模式：輕點開始 15 秒觀察，雙手同時按住左右感應區起錶、雙手拍下停錶'
        : '平板雙手模式：雙手同時按住左右感應區蓄力，變綠放開計時、雙手拍下停錶';
    }
    return effectiveInspection
      ? '按空白鍵或點擊開始 15 秒 WCA 觀察（隨時按 ESC 取消）'
      : '長按空白鍵或下方區域蓄力，變綠後放開計時（按 ESC 取消）';
  })();

  return (
    <section
      className={`timer-view ${isZenFullscreen ? 'timer-view--focus' : ''} ${
        kioskLocked ? 'timer-view--kiosk' : ''
      }`}
    >
      {/* Floating hold-to-unlock pill in Kiosk Focus Lock mode */}
      {kioskLocked && !isZenFullscreen && (
        <div className="kiosk-bar">
          <span className="kiosk-bar__badge">
            <Lock size={13} />
            <span>賽場防誤觸鎖定中</span>
          </span>
          <button
            id="btn-kiosk-unlock"
            type="button"
            className={`kiosk-unlock-pill ${unlockHolding ? 'kiosk-unlock-pill--holding' : ''}`}
            onPointerDown={startUnlockHold}
            onPointerUp={cancelUnlockHold}
            onPointerLeave={cancelUnlockHold}
            onPointerCancel={cancelUnlockHold}
            onContextMenu={(e) => e.preventDefault()}
            title="按住 0.65 秒解鎖專注模式"
          >
            <span className="kiosk-unlock-pill__fill" aria-hidden="true" />
            <Unlock size={13} />
            <span>{unlockHolding ? '保持按住解鎖...' : '長按解鎖'}</span>
          </button>
        </div>
      )}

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

          <div className="mode-switch" role="tablist" aria-label="計時模式">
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
          </div>
        </div>

        {mode === 'competition' && (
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
                    {compPbStatus.isSbNewOverallPb ? '總 PB' : '追平總 PB'}
                  </span>
                )}
              </span>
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
      )}

      {/* Scramble bar */}
      <div className="scramble-card">
        <div className="scramble-card__header">
          <span className="scramble-card__label">
            {event === '2x2' ? '2×2×2 WCA 打亂公式' : '3×3×3 WCA 打亂公式'}
          </span>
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
            {effectiveInspection && (
              <button
                id="btn-toggle-voice"
                type="button"
                className={`icon-chip ${(settings.inspectionVoice ?? true) ? 'icon-chip--active' : ''}`}
                onClick={() => {
                  const next = !(settings.inspectionVoice ?? true);
                  if (next) unlockInspectionAudio();
                  onUpdateSettings({ inspectionVoice: next });
                }}
                title="觀察第 8 秒與第 12 秒發出語音與提示音"
              >
                {(settings.inspectionVoice ?? true) ? <Volume2 size={14} /> : <VolumeX size={14} />}
                <span>8/12s 語音</span>
              </button>
            )}
            <button
              id="btn-toggle-tablet-stackmat"
              type="button"
              className={`icon-chip ${isTabletMode ? 'icon-chip--active' : ''}`}
              onClick={() => {
                resetHandPointers();
                onUpdateSettings({ tabletStackmatMode: !isTabletMode });
              }}
              title="模擬 WCA Stackmat 雙手起手／雙手拍停，並保持螢幕恆亮"
            >
              <Hand size={14} />
              <span>雙手平板</span>
            </button>
            <button
              id="btn-toggle-blind"
              type="button"
              className={`icon-chip ${settings.hideTimeWhileRunning ? 'icon-chip--active' : ''}`}
              onClick={() =>
                onUpdateSettings({ hideTimeWhileRunning: !settings.hideTimeWhileRunning })
              }
              title="計時進行中隱藏跳動秒數，停錶後才顯示成績"
            >
              <EyeOff size={14} />
              <span>隱藏秒數</span>
            </button>
            <button
              id="btn-toggle-kiosk"
              type="button"
              className={`icon-chip ${kioskLocked ? 'icon-chip--active' : ''}`}
              onClick={onToggleKiosk}
              title="賽場防誤觸專注鎖：隱藏導覽列與設定鈕，只保留純粹計時區"
            >
              <Lock size={14} />
              <span>專注鎖</span>
            </button>
            <button
              id="btn-toggle-preview"
              type="button"
              className={`icon-chip ${settings.showScramblePreview ? 'icon-chip--active' : ''}`}
              onClick={() => onUpdateSettings({ showScramblePreview: !settings.showScramblePreview })}
              title="顯示或隱藏右下角打亂展開圖"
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
              onClick={handleNextScramble}
              title="換一組新的打亂公式"
            >
              <RefreshCw size={14} />
              <span>換一組</span>
            </button>
          </div>
        </div>

        <p className="scramble-text" id="current-scramble">
          {scramble}
        </p>
      </div>

      {/* Main interactive timer pad */}
      <div className="timer-stage">
        <div
          ref={timerPadRef}
          id="timer-pad"
          role="button"
          tabIndex={0}
          aria-label="魔術方塊計時區"
          className={`timer-pad ${isZenFullscreen ? 'timer-pad--running' : ''} ${
            isTabletMode ? 'timer-pad--stackmat' : ''
          } ${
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
          {isTabletMode && !isZenFullscreen && (
            <div className="stackmat-zones" aria-hidden="true">
              <div className={`stackmat-hand ${leftHandDown ? 'stackmat-hand--active' : ''}`}>
                <span className="stackmat-led" />
                <Hand size={24} className="stackmat-hand__icon stackmat-hand__icon--left" />
                <span className="stackmat-hand__label">{leftHandDown ? '左手就位' : '左手區'}</span>
              </div>
              <div className={`stackmat-hand ${rightHandDown ? 'stackmat-hand--active' : ''}`}>
                <span className="stackmat-led" />
                <Hand size={24} className="stackmat-hand__icon" />
                <span className="stackmat-hand__label">{rightHandDown ? '右手就位' : '右手區'}</span>
              </div>
            </div>
          )}

          {isTabletMode && isZenFullscreen && (
            <div className="stackmat-zen-leds" aria-hidden="true">
              <span className={`stackmat-zen-dot ${leftHandDown ? 'stackmat-zen-dot--on' : ''}`} />
              <span className={`stackmat-zen-dot ${rightHandDown ? 'stackmat-zen-dot--on' : ''}`} />
            </div>
          )}

          {(justHitPb || justHitAo5Pb) && !isZenFullscreen && !isHolding && !isReady && (
            <div className="pb-badge-row">
              {justHitPb && (
                <span className="pb-badge">
                  {mode === 'competition' ? 'NEW 總 PB！' : 'NEW PB 個人最佳！'}
                </span>
              )}
              {justHitAo5Pb && <span className="pb-badge pb-badge--ao5">NEW Ao5 PB！</span>}
            </div>
          )}
          <div
            className={`timer-digits ${
              isRunning && settings.hideTimeWhileRunning ? 'timer-digits--blind' : ''
            }`}
            id="timer-display"
          >
            {isRunning && settings.hideTimeWhileRunning ? '計時中' : mainDisplay}
          </div>
          {!isZenFullscreen && (
            <p className={`timer-hint ${cancelledNotice ? 'timer-hint--cancel' : ''}`}>
              {statusHint}
            </p>
          )}
        </div>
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
              <button
                id="btn-latest-delete"
                type="button"
                className="penalty-btn penalty-btn--ghost"
                onClick={() => setDeleteTarget(latestSolve)}
                title="刪除此筆紀錄"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </>
        ) : (
          <span className="latest-actions__meta">完成第一次復原後，可在此快速標記 +2 或 DNF</span>
        )}
      </div>

      {/* Live stats strip */}
      <div className="timer-stats-strip">
        <div className="mini-stat">
          <span className="mini-stat__label">單次最佳 PB</span>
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

      {/* Clean 2D Scramble Net in bottom-right whitespace (never overlaps timer text) */}
      {settings.showScramblePreview && !isZenFullscreen && (
        <div className="scramble-whitespace-row">
          <div className="scramble-whitespace-box">
            <ScramblePreview scramble={scramble} event={event} />
          </div>
        </div>
      )}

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
              </div>
              <div className="comp-modal-stat">
                <span className="comp-modal-stat__label">本輪 SB（單次最佳）</span>
                <strong className="comp-modal-stat__val comp-modal-stat__val--green">
                  {compMetrics.sb !== null ? formatTime(compMetrics.sb) : '—'}
                </strong>
                {(compPbStatus.isSbNewOverallPb || compPbStatus.isSbTieOverallPb) && (
                  <span className="comp-modal-pb-banner comp-modal-pb-banner--gold">
                    {compPbStatus.isSbNewOverallPb ? '刷新總 PB！' : '追平總 PB'}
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
              <button type="button" className="btn-primary" onClick={handleStartNewRound}>
                <span>下一輪</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
