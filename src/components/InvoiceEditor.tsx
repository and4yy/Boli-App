import React, { useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  Download,
  Eye,
  Plus,
  Save,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  AppUser,
  CompanySettings,
  Customer,
  Invoice,
  InvoicePayment,
  LineItem,
  PaymentMethod,
  ProductService,
} from '../types';
import {
  addDaysISO,
  calcDocumentTotals,
  calcLineTotal,
  computeInvoiceStatus,
  formatDisplayDate,
  formatMoney,
  roundMoney,
  todayISO,
} from '../utils/formatters';
import { StatusLabel } from './StatusBadge';
import { generatePaymentReceiptPdf } from '../services/pdfService';
import { useLanguage } from '../i18n';

interface InvoiceEditorProps {
  initialInvoice: Invoice | null;
  customers: Customer[];
  products: ProductService[];
  settings: CompanySettings;
  currentUser: AppUser;
  onSaveInvoice: (
    invoice: Invoice,
    isNew: boolean,
    initialPayment?: InvoicePayment | null,
    saveNewCustomer?: Customer | null
  ) => Promise<Invoice>;
  onRecordPayment: (invoice: Invoice, payment: InvoicePayment) => Promise<Invoice>;
  onPreview: (invoice: Invoice) => void;
  onCancel: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

function createEmptyItem(parentId: string, order: number): LineItem {
  return {
    item_id: crypto.randomUUID(),
    parent_id: parentId,
    line_order: order,
    product_id: '',
    description: '',
    quantity: 1,
    unit: 'Unit',
    unit_price: 0,
    discount: 0,
    line_total: 0,
  };
}

export const InvoiceEditor: React.FC<InvoiceEditorProps> = ({
  initialInvoice,
  customers,
  products,
  settings,
  currentUser,
  onSaveInvoice,
  onRecordPayment,
  onPreview,
  onCancel,
  onNotify,
}) => {
  const { lang, t, translateMethod } = useLanguage();
  const isNew = !initialInvoice || !initialInvoice.invoice_id;
  const [invoiceId] = useState(() => initialInvoice?.invoice_id || crypto.randomUUID());

  const [invoiceDate, setInvoiceDate] = useState(initialInvoice?.invoice_date || todayISO());
  const [dueDate, setDueDate] = useState(
    initialInvoice?.due_date || addDaysISO(todayISO(), 14)
  );
  const [customerId, setCustomerId] = useState(initialInvoice?.customer_id || '');
  const [customerName, setCustomerName] = useState(initialInvoice?.customer_name || '');
  const [customerContact, setCustomerContact] = useState(initialInvoice?.customer_contact || '');
  const [customerEmail, setCustomerEmail] = useState(initialInvoice?.customer_email || '');
  const [customerAddress, setCustomerAddress] = useState(initialInvoice?.customer_address || '');
  const [customerRegNo, setCustomerRegNo] = useState(initialInvoice?.customer_reg_no || '');
  const [saveToCustomers, setSaveToCustomers] = useState(false);

  const [referencePo, setReferencePo] = useState(initialInvoice?.reference_po || '');
  const [currency, setCurrency] = useState(
    initialInvoice?.currency || settings.default_currency || 'MVR'
  );
  const [items, setItems] = useState<LineItem[]>(() =>
    initialInvoice?.items && initialInvoice.items.length > 0
      ? initialInvoice.items
      : [createEmptyItem(invoiceId, 1)]
  );
  const [overallDiscount, setOverallDiscount] = useState(
    initialInvoice?.overall_discount ?? 0
  );
  const [taxEnabled, setTaxEnabled] = useState(
    initialInvoice ? initialInvoice.tax_enabled : settings.tax_enabled
  );
  const [taxRate, setTaxRate] = useState(
    initialInvoice ? initialInvoice.tax_rate : settings.tax_rate
  );
  const [additionalCharges, setAdditionalCharges] = useState(
    initialInvoice?.additional_charges ?? 0
  );
  const [notes, setNotes] = useState(initialInvoice?.notes || '');
  const [terms, setTerms] = useState(
    initialInvoice?.terms ?? settings.default_invoice_terms
  );

  // Payment state
  const [payments, setPayments] = useState<InvoicePayment[]>(
    initialInvoice?.payments || []
  );
  const [addPayOpen, setAddPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState<string>('');
  const [payDate, setPayDate] = useState(todayISO());
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Bank Transfer');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [isRecordingPay, setIsRecordingPay] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');

  useEffect(() => {
    if (initialInvoice) {
      setPayments(initialInvoice.payments || []);
    }
  }, [initialInvoice]);

  const existingPaidSum = useMemo(
    () => roundMoney(payments.reduce((s, p) => s + p.amount, 0)),
    [payments]
  );

  const totals = useMemo(
    () =>
      calcDocumentTotals({
        items,
        overallDiscount,
        taxEnabled,
        taxRate,
        additionalCharges,
        amountPaid: existingPaidSum,
      }),
    [items, overallDiscount, taxEnabled, taxRate, additionalCharges, existingPaidSum]
  );

  const effectiveStatus = computeInvoiceStatus(
    totals.grandTotal,
    totals.amountPaid,
    dueDate
  );

  const availableCurrencies = useMemo(() => {
    const list = [settings.default_currency || 'MVR', ...(settings.additional_currencies || [])];
    return Array.from(new Set(list.filter(Boolean)));
  }, [settings]);

  const activeProducts = useMemo(
    () => products.filter((p) => p.status === 'Active'),
    [products]
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.business_name || '').toLowerCase().includes(q) ||
        (c.customer_type || '').toLowerCase().includes(q) ||
        c.contact_number.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const handleSelectCustomer = (cid: string) => {
    setCustomerId(cid);
    const found = customers.find((c) => c.customer_id === cid);
    if (found) {
      setCustomerName(found.business_name || found.name);
      setCustomerContact(found.contact_number || found.whatsapp_number);
      setCustomerEmail(found.email);
      setCustomerAddress(found.address);
      setCustomerRegNo(found.registration_number);
      if (found.default_currency && availableCurrencies.includes(found.default_currency)) {
        setCurrency(found.default_currency);
      }
      setSaveToCustomers(false);
    }
  };

  const handleItemChange = (idx: number, patch: Partial<LineItem>) => {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const merged = { ...it, ...patch };
        merged.line_total = calcLineTotal(merged.quantity, merged.unit_price, merged.discount);
        return merged;
      })
    );
  };

  const handleSelectProduct = (idx: number, productId: string) => {
    const prod = products.find((p) => p.product_id === productId);
    if (!prod) {
      handleItemChange(idx, { product_id: '' });
      return;
    }
    handleItemChange(idx, {
      product_id: prod.product_id,
      description: prod.description ? `${prod.name} — ${prod.description}` : prod.name,
      unit: prod.unit || 'Unit',
      unit_price: prod.default_price,
    });
  };

  const addItemRow = () => {
    setItems((prev) => [...prev, createEmptyItem(invoiceId, prev.length + 1)]);
  };

  const removeItemRow = (idx: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const buildInvoiceObject = (): Invoice => {
    const cleanItems = items
      .filter((it) => it.description.trim() !== '')
      .map((it, idx) => ({
        ...it,
        parent_id: invoiceId,
        line_order: idx + 1,
        line_total: calcLineTotal(it.quantity, it.unit_price, it.discount),
      }));

    return {
      invoice_id: invoiceId,
      invoice_number: initialInvoice?.invoice_number || '',
      invoice_date: invoiceDate,
      due_date: dueDate,
      customer_id: customerId,
      customer_name: customerName.trim(),
      customer_contact: customerContact.trim(),
      customer_email: customerEmail.trim(),
      customer_address: customerAddress.trim(),
      customer_reg_no: customerRegNo.trim(),
      reference_po: referencePo.trim(),
      currency,
      subtotal: totals.subtotal,
      overall_discount: totals.overallDiscount,
      tax_enabled: taxEnabled,
      tax_rate: totals.taxRate,
      tax_amount: totals.taxAmount,
      additional_charges: totals.additionalCharges,
      grand_total: totals.grandTotal,
      amount_paid: totals.amountPaid,
      balance_due: totals.balanceDue,
      payment_status: effectiveStatus,
      notes: notes.trim(),
      terms: terms.trim(),
      source_estimate_id: initialInvoice?.source_estimate_id || '',
      source_estimate_number: initialInvoice?.source_estimate_number || '',
      pdf_drive_file_id: initialInvoice?.pdf_drive_file_id || '',
      pdf_drive_link: initialInvoice?.pdf_drive_link || '',
      share_mode: initialInvoice?.share_mode || settings.default_share_mode || 'private',
      archived: initialInvoice?.archived || false,
      created_by: initialInvoice?.created_by || currentUser.email,
      created_at: initialInvoice?.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
      items: cleanItems,
      payments,
    };
  };

  const handleSubmit = async (openPreviewAfter: boolean) => {
    if (!customerName.trim()) {
      onNotify(t.invoiceEditor.errCustomerReq, 'error');
      return;
    }
    const validItems = items.filter((it) => it.description.trim() !== '');
    if (validItems.length === 0) {
      onNotify(t.invoiceEditor.errItemReq, 'error');
      return;
    }

    let initialPayment: InvoicePayment | null = null;
    if (isNew && addPayOpen && Number(payAmount) > 0) {
      const amt = roundMoney(Number(payAmount));
      if (amt > totals.grandTotal + 0.01) {
        onNotify(t.invoiceEditor.errPayExceedsTotal, 'error');
        return;
      }
      initialPayment = {
        payment_id: crypto.randomUUID(),
        invoice_id: invoiceId,
        invoice_number: '',
        payment_date: payDate,
        amount: amt,
        method: payMethod,
        reference: payRef.trim(),
        notes: payNotes.trim(),
        recorded_by: currentUser.email,
        created_at: new Date().toISOString(),
      };
    }

    let newCustomerRecord: Customer | null = null;
    if (!customerId && saveToCustomers) {
      const cid = crypto.randomUUID();
      newCustomerRecord = {
        customer_id: cid,
        name: customerName.trim(),
        business_name: customerName.trim(),
        customer_type: '',
        default_currency: currency || settings.default_currency || 'MVR',
        contact_number: customerContact.trim(),
        whatsapp_number: customerContact.trim(),
        email: customerEmail.trim(),
        address: customerAddress.trim(),
        registration_number: customerRegNo.trim(),
        notes: '',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    }

    try {
      setIsSaving(true);
      const invObj = buildInvoiceObject();
      if (newCustomerRecord) {
        invObj.customer_id = newCustomerRecord.customer_id;
      }
      const saved = await onSaveInvoice(invObj, isNew, initialPayment, newCustomerRecord);
      onNotify(
        t.invoiceEditor.savedToast.replace('{num}', saved.invoice_number),
        'success'
      );
      if (openPreviewAfter) {
        onPreview(saved);
      }
    } catch (err: any) {
      onNotify(err?.message || 'Failed to save invoice', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddPaymentToExisting = async () => {
    if (!initialInvoice) return;
    const amt = roundMoney(Number(payAmount));
    if (!amt || amt <= 0) {
      onNotify(t.invoiceEditor.errPayValid, 'error');
      return;
    }
    if (amt > totals.balanceDue + 0.01) {
      onNotify(t.invoiceEditor.errPayExceedsBalance, 'error');
      return;
    }

    const payment: InvoicePayment = {
      payment_id: crypto.randomUUID(),
      invoice_id: invoiceId,
      invoice_number: initialInvoice.invoice_number,
      payment_date: payDate,
      amount: amt,
      method: payMethod,
      reference: payRef.trim(),
      notes: payNotes.trim(),
      recorded_by: currentUser.email,
      created_at: new Date().toISOString(),
    };

    try {
      setIsRecordingPay(true);
      const updated = await onRecordPayment(buildInvoiceObject(), payment);
      setPayments(updated.payments);
      setPayAmount('');
      setPayRef('');
      setPayNotes('');
      setAddPayOpen(false);
      onNotify(
        t.invoiceEditor.payRecordedToast.replace('{amt}', formatMoney(amt, currency)),
        'success'
      );
    } catch (err: any) {
      onNotify(err?.message || 'Failed to record payment', 'error');
    } finally {
      setIsRecordingPay(false);
    }
  };

  const canRecordPayments = currentUser.status !== 'Disabled';

  return (
    <div className="space-y-5 sm:space-y-6 pb-32 lg:pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold text-[#0B3C5D] tracking-tight">
              {isNew
                ? t.invoiceEditor.createTitle
                : `${t.invoiceEditor.editTitle} ${initialInvoice?.invoice_number}`}
            </h1>
            <StatusLabel status={effectiveStatus} />
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 font-mono-num">
            {isNew
              ? `${t.invoiceEditor.autoAssigned} (${settings.invoice_prefix}-${new Date().getFullYear()}-XXXX)`
              : `${t.invoiceEditor.issuedLabel} ${formatDisplayDate(invoiceDate)}${
                  initialInvoice?.source_estimate_number
                    ? ` · ${t.invoiceEditor.convertedFrom} ${initialInvoice.source_estimate_number}`
                    : ''
                }`}
          </p>
        </div>

        <div className="hidden lg:flex items-center gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="btn-tactile min-h-[42px] px-4 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50"
          >
            {t.common.cancel}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => handleSubmit(false)}
            className="btn-tactile min-h-[42px] px-4 py-2 text-sm font-semibold bg-white border border-slate-300 text-[#0B3C5D] rounded-xl hover:bg-slate-50 inline-flex items-center gap-2"
          >
            <Save className="w-4 h-4 text-[#1FB5B0]" />
            <span>{isSaving ? t.common.saving : t.common.save}</span>
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => handleSubmit(true)}
            className="btn-tactile min-h-[42px] px-5 py-2 text-sm font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-xs inline-flex items-center gap-2"
          >
            <Eye className="w-4 h-4 text-[#1FB5B0]" />
            <span>{isSaving ? t.common.saving : t.common.saveAndPreviewPdf}</span>
          </button>
        </div>
      </div>

      {/* Invoice & Customer Details */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <h2 className="text-base font-semibold text-slate-900">
              {t.invoiceEditor.customerDetails}
            </h2>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
              <input
                type="text"
                placeholder={t.invoiceEditor.filterCustomers}
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                className="w-full sm:w-44 min-h-[44px] sm:min-h-[38px] px-3 sm:px-2.5 py-2 sm:py-1 text-base sm:text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <select
                value={customerId}
                onChange={(e) => handleSelectCustomer(e.target.value)}
                className="w-full sm:w-56 min-h-[44px] sm:min-h-[38px] px-3 sm:px-2.5 py-2 sm:py-1 text-base sm:text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">{t.invoiceEditor.selectCustomer}</option>
                {filteredCustomers.map((c) => (
                  <option key={c.customer_id} value={c.customer_id}>
                    {c.name}
                    {c.customer_type ? ` (${c.customer_type})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t.invoiceEditor.customerNameReq}
              </label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={t.invoiceEditor.customerPlaceholder}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t.invoiceEditor.contactNumber}
              </label>
              <input
                type="tel"
                dir="ltr"
                value={customerContact}
                onChange={(e) => setCustomerContact(e.target.value)}
                placeholder="+960 7xxxxxx"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t.common.email}
              </label>
              <input
                type="email"
                dir="ltr"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="billing@customer.com"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t.invoiceEditor.customerRegOpt}
              </label>
              <input
                type="text"
                dir="ltr"
                value={customerRegNo}
                onChange={(e) => setCustomerRegNo(e.target.value)}
                placeholder={t.invoiceEditor.regPlaceholder}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t.common.address}
            </label>
            <textarea
              rows={2}
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              placeholder={t.invoiceEditor.addressPlaceholder}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {!customerId && customerName.trim() !== '' && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2563EB] cursor-pointer">
              <input
                type="checkbox"
                checked={saveToCustomers}
                onChange={(e) => setSaveToCustomers(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300"
              />
              <UserPlus className="w-3.5 h-3.5" />
              <span>{t.invoiceEditor.saveNewCustomer}</span>
            </label>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            {t.invoiceEditor.invoiceMetadata}
          </h2>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t.invoiceEditor.invoiceDate}
            </label>
            <input
              type="date"
              dir="ltr"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t.invoiceEditor.dueDate}
            </label>
            <input
              type="date"
              dir="ltr"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t.invoiceEditor.refPo}
            </label>
            <input
              type="text"
              dir="ltr"
              value={referencePo}
              onChange={(e) => setReferencePo(e.target.value)}
              placeholder={t.invoiceEditor.refPoPlaceholder}
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t.common.currency}
            </label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono-num"
            >
              {availableCurrencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Invoice Items */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#0B3C5D]">
              {t.invoiceEditor.invoiceItems}
            </h2>
            <p className="text-xs text-slate-500">{t.invoiceEditor.itemsSub}</p>
          </div>
          <button
            type="button"
            onClick={addItemRow}
            className="btn-tactile w-full sm:w-auto min-h-[46px] sm:min-h-[40px] px-4 py-2 text-xs font-bold bg-[#1FB5B0]/15 border border-[#1FB5B0]/40 text-[#0B3C5D] rounded-xl hover:bg-[#1FB5B0]/25 inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4 text-[#0B3C5D]" strokeWidth={2.5} />
            <span>{t.common.addItem}</span>
          </button>
        </div>

        <div className="space-y-3">
          {items.map((item, idx) => (
            <div
              key={item.item_id}
              className="border border-slate-200 rounded-2xl p-3.5 bg-[#F7F5F0]/60 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-bold font-mono-num text-[#0B3C5D]/70">
                  {t.invoiceEditor.itemPrefix}
                  {idx + 1}
                </span>
                <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
                  <select
                    value={item.product_id}
                    onChange={(e) => handleSelectProduct(idx, e.target.value)}
                    className="flex-1 sm:flex-initial sm:w-56 min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 text-base sm:text-xs border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="">{t.invoiceEditor.pickSaved}</option>
                    {activeProducts.map((p) => (
                      <option key={p.product_id} value={p.product_id}>
                        {p.code ? `[${p.code}] ` : ''}
                        {p.name} ({formatMoney(p.default_price, currency)})
                      </option>
                    ))}
                  </select>
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeItemRow(idx)}
                      aria-label={`Remove item ${idx + 1}`}
                      className="btn-tactile min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center text-red-600 bg-red-50/70 hover:bg-red-100 rounded-xl shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {t.invoiceEditor.descriptionReq}
                  </label>
                  <input
                    type="text"
                    value={item.description}
                    onChange={(e) => handleItemChange(idx, { description: e.target.value })}
                    placeholder={t.invoiceEditor.descPlaceholder}
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:col-span-5 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {t.common.qty}
                    </label>
                    <input
                      type="number"
                      dir="ltr"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={item.quantity}
                      onChange={(e) =>
                        handleItemChange(idx, { quantity: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full min-h-[42px] px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-num text-end"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {t.common.unit}
                    </label>
                    <input
                      type="text"
                      value={item.unit}
                      onChange={(e) => handleItemChange(idx, { unit: e.target.value })}
                      placeholder={t.common.unit}
                      className="w-full min-h-[42px] px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {t.common.unitPrice}
                    </label>
                    <input
                      type="number"
                      dir="ltr"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={item.unit_price}
                      onChange={(e) =>
                        handleItemChange(idx, { unit_price: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full min-h-[42px] px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-num text-end"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {t.common.discount}
                    </label>
                    <input
                      type="number"
                      dir="ltr"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={item.discount}
                      onChange={(e) =>
                        handleItemChange(idx, { discount: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full min-h-[42px] px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-num text-end"
                    />
                  </div>
                </div>
                <div className="md:col-span-2 flex md:flex-col justify-between md:justify-end items-center md:items-end pt-1 md:pt-0">
                  <span className="text-[11px] font-medium text-slate-500 md:mb-1">
                    {t.common.lineTotal}
                  </span>
                  <div className="min-h-[42px] flex items-center font-mono-num font-bold text-sm text-slate-900">
                    {formatMoney(item.line_total, currency)}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Calculations & Notes + Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Notes, Terms & Payments */}
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">{t.common.notesAndTerms}</h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t.common.notes}
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.invoiceEditor.notesPlaceholder}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t.common.terms}
              </label>
              <textarea
                rows={3}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {/* Payment Recording & History */}
          {canRecordPayments && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-[#0F2744]" />
                    <span>{t.invoiceEditor.paymentsTitle}</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    {isNew ? t.invoiceEditor.paymentsNewSub : t.invoiceEditor.paymentsEditSub}
                  </p>
                </div>
                {totals.balanceDue > 0.005 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAddPayOpen((v) => !v);
                      if (!payAmount) setPayAmount(String(totals.balanceDue));
                    }}
                    className="btn-tactile w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-bold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700"
                  >
                    {addPayOpen ? t.common.close : t.invoiceEditor.recordPaymentBtn}
                  </button>
                )}
              </div>

              {addPayOpen && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t.invoiceEditor.amountLabel} ({currency})
                      </label>
                      <input
                        type="number"
                        dir="ltr"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t.invoiceEditor.paymentDate}
                      </label>
                      <input
                        type="date"
                        dir="ltr"
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t.invoiceEditor.paymentMethod}
                      </label>
                      <select
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="Bank Transfer">{translateMethod('Bank Transfer')}</option>
                        <option value="Cash">{translateMethod('Cash')}</option>
                        <option value="Card">{translateMethod('Card')}</option>
                        <option value="Other">{translateMethod('Other')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t.invoiceEditor.reference}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={payRef}
                        onChange={(e) => setPayRef(e.target.value)}
                        placeholder={t.invoiceEditor.refSlipPlaceholder}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-num"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {t.invoiceEditor.paymentNotes}
                    </label>
                    <input
                      type="text"
                      value={payNotes}
                      onChange={(e) => setPayNotes(e.target.value)}
                      placeholder={t.invoiceEditor.optionalNote}
                      className="w-full min-h-[40px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  {!isNew && (
                    <button
                      type="button"
                      disabled={isRecordingPay}
                      onClick={handleAddPaymentToExisting}
                      className="btn-tactile min-h-[44px] w-full sm:w-auto px-4 py-2 text-xs font-bold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700"
                    >
                      {isRecordingPay ? t.invoiceEditor.recording : t.invoiceEditor.savePaymentNow}
                    </button>
                  )}
                </div>
              )}

              {payments.length > 0 && (
                <div className="divide-y divide-slate-100 border-t border-slate-200 pt-2">
                  {payments.map((p) => (
                    <div key={p.payment_id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate">
                          {translateMethod(p.method)} {p.reference ? `· ${p.reference}` : ''}
                        </div>
                        <div className="text-slate-500 font-mono-num">
                          {formatDisplayDate(p.payment_date)}
                          {p.notes ? ` · ${p.notes}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="font-mono-num font-bold text-emerald-700">
                          {formatMoney(p.amount, currency)}
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const invSnapshot = buildInvoiceObject();
                              const { blob, filename } = await generatePaymentReceiptPdf(
                                invSnapshot,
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
                          className="btn-tactile min-h-[40px] sm:min-h-[32px] px-2.5 py-1 text-[11px] font-semibold border border-slate-300 rounded-lg text-[#0B3C5D] hover:bg-slate-100 inline-flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{t.common.receipt}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Summary Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3 h-fit">
          <h2 className="text-base font-semibold text-slate-900">
            {t.invoiceEditor.invoiceSummary}
          </h2>

          <div className="flex items-center justify-between text-sm py-1">
            <span className="text-slate-600">{t.common.subtotal}</span>
            <span className="font-mono-num font-semibold text-slate-900">
              {formatMoney(totals.subtotal, currency)}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 text-sm">
            <label className="text-slate-600">
              {t.common.overallDiscount} ({currency})
            </label>
            <input
              type="number"
              dir="ltr"
              inputMode="decimal"
              min="0"
              step="any"
              value={overallDiscount}
              onChange={(e) => setOverallDiscount(parseFloat(e.target.value) || 0)}
              className="w-full sm:w-36 min-h-[44px] sm:min-h-[40px] px-3 sm:px-2.5 py-2 sm:py-1.5 text-base sm:text-sm border border-slate-300 rounded-lg font-mono-num text-end"
            />
          </div>

          {(settings.tax_enabled || taxEnabled) && (
            <div className="flex items-center justify-between gap-3 text-sm pt-1">
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={taxEnabled}
                  onChange={(e) => setTaxEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300"
                />
                <span>
                  {t.invoiceEditor.applyTax
                    .replace('{label}', settings.tax_label || 'Tax')
                    .replace('{rate}', String(taxRate))}
                </span>
              </label>
              <span className="font-mono-num font-medium text-slate-900">
                {formatMoney(totals.taxAmount, currency)}
              </span>
            </div>
          )}

          {taxEnabled && settings.tax_enabled && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 text-xs text-slate-500">
              <span>{t.common.taxRate}</span>
              <input
                type="number"
                dir="ltr"
                inputMode="decimal"
                min="0"
                step="any"
                value={taxRate}
                onChange={(e) => setTaxRate(parseFloat(e.target.value) || 0)}
                className="w-full sm:w-28 min-h-[44px] sm:min-h-[36px] px-3 sm:px-2 py-2 sm:py-1 text-base sm:text-xs border border-slate-300 rounded-lg font-mono-num text-end"
              />
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 text-sm">
            <label className="text-slate-600">
              {t.common.additionalCharges} ({currency})
            </label>
            <input
              type="number"
              dir="ltr"
              inputMode="decimal"
              min="0"
              step="any"
              value={additionalCharges}
              onChange={(e) => setAdditionalCharges(parseFloat(e.target.value) || 0)}
              className="w-full sm:w-36 min-h-[44px] sm:min-h-[40px] px-3 sm:px-2.5 py-2 sm:py-1.5 text-base sm:text-sm border border-slate-300 rounded-lg font-mono-num text-end"
            />
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-base font-bold text-[#0F2744]">
            <span>{t.common.grandTotal}</span>
            <span className="font-mono-num text-lg">{formatMoney(totals.grandTotal, currency)}</span>
          </div>

          <div className="flex items-center justify-between text-sm text-emerald-700">
            <span>{t.common.amountPaid}</span>
            <span className="font-mono-num font-semibold">
              {formatMoney(
                totals.amountPaid + (isNew && addPayOpen ? Number(payAmount) || 0 : 0),
                currency
              )}
            </span>
          </div>

          <div className="p-3 bg-slate-100 rounded-xl flex items-center justify-between text-sm font-bold text-slate-900">
            <span>{t.common.balanceDue}</span>
            <span className="font-mono-num text-base">
              {formatMoney(
                Math.max(
                  0,
                  totals.balanceDue - (isNew && addPayOpen ? Number(payAmount) || 0 : 0)
                ),
                currency
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Sticky Mobile Bottom CTA Bar (docked at bottom-0 since nav bar is hidden on editors) */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-xl border-t border-slate-200 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] shadow-[0_-4px_20px_-4px_rgba(11,60,93,0.1)] space-y-2">
        <div className="flex items-center justify-between text-xs px-1">
          <span className="font-medium text-slate-500">{t.common.grandTotal}</span>
          <span className="font-mono-num font-bold text-sm text-[#0B3C5D]">
            {formatMoney(totals.grandTotal, currency)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="btn-tactile min-h-[46px] px-3.5 py-2 text-xs font-semibold border border-slate-300 rounded-xl text-slate-700 bg-white"
          >
            {t.common.cancel}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => handleSubmit(false)}
            className="btn-tactile flex-1 min-h-[46px] px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl text-[#0B3C5D] bg-white flex items-center justify-center gap-1.5"
          >
            <Save className="w-4 h-4 text-[#1FB5B0]" />
            <span>{isSaving ? t.common.saving : t.common.save}</span>
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => handleSubmit(true)}
            className="btn-tactile flex-1 min-h-[46px] px-3 py-2 text-xs font-bold rounded-xl text-[#F4EBDD] bg-[#0B3C5D] shadow-sm shadow-[#0B3C5D]/20 flex items-center justify-center gap-1.5"
          >
            <Eye className="w-4 h-4 text-[#1FB5B0]" />
            <span>{t.common.saveAndPdf}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
