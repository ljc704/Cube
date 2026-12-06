import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  FlipHorizontal2,
  Play,
  Search,
  Shuffle,
  Sparkles,
  Timer as TimerIcon,
  X,
} from 'lucide-react';
import { ALL_CFOP_ALGORITHMS, CFOP_COUNTS } from '../data/cfop';
import type {
  AlgorithmProgress,
  CfopAlgorithm,
  CfopCategory,
  MasteryStatus,
  ProgressMap,
} from '../types/cube';
import { invertAlgorithm, mirrorAlgorithm, parseMoves } from '../utils/cubeEngine';
import { formatTime } from '../utils/stats';
import { CubeAnimator } from './CubeAnimator';
import { CubeDiagram } from './CubeDiagram';
import { useOverlayBack } from '../hooks/useHistoryBack';

type AufMove = '' | 'U' | "U'" | 'U2';
const AUF_OPTIONS: AufMove[] = ['', 'U', "U'", 'U2'];

function uQuarterTurns(mv: string): number | null {
  if (mv === 'U') return 1;
  if (mv === 'U2' || mv === "U2'" || mv === "U'2") return 2;
  if (mv === "U'") return 3;
  return null;
}

function appendAufToSetup(setup: string, auf: AufMove): string {
  if (!auf) return setup;
  const moves = parseMoves(setup);
  if (moves.length === 0) return auf;
  const lastQ = uQuarterTurns(moves[moves.length - 1]);
  const aufQ = uQuarterTurns(auf) ?? 0;
  if (lastQ !== null) {
    const merged = (lastQ + aufQ) % 4;
    moves.pop();
    if (merged === 1) moves.push('U');
    else if (merged === 2) moves.push('U2');
    else if (merged === 3) moves.push("U'");
    return moves.join(' ');
  }
  return [...moves, auf].join(' ');
}

interface CfopTrackerViewProps {
  progress: ProgressMap;
  onUpdateProgress: (id: string, patch: Partial<AlgorithmProgress>) => void;
}

type CategoryFilter = 'ALL' | 'TWO_LOOK' | CfopCategory;

const STATUS_LABEL: Record<MasteryStatus, string> = {
  unlearned: '未學',
  learning: '練習中',
  learned: '已學會',
};

const NEXT_STATUS: Record<MasteryStatus, MasteryStatus> = {
  unlearned: 'learning',
  learning: 'learned',
  learned: 'unlearned',
};

const TWO_LOOK_SECTIONS: Array<{ title: string; category: CfopCategory; ids: string[] }> = [
  {
    title: '2-Look OLL · 步驟 1：頂層十字 (Edges)',
    category: 'OLL',
    ids: ['OLL-45', 'OLL-44', 'OLL-2'],
  },
  {
    title: '2-Look OLL · 步驟 2：頂層全黃 (OCLL)',
    category: 'OLL',
    ids: ['OLL-27', 'OLL-26', 'OLL-21', 'OLL-22', 'OLL-23', 'OLL-24', 'OLL-25'],
  },
  {
    title: '2-Look PLL · 步驟 1：角塊換位 (Corners)',
    category: 'PLL',
    ids: ['PLL-T', 'PLL-Y'],
  },
  {
    title: '2-Look PLL · 步驟 2：稜塊換位 (EPLL)',
    category: 'PLL',
    ids: ['PLL-Ua', 'PLL-Ub', 'PLL-H', 'PLL-Z'],
  },
];

