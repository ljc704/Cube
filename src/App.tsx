import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Cloud,
  CloudOff,
  Grid3X3,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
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
  SolveMode,
  SolveRecord,
} from './types/cube';
import {
  downloadBackupWithMeta,
  findExistingBackupGist,
  uploadBackupToGithub,
  type CloudBackupPayload,
  type GithubSyncConfig,
} from './utils/githubSync';
import { applyPwaUpdate, subscribePwaUpdate } from './utils/pwaUpdate';

const DEFAULT_SETTINGS: AppSettings = {
  inspectionEnabled: false,
  inspectionVoice: true,
  tabletStackmatMode: false,
  hideTimeWhileRunning: false,
  theme: 'light',
  showScramblePreview: true,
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
  const [progress, setProgress] = useLocalStorage<ProgressMap>('cubeflow_cfop_v1', {});
  const [settings, setSettings] = useLocalStorage<AppSettings>('cubeflow_settings_v1', DEFAULT_SETTINGS);
  const [ghConfig, setGhConfig] = useLocalStorage<GithubSyncConfig | null>('cubeflow_gh_sync_v1', null);
  const [ghSyncing, setGhSyncing] = useState(false);
  const [cloudToast, setCloudToast] = useState<string | null>(null);
  const [timerActive, setTimerActive] = useState(false);
  const [kioskLocked, setKioskLocked] = useState(false);
  const [pwaUpdateAvailable, setPwaUpdateAvailable] = useState(false);
  const [pwaBannerDismissed, setPwaBannerDismissed] = useState(false);

  const isFirstRenderRef = useRef(true);
  const skipNextAutoSyncRef = useRef(false);
  const lastAutoRestoreCheckRef = useRef(0);
  const ghConfigRef = useRef(ghConfig);
  const localEmptyRef = useRef(false);

  useEffect(() => {
    ghConfigRef.current = ghConfig;
  }, [ghConfig]);

  useEffect(() => {
    localEmptyRef.current = solves.length === 0 && Object.keys(progress).length === 0;
  }, [progress, solves.length]);

  useEffect(() => {
    return subscribePwaUpdate((hasUpdate) => {
      setPwaUpdateAvailable(hasUpdate);
      if (hasUpdate) setPwaBannerDismissed(false);
    });
  }, []);

  useEffect(() => {
    if (activeTab !== 'timer' && kioskLocked) {
      setKioskLocked(false);
    }
  }, [activeTab, kioskLocked]);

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
  }, [settings.theme]);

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
      progress,
      settings,
    }),
    [compRounds, progress, settings, solves]
  );

  const applyPayload = useCallback(
    (parsed: Partial<CloudBackupPayload>) => {
      skipNextAutoSyncRef.current = true;
      if (Array.isArray(parsed.solves)) setSolves(parsed.solves);
      if (Array.isArray(parsed.compRounds)) setCompRounds(parsed.compRounds);
      if (parsed.progress && typeof parsed.progress === 'object') setProgress(parsed.progress);
      if (parsed.settings && typeof parsed.settings === 'object') {
        setSettings((prev) => ({ ...prev, ...parsed.settings }));
      }
    },
    [setCompRounds, setProgress, setSettings, setSolves]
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
          (payload.solves?.length ?? 0) > 0 || Object.keys(payload.progress ?? {}).length > 0;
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
          setCloudToast(
            `已自動還原最新雲端備份（${payload.solves?.length ?? 0} 筆成績 · CFOP ${learned}/${ALL_CFOP_ALGORITHMS.length}）`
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
  }, [solves, compRounds, progress, ghConfig?.token, ghConfig?.autoSync, handleSyncNow]);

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
    },
    [setSolves]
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
    },
    [setSolves]
  );

  const handleClearSolves = useCallback(
    (mode?: SolveMode) => {
      if (!mode) {
        setSolves([]);
        setCompRounds([]);
        return;
      }
      const compSolveIds = new Set(compRounds.flatMap((r) => r.solves.map((s) => s.id)));
      const isCompSolve = (s: SolveRecord) =>
        s.mode === 'competition' || (s.mode === undefined && compSolveIds.has(s.id));

      if (mode === 'competition') {
        setSolves((prev) => prev.filter((s) => !isCompSolve(s)));
        setCompRounds([]);
      } else {
        setSolves((prev) => prev.filter((s) => isCompSolve(s)));
      }
    },
    [compRounds, setCompRounds, setSolves]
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
      if (!parsed || (typeof parsed.progress !== 'object' && !Array.isArray(parsed.solves))) {
        throw new Error('Invalid backup format');
      }
      applyPayload(parsed);
    },
    [applyPayload]
  );

  const isKioskActive = kioskLocked && activeTab === 'timer';

  return (
    <div className={`app-shell ${isKioskActive ? 'app-shell--kiosk' : ''}`}>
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

            <button
              id="btn-theme-toggle"
              type="button"
              className="icon-btn"
              onClick={() =>
                handleUpdateSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' })
              }
              aria-label="切換深色或淺色模式"
              title={settings.theme === 'light' ? '切換深色模式' : '切換淺色模式'}
            >
              {settings.theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {activeTab === 'cfop' && (
          <CfopTrackerView progress={progress} onUpdateProgress={handleUpdateProgress} />
        )}
        {activeTab === 'timer' && (
          <TimerView
            solves={solves}
            settings={settings}
            cfopLearned={learnedCount}
            kioskLocked={kioskLocked}
            onToggleKiosk={() => setKioskLocked((prev) => !prev)}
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
