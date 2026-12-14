import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  FilePlus2,
  Plus,
} from 'lucide-react';
import { DatabaseState, DateFilterPreset, Estimate, Invoice, NavSection } from '../types';
import {
  formatDisplayDate,
  formatMoney,
  getDateRangeBounds,
  isDateInRange,
  roundMoney,
  todayISO,
} from '../utils/formatters';
import { MonthlyChartDatum, MonthlyRevenueChart, StatusBreakdownBar } from './Charts';
import { StatusLabel } from './StatusBadge';
import { useLanguage } from '../i18n';

interface DashboardViewProps {
  db: DatabaseState;
  onNavigate: (section: NavSection) => void;
  onPreviewInvoice: (invoice: Invoice) => void;
  onPreviewEstimate: (estimate: Estimate) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  db,
  onNavigate,
  onPreviewInvoice,
}) => {
  const { t, translateStatus } = useLanguage();
  const [datePreset, setDatePreset] = useState<DateFilterPreset>('year');
  const [customStart, setCustomStart] = useState(todayISO().slice(0, 7) + '-01');
  const [customEnd, setCustomEnd] = useState(todayISO());
  const [chartTab, setChartTab] = useState<'revenue' | 'count'>('revenue');

  const currency = db.settings.default_currency || 'MVR';
  const bounds = useMemo(
    () => getDateRangeBounds(datePreset, customStart, customEnd),
    [datePreset, customStart, customEnd]
  );

  const activeInvoices = useMemo(
    () => db.invoices.filter((i) => !i.archived),
    [db.invoices]
  );
  const activeEstimates = useMemo(
    () => db.estimates.filter((e) => !e.archived),
    [db.estimates]
  );

  const filteredInvoices = useMemo(
    () => activeInvoices.filter((inv) => isDateInRange(inv.invoice_date, bounds.start, bounds.end)),
    [activeInvoices, bounds]
  );

  const filteredEstimates = useMemo(
    () => activeEstimates.filter((est) => isDateInRange(est.estimate_date, bounds.start, bounds.end)),
    [activeEstimates, bounds]
  );

  // Payments received within the selected date range (actual cash received, never estimates)
  const paymentsInPeriod = useMemo(() => {
    let total = 0;
    activeInvoices.forEach((inv) => {
      if (inv.payments.length > 0) {
        inv.payments.forEach((p) => {
          if (isDateInRange(p.payment_date, bounds.start, bounds.end)) {
            total += p.amount;
          }
        });
      } else if (isDateInRange(inv.invoice_date, bounds.start, bounds.end)) {
        total += inv.amount_paid;
      }
    });
    return roundMoney(total);
  }, [activeInvoices, bounds]);

  const metrics = useMemo(() => {
    const totalInvoices = filteredInvoices.length;
    const totalEstimates = filteredEstimates.length;
    const totalInvoicedAmount = roundMoney(
      filteredInvoices.reduce((s, inv) => s + inv.grand_total, 0)
    );
    const outstandingAmount = roundMoney(
      filteredInvoices.reduce((s, inv) => s + inv.balance_due, 0)
    );
    const overdueInvoices = filteredInvoices.filter((i) => i.payment_status === 'Overdue');
    const pendingEstimates = filteredEstimates.filter(
      (e) => e.status === 'Draft' || e.status === 'Sent'
    );
    const acceptedEstimates = filteredEstimates.filter(
      (e) => e.status === 'Accepted' || e.status === 'Converted to Invoice'
    );

    return {
      totalInvoices,
      totalEstimates,
      totalInvoicedAmount,
      totalPaymentsReceived: paymentsInPeriod,
      outstandingAmount,
      overdueCount: overdueInvoices.length,
      overdueAmount: roundMoney(overdueInvoices.reduce((s, i) => s + i.balance_due, 0)),
      pendingEstimatesCount: pendingEstimates.length,
      acceptedEstimatesCount: acceptedEstimates.length,
    };
  }, [filteredInvoices, filteredEstimates, paymentsInPeriod]);

  // Monthly chart data (last 6-12 months present or current year months)
  const monthlyData = useMemo<MonthlyChartDatum[]>(() => {
    const map = new Map<string, MonthlyChartDatum>();

    const ensureMonth = (ym: string) => {
      if (!map.has(ym)) {
        const dt = new Date(`${ym}-01T00:00:00`);
        const label = Number.isNaN(dt.getTime())
          ? ym
          : dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
        map.set(ym, { monthKey: ym, label, invoiced: 0, received: 0, invoiceCount: 0 });
      }
      return map.get(ym)!;
    };

    filteredInvoices.forEach((inv) => {
      const ym = (inv.invoice_date || '').slice(0, 7);
      if (!ym) return;
      const entry = ensureMonth(ym);
      entry.invoiced = roundMoney(entry.invoiced + inv.grand_total);
      entry.invoiceCount += 1;
      if (inv.payments.length === 0 && inv.amount_paid > 0) {
        entry.received = roundMoney(entry.received + inv.amount_paid);
      }
    });

    activeInvoices.forEach((inv) => {
      inv.payments.forEach((p) => {
        if (isDateInRange(p.payment_date, bounds.start, bounds.end)) {
          const ym = (p.payment_date || '').slice(0, 7);
          if (!ym) return;
          const entry = ensureMonth(ym);
          entry.received = roundMoney(entry.received + p.amount);
        }
      });
    });

    return Array.from(map.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  }, [filteredInvoices, activeInvoices, bounds]);

  const statusBreakdown = useMemo(() => {
    const groups = [
      { label: translateStatus('Paid'), status: 'Paid', colorClass: 'bg-emerald-600' },
      { label: translateStatus('Partially Paid'), status: 'Partially Paid', colorClass: 'bg-amber-500' },
      { label: translateStatus('Unpaid'), status: 'Unpaid', colorClass: 'bg-slate-400' },
      { label: translateStatus('Overdue'), status: 'Overdue', colorClass: 'bg-red-600' },
    ];
    return groups.map((g) => {
      const matched = filteredInvoices.filter((i) => i.payment_status === g.status);
      return {
        label: g.label,
        count: matched.length,
        amount: roundMoney(
          matched.reduce(
            (s, i) => s + (g.status === 'Paid' ? i.grand_total : i.balance_due),
            0
          )
        ),
        colorClass: g.colorClass,
      };
    });
  }, [filteredInvoices, translateStatus]);

  const outstandingList = useMemo(
    () =>
      activeInvoices
        .filter((i) => i.balance_due > 0.005)
        .sort((a, b) => b.balance_due - a.balance_due)
        .slice(0, 5),
    [activeInvoices]
  );

  const upcomingDueDates = useMemo(() => {
    const today = todayISO();
    return activeInvoices
      .filter((i) => i.balance_due > 0.005 && i.due_date >= today)
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
      .slice(0, 5);
  }, [activeInvoices]);

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0B3C5D] tracking-tight">
            {t.dashboard.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            {t.dashboard.subtitle} · {db.settings.company_name}
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('create-estimate')}
            className="btn-tactile min-h-[46px] sm:min-h-[42px] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold bg-white border border-slate-200 text-[#0B3C5D] rounded-xl hover:bg-slate-50 shadow-2xs inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4 text-[#1FB5B0] shrink-0" />
            <span className="truncate">{t.dashboard.newEstimate}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('create-invoice')}
            className="btn-tactile min-h-[46px] sm:min-h-[42px] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-sm shadow-[#0B3C5D]/20 inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 text-[#1FB5B0] shrink-0" strokeWidth={2.5} />
            <span className="truncate">{t.dashboard.newInvoice}</span>
          </button>
        </div>
      </div>

      {/* Date Filters */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-2.5 sm:p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x">
          <Calendar className="w-4 h-4 text-[#1FB5B0] ms-1 me-1 shrink-0" />
          {(
            [
              ['today', t.dashboard.today],
              ['week', t.dashboard.thisWeek],
              ['month', t.dashboard.thisMonth],
              ['year', t.dashboard.thisYear],
              ['all', t.dashboard.allTime],
              ['custom', t.dashboard.custom],
            ] as Array<[DateFilterPreset, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDatePreset(key)}
              className={`btn-tactile snap-start min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 ${
                datePreset === key
                  ? 'bg-[#0B3C5D] text-[#F4EBDD] shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {datePreset === 'custom' && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs w-full lg:w-auto pt-1 lg:pt-0">
            <input
              type="date"
              dir="ltr"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="w-full sm:w-auto min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-xl font-mono-num"
            />
            <span className="text-slate-400 text-center sm:text-start">{t.common.to}</span>
            <input
              type="date"
              dir="ltr"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="w-full sm:w-auto min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-xl font-mono-num"
            />
          </div>
        )}
      </div>

      {/* 8 Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            {t.dashboard.totalInvoicedAmount}
          </div>
          <div className="mt-1.5 text-base sm:text-xl font-bold font-mono-num text-[#0B3C5D]">
            {formatMoney(metrics.totalInvoicedAmount, currency)}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">
            {t.dashboard.acrossInvoices.replace('{count}', String(metrics.totalInvoices))}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            {t.dashboard.paymentsReceived}
          </div>
          <div className="mt-1.5 text-base sm:text-xl font-bold font-mono-num text-emerald-700">
            {formatMoney(metrics.totalPaymentsReceived, currency)}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">
            {t.dashboard.actualCollections}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            {t.dashboard.outstandingAmount}
          </div>
          <div className="mt-1.5 text-base sm:text-xl font-bold font-mono-num text-[#1FB5B0]">
            {formatMoney(metrics.outstandingAmount, currency)}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">
            {t.dashboard.unpaidBalances}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            {t.dashboard.overdueInvoices}
          </div>
          <div className="mt-1.5 text-base sm:text-xl font-bold font-mono-num text-red-700">
            {metrics.overdueCount}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-red-700">
            <span className="font-mono-num">{formatMoney(metrics.overdueAmount, currency)}</span>{' '}
            {t.dashboard.pastDue}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            {t.dashboard.totalInvoices}
          </div>
          <div className="mt-1.5 text-base sm:text-xl font-bold font-mono-num text-[#0B3C5D]">
            {metrics.totalInvoices}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">
            {t.dashboard.issuedInPeriod}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            {t.dashboard.totalEstimates}
          </div>
          <div className="mt-1.5 text-base sm:text-xl font-bold font-mono-num text-[#0B3C5D]">
            {metrics.totalEstimates}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">
            {t.dashboard.notCountedRevenue}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            {t.dashboard.pendingEstimates}
          </div>
          <div className="mt-1.5 text-base sm:text-xl font-bold font-mono-num text-amber-700">
            {metrics.pendingEstimatesCount}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">
            {t.dashboard.draftSentQuotations}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            {t.dashboard.acceptedEstimates}
          </div>
          <div className="mt-1.5 text-base sm:text-xl font-bold font-mono-num text-emerald-700">
            {metrics.acceptedEstimatesCount}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">
            {t.dashboard.acceptedOrConverted}
          </div>
        </div>
      </div>

      {/* Charts & Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-[#0B3C5D]">
                {chartTab === 'revenue'
                  ? t.dashboard.monthlyRevenueTitle
                  : t.dashboard.monthlyInvoicesTitle}
              </h2>
              <p className="text-xs text-slate-500">{t.dashboard.chartSub}</p>
            </div>
            <div className="flex items-center bg-[#F4EBDD] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setChartTab('revenue')}
                className={`btn-tactile min-h-[36px] px-3.5 py-1 text-xs font-semibold rounded-lg transition-colors ${
                  chartTab === 'revenue'
                    ? 'bg-[#0B3C5D] text-[#F4EBDD] shadow-xs'
                    : 'text-[#0B3C5D] hover:bg-white/60'
                }`}
              >
                {t.dashboard.revenueTab}
              </button>
              <button
                type="button"
                onClick={() => setChartTab('count')}
                className={`btn-tactile min-h-[36px] px-3.5 py-1 text-xs font-semibold rounded-lg transition-colors ${
                  chartTab === 'count'
                    ? 'bg-[#0B3C5D] text-[#F4EBDD] shadow-xs'
                    : 'text-[#0B3C5D] hover:bg-white/60'
                }`}
              >
                {t.dashboard.invoiceCountTab}
              </button>
            </div>
          </div>
          <MonthlyRevenueChart data={monthlyData} currency={currency} mode={chartTab} />
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5">
          <h2 className="text-base font-semibold text-[#0B3C5D] mb-1">
            {t.dashboard.invoicePaymentStatus}
          </h2>
          <p className="text-xs text-slate-500 mb-4">{t.dashboard.statusDistSub}</p>
          <StatusBreakdownBar items={statusBreakdown} currency={currency} />
        </div>
      </div>

      {/* Outstanding Payments & Upcoming Due Dates */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-[#0B3C5D]">
              {t.dashboard.outstandingPayments}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('invoice-history')}
              className="btn-tactile min-h-[40px] px-2.5 -me-2 text-xs font-semibold text-[#0B3C5D] hover:bg-[#F4EBDD]/60 rounded-xl inline-flex items-center gap-1"
            >
              <span>{t.dashboard.viewAll}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#1FB5B0] rtl:rotate-180" />
            </button>
          </div>
          {outstandingList.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">{t.dashboard.allSettled}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {outstandingList.map((inv) => (
                <button
                  key={inv.invoice_id}
                  type="button"
                  onClick={() => onPreviewInvoice(inv)}
                  className="btn-tactile w-full min-h-[60px] py-3 flex items-center justify-between gap-3 text-start hover:bg-slate-50 active:bg-slate-100 rounded-xl px-2.5 -mx-2.5 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#0B3C5D] truncate">
                      {inv.customer_name}
                    </div>
                    <div className="text-xs text-slate-500">
                      <span className="font-mono-num">{inv.invoice_number}</span> · {t.common.due}{' '}
                      <span className="font-mono-num">{formatDisplayDate(inv.due_date)}</span>
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <div className="text-sm font-bold font-mono-num text-[#0B3C5D]">
                      {formatMoney(inv.balance_due, inv.currency)}
                    </div>
                    <StatusLabel status={inv.payment_status} />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-[#0B3C5D]">
              {t.dashboard.upcomingDueDates}
            </h2>
            <span className="text-xs text-slate-500">{t.dashboard.nextUnpaid}</span>
          </div>
          {upcomingDueDates.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">{t.dashboard.noUpcomingDue}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingDueDates.map((inv) => (
                <button
                  key={inv.invoice_id}
                  type="button"
                  onClick={() => onPreviewInvoice(inv)}
                  className="btn-tactile w-full min-h-[60px] py-3 flex items-center justify-between gap-3 text-start hover:bg-slate-50 active:bg-slate-100 rounded-xl px-2.5 -mx-2.5 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#0B3C5D] truncate">
                      {inv.customer_name}
                    </div>
                    <div className="text-xs text-slate-500 font-mono-num">
                      {inv.invoice_number}
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <div className="text-xs font-semibold text-amber-700">
                      {t.common.due}{' '}
                      <span className="font-mono-num">{formatDisplayDate(inv.due_date)}</span>
                    </div>
                    <div className="text-sm font-bold font-mono-num text-[#0B3C5D]">
                      {formatMoney(inv.balance_due, inv.currency)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