export const CfopTrackerView: React.FC<CfopTrackerViewProps> = ({
  progress,
  onUpdateProgress,
}) => {
  const [category, setCategory] = useState<CategoryFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MasteryStatus>('ALL');
  const [search, setSearch] = useState('');
  const [selectedAlg, setSelectedAlg] = useState<CfopAlgorithm | null>(null);
  const [activeFormulaSlot, setActiveFormulaSlot] = useState<'main' | 'alt' | 'custom'>('main');
  const [mirrorMode, setMirrorMode] = useState(false);
  const [draftCustomAlg, setDraftCustomAlg] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [trainerAlg, setTrainerAlg] = useState<CfopAlgorithm | null>(null);
  const [trainerRevealed, setTrainerRevealed] = useState(false);
  const [trainerRandomAuf, setTrainerRandomAuf] = useState(true);
  const [trainerAuf, setTrainerAuf] = useState<AufMove>('');
  const [trainerRunning, setTrainerRunning] = useState(false);
  const [trainerElapsedMs, setTrainerElapsedMs] = useState(0);
  const trainerStartRef = useRef(0);
  const trainerRafRef = useRef<number | null>(null);

  const getStatus = (id: string): MasteryStatus => progress[id]?.status ?? 'unlearned';

  const summary = useMemo(() => {
    const counts = {
      ALL: { learned: 0, learning: 0, total: CFOP_COUNTS.ALL },
      F2L: { learned: 0, learning: 0, total: CFOP_COUNTS.F2L },
      OLL: { learned: 0, learning: 0, total: CFOP_COUNTS.OLL },
      PLL: { learned: 0, learning: 0, total: CFOP_COUNTS.PLL },
      TWO_LOOK: { learned: 0, learning: 0, total: CFOP_COUNTS.TWO_LOOK },
    };

    for (const alg of ALL_CFOP_ALGORITHMS) {
      const st = progress[alg.id]?.status ?? 'unlearned';
      if (st === 'learned') {
        counts.ALL.learned++;
        counts[alg.category].learned++;
        if (alg.isTwoLook) counts.TWO_LOOK.learned++;
      } else if (st === 'learning') {
        counts.ALL.learning++;
        counts[alg.category].learning++;
        if (alg.isTwoLook) counts.TWO_LOOK.learning++;
      }
    }
    return counts;
  }, [progress]);

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchesSearchAndStatus = (alg: CfopAlgorithm) => {
      const st = progress[alg.id]?.status ?? 'unlearned';
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (q) {
        const custom = progress[alg.id]?.customAlgorithm ?? '';
        const haystack = `${alg.code} ${alg.name} ${alg.group} ${alg.algorithm} ${alg.altAlgorithm ?? ''} ${custom}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    };

    // Dedicated structured 2-Look view
    if (category === 'TWO_LOOK') {
      const byId = new Map(ALL_CFOP_ALGORITHMS.map((a) => [a.id, a]));
      const groups: Array<{ category: CfopCategory; groupName: string; items: CfopAlgorithm[] }> = [];
      let totalFiltered = 0;
      for (const sec of TWO_LOOK_SECTIONS) {
        const items = sec.ids
          .map((id) => byId.get(id))
          .filter((a): a is CfopAlgorithm => Boolean(a) && matchesSearchAndStatus(a!));
        if (items.length > 0) {
          groups.push({ category: sec.category, groupName: sec.title, items });
          totalFiltered += items.length;
        }
      }
      return { totalFiltered, groups };
    }

    const filtered = ALL_CFOP_ALGORITHMS.filter((alg) => {
      if (category !== 'ALL' && alg.category !== category) return false;
      return matchesSearchAndStatus(alg);
    });

    const groups: Array<{ category: CfopCategory; groupName: string; items: CfopAlgorithm[] }> = [];
    const map = new Map<string, { category: CfopCategory; groupName: string; items: CfopAlgorithm[] }>();

    for (const alg of filtered) {
      const key = `${alg.category}::${alg.group}`;
      let entry = map.get(key);
      if (!entry) {
        entry = { category: alg.category, groupName: alg.group, items: [] };
        map.set(key, entry);
        groups.push(entry);
      }
      entry.items.push(alg);
    }

    return { totalFiltered: filtered.length, groups };
  }, [category, progress, search, statusFilter]);

  const openModal = (alg: CfopAlgorithm) => {
    const existing = progress[alg.id];
    setSelectedAlg(alg);
    setActiveFormulaSlot('main');
    setMirrorMode(false);
    setDraftCustomAlg(existing?.customAlgorithm ?? '');
    setDraftNotes(existing?.notes ?? '');
  };

  const closeModal = () => setSelectedAlg(null);
  useOverlayBack(Boolean(selectedAlg), closeModal, 'cfop-alg-modal');

  const stopTrainerTimerOnly = () => {
    if (trainerRafRef.current !== null) {
      window.cancelAnimationFrame(trainerRafRef.current);
      trainerRafRef.current = null;
    }
    setTrainerRunning(false);
  };

  const closeTrainer = () => {
    stopTrainerTimerOnly();
    setTrainerElapsedMs(0);
    setTrainerAlg(null);
    setTrainerRevealed(false);
  };
  useOverlayBack(Boolean(trainerAlg), closeTrainer, 'cfop-trainer-modal');

  // Trainer execution timer rAF loop
  useEffect(() => {
    if (!trainerRunning) return;
    const tick = () => {
      setTrainerElapsedMs(performance.now() - trainerStartRef.current);
      trainerRafRef.current = window.requestAnimationFrame(tick);
    };
    trainerRafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (trainerRafRef.current !== null) window.cancelAnimationFrame(trainerRafRef.current);
    };
  }, [trainerRunning]);

  const toggleTrainerTimer = () => {
    if (!trainerAlg) return;
    if (trainerRunning) {
      const finalMs = Math.max(50, Math.round(performance.now() - trainerStartRef.current));
      stopTrainerTimerOnly();
      setTrainerElapsedMs(finalMs);
      const prevTimes = progress[trainerAlg.id]?.practiceTimes ?? [];
      onUpdateProgress(trainerAlg.id, {
        practiceTimes: [finalMs, ...prevTimes].slice(0, 20),
      });
    } else {
      trainerStartRef.current = performance.now();
      setTrainerElapsedMs(0);
      setTrainerRunning(true);
    }
  };

  const filteredPool = useMemo(
    () => grouped.groups.flatMap((g) => g.items),
    [grouped.groups]
  );

  const pickRandomCase = (excludeId?: string) => {
    stopTrainerTimerOnly();
    setTrainerElapsedMs(0);
    const pool = filteredPool.length > 0 ? filteredPool : ALL_CFOP_ALGORITHMS;
    const candidates = pool.length > 1 && excludeId ? pool.filter((a) => a.id !== excludeId) : pool;
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    if (next) {
      setTrainerAlg(next);
      setTrainerRevealed(false);
      const nextAuf =
        next.category !== 'F2L'
          ? AUF_OPTIONS[Math.floor(Math.random() * AUF_OPTIONS.length)]
          : '';
      setTrainerAuf(nextAuf);
    }
  };

  const handleSaveModalDetails = () => {
    if (!selectedAlg) return;
    onUpdateProgress(selectedAlg.id, {
      customAlgorithm: draftCustomAlg.trim() || undefined,
      notes: draftNotes.trim() || undefined,
    });
    closeModal();
  };

  const handleCopyAlg = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const overallPct = Math.round((summary.ALL.learned / summary.ALL.total) * 100);

  const modalActiveAlgString = useMemo(() => {
    if (!selectedAlg) return '';
    let base = selectedAlg.algorithm;
    if (activeFormulaSlot === 'alt' && selectedAlg.altAlgorithm) base = selectedAlg.altAlgorithm;
    else if (activeFormulaSlot === 'custom' && draftCustomAlg.trim()) base = draftCustomAlg.trim();
    return mirrorMode ? mirrorAlgorithm(base) : base;
  }, [activeFormulaSlot, draftCustomAlg, mirrorMode, selectedAlg]);

  const modalSetupFormula = useMemo(
    () => (modalActiveAlgString ? invertAlgorithm(modalActiveAlgString) : ''),
    [modalActiveAlgString]
  );

  const trainerSolveFormula = useMemo(() => {
    if (!trainerAlg) return '';
    return progress[trainerAlg.id]?.customAlgorithm || trainerAlg.algorithm;
  }, [progress, trainerAlg]);

  const trainerSetupFormula = useMemo(() => {
    if (!trainerSolveFormula) return '';
    const baseSetup = invertAlgorithm(trainerSolveFormula);
    if (!trainerRandomAuf || !trainerAlg || trainerAlg.category === 'F2L') {
      return baseSetup;
    }
    return appendAufToSetup(baseSetup, trainerAuf);
  }, [trainerAlg, trainerAuf, trainerRandomAuf, trainerSolveFormula]);

  return (
    <section className="cfop-view">
      {/* Progress overview header */}
      <div className="cfop-hero">
        <div className="cfop-hero__top">
          <div>
            <p className="cfop-hero__eyebrow">CFOP 總學習進度</p>
            <div className="cfop-hero__headline">
              <span className="cfop-hero__big">{summary.ALL.learned}</span>
              <span className="cfop-hero__denom">/ {summary.ALL.total} 條已學會</span>
              <span className="cfop-hero__pct">{overallPct}%</span>
            </div>
          </div>
          <div className="cfop-hero__legend">
            <span className="legend-dot legend-dot--learned">已學會 {summary.ALL.learned}</span>
            <span className="legend-dot legend-dot--learning">練習中 {summary.ALL.learning}</span>
            <span className="legend-dot legend-dot--unlearned">
              未學 {summary.ALL.total - summary.ALL.learned - summary.ALL.learning}
            </span>
          </div>
        </div>

        <div className="progress-track progress-track--lg" aria-label="總進度條">
          <div
            className="progress-fill progress-fill--learned"
            style={{ width: `${(summary.ALL.learned / summary.ALL.total) * 100}%` }}
          />
          <div
            className="progress-fill progress-fill--learning"
            style={{ width: `${(summary.ALL.learning / summary.ALL.total) * 100}%` }}
          />
        </div>

        <div className="cfop-meters">
          {(
            [
              { key: 'TWO_LOOK', label: '2-Look 專區', desc: '新手必學 16 條', data: summary.TWO_LOOK },
              { key: 'F2L', label: 'F2L', desc: '前兩層', data: summary.F2L },
              { key: 'OLL', label: 'OLL', desc: '頂層翻色 · 雙公式', data: summary.OLL },
              { key: 'PLL', label: 'PLL', desc: '頂層換位 · 雙公式', data: summary.PLL },
            ] as const
          ).map((item) => {
            const pct = Math.round((item.data.learned / item.data.total) * 100);
            const active = category === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`meter-card ${active ? 'meter-card--active' : ''}`}
                onClick={() => setCategory(active ? 'ALL' : item.key)}
              >
                <div className="meter-card__head">
                  <span className="meter-card__title">
                    {item.label} <small>{item.desc}</small>
                  </span>
                  <span className="meter-card__count">
                    {item.data.learned}/{item.data.total}
                  </span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill progress-fill--learned" style={{ width: `${pct}%` }} />
                  <div
                    className="progress-fill progress-fill--learning"
                    style={{ width: `${(item.data.learning / item.data.total) * 100}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter & search controls — sleek segmented controls instead of native <select> */}
      <div className="cfop-toolbar">
        <div className="tab-pills" role="tablist" aria-label="公式分類">
          {(
            [
              { key: 'ALL', label: `全部 (${CFOP_COUNTS.ALL})` },
              { key: 'TWO_LOOK', label: `2-Look 專區 (${CFOP_COUNTS.TWO_LOOK})`, highlight: true },
              { key: 'F2L', label: `F2L (${CFOP_COUNTS.F2L})` },
              { key: 'OLL', label: `OLL (${CFOP_COUNTS.OLL})` },
              { key: 'PLL', label: `PLL (${CFOP_COUNTS.PLL})` },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              id={`filter-cat-${item.key.toLowerCase()}`}
              type="button"
              role="tab"
              aria-selected={category === item.key}
              className={`pill-btn ${category === item.key ? 'pill-btn--active' : ''} ${
                'highlight' in item && item.highlight && category !== item.key ? 'pill-btn--twolook' : ''
              }`}
              onClick={() => setCategory(item.key)}
            >
              {'highlight' in item && item.highlight && <Sparkles size={13} />}
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="cfop-toolbar__right">
          {/* Custom styled segmented status bar (replaces OS native <select>) */}
          <div className="status-segmented" role="group" aria-label="篩選學習狀態">
            {(
              [
                { key: 'ALL', label: '全部', dot: '' },
                { key: 'unlearned', label: '未學', dot: 'unlearned' },
                { key: 'learning', label: '練習中', dot: 'learning' },
                { key: 'learned', label: '已學會', dot: 'learned' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                className={`status-seg-btn ${statusFilter === opt.key ? 'status-seg-btn--active' : ''}`}
                onClick={() => setStatusFilter(opt.key)}
              >
                {opt.dot && <i className={`seg-dot seg-dot--${opt.dot}`} aria-hidden="true" />}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <div className="search-box">
            <Search size={15} className="search-box__icon" />
            <input
              id="cfop-search"
              type="search"
              placeholder="搜尋編號、名稱或公式..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <button
            id="btn-open-trainer"
            type="button"
            className="btn-primary trainer-launch-btn"
            onClick={() => pickRandomCase()}
            title="依目前篩選範圍隨機抽題並提供設定公式"
          >
            <Shuffle size={14} />
            <span>抽題練習</span>
          </button>
        </div>
      </div>

      {/* Dedicated 2-Look banner when in 2-Look tab */}
      {category === 'TWO_LOOK' && (
        <div className="twolook-banner">
          <div>
            <h2 className="twolook-banner__title">2-Look OLL + 2-Look PLL 獨立專區</h2>
            <p className="twolook-banner__desc">
              先背熟這 16 條核心公式（10 條 2-Look OLL + 6 條 2-Look PLL），就能穩定完成所有頂層情況，之後再逐步擴充至完整 119 條 CFOP。
            </p>
          </div>
          <span className="twolook-banner__stat">
            {summary.TWO_LOOK.learned} / {summary.TWO_LOOK.total} 已學會
          </span>
        </div>
      )}

      {/* Algorithm groups */}
      {grouped.totalFiltered === 0 ? (
        <div className="empty-state">
          <p>找不到符合條件的公式。</p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setCategory('ALL');
              setStatusFilter('ALL');
              setSearch('');
            }}
          >
            重設篩選條件
          </button>
        </div>
      ) : (
        <div className="cfop-groups">
          {grouped.groups.map((grp) => {
            const grpLearned = grp.items.filter((i) => getStatus(i.id) === 'learned').length;
            return (
              <div key={`${grp.category}-${grp.groupName}`} className="cfop-group">
                <div className="cfop-group__header">
                  <div className="cfop-group__title-wrap">
                    <span className={`cat-tag cat-tag--${grp.category.toLowerCase()}`}>
                      {grp.category}
                    </span>
                    <h2 className="cfop-group__title">{grp.groupName}</h2>
                  </div>
                  <span className="cfop-group__count">
                    {grpLearned} / {grp.items.length} 已學會
                  </span>
                </div>

                <div className="alg-grid">
                  {grp.items.map((alg) => {
                    const prog = progress[alg.id];
                    const status = prog?.status ?? 'unlearned';
                    const displayAlg = prog?.customAlgorithm || alg.algorithm;

                    return (
                      <article
                        key={alg.id}
                        className={`alg-card alg-card--${status}`}
                        onClick={() => openModal(alg)}
                      >
                        <div className="alg-card__diagram">
                          <CubeDiagram algorithm={alg} size={74} />
                        </div>

                        <div className="alg-card__body">
                          <div className="alg-card__top">
                            <div className="alg-card__titles">
                              <span className="alg-card__code">{alg.code}</span>
                              {alg.isTwoLook && <span className="twolook-badge">2-Look</span>}
                              {alg.altAlgorithm && <span className="dual-badge">2套</span>}
                            </div>
                            <button
                              id={`status-btn-${alg.id}`}
                              type="button"
                              className={`status-pill status-pill--${status}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onUpdateProgress(alg.id, { status: NEXT_STATUS[status] });
                              }}
                              title="點擊切換學習狀態（未學 → 練習中 → 已學會）"
                            >
                              {STATUS_LABEL[status]}
                            </button>
                          </div>

                          <p className="alg-card__name">{alg.name}</p>
                          <code className="alg-card__formula" title={displayAlg}>
                            {displayAlg}
                          </code>
                          <div className="alg-card__footer-hint">
                            <span className="alg-card__play-hint">
                              <Play size={11} /> 點擊看 3D 動畫{alg.altAlgorithm ? '與雙公式' : ''}
                            </span>
                            {(prog?.customAlgorithm || prog?.notes) && (
                              <span className="alg-card__custom-hint">
                                {prog.customAlgorithm ? '自訂' : ''}
                                {prog.customAlgorithm && prog.notes ? '·' : ''}
                                {prog.notes ? '筆記' : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Algorithm detail & animation modal */}
      {selectedAlg && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={closeModal}>
          <div className="modal-card modal-card--wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header">
              <div>
                <div className="alg-card__titles">
                  <span className={`cat-tag cat-tag--${selectedAlg.category.toLowerCase()}`}>
                    {selectedAlg.category}
                  </span>
                  <span className="alg-card__code">{selectedAlg.code}</span>
                  {selectedAlg.isTwoLook && <span className="twolook-badge">2-Look 基礎</span>}
                </div>
                <h3 className="modal-card__title">{selectedAlg.name}</h3>
                <p className="modal-card__sub">{selectedAlg.group}</p>
              </div>
              <button type="button" className="icon-btn" onClick={closeModal} aria-label="關閉">
                <X size={18} />
              </button>
            </div>

            <CubeAnimator algorithm={modalActiveAlgString} size={156} />

            {/* Setup formula: brings a solved cube into this exact case */}
            <div className="modal-section">
              <div className="modal-label-row">
                <label className="modal-label setup-label">
                  設定公式（從還原方塊照轉即可練習此題）
                </label>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => handleCopyAlg(`${selectedAlg.id}-setup`, modalSetupFormula)}
                >
                  {copiedId === `${selectedAlg.id}-setup` ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedId === `${selectedAlg.id}-setup` ? '已複製' : '複製'}</span>
                </button>
              </div>
              <div className="formula-box formula-box--setup">{modalSetupFormula}</div>
            </div>

            <div className="modal-section">
              <div className="modal-label-row">
                <div className="formula-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeFormulaSlot === 'main'}
                    className={`formula-tab ${activeFormulaSlot === 'main' ? 'formula-tab--active' : ''}`}
                    onClick={() => setActiveFormulaSlot('main')}
                  >
                    公式 A（標準）
                  </button>
                  {selectedAlg.altAlgorithm && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeFormulaSlot === 'alt'}
                      className={`formula-tab ${activeFormulaSlot === 'alt' ? 'formula-tab--active' : ''}`}
                      onClick={() => setActiveFormulaSlot('alt')}
                    >
                      公式 B（替代）
                    </button>
                  )}
                  {draftCustomAlg.trim() && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeFormulaSlot === 'custom'}
                      className={`formula-tab ${activeFormulaSlot === 'custom' ? 'formula-tab--active' : ''}`}
                      onClick={() => setActiveFormulaSlot('custom')}
                    >
                      自訂公式
                    </button>
                  )}
                  <button
                    type="button"
                    className={`formula-tab formula-tab--mirror ${mirrorMode ? 'formula-tab--active' : ''}`}
                    onClick={() => setMirrorMode((m) => !m)}
                    title="自動轉換為左手鏡像公式並同步 3D 動畫"
                  >
                    <FlipHorizontal2 size={12} />
                    <span>鏡像左手</span>
                  </button>
                </div>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => handleCopyAlg(selectedAlg.id, modalActiveAlgString)}
                >
                  {copiedId === selectedAlg.id ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedId === selectedAlg.id ? '已複製' : '複製'}</span>
                </button>
              </div>
              <div className="formula-box">{modalActiveAlgString}</div>
            </div>

            <div className="modal-section">
              <label className="modal-label">學習狀態</label>
              <div className="status-selector">
                {(['unlearned', 'learning', 'learned'] as const).map((st) => {
                  const active = getStatus(selectedAlg.id) === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      className={`status-choice status-choice--${st} ${active ? 'status-choice--active' : ''}`}
                      onClick={() => onUpdateProgress(selectedAlg.id, { status: st })}
                    >
                      {STATUS_LABEL[st]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="modal-section">
              <label className="modal-label" htmlFor="custom-alg-input">
                自訂慣用公式（選填，輸入後也可播放動畫）
              </label>
              <input
                id="custom-alg-input"
                type="text"
                className="text-input mono-input"
                placeholder="例如：你的左手版或不同手法公式..."
                value={draftCustomAlg}
                onChange={(e) => setDraftCustomAlg(e.target.value)}
              />
            </div>

            <div className="modal-section">
              <label className="modal-label" htmlFor="alg-notes-input">
                記憶口訣 / 觀察重點（選填）
              </label>
              <textarea
                id="alg-notes-input"
                rows={2}
                className="text-input"
                placeholder="例如：車燈放左邊、先做 Sexy Move..."
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
              />
            </div>

            <div className="modal-card__footer">
              <button type="button" className="btn-secondary" onClick={closeModal}>
                取消
              </button>
              <button type="button" className="btn-primary" onClick={handleSaveModalDetails}>
                儲存變更
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CFOP Case Trainer Modal */}
      {trainerAlg && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={closeTrainer}>
          <div className="modal-card modal-card--wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header">
              <div>
                <div className="alg-card__titles">
                  <span className={`cat-tag cat-tag--${trainerAlg.category.toLowerCase()}`}>
                    {trainerAlg.category}
                  </span>
                  <span className="alg-card__code">
                    {trainerRevealed ? trainerAlg.code : '隨機抽題練習'}
                  </span>
                  {trainerAlg.isTwoLook && <span className="twolook-badge">2-Look</span>}
                </div>
                <h3 className="modal-card__title">
                  {trainerRevealed ? trainerAlg.name : '請先依下方設定公式打亂方塊'}
                </h3>
                <p className="modal-card__sub">
                  題庫範圍：目前篩選的 {filteredPool.length || ALL_CFOP_ALGORITHMS.length} 條公式
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={closeTrainer} aria-label="關閉">
                <X size={18} />
              </button>
            </div>

            {/* Setup formula to reach the case */}
            <div className="modal-section">
              <div className="modal-label-row">
                <label className="modal-label setup-label">
                  設定公式（從已還原的方塊照轉，即可進入此題）
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {trainerAlg.category !== 'F2L' && (
                    <button
                      type="button"
                      className={`icon-chip ${trainerRandomAuf ? 'icon-chip--active' : ''}`}
                      onClick={() => {
                        const next = !trainerRandomAuf;
                        setTrainerRandomAuf(next);
                        if (next && !trainerAuf) {
                          setTrainerAuf(
                            AUF_OPTIONS[Math.floor(Math.random() * AUF_OPTIONS.length)]
                          );
                        }
                      }}
                      title="在設定公式尾端加上隨機 U / U' / U2 角度"
                    >
                      <span>隨機 AUF</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => handleCopyAlg('trainer-setup', trainerSetupFormula)}
                  >
                    {copiedId === 'trainer-setup' ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedId === 'trainer-setup' ? '已複製' : '複製'}</span>
                  </button>
                </div>
              </div>
              <div className="formula-box formula-box--setup formula-box--lg">
                {trainerSetupFormula}
              </div>
            </div>

            {/* Built-in per-algorithm execution timer */}
            {(() => {
              const times = progress[trainerAlg.id]?.practiceTimes ?? [];
              const bestMs = times.length > 0 ? Math.min(...times) : null;
              const avgMs =
                times.length > 0 ? times.reduce((a, b) => a + b, 0) / times.length : null;
              return (
                <div className="trainer-timer-card">
                  <button
                    type="button"
                    className={`trainer-timer-pad ${trainerRunning ? 'trainer-timer-pad--running' : ''}`}
                    onClick={toggleTrainerTimer}
                  >
                    <span className="trainer-timer-pad__digits">
                      {formatTime(trainerElapsedMs, false)}
                    </span>
                    <span className="trainer-timer-pad__hint">
                      <TimerIcon size={13} />
                      <span>{trainerRunning ? '點擊停止並記錄秒數' : '點擊開始計時這條公式'}</span>
                    </span>
                  </button>
                  <div className="trainer-timer-stats">
                    <span>
                      最佳 <strong>{bestMs !== null ? `${formatTime(bestMs)}s` : '—'}</strong>
                    </span>
                    <span>
                      平均 <strong>{avgMs !== null ? `${formatTime(avgMs)}s` : '—'}</strong>
                    </span>
                    <span>
                      練習 <strong>{times.length} 次</strong>
                    </span>
                  </div>
                </div>
              );
            })()}

            {!trainerRevealed ? (
              <div className="trainer-hidden-box">
                <p className="trainer-hidden-box__text">
                  照著上方設定公式轉完後，先觀察方塊並試著自己復原，再點下方核對解答。
                </p>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setTrainerRevealed(true)}
                >
                  <Eye size={15} />
                  <span>顯示解答與 3D 動畫</span>
                </button>
              </div>
            ) : (
              <>
                <CubeAnimator algorithm={trainerSolveFormula} size={156} />

                <div className="modal-section">
                  <label className="modal-label">標準解答公式</label>
                  <div className="formula-box">{trainerSolveFormula}</div>
                  {trainerAlg.altAlgorithm && (
                    <>
                      <label className="modal-label" style={{ marginTop: 4 }}>
                        公式 B（替代）
                      </label>
                      <div className="formula-box">{trainerAlg.altAlgorithm}</div>
                    </>
                  )}
                </div>

                <div className="modal-section">
                  <label className="modal-label">更新這題的熟練度</label>
                  <div className="status-selector">
                    {(['unlearned', 'learning', 'learned'] as const).map((st) => {
                      const active = getStatus(trainerAlg.id) === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          className={`status-choice status-choice--${st} ${active ? 'status-choice--active' : ''}`}
                          onClick={() => onUpdateProgress(trainerAlg.id, { status: st })}
                        >
                          {STATUS_LABEL[st]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <div className="modal-card__footer">
              <button type="button" className="btn-secondary" onClick={closeTrainer}>
                結束練習
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => pickRandomCase(trainerAlg.id)}
              >
                <Shuffle size={14} />
                <span>下一題</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
