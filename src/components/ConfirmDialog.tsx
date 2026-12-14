import React from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { useLanguage } from '../i18n';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary' | 'warning';
  isBusy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'primary',
  isBusy = false,
  onConfirm,
  onCancel,
}) => {
  const { t } = useLanguage();
  if (!open) return null;

  const resolvedConfirm = confirmLabel || t.common.confirm;
  const resolvedCancel = cancelLabel || t.common.cancel;

  const iconBg =
    tone === 'danger'
      ? 'bg-red-50 text-red-700'
      : tone === 'warning'
      ? 'bg-amber-50 text-amber-700'
      : 'bg-[#F4EBDD] text-[#0B3C5D]';

  const confirmBtn =
    tone === 'danger'
      ? 'bg-red-700 hover:bg-red-800 text-white'
      : tone === 'warning'
      ? 'bg-amber-600 hover:bg-amber-700 text-white'
      : 'bg-[#0B3C5D] hover:bg-[#092F4A] text-[#F4EBDD]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl p-5 sm:p-6 pb-safe">
        <div className="sm:hidden flex justify-center -mt-2 pb-4">
          <span className="w-10 h-1 rounded-full bg-slate-300" />
        </div>
        <div className="flex items-start gap-4">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}>
            {tone === 'danger' || tone === 'warning' ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <Info className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="confirm-dialog-title" className="text-base font-bold text-[#0B3C5D]">
              {title}
            </h3>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed whitespace-pre-line">
              {description}
            </p>
          </div>
        </div>
        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="w-full sm:w-auto min-h-[46px] sm:min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors disabled:opacity-50 btn-tactile"
          >
            {resolvedCancel}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onConfirm}
            className={`w-full sm:w-auto min-h-[46px] sm:min-h-[44px] px-5 py-2 text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 btn-tactile ${confirmBtn}`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{isBusy ? t.common.processing : resolvedConfirm}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
