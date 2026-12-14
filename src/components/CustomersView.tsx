import React, { useMemo, useState } from 'react';
import { Download, Edit3, FileText, Plus, Search, User, X } from 'lucide-react';
import { CompanySettings, Customer, Estimate, Invoice } from '../types';
import { formatDisplayDate, formatMoney, roundMoney } from '../utils/formatters';
import { StatusLabel } from './StatusBadge';
import { generatePaymentReceiptPdf } from '../services/pdfService';
import { useLanguage } from '../i18n';

interface CustomersViewProps {
  customers: Customer[];
  invoices: Invoice[];
  estimates: Estimate[];
  settings: CompanySettings;
  onSaveCustomer: (customer: Customer) => Promise<void>;
  onPreviewInvoice: (inv: Invoice) => void;
  onPreviewEstimate: (est: Estimate) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({
  customers,
  invoices,
  estimates,
  settings,
  onSaveCustomer,
  onPreviewInvoice,
  onPreviewEstimate,
  onNotify,
}) => {
  const { lang, t, translateMethod } = useLanguage();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Customer | null>(null);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const currency = settings.default_currency || 'MVR';

  const customerStats = useMemo(() => {
    const map = new Map<
      string,
      { totalInvoiced: number; totalPaid: number; outstanding: number; count: number }
    >();
    invoices
      .filter((i) => !i.archived)
      .forEach((inv) => {
        const key = inv.customer_id || inv.customer_name.toLowerCase();
        const curr = map.get(key) || { totalInvoiced: 0, totalPaid: 0, outstanding: 0, count: 0 };
        curr.totalInvoiced = roundMoney(curr.totalInvoiced + inv.grand_total);
        curr.totalPaid = roundMoney(curr.totalPaid + inv.amount_paid);
        curr.outstanding = roundMoney(curr.outstanding + inv.balance_due);
        curr.count += 1;
        map.set(key, curr);
      });
    return map;
  }, [invoices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.business_name || '').toLowerCase().includes(q) ||
        (c.customer_type || '').toLowerCase().includes(q) ||
        c.contact_number.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.registration_number.toLowerCase().includes(q)
    );
  }, [customers, search]);

  const startNew = () => {
    const now = new Date().toISOString();
    setEditing({
      customer_id: crypto.randomUUID(),
      name: '',
      business_name: '',
      customer_type: '',
      default_currency: settings.default_currency || 'MVR',
      contact_number: '',
      whatsapp_number: '',
      email: '',
      address: '',
      registration_number: '',
      notes: '',
      created_at: now,
      updated_at: now,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) {
      onNotify(t.invoiceEditor.errCustomerReq, 'error');
      return;
    }
    try {
      setIsSaving(true);
      await onSaveCustomer(editing);
      onNotify(t.customers.savedToast.replace('{name}', editing.name), 'success');
      if (selected?.customer_id === editing.customer_id) {
        setSelected(editing);
      }
      setEditing(null);
    } catch (err: any) {
      onNotify(err?.message || 'Failed to save customer', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const selectedInvoices = useMemo(() => {
    if (!selected) return [];
    return invoices.filter(
      (i) =>
        !i.archived &&
        (i.customer_id === selected.customer_id ||
          i.customer_name.toLowerCase() === selected.name.toLowerCase())
    );
  }, [selected, invoices]);

  const selectedEstimates = useMemo(() => {
    if (!selected) return [];
    return estimates.filter(
      (e) =>
        !e.archived &&
        (e.customer_id === selected.customer_id ||
          e.customer_name.toLowerCase() === selected.name.toLowerCase())
    );
  }, [selected, estimates]);

  const selectedPayments = useMemo(() => {
    return selectedInvoices.flatMap((inv) => inv.payments);
  }, [selectedInvoices]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0B3C5D] tracking-tight">
            {t.customers.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {t.customers.subtitle.replace('{count}', String(customers.length))}
          </p>
        </div>
        <button
          type="button"
          onClick={startNew}
          className="btn-tactile w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-sm shadow-[#0B3C5D]/20 inline-flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4 text-[#1FB5B0]" strokeWidth={2.5} />
          <span>{t.customers.addCustomer}</span>
        </button>
      </div>

      {/* Search */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.customers.searchPlaceholder}
            className="w-full min-h-[44px] sm:min-h-[42px] ps-9 pe-3 py-2 text-sm border border-slate-300 rounded-xl"
          />
        </div>
      </div>

      {/* Customer List + Detail Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-3">
          {filtered.length === 0 ? (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">{t.customers.noCustomers}</p>
              <button
                type="button"
                onClick={startNew}
                className="btn-tactile min-h-[44px] px-5 py-2 text-xs font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl"
              >
                {t.customers.addFirst}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filtered.map((cust) => {
                const stats = customerStats.get(cust.customer_id) ||
                  customerStats.get(cust.name.toLowerCase()) || {
                    totalInvoiced: 0,
                    totalPaid: 0,
                    outstanding: 0,
                    count: 0,
                  };
                const isSelected = selected?.customer_id === cust.customer_id;

                return (
                  <div
                    key={cust.customer_id}
                    onClick={() => setSelected(cust)}
                    className={`btn-tactile bg-white border rounded-2xl p-4 cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[#0B3C5D] ring-1 ring-[#0B3C5D]'
                        : 'border-slate-200/90 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#0B3C5D] truncate">{cust.name}</h3>
                        {(cust.business_name || cust.customer_type) && (
                          <p className="text-xs text-slate-600 truncate mt-0.5">
                            {[cust.business_name !== cust.name ? cust.business_name : '', cust.customer_type, cust.default_currency || 'MVR']
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                          {cust.contact_number || cust.whatsapp_number || t.customers.noPhone}
                        </p>
                        {cust.email && (
                          <p className="text-xs text-slate-500 truncate">{cust.email}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditing(cust);
                        }}
                        aria-label={`${t.common.edit} ${cust.name}`}
                        className="btn-tactile min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-[#0B3C5D] hover:bg-slate-100 shrink-0"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-slate-500 block">{t.customers.totalInvoiced}</span>
                        <span className="font-mono-num font-semibold text-[#0B3C5D]">
                          {formatMoney(stats.totalInvoiced, currency)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">{t.customers.outstanding}</span>
                        <span
                          className={`font-mono-num font-bold ${
                            stats.outstanding > 0 ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {formatMoney(stats.outstanding, currency)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Customer Detail Panel */}
        <div className="hidden lg:block bg-white border border-slate-200/90 rounded-2xl p-5 h-fit">
          {!selected ? (
            <div className="py-12 text-center text-sm text-slate-500 space-y-2">
              <User className="w-8 h-8 text-slate-300 mx-auto" />
              <p>{t.customers.selectPrompt}</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h2 className="text-base font-bold text-[#0B3C5D]">{selected.name}</h2>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {t.customers.addedLabel}{' '}
                    <span className="font-mono-num">{formatDisplayDate(selected.created_at)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing(selected)}
                  className="btn-tactile min-h-[36px] px-3 rounded-lg text-xs font-semibold text-[#0B3C5D] bg-[#F4EBDD]/70 hover:bg-[#F4EBDD]"
                >
                  {t.common.edit}
                </button>
              </div>

              <div className="text-xs space-y-1.5 text-slate-700">
                {selected.business_name && (
                  <p>
                    <span className="text-slate-500">{t.customers.businessName}:</span>{' '}
                    {selected.business_name}
                  </p>
                )}
                {selected.customer_type && (
                  <p>
                    <span className="text-slate-500">{t.customers.customerType}:</span>{' '}
                    {selected.customer_type}
                  </p>
                )}
                <p>
                  <span className="text-slate-500">{t.customers.defaultCurrency}:</span>{' '}
                  <span className="font-mono-num font-semibold">
                    {selected.default_currency || 'MVR'}
                  </span>
                </p>
                {selected.contact_number && (
                  <p>
                    <span className="text-slate-500">{t.customers.contact}:</span>{' '}
                    <span className="font-mono-num">{selected.contact_number}</span>
                  </p>
                )}
                {selected.whatsapp_number && (
                  <p>
                    <span className="text-slate-500">{t.customers.whatsapp}:</span>{' '}
                    <span className="font-mono-num">{selected.whatsapp_number}</span>
                  </p>
                )}
                {selected.email && (
                  <p>
                    <span className="text-slate-500">{t.common.email}:</span> {selected.email}
                  </p>
                )}
                {selected.registration_number && (
                  <p>
                    <span className="text-slate-500">{t.common.regNo}:</span>{' '}
                    <span className="font-mono-num">{selected.registration_number}</span>
                  </p>
                )}
                {selected.address && (
                  <p>
                    <span className="text-slate-500">{t.common.address}:</span> {selected.address}
                  </p>
                )}
                {selected.notes && (
                  <p className="text-slate-600 pt-1">{selected.notes}</p>
                )}
              </div>

              {/* Associated Invoices */}
              <div className="pt-2 border-t border-slate-200">
                <h3 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" />
                  <span>{t.customers.invoicesCount.replace('{count}', String(selectedInvoices.length))}</span>
                </h3>
                {selectedInvoices.length === 0 ? (
                  <p className="text-xs text-slate-500">{t.customers.noInvoices}</p>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {selectedInvoices.map((inv) => (
                      <button
                        key={inv.invoice_id}
                        type="button"
                        onClick={() => onPreviewInvoice(inv)}
                        className="w-full p-2 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-between text-xs text-start"
                      >
                        <div>
                          <div className="font-mono-num font-bold text-[#0F2744]">
                            {inv.invoice_number}
                          </div>
                          <div className="text-slate-500 font-mono-num">
                            {formatDisplayDate(inv.invoice_date)}
                          </div>
                        </div>
                        <div className="text-end">
                          <div className="font-mono-num font-semibold">
                            {formatMoney(inv.grand_total, inv.currency)}
                          </div>
                          <StatusLabel status={inv.payment_status} />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Associated Estimates */}
              <div className="pt-2 border-t border-slate-200">
                <h3 className="text-xs font-bold text-slate-700 mb-2">
                  {t.customers.estimatesCount.replace('{count}', String(selectedEstimates.length))}
                </h3>
                {selectedEstimates.length === 0 ? (
                  <p className="text-xs text-slate-500">{t.customers.noEstimates}</p>
                ) : (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {selectedEstimates.map((est) => (
                      <button
                        key={est.estimate_id}
                        type="button"
                        onClick={() => onPreviewEstimate(est)}
                        className="w-full p-2 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-between text-xs text-start"
                      >
                        <div className="font-mono-num font-bold text-[#2563EB]">
                          {est.estimate_number}
                        </div>
                        <div className="font-mono-num font-semibold">
                          {formatMoney(est.grand_total, est.currency)}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Payment History */}
              <div className="pt-2 border-t border-slate-200">
                <h3 className="text-xs font-bold text-slate-700 mb-2">
                  {t.customers.paymentHistoryCount.replace('{count}', String(selectedPayments.length))}
                </h3>
                {selectedPayments.length === 0 ? (
                  <p className="text-xs text-slate-500">{t.customers.noPayments}</p>
                ) : (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {selectedPayments.map((p) => {
                      const parentInv = selectedInvoices.find((i) => i.invoice_id === p.invoice_id);
                      const payCurrency = parentInv?.currency || currency;
                      return (
                        <div
                          key={p.payment_id}
                          className="p-2 bg-slate-50 rounded-lg flex items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <div className="font-medium text-slate-800">{translateMethod(p.method)}</div>
                            <div className="text-slate-500 font-mono-num">
                              {formatDisplayDate(p.payment_date)} · {p.invoice_number}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="font-mono-num font-bold text-emerald-700">
                              {formatMoney(p.amount, payCurrency)}
                            </div>
                            {parentInv && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const { blob, filename } = await generatePaymentReceiptPdf(
                                      parentInv,
                                      p,
                                      settings,
                                      lang
                                    );
                                    const url = URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = url;
                                    a.download = filename;
                                    document.body.appendChild(a);
                                    a.click();
                                    a.remove();
                                    URL.revokeObjectURL(url);
                                    onNotify(
                                      t.invoiceEditor.downloadedReceiptToast.replace('{file}', filename),
                                      'success'
                                    );
                                  } catch (err: any) {
                                    onNotify(err?.message || 'Failed to generate receipt PDF', 'error');
                                  }
                                }}
                                title={t.common.downloadReceipt}
                                className="min-h-[28px] px-2 py-0.5 text-[11px] font-semibold bg-white border border-slate-300 rounded text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                              >
                                <Download className="w-3 h-3" />
                                <span>{t.common.receipt}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Customer Detail Bottom Sheet */}
      {selected && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-sm flex items-end"
          onClick={() => setSelected(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-white rounded-t-3xl border-t border-slate-200 shadow-2xl max-h-[85dvh] flex flex-col overflow-hidden pb-safe"
          >
            <div className="pt-2.5 pb-1 flex justify-center">
              <span className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#0B3C5D] truncate">{selected.name}</h2>
                <div className="text-xs text-slate-500">
                  {t.customers.addedLabel}{' '}
                  <span className="font-mono-num">{formatDisplayDate(selected.created_at)}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditing(selected)}
                  className="btn-tactile min-h-[44px] px-3.5 rounded-xl bg-[#F4EBDD] text-xs font-bold text-[#0B3C5D] inline-flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{t.common.edit}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label={t.common.close}
                  className="btn-tactile min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="text-xs space-y-1.5 text-slate-700">
                {selected.business_name && (
                  <p>
                    <span className="text-slate-500">{t.customers.businessName}:</span>{' '}
                    {selected.business_name}
                  </p>
                )}
                {selected.contact_number && (
                  <p>
                    <span className="text-slate-500">{t.customers.contact}:</span>{' '}
                    <span className="font-mono-num">{selected.contact_number}</span>
                  </p>
                )}
                {selected.email && (
                  <p>
                    <span className="text-slate-500">{t.common.email}:</span> {selected.email}
                  </p>
                )}
                {selected.address && (
                  <p>
                    <span className="text-slate-500">{t.common.address}:</span> {selected.address}
                  </p>
                )}
              </div>

              <div className="pt-2 border-t border-slate-200 space-y-2">
                <h3 className="text-xs font-bold text-[#0B3C5D]">
                  {t.customers.invoicesCount.replace('{count}', String(selectedInvoices.length))}
                </h3>
                {selectedInvoices.length === 0 ? (
                  <p className="text-xs text-slate-500">{t.customers.noInvoices}</p>
                ) : (
                  <div className="space-y-2">
                    {selectedInvoices.map((inv) => (
                      <button
                        key={inv.invoice_id}
                        type="button"
                        onClick={() => onPreviewInvoice(inv)}
                        className="btn-tactile w-full min-h-[54px] p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs text-start"
                      >
                        <div>
                          <div className="font-mono-num font-bold text-[#0B3C5D]">
                            {inv.invoice_number}
                          </div>
                          <div className="text-slate-500 font-mono-num">
                            {formatDisplayDate(inv.invoice_date)}
                          </div>
                        </div>
                        <div className="text-end">
                          <div className="font-mono-num font-bold text-[#0B3C5D]">
                            {formatMoney(inv.grand_total, inv.currency)}
                          </div>
                          <StatusLabel status={inv.payment_status} />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-200 space-y-2">
                <h3 className="text-xs font-bold text-[#0B3C5D]">
                  {t.customers.estimatesCount.replace('{count}', String(selectedEstimates.length))}
                </h3>
                {selectedEstimates.length === 0 ? (
                  <p className="text-xs text-slate-500">{t.customers.noEstimates}</p>
                ) : (
                  <div className="space-y-2">
                    {selectedEstimates.map((est) => (
                      <button
                        key={est.estimate_id}
                        type="button"
                        onClick={() => onPreviewEstimate(est)}
                        className="btn-tactile w-full min-h-[50px] p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs text-start"
                      >
                        <span className="font-mono-num font-bold text-[#1FB5B0]">
                          {est.estimate_number}
                        </span>
                        <span className="font-mono-num font-bold text-[#0B3C5D]">
                          {formatMoney(est.grand_total, est.currency)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-0 sm:p-4">
          <form
            onSubmit={handleSave}
            className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto pb-safe"
          >
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#0B3C5D]">
                {customers.some((c) => c.customer_id === editing.customer_id)
                  ? t.customers.editCustomer
                  : t.customers.newCustomer}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="btn-tactile min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.invoiceEditor.customerNameReq}
                </label>
                <input
                  type="text"
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.customers.businessName}
                </label>
                <input
                  type="text"
                  value={editing.business_name}
                  onChange={(e) => setEditing({ ...editing, business_name: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.customers.customerType}
                </label>
                <input
                  type="text"
                  value={editing.customer_type}
                  onChange={(e) => setEditing({ ...editing, customer_type: e.target.value })}
                  placeholder={t.customers.customerTypePlaceholder}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.customers.defaultCurrency}
                </label>
                <select
                  value={editing.default_currency || 'MVR'}
                  onChange={(e) => setEditing({ ...editing, default_currency: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono-num"
                >
                  {Array.from(
                    new Set([
                      'MVR',
                      settings.default_currency || 'MVR',
                      ...(settings.additional_currencies || []),
                    ])
                  ).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.invoiceEditor.contactNumber}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={editing.contact_number}
                  onChange={(e) => setEditing({ ...editing, contact_number: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.customers.whatsappNumber}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={editing.whatsapp_number}
                  onChange={(e) => setEditing({ ...editing, whatsapp_number: e.target.value })}
                  placeholder="+960 7xxxxxx"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.common.email}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={editing.email}
                  onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.customers.registrationNumber}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={editing.registration_number}
                  onChange={(e) =>
                    setEditing({ ...editing, registration_number: e.target.value })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.common.address}
                </label>
                <textarea
                  rows={2}
                  value={editing.address}
                  onChange={(e) => setEditing({ ...editing, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.common.notes}
                </label>
                <textarea
                  rows={2}
                  value={editing.notes}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="btn-tactile w-full sm:w-auto min-h-[46px] px-4 py-2 text-sm font-semibold border border-slate-300 rounded-xl text-slate-700"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="btn-tactile w-full sm:w-auto min-h-[46px] px-5 py-2 text-sm font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-xs"
              >
                {isSaving ? t.common.saving : t.customers.saveCustomer}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
