import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { DatabaseState, DateFilterPreset } from '../types';
import {
  formatDisplayDate,
  formatMoney,
  getDateRangeBounds,
  isDateInRange,
  roundMoney,
  todayISO,
} from '../utils/formatters';
import { generateFinancialReportPdf } from '../services/pdfService';
import { MonthlyRevenueChart } from './Charts';
import { useLanguage } from '../i18n';

interface ReportsViewProps {
  db: DatabaseState;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ db, onNotify }) => {
  const { lang, t } = useLanguage();
  const [preset, setPreset] = useState<DateFilterPreset>('year');
  const [customStart, setCustomStart] = useState(`${todayISO().slice(0, 4)}-01-01`);
  const [customEnd, setCustomEnd] = useState(todayISO());
  const [isExporting, setIsExporting] = useState(false);

  const currency = db.settings.default_currency || 'MVR';
  const bounds = useMemo(
    () => getDateRangeBounds(preset, customStart, customEnd),
    [preset, customStart, customEnd]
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
    () => activeInvoices.filter((i) => isDateInRange(i.invoice_date, bounds.start, bounds.end)),
    [activeInvoices, bounds]
  );
  const filteredEstimates = useMemo(
    () => activeEstimates.filter((e) => isDateInRange(e.estimate_date, bounds.start, bounds.end)),
    [activeEstimates, bounds]
  );

  const monthlySummary = useMemo(() => {
    const map = new Map<
      string,
      { monthKey: string; label: string; invoiced: number; received: number; outstanding: number; count: number }
    >();
    const ensure = (ym: string) => {
      if (!map.has(ym)) {
        const dt = new Date(`${ym}-01T00:00:00`);
        const label = Number.isNaN(dt.getTime())
          ? ym
          : dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
        map.set(ym, { monthKey: ym, label, invoiced: 0, received: 0, outstanding: 0, count: 0 });
      }
      return map.get(ym)!;
    };

    filteredInvoices.forEach((inv) => {
      const ym = inv.invoice_date.slice(0, 7);
      if (!ym) return;
      const entry = ensure(ym);
      entry.invoiced = roundMoney(entry.invoiced + inv.grand_total);
      entry.outstanding = roundMoney(entry.outstanding + inv.balance_due);
      entry.count += 1;
      if (inv.payments.length === 0 && inv.amount_paid > 0) {
        entry.received = roundMoney(entry.received + inv.amount_paid);
      }
    });

    activeInvoices.forEach((inv) => {
      inv.payments.forEach((p) => {
        if (isDateInRange(p.payment_date, bounds.start, bounds.end)) {
          const ym = p.payment_date.slice(0, 7);
          if (!ym) return;
          const entry = ensure(ym);
          entry.received = roundMoney(entry.received + p.amount);
        }
      });
    });

    return Array.from(map.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  }, [filteredInvoices, activeInvoices, bounds]);

  const yearlySummary = useMemo(() => {
    const map = new Map<string, { year: string; invoiced: number; received: number; outstanding: number }>();
    monthlySummary.forEach((m) => {
      const yr = m.monthKey.slice(0, 4);
      const curr = map.get(yr) || { year: yr, invoiced: 0, received: 0, outstanding: 0 };
      curr.invoiced = roundMoney(curr.invoiced + m.invoiced);
      curr.received = roundMoney(curr.received + m.received);
      curr.outstanding = roundMoney(curr.outstanding + m.outstanding);
      map.set(yr, curr);
    });
    return Array.from(map.values()).sort((a, b) => b.year.localeCompare(a.year));
  }, [monthlySummary]);

  const customerSales = useMemo(() => {
    const map = new Map<
      string,
      { customer: string; invoices: number; invoiced: number; paid: number; balance: number }
    >();
    filteredInvoices.forEach((inv) => {
      const key = inv.customer_name || t.common.unknown;
      const curr = map.get(key) || {
        customer: key,
        invoices: 0,
        invoiced: 0,
        paid: 0,
        balance: 0,
      };
      curr.invoices += 1;
      curr.invoiced = roundMoney(curr.invoiced + inv.grand_total);
      curr.paid = roundMoney(curr.paid + inv.amount_paid);
      curr.balance = roundMoney(curr.balance + inv.balance_due);
      map.set(key, curr);
    });
    return Array.from(map.values()).sort((a, b) => b.invoiced - a.invoiced);
  }, [filteredInvoices, t.common.unknown]);

  const overdueInvoices = useMemo(
    () => filteredInvoices.filter((i) => i.payment_status === 'Overdue'),
    [filteredInvoices]
  );

  const estimateStats = useMemo(() => {
    const total = filteredEstimates.length;
    const accepted = filteredEstimates.filter((e) => e.status === 'Accepted').length;
    const converted = filteredEstimates.filter((e) => e.status === 'Converted to Invoice').length;
    const rejected = filteredEstimates.filter((e) => e.status === 'Rejected').length;
    const conversionRate = total > 0 ? (converted / total) * 100 : 0;
    return { total, accepted, converted, rejected, conversionRate };
  }, [filteredEstimates]);

  const totals = useMemo(() => {
    const totalInvoiced = roundMoney(filteredInvoices.reduce((s, i) => s + i.grand_total, 0));
    const totalReceived = roundMoney(monthlySummary.reduce((s, m) => s + m.received, 0));
    const totalOutstanding = roundMoney(filteredInvoices.reduce((s, i) => s + i.balance_due, 0));
    return { totalInvoiced, totalReceived, totalOutstanding };
  }, [filteredInvoices, monthlySummary]);

  const handleExportPdf = async () => {
    try {
      setIsExporting(true);
      const { blob, filename } = await generateFinancialReportPdf({
        settings: db.settings,
        dateRangeLabel: `${formatDisplayDate(bounds.start)} – ${formatDisplayDate(bounds.end)}`,
        totalInvoiced: totals.totalInvoiced,
        totalReceived: totals.totalReceived,
        totalOutstanding: totals.totalOutstanding,
        overdueCount: overdueInvoices.length,
        conversionRate: estimateStats.conversionRate,
        monthlyRows: monthlySummary.map((m) => ({
          month: m.label,
          invoiced: m.invoiced,
          received: m.received,
          outstanding: m.outstanding,
        })),
        customerRows: customerSales,
        lang,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(t.reports.exportedToast.replace('{file}', filename), 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Failed to export report PDF', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0B3C5D] tracking-tight">
            {t.reports.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t.reports.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={handleExportPdf}
          disabled={isExporting}
          className="btn-tactile w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-sm shadow-[#0B3C5D]/20 inline-flex items-center justify-center gap-2"
        >
          <Download className="w-4 h-4 text-[#1FB5B0]" />
          <span>{isExporting ? t.reports.exporting : t.reports.exportPdf}</span>
        </button>
      </div>

      {/* Date Filter Bar */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x">
          {(
            [
              ['month', t.dashboard.thisMonth],
              ['year', t.dashboard.thisYear],
              ['all', t.dashboard.allTime],
              ['custom', t.reports.customRange],
            ] as Array<[DateFilterPreset, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPreset(key)}
              className={`btn-tactile snap-start min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 ${
                preset === key
                  ? 'bg-[#0B3C5D] text-[#F4EBDD] shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs w-full sm:w-auto">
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

      {/* High-level Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-500">{t.reports.totalInvoiced}</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-mono-num text-[#0B3C5D]">
            {formatMoney(totals.totalInvoiced, currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-500">{t.reports.paymentsReceived}</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-mono-num text-emerald-700">
            {formatMoney(totals.totalReceived, currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-500">{t.reports.outstanding}</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-mono-num text-[#1FB5B0]">
            {formatMoney(totals.totalOutstanding, currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-500">{t.reports.overdueInvoices}</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-mono-num text-red-700">
            {overdueInvoices.length}
          </div>
        </div>
        <div className="col-span-2 lg:col-span-1 bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-500">{t.reports.estimateConversion}</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-mono-num text-[#0B3C5D]">
            {estimateStats.conversionRate.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {t.reports.acceptedRejected
              .replace('{accepted}', String(estimateStats.accepted))
              .replace('{rejected}', String(estimateStats.rejected))}
          </div>
        </div>
      </div>

      {/* Monthly Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-4">{t.reports.chartTitle}</h2>
        <MonthlyRevenueChart
          data={monthlySummary.map((m) => ({
            monthKey: m.monthKey,
            label: m.label,
            invoiced: m.invoiced,
            received: m.received,
            invoiceCount: m.count,
          }))}
          currency={currency}
          mode="revenue"
        />
      </div>

      {/* Monthly & Yearly Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            {t.reports.monthlyBreakdown}
          </h2>
          {monthlySummary.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">{t.reports.noRecords}</p>
          ) : (
            <table className="w-full text-start border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pe-3 text-start">{t.reports.monthCol}</th>
                  <th className="py-2 px-2 text-end">{t.reports.invoicedCol}</th>
                  <th className="py-2 px-2 text-end">{t.reports.receivedCol}</th>
                  <th className="py-2 ps-2 text-end">{t.reports.outstandingCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {monthlySummary.map((m) => (
                  <tr key={m.monthKey}>
                    <td className="py-2 pe-3 font-medium text-slate-800 font-mono-num">
                      {m.label}
                    </td>
                    <td className="py-2 px-2 text-end font-mono-num">
                      {formatMoney(m.invoiced, currency)}
                    </td>
                    <td className="py-2 px-2 text-end font-mono-num text-emerald-700">
                      {formatMoney(m.received, currency)}
                    </td>
                    <td className="py-2 ps-2 text-end font-mono-num text-slate-900">
                      {formatMoney(m.outstanding, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            {t.reports.yearlySummary}
          </h2>
          {yearlySummary.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">{t.reports.noYearly}</p>
          ) : (
            <table className="w-full text-start border-collapse text-xs sm:text-sm mb-5">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pe-3 text-start">{t.reports.yearCol}</th>
                  <th className="py-2 px-2 text-end">{t.reports.invoicedCol}</th>
                  <th className="py-2 px-2 text-end">{t.reports.receivedCol}</th>
                  <th className="py-2 ps-2 text-end">{t.reports.outstandingCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {yearlySummary.map((y) => (
                  <tr key={y.year}>
                    <td className="py-2 pe-3 font-mono-num font-bold text-slate-900">{y.year}</td>
                    <td className="py-2 px-2 text-end font-mono-num">
                      {formatMoney(y.invoiced, currency)}
                    </td>
                    <td className="py-2 px-2 text-end font-mono-num text-emerald-700">
                      {formatMoney(y.received, currency)}
                    </td>
                    <td className="py-2 ps-2 text-end font-mono-num">
                      {formatMoney(y.outstanding, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="pt-3 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="text-slate-500 block">{t.reports.totalEstimates}</span>
              <span className="font-mono-num font-bold text-sm">{estimateStats.total}</span>
            </div>
            <div>
              <span className="text-slate-500 block">{t.reports.accepted}</span>
              <span className="font-mono-num font-bold text-sm text-emerald-700">
                {estimateStats.accepted}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">{t.reports.rejected}</span>
              <span className="font-mono-num font-bold text-sm text-red-700">
                {estimateStats.rejected}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">{t.reports.converted}</span>
              <span className="font-mono-num font-bold text-sm text-[#2563EB]">
                {estimateStats.converted}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Customer-wise Sales & Overdue Invoices */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            {t.reports.customerSales}
          </h2>
          {customerSales.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">{t.reports.noCustomerSales}</p>
          ) : (
            <table className="w-full text-start border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pe-3 text-start">{t.common.customer}</th>
                  <th className="py-2 px-2 text-end">{t.reports.invCountCol}</th>
                  <th className="py-2 px-2 text-end">{t.reports.invoicedCol}</th>
                  <th className="py-2 ps-2 text-end">{t.common.balance}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerSales.map((c) => (
                  <tr key={c.customer}>
                    <td className="py-2 pe-3 font-medium text-slate-900">{c.customer}</td>
                    <td className="py-2 px-2 text-end font-mono-num">{c.invoices}</td>
                    <td className="py-2 px-2 text-end font-mono-num">
                      {formatMoney(c.invoiced, currency)}
                    </td>
                    <td className="py-2 ps-2 text-end font-mono-num font-semibold text-slate-900">
                      {formatMoney(c.balance, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            {t.reports.overdueInvoices}
          </h2>
          {overdueInvoices.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">{t.reports.noOverdue}</p>
          ) : (
            <table className="w-full text-start border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pe-3 text-start">{t.reports.invoiceCol}</th>
                  <th className="py-2 px-2 text-start">{t.common.customer}</th>
                  <th className="py-2 px-2 text-start">{t.reports.dueDateCol}</th>
                  <th className="py-2 ps-2 text-end">{t.reports.balanceDueCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overdueInvoices.map((inv) => (
                  <tr key={inv.invoice_id}>
                    <td className="py-2 pe-3 font-mono-num font-bold text-red-700">
                      {inv.invoice_number}
                    </td>
                    <td className="py-2 px-2 text-slate-800">{inv.customer_name}</td>
                    <td className="py-2 px-2 font-mono-num text-slate-600">
                      {formatDisplayDate(inv.due_date)}
                    </td>
                    <td className="py-2 ps-2 text-end font-mono-num font-bold text-red-700">
                      {formatMoney(inv.balance_due, inv.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
