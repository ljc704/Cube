import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  Cloud,
  CloudOff,
  Grid3X3,
  Palette,
  RefreshCw,
  Sparkles,
  Timer,
  X,
} from 'lucide-react';
import { CfopTrackerView } from './components/CfopTrackerView';
import { StatsView } from './components/StatsView';
import { TimerView } from './components/TimerView';
import { ALL_CFOP_ALGORITHMS } from './data/cfop';
import { useLocalStorage } from './hooks/useLocalStorage';
import type {
  ActiveTab,
  AlgorithmProgress,
  AppSettings,
  CompRound,
  Penalty,
  ProgressMap,
  PuzzleEvent,
  SolveRecord,
  ThemeName,
} from './types/cube';
import {
  downloadBackupWithMeta,
  findExistingBackupGist,
  uploadBackupToGithub,
  type CloudBackupPayload,
  type GithubSyncConfig,
} from './utils/githubSync';
import { applyPwaUpdate, subscribePwaUpdate } from './utils/pwaUpdate';
import { calculateAoN, getEffectiveTime, setDefaultTimePrecision } from './utils/stats';

const THEME_OPTIONS: Array<{
  id: ThemeName;
  label: string;
  desc: string;
  swatch: string;
  ring: string;
  themeColor: string;
}> = [
  { id: 'light', label: '暖米白', desc: '日間柔和紙感', swatch: '#F7F5F0', ring: '#D6D0C4', themeColor: '#F7F5F0' },
  { id: 'dark', label: '深曜石', desc: '經典深灰護眼', swatch: '#18181B', ring: '#3F3F46', themeColor: '#111113' },
  { id: 'oled', label: 'OLED 純黑', desc: '極低發光純黑', swatch: '#000000', ring: '#27272A', themeColor: '#000000' },
  { id: 'slate', label: '暖石板藍', desc: '低飽和冷灰藍', swatch: '#141B26', ring: '#334155', themeColor: '#0F172A' },
  { id: 'forest', label: '低對比森綠', desc: '柔和深松綠', swatch: '#131F1A', ring: '#2D4A3E', themeColor: '#0E1713' },
];

const DEFAULT_SETTINGS: AppSettings = {
  inspectionEnabled: true,
  inspectionVoice: true,
  judgeVoice: true,
  soundEffects: true,
  hideTimeWhileRunning: false,
  theme: 'light',
  showScramblePreview: true,
  activeEvent: '3x3',
  timePrecision: 2,
};

function parseTabFromHash(): ActiveTab {
  const hash = window.location.hash.replace('#', '');
  if (hash === 'timer' || hash === 'stats' || hash === 'cfop') return hash;
  return 'cfop';
}

