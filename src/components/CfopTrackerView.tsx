import React, { useMemo, useState } from 'react';
import { Check, Copy, Play, Search, Sparkles, X } from 'lucide-react';
import { ALL_CFOP_ALGORITHMS, CFOP_COUNTS } from '../data/cfop';
import type {
  AlgorithmProgress,
  CfopAlgorithm,
  CfopCategory,
  MasteryStatus,
  ProgressMap,
} from '../types/cube';
import { CubeAnimator } from './CubeAnimator';
import { CubeDiagram } from './CubeDiagram';

interface CfopTrackerViewProps {
  progress: ProgressMap;
  onUpdateProgress: (id: string, patch: Partial<AlgorithmProgress>) => void;
}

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

export const CfopTrackerView: React.FC<CfopTrackerViewProps> = ({
  progress,
  onUpdateProgress,
}) => {
  const [category, setCategory] = useState<'ALL' | CfopCategory>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MasteryStatus>('ALL');
  const [twoLookOnly, setTwoLookOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedAlg, setSelectedAlg] = useState<CfopAlgorithm | null>(null);
  const [activeFormulaSlot, setActiveFormulaSlot] = useState<'main' | 'alt' | 'custom'>('main');
  const [draftCustomAlg, setDraftCustomAlg] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
    const filtered = ALL_CFOP_ALGORITHMS.filter((alg) => {
      if (category !== 'ALL' && alg.category !== category) return false;
      if (twoLookOnly && !alg.isTwoLook) return false;
      const st = progress[alg.id]?.status ?? 'unlearned';
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (q) {
        const custom = progress[alg.id]?.customAlgorithm ?? '';
        const haystack = `${alg.code} ${alg.name} ${alg.group} ${alg.algorithm} ${alg.altAlgorithm ?? ''} ${custom}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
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
  }, [category, progress, search, statusFilter, twoLookOnly]);

  const openModal = (alg: CfopAlgorithm) => {
    const existing = progress[alg.id];
    setSelectedAlg(alg);
    setActiveFormulaSlot('main');
    setDraftCustomAlg(existing?.customAlgorithm ?? '');
    setDraftNotes(existing?.notes ?? '');
  };

  const closeModal = () => {
    setSelectedAlg(null);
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
    if (activeFormulaSlot === 'alt' && selectedAlg.altAlgorithm) return selectedAlg.altAlgorithm;
    if (activeFormulaSlot === 'custom' && draftCustomAlg.trim()) return draftCustomAlg.trim();
    return selectedAlg.algorithm;
  }, [activeFormulaSlot, draftCustomAlg, selectedAlg]);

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
              { key: 'F2L', label: 'F2L', desc: '前兩層', data: summary.F2L },
              { key: 'OLL', label: 'OLL', desc: '頂層翻色 · 雙公式', data: summary.OLL },
              { key: 'PLL', label: 'PLL', desc: '頂層換位 · 雙公式', data: summary.PLL },
            ] as const
          ).map((item) => {
            const pct = Math.round((item.data.learned / item.data.total) * 100);
            const active = category === item.key && !twoLookOnly;
            return (
              <button
                key={item.key}
                type="button"
                className={`meter-card ${active ? 'meter-card--active' : ''}`}
                onClick={() => {
                  setTwoLookOnly(false);
                  setCategory(active ? 'ALL' : item.key);
                }}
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

          <button
            type="button"
            className={`meter-card ${twoLookOnly ? 'meter-card--active' : ''}`}
            onClick={() => {
              setCategory('ALL');
              setTwoLookOnly((prev) => !prev);
            }}
          >
            <div className="meter-card__head">
              <span className="meter-card__title">
                2-Look <small>新手必學</small>
              </span>
              <span className="meter-card__count">
                {summary.TWO_LOOK.learned}/{summary.TWO_LOOK.total}
              </span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill progress-fill--learned"
                style={{ width: `${(summary.TWO_LOOK.learned / summary.TWO_LOOK.total) * 100}%` }}
              />
              <div
                className="progress-fill progress-fill--learning"
                style={{ width: `${(summary.TWO_LOOK.learning / summary.TWO_LOOK.total) * 100}%` }}
              />
            </div>
          </button>
        </div>
      </div>

      {/* Filter & search controls */}
      <div className="cfop-toolbar">
        <div className="tab-pills" role="tablist" aria-label="公式分類">
          {(['ALL', 'F2L', 'OLL', 'PLL'] as const).map((cat) => (
            <button
              key={cat}
              id={`filter-cat-${cat.toLowerCase()}`}
              type="button"
              role="tab"
              aria-selected={category === cat}
              className={`pill-btn ${category === cat ? 'pill-btn--active' : ''}`}
              onClick={() => setCategory(cat)}
            >
              {cat === 'ALL' ? `全部 (${CFOP_COUNTS.ALL})` : `${cat} (${CFOP_COUNTS[cat]})`}
            </button>
          ))}
        </div>

        <div className="cfop-toolbar__right">
          <button
            id="filter-twolook"
            type="button"
            className={`pill-btn pill-btn--outline ${twoLookOnly ? 'pill-btn--highlight' : ''}`}
            onClick={() => setTwoLookOnly((v) => !v)}
          >
            <Sparkles size={14} />
            <span>僅看 2-Look ({CFOP_COUNTS.TWO_LOOK})</span>
          </button>

          <select
            id="filter-status"
            aria-label="篩選熟練度"
            className="select-input"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | MasteryStatus)}
          >
            <option value="ALL">全部狀態</option>
            <option value="unlearned">未學</option>
            <option value="learning">練習中</option>
            <option value="learned">已學會</option>
          </select>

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
        </div>
      </div>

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
              setTwoLookOnly(false);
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

            {/* Interactive 3D step-by-step animation player */}
            <CubeAnimator algorithm={modalActiveAlgString} size={146} />

            {/* Formula switcher (Formula A / Formula B / Custom) */}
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
    </section>
  );
};
