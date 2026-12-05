import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useOverlayBack } from '../hooks/useHistoryBack';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  detail,
  confirmLabel = '確定刪除',
  cancelLabel = '取消',
  onConfirm,
  onCancel,
}) => {
  useOverlayBack(open, onCancel, 'confirm-modal');
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onCancel}>
      <div className="modal-card modal-card--confirm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-card__header">
          <div className="confirm-title-wrap">
            <span className="confirm-icon" aria-hidden="true">
              <AlertTriangle size={18} />
            </span>
            <h3 className="modal-card__title" style={{ margin: 0 }}>
              {title}
            </h3>
          </div>
          <button type="button" className="icon-btn" onClick={onCancel} aria-label="關閉">
            <X size={18} />
          </button>
        </div>

        <p className="confirm-desc">{description}</p>
        {detail && <div className="formula-box confirm-detail">{detail}</div>}

        <div className="modal-card__footer">
          <button type="button" className="btn-secondary" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            id="btn-modal-confirm-delete"
            type="button"
            className="btn-danger"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
