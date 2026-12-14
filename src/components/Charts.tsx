import React, { useState } from 'react';
import { formatMoney } from '../utils/formatters';
import { useLanguage } from '../i18n';

export interface MonthlyChartDatum {
  monthKey: string;
  label: string;
  invoiced: number;
  received: number;
  invoiceCount: number;
}

export const MonthlyRevenueChart: React.FC<{
  data: MonthlyChartDatum[];
  currency: string;
  mode?: 'revenue' | 'count';
}> = ({ data, currency, mode = 'revenue' }) => {
  const { t } = useLanguage();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-sm text-slate-500">
        {t.dashboard.noMonthlyData}
      </div>
    );
  }

  const maxVal = Math.max(
    1,
    ...data.map((d) => (mode === 'revenue' ? Math.max(d.invoiced, d.received) : d.invoiceCount))
  );

  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-3 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          {mode === 'revenue' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0F2744]" />
                <span>{t.dashboard.invoicedLegend}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
                <span>{t.dashboard.receivedLegend}</span>
              </span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#2563EB]" />
              <span>{t.dashboard.issuedLegend}</span>
            </span>
          )}
        </div>
        {hoverIdx !== null && data[hoverIdx] && (
          <div className="font-mono-num text-xs text-slate-800 font-medium">
            {data[hoverIdx].label}:{' '}
            {mode === 'revenue'
              ? `${formatMoney(data[hoverIdx].invoiced, currency)} / ${formatMoney(data[hoverIdx].received, currency)}`
              : `${data[hoverIdx].invoiceCount} ${t.dashboard.invoiceCountSuffix}`}
          </div>
        )}
      </div>

      <div className="relative h-52 flex items-end gap-2 pt-4 pb-6 border-b border-slate-200 overflow-x-auto">
        {data.map((d, idx) => {
          const h1 =
            mode === 'revenue'
              ? Math.max(d.invoiced > 0 ? 4 : 0, Math.round((d.invoiced / maxVal) * 164))
              : Math.max(d.invoiceCount > 0 ? 6 : 0, Math.round((d.invoiceCount / maxVal) * 164));
          const h2 =
            mode === 'revenue'
              ? Math.max(d.received > 0 ? 4 : 0, Math.round((d.received / maxVal) * 164))
              : 0;

          return (
            <div
              key={d.monthKey}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="flex-1 min-w-[44px] flex flex-col items-center justify-end h-full group cursor-pointer"
            >
              <div className="w-full flex items-end justify-center gap-1 h-[168px]">
                {mode === 'revenue' ? (
                  <>
                    <div
                      style={{ height: `${h1}px` }}
                      className="w-3.5 sm:w-4 bg-[#0F2744] group-hover:bg-[#1E40AF] rounded-t-sm transition-colors"
                      title={`${t.dashboard.invoicedLegend}: ${formatMoney(d.invoiced, currency)}`}
                    />
                    <div
                      style={{ height: `${h2}px` }}
                      className="w-3.5 sm:w-4 bg-emerald-600 group-hover:bg-emerald-500 rounded-t-sm transition-colors"
                      title={`${t.dashboard.receivedLegend}: ${formatMoney(d.received, currency)}`}
                    />
                  </>
                ) : (
                  <div
                    style={{ height: `${h1}px` }}
                    className="w-5 sm:w-6 bg-[#2563EB] group-hover:bg-[#1D4ED8] rounded-t-sm transition-colors"
                    title={`${d.invoiceCount} ${t.dashboard.invoiceCountSuffix}`}
                  />
                )}
              </div>
              <span className="mt-2 text-[11px] font-medium text-slate-600 whitespace-nowrap">
                {d.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const StatusBreakdownBar: React.FC<{
  items: Array<{ label: string; count: number; amount: number; colorClass: string }>;
  currency: string;
}> = ({ items, currency }) => {
  const totalCount = items.reduce((s, i) => s + i.count, 0);

  return (
    <div className="space-y-3">
      <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden flex">
        {totalCount === 0 ? (
          <div className="w-full bg-slate-200" />
        ) : (
          items.map((item) => {
            const pct = (item.count / totalCount) * 100;
            if (pct <= 0) return null;
            return (
              <div
                key={item.label}
                style={{ width: `${pct}%` }}
                className={`${item.colorClass} h-full transition-all`}
                title={`${item.label}: ${item.count}`}
              />
            );
          })
        )}
      </div>

      <div className="divide-y divide-slate-100">
        {items.map((item) => {
          const pct = totalCount > 0 ? Math.round((item.count / totalCount) * 100) : 0;
          return (
            <div key={item.label} className="py-2 flex items-center justify-between text-sm">
              <div className="flex items-center gap-2.5">
                <span className={`w-2.5 h-2.5 rounded-xs ${item.colorClass}`} />
                <span className="font-medium text-slate-800">{item.label}</span>
                <span className="text-xs text-slate-500 font-mono-num">
                  {item.count} ({pct}%)
                </span>
              </div>
              <span className="font-mono-num font-semibold text-slate-900 text-xs sm:text-sm">
                {formatMoney(item.amount, currency)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
