import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = 'Eny, tohizo',
  cancelLabel = 'Tsia, ajanony',
  danger = true,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xl">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg ${
              danger ? 'bg-red-50 text-red-700' : 'bg-teal-50 text-teal-700'
            }`}
          >
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="confirm-dialog-title" className="tv-card-title">
              {title}
            </h3>
            <p className="mt-1 text-xs sm:text-sm leading-relaxed text-slate-600 break-words">{message}</p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5 sm:flex sm:justify-end sm:gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="tv-btn-secondary w-full sm:w-auto"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`inline-flex min-h-[44px] sm:min-h-[40px] w-full sm:w-auto max-w-full items-center justify-center rounded-lg px-4 py-2 text-center text-xs font-semibold leading-snug text-white shadow-xs transition-all active:scale-[0.98] ${
              danger
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
