import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  Plus,
  Search,
  Share2,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import {
  CompanySettings,
  Estimate,
  EstimateStatus,
  Invoice,
  PaymentStatus,
} from '../types';
import { formatDisplayDate, formatMoney } from '../utils/formatters';
import { generateDocumentPdf } from '../services/pdfService';
import { StatusLabel } from './StatusBadge';
import { ConfirmDialog } from './ConfirmDialog';
import { useLanguage } from '../i18n';

interface InvoiceHistoryProps {
  invoices: Invoice[];
  settings: CompanySettings;
  isAdmin: boolean;
  onCreateNew: () => void;
  onView: (invoice: Invoice) => void;
  onEdit: (invoice: Invoice) => void;
  onDuplicate: (invoice: Invoice) => void;
  onArchive: (invoice: Invoice) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const InvoiceHistoryView: React.FC<InvoiceHistoryProps> = ({
  invoices,
  settings,
  isAdmin,
  onCreateNew,
  onView,
  onEdit,
  onDuplicate,
  onArchive,
  onNotify,
}) => {
  const { lang, t, translateStatus } = useLanguage();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<Invoice | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);

  const hasActiveFilters = Boolean(
    statusFilter !== 'ALL' || dateFrom || dateTo || minAmount !== '' || maxAmount !== '' || showArchived
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (!showArchived && inv.archived) return false;
      if (showArchived && !inv.archived) return false;
      if (
        q &&
        !inv.invoice_number.toLowerCase().includes(q) &&
        !inv.customer_name.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (statusFilter !== 'ALL' && inv.payment_status !== statusFilter) return false;
      if (dateFrom && inv.invoice_date < dateFrom) return false;
      if (dateTo && inv.invoice_date > dateTo) return false;
      if (minAmount !== '' && inv.grand_total < Number(minAmount)) return false;
      if (maxAmount !== '' && inv.grand_total > Number(maxAmount)) return false;
      return true;
    });
  }, [invoices, search, statusFilter, dateFrom, dateTo, minAmount, maxAmount, showArchived]);

  const handleQuickDownload = async (inv: Invoice) => {
    try {
      const { blob, filename } = await generateDocumentPdf('INVOICE', inv, settings, lang);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(t.history.downloadedToast.replace('{file}', filename), 'success');
    } catch (err: any) {
      onNotify(err?.message || 'PDF generation failed', 'error');
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    try {
      setIsArchiving(true);
      await onArchive(archiveTarget);
      onNotify(
        t.history.archivedInvToast.replace('{num}', archiveTarget.invoice_number),
        'success'
      );
      setArchiveTarget(null);
    } catch (err: any) {
      onNotify(err?.message || 'Failed to archive invoice', 'error');
    } finally {
      setIsArchiving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0B3C5D] tracking-tight">
            {t.history.invoiceTitle}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {t.history.invoicesDisplayed.replace('{count}', String(filtered.length))}
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="btn-tactile w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-sm shadow-[#0B3C5D]/20 inline-flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4 text-[#1FB5B0]" strokeWidth={2.5} />
          <span>{t.dashboard.newInvoice}</span>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex items-center gap-2 sm:hidden">
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.history.searchInvoices}
              className="w-full min-h-[44px] ps-9 pe-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className={`btn-tactile relative min-h-[44px] min-w-[44px] px-3 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-semibold shrink-0 ${
              filtersOpen || hasActiveFilters
                ? 'bg-[#0B3C5D] text-[#F4EBDD] border-[#0B3C5D]'
                : 'bg-slate-50 text-[#0B3C5D] border-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            {hasActiveFilters && (
              <span className="w-2 h-2 rounded-full bg-[#1FB5B0] shrink-0" />
            )}
          </button>
        </div>

        <div className={`${filtersOpen ? 'block' : 'hidden'} sm:block space-y-3`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="hidden sm:block lg:col-span-2 relative">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.history.searchInvoices}
                className="w-full min-h-[42px] ps-9 pe-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[42px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="ALL">{t.common.allStatuses}</option>
              {(['Unpaid', 'Partially Paid', 'Paid', 'Overdue'] as PaymentStatus[]).map((s) => (
                <option key={s} value={s}>
                  {translateStatus(s)}
                </option>
              ))}
            </select>
            <input
              type="date"
              dir="ltr"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label={t.common.fromDate}
              className="w-full min-w-0 min-h-[44px] sm:min-h-[42px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-xl font-mono-num"
            />
            <input
              type="date"
              dir="ltr"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label={t.common.toDate}
              className="w-full min-w-0 min-h-[44px] sm:min-h-[42px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-xl font-mono-num"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 text-xs w-full sm:w-auto">
              <span className="text-slate-500 shrink-0">{t.common.amount}:</span>
              <input
                type="number"
                dir="ltr"
                inputMode="decimal"
                placeholder={t.common.min}
                value={minAmount}
                onChange={(e) => setMinAmount(e.target.value)}
                className="flex-1 sm:flex-initial sm:w-28 min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-xl font-mono-num"
              />
              <span className="text-slate-400">–</span>
              <input
                type="number"
                dir="ltr"
                inputMode="decimal"
                placeholder={t.common.max}
                value={maxAmount}
                onChange={(e) => setMaxAmount(e.target.value)}
                className="flex-1 sm:flex-initial sm:w-28 min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-xl font-mono-num"
              />
            </div>

            <label className="inline-flex items-center gap-2.5 min-h-[40px] sm:min-h-0 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="w-5 h-5 sm:w-4 sm:h-4 rounded border-slate-300"
              />
              <span>{t.history.showArchivedVoided}</span>
            </label>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-700">{t.history.noInvoicesMatch}</p>
          <button
            type="button"
            onClick={onCreateNew}
            className="btn-tactile min-h-[44px] px-5 py-2 text-xs font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl"
          >
            {t.history.createInvoiceBtn}
          </button>
        </div>
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="lg:hidden space-y-3">
            {filtered.map((inv) => (
              <div
                key={inv.invoice_id}
                className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold font-mono-num text-[#0B3C5D]">
                      {inv.invoice_number}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
                      {inv.customer_name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      <span className="font-mono-num">{formatDisplayDate(inv.invoice_date)}</span> ·{' '}
                      {t.common.due}{' '}
                      <span className="font-mono-num">{formatDisplayDate(inv.due_date)}</span>
                    </div>
                  </div>
                  <StatusLabel status={inv.payment_status} />
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-100 text-xs">
                  <div>
                    <span className="text-slate-500 block">{t.common.total}</span>
                    <span className="font-mono-num font-semibold text-[#0B3C5D]">
                      {formatMoney(inv.grand_total, inv.currency)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{t.common.paid}</span>
                    <span className="font-mono-num font-semibold text-emerald-700">
                      {formatMoney(inv.amount_paid, inv.currency)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{t.common.balance}</span>
                    <span className="font-mono-num font-bold text-[#0B3C5D]">
                      {formatMoney(inv.balance_due, inv.currency)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onView(inv)}
                    className="btn-tactile flex-1 min-h-[44px] px-3 py-2 text-xs font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl shadow-2xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#1FB5B0] shrink-0" />
                    <span className="truncate">{t.common.viewShare}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(inv)}
                    className="btn-tactile min-h-[44px] px-3 py-2 text-xs font-semibold border border-slate-200 bg-slate-50 rounded-xl text-[#0B3C5D] inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{t.common.edit}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickDownload(inv)}
                    aria-label={t.common.downloadPdf}
                    className="btn-tactile min-h-[44px] min-w-[44px] border border-slate-200 bg-white rounded-xl text-[#0B3C5D] flex items-center justify-center shrink-0"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicate(inv)}
                    aria-label={t.common.duplicate}
                    className="btn-tactile min-h-[44px] min-w-[44px] border border-slate-200 bg-white rounded-xl text-[#0B3C5D] flex items-center justify-center shrink-0"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  {isAdmin && !inv.archived && (
                    <button
                      type="button"
                      onClick={() => setArchiveTarget(inv)}
                      aria-label={t.common.archive}
                      className="btn-tactile min-h-[44px] min-w-[44px] border border-red-200 bg-red-50/70 rounded-xl text-red-700 flex items-center justify-center shrink-0"
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop High-Density Table */}
          <div className="hidden lg:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">{t.history.invoiceNoCol}</th>
                    <th className="py-3 px-4">{t.common.date}</th>
                    <th className="py-3 px-4">{t.common.customer}</th>
                    <th className="py-3 px-4 text-end">{t.history.totalAmountCol}</th>
                    <th className="py-3 px-4 text-end">{t.history.amountPaidCol}</th>
                    <th className="py-3 px-4 text-end">{t.history.balanceDueCol}</th>
                    <th className="py-3 px-4">{t.common.status}</th>
                    <th className="py-3 px-4 text-end">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((inv) => (
                    <tr key={inv.invoice_id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono-num font-bold text-[#0F2744]">
                        {inv.invoice_number}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                        {formatDisplayDate(inv.invoice_date)}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{inv.customer_name}</td>
                      <td className="py-3 px-4 text-end font-mono-num font-semibold text-slate-900">
                        {formatMoney(inv.grand_total, inv.currency)}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num text-emerald-700">
                        {formatMoney(inv.amount_paid, inv.currency)}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num font-bold text-slate-900">
                        {formatMoney(inv.balance_due, inv.currency)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={inv.payment_status} />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onView(inv)}
                            title={t.common.viewAndShare}
                            className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(inv)}
                            title={t.common.edit}
                            className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicate(inv)}
                            title={t.common.duplicate}
                            className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickDownload(inv)}
                            title={t.common.downloadPdf}
                            className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onView(inv)}
                            title={t.common.share}
                            className="p-2 text-slate-600 hover:text-[#2563EB] hover:bg-blue-50 rounded-lg"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                          {isAdmin && !inv.archived && (
                            <button
                              type="button"
                              onClick={() => setArchiveTarget(inv)}
                              title={t.common.archive}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                            >
                              <Archive className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={t.history.archiveInvTitle.replace('{num}', archiveTarget?.invoice_number || '')}
        description={t.history.archiveInvDesc}
        confirmLabel={t.history.archiveInvConfirm}
        tone="danger"
        isBusy={isArchiving}
        onConfirm={confirmArchive}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
};

interface EstimateHistoryProps {
  estimates: Estimate[];
  settings: CompanySettings;
  isAdmin: boolean;
  onCreateNew: () => void;
  onView: (estimate: Estimate) => void;
  onEdit: (estimate: Estimate) => void;
  onDuplicate: (estimate: Estimate) => void;
  onUpdateStatus: (estimate: Estimate, status: EstimateStatus) => Promise<void>;
  onConvertToInvoice: (estimate: Estimate) => Promise<void>;
  onArchive: (estimate: Estimate) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const EstimateHistoryView: React.FC<EstimateHistoryProps> = ({
  estimates,
  settings,
  isAdmin,
  onCreateNew,
  onView,
  onEdit,
  onDuplicate,
  onUpdateStatus,
  onConvertToInvoice,
  onArchive,
  onNotify,
}) => {
  const { lang, t, translateStatus } = useLanguage();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<Estimate | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);

  const hasActiveFilters = Boolean(
    statusFilter !== 'ALL' || dateFrom || dateTo || minAmount !== '' || maxAmount !== '' || showArchived
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return estimates.filter((est) => {
      if (!showArchived && est.archived) return false;
      if (showArchived && !est.archived) return false;
      if (
        q &&
        !est.estimate_number.toLowerCase().includes(q) &&
        !est.customer_name.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (statusFilter !== 'ALL' && est.status !== statusFilter) return false;
      if (dateFrom && est.estimate_date < dateFrom) return false;
      if (dateTo && est.estimate_date > dateTo) return false;
      if (minAmount !== '' && est.grand_total < Number(minAmount)) return false;
      if (maxAmount !== '' && est.grand_total > Number(maxAmount)) return false;
      return true;
    });
  }, [estimates, search, statusFilter, dateFrom, dateTo, minAmount, maxAmount, showArchived]);

  const handleQuickDownload = async (est: Estimate) => {
    try {
      const { blob, filename } = await generateDocumentPdf('ESTIMATE', est, settings, lang);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(t.history.downloadedToast.replace('{file}', filename), 'success');
    } catch (err: any) {
      onNotify(err?.message || 'PDF generation failed', 'error');
    }
  };

  const canConvert = (est: Estimate) =>
    !est.converted_invoice_id ||
    (isAdmin && settings.allow_duplicate_estimate_conversion);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0B3C5D] tracking-tight">
            {t.history.estimateTitle}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {t.history.estimatesDisplayed.replace('{count}', String(filtered.length))}
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="btn-tactile w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-sm shadow-[#0B3C5D]/20 inline-flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4 text-[#1FB5B0]" strokeWidth={2.5} />
          <span>{t.dashboard.newEstimate}</span>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex items-center gap-2 sm:hidden">
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.history.searchEstimates}
              className="w-full min-h-[44px] ps-9 pe-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className={`btn-tactile relative min-h-[44px] min-w-[44px] px-3 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-semibold shrink-0 ${
              filtersOpen || hasActiveFilters
                ? 'bg-[#0B3C5D] text-[#F4EBDD] border-[#0B3C5D]'
                : 'bg-slate-50 text-[#0B3C5D] border-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            {hasActiveFilters && (
              <span className="w-2 h-2 rounded-full bg-[#1FB5B0] shrink-0" />
            )}
          </button>
        </div>

        <div className={`${filtersOpen ? 'block' : 'hidden'} sm:block space-y-3`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="hidden sm:block lg:col-span-2 relative">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.history.searchEstimates}
                className="w-full min-h-[42px] ps-9 pe-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[42px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="ALL">{t.common.allStatuses}</option>
              {(
                ['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired', 'Converted to Invoice'] as EstimateStatus[]
              ).map((s) => (
                <option key={s} value={s}>
                  {translateStatus(s)}
                </option>
              ))}
            </select>
            <input
              type="date"
              dir="ltr"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label={t.common.fromDate}
              className="w-full min-w-0 min-h-[44px] sm:min-h-[42px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-xl font-mono-num"
            />
            <input
              type="date"
              dir="ltr"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label={t.common.toDate}
              className="w-full min-w-0 min-h-[44px] sm:min-h-[42px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-xl font-mono-num"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 text-xs w-full sm:w-auto">
              <span className="text-slate-500 shrink-0">{t.common.amount}:</span>
              <input
                type="number"
                dir="ltr"
                inputMode="decimal"
                placeholder={t.common.min}
                value={minAmount}
                onChange={(e) => setMinAmount(e.target.value)}
                className="flex-1 sm:flex-initial sm:w-28 min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-xl font-mono-num"
              />
              <span className="text-slate-400">–</span>
              <input
                type="number"
                dir="ltr"
                inputMode="decimal"
                placeholder={t.common.max}
                value={maxAmount}
                onChange={(e) => setMaxAmount(e.target.value)}
                className="flex-1 sm:flex-initial sm:w-28 min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-xl font-mono-num"
              />
            </div>

            <label className="inline-flex items-center gap-2.5 min-h-[40px] sm:min-h-0 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="w-5 h-5 sm:w-4 sm:h-4 rounded border-slate-300"
              />
              <span>{t.history.showArchived}</span>
            </label>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-700">{t.history.noEstimatesMatch}</p>
          <button
            type="button"
            onClick={onCreateNew}
            className="btn-tactile min-h-[44px] px-5 py-2 text-xs font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl"
          >
            {t.history.createEstimateBtn}
          </button>
        </div>
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="lg:hidden space-y-3">
            {filtered.map((est) => (
              <div
                key={est.estimate_id}
                className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold font-mono-num text-[#1FB5B0]">
                      {est.estimate_number}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
                      {est.customer_name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      <span className="font-mono-num">{formatDisplayDate(est.estimate_date)}</span> ·{' '}
                      {t.history.validUntilPrefix}{' '}
                      <span className="font-mono-num">{formatDisplayDate(est.valid_until)}</span>
                    </div>
                  </div>
                  <StatusLabel status={est.status} />
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
                  <span className="text-xs text-slate-500">{t.common.grandTotal}</span>
                  <span className="text-base font-bold font-mono-num text-[#0B3C5D]">
                    {formatMoney(est.grand_total, est.currency)}
                  </span>
                </div>

                {est.converted_invoice_number && (
                  <div className="text-xs text-emerald-700">
                    {t.history.convertedToInvPrefix}{' '}
                    <span className="font-mono-num">{est.converted_invoice_number}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onView(est)}
                    className="btn-tactile flex-1 min-h-[44px] px-3 py-2 text-xs font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl shadow-2xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#1FB5B0] shrink-0" />
                    <span className="truncate">{t.common.viewShare}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(est)}
                    className="btn-tactile min-h-[44px] px-3 py-2 text-xs font-semibold border border-slate-200 bg-slate-50 rounded-xl text-[#0B3C5D] inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{t.common.edit}</span>
                  </button>
                  {canConvert(est) && (
                    <button
                      type="button"
                      onClick={() => onConvertToInvoice(est)}
                      className="btn-tactile min-h-[44px] px-3 py-2 text-xs font-bold bg-emerald-600 text-white rounded-xl inline-flex items-center gap-1.5 shrink-0"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      <span>{t.history.convertShort}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleQuickDownload(est)}
                    aria-label={t.common.downloadPdf}
                    className="btn-tactile min-h-[44px] min-w-[44px] border border-slate-200 bg-white rounded-xl text-[#0B3C5D] flex items-center justify-center shrink-0"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicate(est)}
                    aria-label={t.common.duplicate}
                    className="btn-tactile min-h-[44px] min-w-[44px] border border-slate-200 bg-white rounded-xl text-[#0B3C5D] flex items-center justify-center shrink-0"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  {isAdmin && !est.archived && (
                    <button
                      type="button"
                      onClick={() => setArchiveTarget(est)}
                      aria-label={t.common.archive}
                      className="btn-tactile min-h-[44px] min-w-[44px] border border-red-200 bg-red-50/70 rounded-xl text-red-700 flex items-center justify-center shrink-0"
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden lg:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">{t.history.estimateNoCol}</th>
                    <th className="py-3 px-4">{t.common.date}</th>
                    <th className="py-3 px-4">{t.common.customer}</th>
                    <th className="py-3 px-4 text-end">{t.history.totalAmountCol}</th>
                    <th className="py-3 px-4">{t.history.validUntilCol}</th>
                    <th className="py-3 px-4">{t.common.status}</th>
                    <th className="py-3 px-4 text-end">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((est) => (
                    <tr key={est.estimate_id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono-num font-bold text-[#2563EB]">
                        <div>{est.estimate_number}</div>
                        {est.converted_invoice_number && (
                          <div className="text-[11px] font-normal text-emerald-700">
                            → {est.converted_invoice_number}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                        {formatDisplayDate(est.estimate_date)}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{est.customer_name}</td>
                      <td className="py-3 px-4 text-end font-mono-num font-semibold text-slate-900">
                        {formatMoney(est.grand_total, est.currency)}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                        {formatDisplayDate(est.valid_until)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={est.status} />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onView(est)}
                            title={t.common.viewAndShare}
                            className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(est)}
                            title={t.common.edit}
                            className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicate(est)}
                            title={t.common.duplicate}
                            className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickDownload(est)}
                            title={t.common.downloadPdf}
                            className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          {est.status !== 'Accepted' && est.status !== 'Converted to Invoice' && (
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(est, 'Accepted')}
                              title={t.history.markAccepted}
                              className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                          )}
                          {est.status !== 'Rejected' && est.status !== 'Converted to Invoice' && (
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(est, 'Rejected')}
                              title={t.history.markRejected}
                              className="p-2 text-amber-600 hover:bg-amber-50 rounded-lg"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          )}
                          {canConvert(est) && (
                            <button
                              type="button"
                              onClick={() => onConvertToInvoice(est)}
                              title={t.estimateEditor.convertToInvoice}
                              className="p-2 text-emerald-700 hover:bg-emerald-50 rounded-lg"
                            >
                              <ArrowRightLeft className="w-4 h-4" />
                            </button>
                          )}
                          {isAdmin && !est.archived && (
                            <button
                              type="button"
                              onClick={() => setArchiveTarget(est)}
                              title={t.common.archive}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                            >
                              <Archive className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={t.history.archiveEstTitle.replace('{num}', archiveTarget?.estimate_number || '')}
        description={t.history.archiveEstDesc}
        confirmLabel={t.history.archiveEstConfirm}
        tone="danger"
        isBusy={isArchiving}
        onConfirm={async () => {
          if (!archiveTarget) return;
          try {
            setIsArchiving(true);
            await onArchive(archiveTarget);
            onNotify(
              t.history.archivedEstToast.replace('{num}', archiveTarget.estimate_number),
              'success'
            );
            setArchiveTarget(null);
          } catch (err: any) {
            onNotify(err?.message || 'Failed to archive estimate', 'error');
          } finally {
            setIsArchiving(false);
          }
        }}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
};
