import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Grid3X3, Moon, Sun, Timer } from 'lucide-react';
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
  SolveRecord,
} from './types/cube';

const DEFAULT_SETTINGS: AppSettings = {
  inspectionEnabled: false,
  theme: 'light',
  showScramblePreview: false,
};

export function App() {
  // CFOP is the primary view!
  const [activeTab, setActiveTab] = useState<ActiveTab>('cfop');
  const [solves, setSolves] = useLocalStorage<SolveRecord[]>('cubeflow_solves_v1', []);
  const [compRounds, setCompRounds] = useLocalStorage<CompRound[]>('cubeflow_comp_rounds_v1', []);
  const [progress, setProgress] = useLocalStorage<ProgressMap>('cubeflow_cfop_v1', {});
  const [settings, setSettings] = useLocalStorage<AppSettings>('cubeflow_settings_v1', DEFAULT_SETTINGS);
  const [timerActive, setTimerActive] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  const learnedCount = useMemo(
    () => ALL_CFOP_ALGORITHMS.filter((a) => progress[a.id]?.status === 'learned').length,
    [progress]
  );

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

  const handleDeleteSolve = useCallback(
    (id: string) => {
      setSolves((prev) => prev.filter((s) => s.id !== id));
    },
    [setSolves]
  );

  const handleClearSolves = useCallback(() => {
    setSolves([]);
    setCompRounds([]);
  }, [setCompRounds, setSolves]);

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
    const payload = {
      app: 'CubeFlow',
      version: 2,
      exportedAt: new Date().toISOString(),
      solves,
      compRounds,
      progress,
      settings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cubeflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [compRounds, progress, settings, solves]);

  const handleImportData = useCallback(
    async (file: File) => {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        solves?: SolveRecord[];
        compRounds?: CompRound[];
        progress?: ProgressMap;
        settings?: AppSettings;
      };
      if (!parsed || (typeof parsed.progress !== 'object' && !Array.isArray(parsed.solves))) {
        throw new Error('Invalid backup format');
      }
      if (Array.isArray(parsed.solves)) setSolves(parsed.solves);
      if (Array.isArray(parsed.compRounds)) setCompRounds(parsed.compRounds);
      if (parsed.progress && typeof parsed.progress === 'object') setProgress(parsed.progress);
      if (parsed.settings && typeof parsed.settings === 'object') {
        setSettings((prev) => ({ ...prev, ...parsed.settings }));
      }
    },
    [setCompRounds, setProgress, setSettings, setSolves]
  );

  return (
    <div className="app-shell">
      <header className={`topbar ${timerActive && activeTab === 'timer' ? 'topbar--dimmed' : ''}`}>
        <div className="topbar__inner">
          <div className="brand">
            <span className="brand__mark" aria-hidden="true">
              <i style={{ background: '#FACC15' }} />
              <i style={{ background: '#22C55E' }} />
              <i style={{ background: '#EF4444' }} />
              <i style={{ background: '#3B82F6' }} />
            </span>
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
      </header>

      <main className="main-content">
        {activeTab === 'cfop' && (
          <CfopTrackerView progress={progress} onUpdateProgress={handleUpdateProgress} />
        )}
        {activeTab === 'timer' && (
          <TimerView
            solves={solves}
            settings={settings}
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
            onTogglePenalty={handleTogglePenalty}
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
          <span>成績統計</span>
        </button>
      </nav>
    </div>
  );
}

export default App;