export function App() {
  const [activeTab, setActiveTabState] = useState<ActiveTab>(() => parseTabFromHash());
  const [solves, setSolves] = useLocalStorage<SolveRecord[]>('cubeflow_solves_v1', []);
  const [compRounds, setCompRounds] = useLocalStorage<CompRound[]>('cubeflow_comp_rounds_v1', []);
  const [activeCompSolveIds, setActiveCompSolveIds] = useLocalStorage<string[]>(
    'cubeflow_comp_current_v1',
    []
  );
  const [activeCompSolveIds2x2, setActiveCompSolveIds2x2] = useLocalStorage<string[]>(
    'cubeflow_comp_current_2x2_v1',
    []
  );
  const [progress, setProgress] = useLocalStorage<ProgressMap>('cubeflow_cfop_v1', {});
  const [settings, setSettings] = useLocalStorage<AppSettings>('cubeflow_settings_v1', DEFAULT_SETTINGS);
  const activeEvent: PuzzleEvent = settings.activeEvent ?? '3x3';
  const timePrecision: 2 | 3 = settings.timePrecision === 3 ? 3 : 2;
  setDefaultTimePrecision(timePrecision);
  const [ghConfig, setGhConfig] = useLocalStorage<GithubSyncConfig | null>('cubeflow_gh_sync_v1', null);
  const [ghSyncing, setGhSyncing] = useState(false);
  const [cloudToast, setCloudToast] = useState<string | null>(null);
  const [timerActive, setTimerActive] = useState(false);
  const [pwaUpdateAvailable, setPwaUpdateAvailable] = useState(false);
  const [pwaBannerDismissed, setPwaBannerDismissed] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  const isFirstRenderRef = useRef(true);
  const purgedPracticeRef = useRef(false);
  const skipNextAutoSyncRef = useRef(false);
  const lastAutoRestoreCheckRef = useRef(0);
  const ghConfigRef = useRef(ghConfig);
  const localEmptyRef = useRef(false);

  // One-time cleanup: permanently purge any legacy practice-mode solves
  useEffect(() => {
    if (purgedPracticeRef.current) return;
    purgedPracticeRef.current = true;
    const compIds = new Set<string>([
      ...compRounds.flatMap((r) => r.solves.map((s) => s.id)),
      ...activeCompSolveIds,
      ...activeCompSolveIds2x2,
    ]);
    const cleaned = solves
      .filter((s) => s.mode === 'competition' || (s.mode === undefined && compIds.has(s.id)))
      .map((s) => (s.mode === 'competition' ? s : { ...s, mode: 'competition' as const }));
    const changed =
      cleaned.length !== solves.length ||
      cleaned.some((s, i) => s.mode !== solves[i]?.mode);
    if (changed) {
      setSolves(cleaned);
    }
  }, [activeCompSolveIds, activeCompSolveIds2x2, compRounds, setSolves, solves]);

  useEffect(() => {
    ghConfigRef.current = ghConfig;
  }, [ghConfig]);

  useEffect(() => {
    localEmptyRef.current =
      solves.length === 0 &&
      compRounds.length === 0 &&
      activeCompSolveIds.length === 0 &&
      activeCompSolveIds2x2.length === 0 &&
      Object.keys(progress).length === 0;
  }, [activeCompSolveIds.length, activeCompSolveIds2x2.length, compRounds.length, progress, solves.length]);

  useEffect(() => {
    return subscribePwaUpdate((hasUpdate) => {
      setPwaUpdateAvailable(hasUpdate);
      if (hasUpdate) setPwaBannerDismissed(false);
    });
  }, []);

  // Sync initial history entry and listen to browser/mobile Back & Forward
  useEffect(() => {
    const initial = parseTabFromHash();
    if (!window.history.state?.__cubeTab) {
      window.history.replaceState({ __cubeTab: initial }, '', `#${initial}`);
    }
    const onPopState = (e: PopStateEvent) => {
      const next = (e.state?.__cubeTab as ActiveTab | undefined) ?? parseTabFromHash();
      if (next === 'cfop' || next === 'timer' || next === 'stats') {
        setActiveTabState(next);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const setActiveTab = useCallback((nextTab: ActiveTab) => {
    setActiveTabState((prev) => {
      if (prev === nextTab) return prev;
      window.history.pushState({ __cubeTab: nextTab }, '', `#${nextTab}`);
      return nextTab;
    });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    const matched = THEME_OPTIONS.find((t) => t.id === settings.theme);
    if (meta && matched) {
      meta.setAttribute('content', matched.themeColor);
    }
  }, [settings.theme]);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [themeMenuOpen]);

  const learnedCount = useMemo(
    () => ALL_CFOP_ALGORITHMS.filter((a) => progress[a.id]?.status === 'learned').length,
    [progress]
  );

  const buildPayload = useCallback(
    (): CloudBackupPayload => ({
      app: 'CubeFlow',
      version: 2,
      exportedAt: new Date().toISOString(),
      solves,
      compRounds,
      activeCompSolveIds,
      activeCompSolveIds2x2,
      progress,
      settings,
    }),
    [activeCompSolveIds, activeCompSolveIds2x2, compRounds, progress, settings, solves]
  );

  const applyPayload = useCallback(
    (parsed: Partial<CloudBackupPayload>) => {
      skipNextAutoSyncRef.current = true;
      const restoredRounds = Array.isArray(parsed.compRounds) ? parsed.compRounds : undefined;
      const restoredActiveIds = Array.isArray(parsed.activeCompSolveIds)
        ? parsed.activeCompSolveIds
        : undefined;
      const restoredActiveIds2x2 = Array.isArray(parsed.activeCompSolveIds2x2)
        ? parsed.activeCompSolveIds2x2
        : undefined;

      if (restoredRounds) {
        setCompRounds(
          restoredRounds.map((r) => ({
            ...r,
            solves: Array.isArray(r.solves)
              ? r.solves.map((s) => ({ ...s, mode: 'competition' as const }))
              : [],
          }))
        );
      }
      if (restoredActiveIds) {
        setActiveCompSolveIds(restoredActiveIds);
      }
      if (restoredActiveIds2x2) {
        setActiveCompSolveIds2x2(restoredActiveIds2x2);
      }

      if (Array.isArray(parsed.solves)) {
        const compSolveIdSet = new Set<string>([
          ...(restoredRounds?.flatMap((r) => r.solves.map((s) => s.id)) ?? []),
          ...(restoredActiveIds ?? []),
          ...(restoredActiveIds2x2 ?? []),
        ]);
        const normalizedSolves: SolveRecord[] = parsed.solves
          .filter(
            (s) =>
              s.mode === 'competition' ||
              (s.mode === undefined && compSolveIdSet.has(s.id))
          )
          .map((s) => ({ ...s, mode: 'competition' as const }));
        // Ensure every solve recorded in compRounds is also present in solves
        const existingIds = new Set(normalizedSolves.map((s) => s.id));
        if (restoredRounds) {
          for (const r of restoredRounds) {
            for (const rs of r.solves) {
              if (!existingIds.has(rs.id)) {
                normalizedSolves.push({ ...rs, mode: 'competition' });
                existingIds.add(rs.id);
              }
            }
          }
          normalizedSolves.sort((a, b) => b.createdAt - a.createdAt);
        }
        setSolves(normalizedSolves);
      }

      if (parsed.progress && typeof parsed.progress === 'object') setProgress(parsed.progress);
      if (parsed.settings && typeof parsed.settings === 'object') {
        setSettings((prev) => ({ ...prev, ...parsed.settings }));
      }
    },
    [setActiveCompSolveIds, setActiveCompSolveIds2x2, setCompRounds, setProgress, setSettings, setSolves]
  );

  const handleSyncNow = useCallback(
    async (source: 'manual' | 'auto' = 'manual') => {
      if (!ghConfig?.token) return;
      setGhSyncing(true);
      try {
        const res = await uploadBackupToGithub(
          ghConfig.token,
          buildPayload(),
          ghConfig.gistId,
          source
        );
        setGhConfig((prev) =>
          prev
            ? {
                ...prev,
                gistId: res.id,
                gistUrl: res.html_url,
                lastSyncedAt: res.updatedAt,
              }
            : prev
        );
      } finally {
        setGhSyncing(false);
      }
    },
    [buildPayload, ghConfig?.gistId, ghConfig?.token, setGhConfig]
  );

  // Auto-restore latest cloud backup on startup and when returning to the app
  useEffect(() => {
    const checkAndAutoRestore = async (force = false) => {
      const cfg = ghConfigRef.current;
      if (!cfg?.token || !(cfg.autoRestore ?? true)) return;
      const now = Date.now();
      if (!force && now - lastAutoRestoreCheckRef.current < 30_000) return;
      lastAutoRestoreCheckRef.current = now;

      setGhSyncing(true);
      try {
        let gistId = cfg.gistId;
        let gistUrl = cfg.gistUrl;
        if (!gistId) {
          const found = await findExistingBackupGist(cfg.token);
          if (!found) return;
          gistId = found.id;
          gistUrl = found.html_url;
        }
        const { payload, updatedAt } = await downloadBackupWithMeta(cfg.token, gistId);
        const cloudHasData =
          (payload.solves?.length ?? 0) > 0 ||
          (payload.compRounds?.length ?? 0) > 0 ||
          Object.keys(payload.progress ?? {}).length > 0;
        const isCloudNewer = updatedAt > (cfg.lastSyncedAt ?? 0) + 2000;
        const shouldRestore = isCloudNewer || (localEmptyRef.current && cloudHasData);

        if (shouldRestore) {
          applyPayload(payload);
          setGhConfig((prev) =>
            prev
              ? {
                  ...prev,
                  gistId,
                  gistUrl,
                  lastSyncedAt: updatedAt,
                }
              : prev
          );
          const learned = Object.values(payload.progress ?? {}).filter(
            (p) => p?.status === 'learned'
          ).length;
          const compCount = payload.compRounds?.length ?? 0;
          setCloudToast(
            `已自動還原最新雲端備份（${payload.solves?.length ?? 0} 筆成績${compCount > 0 ? ` · ${compCount} 輪比賽` : ''} · CFOP ${learned}/${ALL_CFOP_ALGORITHMS.length}）`
          );
          window.setTimeout(() => setCloudToast(null), 4000);
        }
      } catch {
        // Silent failure offline or on transient network errors
      } finally {
        setGhSyncing(false);
      }
    };

    checkAndAutoRestore(true);

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        checkAndAutoRestore(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [applyPayload, setGhConfig, ghConfig?.token, ghConfig?.autoRestore]);

  // Debounced auto-backup to GitHub Gist when data changes (3s quiet window)
  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    if (skipNextAutoSyncRef.current) {
      skipNextAutoSyncRef.current = false;
      return;
    }
    if (!ghConfig?.token || !ghConfig.autoSync) return;

    const timer = window.setTimeout(() => {
      handleSyncNow('auto').catch(() => {
        // Silent failure for background auto-sync; user can still trigger manual sync
      });
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [solves, compRounds, activeCompSolveIds, progress, ghConfig?.token, ghConfig?.autoSync, handleSyncNow]);

  const handleUpdateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((prev) => ({ ...prev, ...patch }));
    },
    [setSettings]
  );

  const handleAddSolve = useCallback(
    (solve: SolveRecord) => {
      setSolves((prev) => [solve, ...prev]);
    },
    [setSolves]
  );

  const handleAddCompRound = useCallback(
    (round: CompRound) => {
      setCompRounds((prev) => [round, ...prev]);
    },
    [setCompRounds]
  );

  const handleTogglePenalty = useCallback(
    (id: string, penalty: Penalty) => {
      setSolves((prev) => prev.map((s) => (s.id === id ? { ...s, penalty } : s)));
      setCompRounds((prev) =>
        prev.map((round) => {
          if (!round.solves.some((s) => s.id === id)) return round;
          const nextSolves = round.solves.map((s) => (s.id === id ? { ...s, penalty } : s));
          const valid = nextSolves
            .map((s) => getEffectiveTime(s))
            .filter((t): t is number => t !== null);
          const sb = valid.length > 0 ? Math.min(...valid) : null;
          const ao5 =
            nextSolves.length === 5
              ? (calculateAoN([...nextSolves].reverse(), 5) ?? null)
              : null;
          return { ...round, solves: nextSolves, ao5, sb };
        })
      );
    },
    [setCompRounds, setSolves]
  );

  const handleUpdateSolve = useCallback(
    (id: string, patch: Partial<SolveRecord>) => {
      setSolves((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    },
    [setSolves]
  );

  const handleDeleteSolve = useCallback(
    (id: string) => {
      setSolves((prev) => prev.filter((s) => s.id !== id));
      setActiveCompSolveIds((prev) => prev.filter((cid) => cid !== id));
      setActiveCompSolveIds2x2((prev) => prev.filter((cid) => cid !== id));
    },
    [setActiveCompSolveIds, setActiveCompSolveIds2x2, setSolves]
  );

  const handleClearSolves = useCallback(
    (event?: PuzzleEvent) => {
      if (!event) {
        setSolves([]);
        setCompRounds([]);
        setActiveCompSolveIds([]);
        setActiveCompSolveIds2x2([]);
        return;
      }
      const matchesEvent = (ev?: PuzzleEvent) => (ev ?? '3x3') === event;

      setSolves((prev) => prev.filter((s) => !matchesEvent(s.event)));
      setCompRounds((prev) => prev.filter((r) => !matchesEvent(r.event)));
      if (event === '3x3') setActiveCompSolveIds([]);
      if (event === '2x2') setActiveCompSolveIds2x2([]);
    },
    [setActiveCompSolveIds, setActiveCompSolveIds2x2, setCompRounds, setSolves]
  );

  const handleUpdateProgress = useCallback(
    (id: string, patch: Partial<AlgorithmProgress>) => {
      setProgress((prev) => {
        const cur = prev[id] ?? { status: 'unlearned', updatedAt: Date.now() };
        return {
          ...prev,
          [id]: {
            ...cur,
            ...patch,
            updatedAt: Date.now(),
          },
        };
      });
    },
    [setProgress]
  );

  const handleExportData = useCallback(() => {
    const payload = buildPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cubeflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [buildPayload]);

  const handleImportData = useCallback(
    async (file: File) => {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<CloudBackupPayload>;
      if (
        !parsed ||
        (typeof parsed.progress !== 'object' &&
          !Array.isArray(parsed.solves) &&
          !Array.isArray(parsed.compRounds))
      ) {
        throw new Error('Invalid backup format');
      }
      applyPayload(parsed);
    },
    [applyPayload]
  );

  return (
    <div className="app-shell">
      <header className={`topbar ${timerActive && activeTab === 'timer' ? 'topbar--dimmed' : ''}`}>
        <div className="topbar__inner">
          <div className="brand">
            <img src="./icon.svg" alt="" className="brand__icon" width={28} height={28} />
            <h1 className="brand__title">CubeFlow</h1>
          </div>

          <nav className="desktop-nav" aria-label="主要導覽">
            <button
              id="nav-cfop"
              type="button"
              className={`nav-link ${activeTab === 'cfop' ? 'nav-link--active' : ''}`}
              onClick={() => setActiveTab('cfop')}
            >
              <Grid3X3 size={16} />
              <span>CFOP 公式</span>
              <span className="nav-badge">
                {learnedCount}/{ALL_CFOP_ALGORITHMS.length}
              </span>
            </button>
            <button
              id="nav-timer"
              type="button"
              className={`nav-link ${activeTab === 'timer' ? 'nav-link--active' : ''}`}
              onClick={() => setActiveTab('timer')}
            >
              <Timer size={16} />
              <span>計時器</span>
            </button>
            <button
              id="nav-stats"
              type="button"
              className={`nav-link ${activeTab === 'stats' ? 'nav-link--active' : ''}`}
              onClick={() => setActiveTab('stats')}
            >
              <BarChart3 size={16} />
              <span>成績統計</span>
            </button>
          </nav>

          <div className="topbar__right">
            <button
              id="btn-cloud-status"
              type="button"
              className={`cloud-pill ${ghConfig ? 'cloud-pill--connected' : ''}`}
              onClick={() => setActiveTab('stats')}
              title={
                ghConfig
                  ? `已連線 GitHub (@${ghConfig.username})，點擊管理雲端備份`
                  : '前往設定 GitHub 雲端備份'
              }
            >
              {ghSyncing ? (
                <RefreshCw size={14} className="spin" />
              ) : ghConfig ? (
                <Cloud size={14} />
              ) : (
                <CloudOff size={14} />
              )}
              <span>{ghSyncing ? '同步中' : ghConfig ? '已雲端備份' : '雲端備份'}</span>
            </button>

            <div className="theme-picker" ref={themeMenuRef}>
              <button
                id="btn-theme-toggle"
                type="button"
                className={`icon-btn ${themeMenuOpen ? 'icon-btn--active' : ''}`}
                onClick={() => setThemeMenuOpen((prev) => !prev)}
                aria-label="切換護眼配色主題"
                aria-expanded={themeMenuOpen}
                title="切換護眼配色主題"
              >
                <Palette size={18} />
              </button>
              {themeMenuOpen && (
                <div className="theme-popover" role="menu" aria-label="配色主題">
                  <div className="theme-popover__title">護眼配色主題</div>
                  {THEME_OPTIONS.map((t) => {
                    const active = settings.theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className={`theme-option ${active ? 'theme-option--active' : ''}`}
                        onClick={() => {
                          handleUpdateSettings({ theme: t.id });
                          setThemeMenuOpen(false);
                        }}
                      >
                        <span
                          className="theme-option__swatch"
                          style={{ background: t.swatch, borderColor: t.ring }}
                          aria-hidden="true"
                        />
                        <span className="theme-option__info">
                          <strong>{t.label}</strong>
                          <span>{t.desc}</span>
                        </span>
                        {active && <Check size={14} className="theme-option__check" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="main-content">
        {activeTab === 'cfop' && (
          <CfopTrackerView progress={progress} onUpdateProgress={handleUpdateProgress} />
        )}
        {activeTab === 'timer' && (
          <TimerView
            event={activeEvent}
            onChangeEvent={(ev) => handleUpdateSettings({ activeEvent: ev })}
            solves={solves}
            compRounds={compRounds}
            compSolveIds={activeEvent === '2x2' ? activeCompSolveIds2x2 : activeCompSolveIds}
            onUpdateCompSolveIds={
              activeEvent === '2x2' ? setActiveCompSolveIds2x2 : setActiveCompSolveIds
            }
            settings={settings}
            cfopLearned={learnedCount}
            onUpdateSettings={handleUpdateSettings}
            onAddSolve={handleAddSolve}
            onAddCompRound={handleAddCompRound}
            onTogglePenalty={handleTogglePenalty}
            onDeleteSolve={handleDeleteSolve}
            onRunningChange={setTimerActive}
          />
        )}
        {activeTab === 'stats' && (
          <StatsView
            event={activeEvent}
            onChangeEvent={(ev) => handleUpdateSettings({ activeEvent: ev })}
            timePrecision={timePrecision}
            solves={solves}
            compRounds={compRounds}
            progress={progress}
            ghConfig={ghConfig}
            ghSyncing={ghSyncing}
            onUpdateGhConfig={setGhConfig}
            onBuildPayload={buildPayload}
            onApplyPayload={applyPayload}
            onSyncNow={handleSyncNow}
            onTogglePenalty={handleTogglePenalty}
            onUpdateSolve={handleUpdateSolve}
            onDeleteSolve={handleDeleteSolve}
            onClearSolves={handleClearSolves}
            onExportData={handleExportData}
            onImportData={handleImportData}
            onGoToTimer={() => setActiveTab('timer')}
          />
        )}
      </main>

      <nav
        className={`mobile-nav ${timerActive && activeTab === 'timer' ? 'mobile-nav--dimmed' : ''}`}
        aria-label="行動版導覽"
      >
        <button
          type="button"
          className={`mobile-nav__btn ${activeTab === 'cfop' ? 'mobile-nav__btn--active' : ''}`}
          onClick={() => setActiveTab('cfop')}
        >
          <Grid3X3 size={20} />
          <span>CFOP ({learnedCount})</span>
        </button>
        <button
          type="button"
          className={`mobile-nav__btn ${activeTab === 'timer' ? 'mobile-nav__btn--active' : ''}`}
          onClick={() => setActiveTab('timer')}
        >
          <Timer size={20} />
          <span>計時器</span>
        </button>
        <button
          type="button"
          className={`mobile-nav__btn ${activeTab === 'stats' ? 'mobile-nav__btn--active' : ''}`}
          onClick={() => setActiveTab('stats')}
        >
          <BarChart3 size={20} />
          <span>統計與備份</span>
        </button>
      </nav>

      {/* Auto-Restore Cloud Sync Toast */}
      {cloudToast && !timerActive && (
        <div className="cloud-toast" role="status" aria-live="polite">
          <Cloud size={15} />
          <span>{cloudToast}</span>
          <button
            type="button"
            className="pwa-update-banner__close"
            onClick={() => setCloudToast(null)}
            aria-label="關閉通知"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* PWA New Version Update Toast */}
      {pwaUpdateAvailable && !pwaBannerDismissed && !timerActive && (
        <div className="pwa-update-banner" role="status" aria-live="polite">
          <div className="pwa-update-banner__info">
            <Sparkles size={15} />
            <span>CubeFlow 有新版本可用</span>
          </div>
          <div className="pwa-update-banner__actions">
            <button
              type="button"
              className="pwa-update-banner__btn"
              onClick={applyPwaUpdate}
            >
              立即更新
            </button>
            <button
              type="button"
              className="pwa-update-banner__close"
              onClick={() => setPwaBannerDismissed(true)}
              aria-label="關閉更新提示"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
