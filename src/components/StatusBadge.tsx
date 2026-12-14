import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileText,
  Send,
  XCircle,
} from 'lucide-react';
import { EstimateStatus, PaymentStatus } from '../types';
import { useLanguage } from '../i18n';

export const StatusLabel: React.FC<{ status: PaymentStatus | EstimateStatus }> = ({ status }) => {
  const { translateStatus } = useLanguage();
  const label = translateStatus(status);

  switch (status) {
    case 'Paid':
    case 'Accepted':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case 'Partially Paid':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case 'Overdue':
    case 'Rejected':
    case 'Expired':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded-md whitespace-nowrap">
          {status === 'Rejected' ? (
            <XCircle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{label}</span>
        </span>
      );
    case 'Sent':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md whitespace-nowrap">
          <Send className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case 'Converted to Invoice':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2744] bg-slate-100 border border-slate-300 px-2 py-0.5 rounded-md whitespace-nowrap">
          <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case 'Unpaid':
    case 'Draft':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md whitespace-nowrap">
          <FileText className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
  }
};
