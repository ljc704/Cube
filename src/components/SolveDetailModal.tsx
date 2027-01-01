import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, FileText, Gauge, Save, Sparkles, X } from 'lucide-react';
import { useOverlayBack } from '../hooks/useHistoryBack';
import type { Penalty, SolveRecord } from '../types/cube';
import {
  CFOP_RECON_TEMPLATE,
  computeTps,
  countReconstructionMoves,
} from '../utils/reconstruction';
import { formatSolveDisplay, getEffectiveTime } from '../utils/stats';
import { ScramblePreview } from './CubeDiagram';

interface SolveDetailModalProps {
  solve: SolveRecord | null;
  solveNumber: number;
  isPb: boolean;
  onClose: () => void;
  onSaveReconstruction: (id: string, reconstruction: string) => void;
  onTogglePenalty: (id: string, penalty: Penalty) => void;
}

export const SolveDetailModal: React.FC<SolveDetailModalProps> = ({
  solve,
  solveNumber,
  isPb,
  onClose,
  onSaveReconstruction,
  onTogglePenalty,
}) => {
  const [draft, setDraft] = useState('');
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [copiedScramble, setCopiedScramble] = useState(false);
  const [copiedFull, setCopiedFull] = useState(false);

  useEffect(() => {
    setDraft(solve?.reconstruction ?? '');
    setSavedFeedback(false);
  }, [solve?.id, solve?.reconstruction]);

  useOverlayBack(Boolean(solve), onClose, 'solve-detail-modal');

  const moveCount = useMemo(() => countReconstructionMoves(draft), [draft]);
  const effectiveMs = solve ? getEffectiveTime(solve) : null;
  const tps = useMemo(() => computeTps(moveCount, effectiveMs), [moveCount, effectiveMs]);
  const isDirty = solve ? draft !== (solve.reconstruction ?? '') : false;

  if (!solve) return null;

  const handleSave = () => {
    onSaveReconstruction(solve.id, draft.trim());
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 1800);
  };

  const handleCopyScramble = async () => {
    try {
      await navigator.clipboard.writeText(solve.scramble);
      setCopiedScramble(true);
      window.setTimeout(() => setCopiedScramble(false), 1500);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleCopyFull = async () => {
    const lines = [
      `CubeFlow 解法重建 #${solveNumber}`,
      `成績: ${formatSolveDisplay(solve)}${isPb ? ' (PB)' : ''}`,
      `打亂: ${solve.scramble}`,
    ];
    if (moveCount > 0) {
      lines.push(`步數: ${moveCount} STM${tps !== null ? ` | TPS: ${tps.toFixed(2)}` : ''}`);
    }
    if (draft.trim()) {
      lines.push('', draft.trim());
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedFull(true);
      window.setTimeout(() => setCopiedFull(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleInsertTemplate = () => {
    if (!draft.trim()) {
      setDraft(CFOP_RECON_TEMPLATE);
    } else {
      setDraft((prev) => `${prev.trimEnd()}\n\n${CFOP_RECON_TEMPLATE}`);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="歷史打亂重建筆記"
      onClick={onClose}
    >
      <div className="modal-card modal-card--wide recon-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-card__header">
          <div>
            <div className="recon-modal__title-row">
              <h3 className="modal-card__title" style={{ margin: 0 }}>
                #{solveNumber} · {formatSolveDisplay(solve)}
              </h3>
              {isPb && <span className="pb-chip">PB</span>}
            </div>
            <p className="modal-card__sub">
              {new Date(solve.createdAt).toLocaleString('zh-TW', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className={`penalty-btn penalty-btn--sm ${
                solve.penalty === '+2' ? 'penalty-btn--active-warn' : ''
              }`}
              onClick={() => onTogglePenalty(solve.id, solve.penalty === '+2' ? 'none' : '+2')}
            >
              +2
            </button>
            <button
              type="button"
              className={`penalty-btn penalty-btn--sm ${
                solve.penalty === 'DNF' ? 'penalty-btn--active-danger' : ''
              }`}
              onClick={() => onTogglePenalty(solve.id, solve.penalty === 'DNF' ? 'none' : 'DNF')}
            >
              DNF
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="關閉">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scramble + 2D Net */}
        <div className="recon-scramble-panel">
          <div className="recon-scramble-panel__text">
            <div className="recon-section-head">
              <span className="recon-section-label">當時打亂公式</span>
              <button type="button" className="btn-ghost-sm" onClick={handleCopyScramble}>
                {copiedScramble ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedScramble ? '已複製' : '複製打亂'}</span>
              </button>
            </div>
            <p className="recon-scramble-code">{solve.scramble}</p>
          </div>
          <div className="recon-scramble-panel__net">
            <ScramblePreview scramble={solve.scramble} event={solve.event ?? '3x3'} />
          </div>
        </div>

        {/* Live STM, TPS & Inspection metrics */}
        <div className="recon-metrics">
          <div className="recon-metric-pill">
            <FileText size={14} />
            <span>有效步數</span>
            <strong>{moveCount > 0 ? `${moveCount} STM` : '—'}</strong>
          </div>
          <div className="recon-metric-pill recon-metric-pill--accent">
            <Gauge size={14} />
            <span>每秒步數 TPS</span>
            <strong>{tps !== null ? `${tps.toFixed(2)} TPS` : '—'}</strong>
          </div>
          {solve.inspectionMs !== undefined && (
            <div className="recon-metric-pill">
              <span>觀察時間</span>
              <strong>{(solve.inspectionMs / 1000).toFixed(1)}s</strong>
            </div>
          )}
        </div>

        {/* Reconstruction editor */}
        <div className="recon-editor">
          <div className="recon-section-head">
            <label htmlFor="recon-textarea" className="recon-section-label">
              解法重建筆記（支援 <code>// 註解</code>，自動排除 x/y/z 整體轉向）
            </label>
            <button type="button" className="btn-ghost-sm" onClick={handleInsertTemplate}>
              <Sparkles size={13} />
              <span>插入 CFOP 範本</span>
            </button>
          </div>
          <textarea
            id="recon-textarea"
            className="recon-textarea"
            rows={7}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`例如：\n// Cross\nD' R' F D2\n// F2L 1\nU R U' R' y' U R' U' R`}
          />
        </div>

        <div className="modal-card__footer">
          <button type="button" className="btn-secondary" onClick={handleCopyFull}>
            {copiedFull ? <Check size={14} /> : <Copy size={14} />}
            <span>{copiedFull ? '已複製重建' : '複製完整重建'}</span>
          </button>
          <button type="button" className="btn-primary" onClick={handleSave}>
            {savedFeedback ? <Check size={14} /> : <Save size={14} />}
            <span>{savedFeedback ? '已儲存' : isDirty ? '儲存重建筆記' : '儲存'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
