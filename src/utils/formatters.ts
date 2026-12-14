import { DateFilterPreset, Estimate, EstimateStatus, Invoice, LineItem, PaymentStatus } from '../types';

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMoney(amount: number, currency = 'MVR'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
  return `${currency} ${formatted}`;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(baseDate: string, days: number): string {
  const dt = new Date(`${baseDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return todayISO();
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '—';
  const clean = isoDate.slice(0, 10);
  const dt = new Date(`${clean}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function calcLineTotal(quantity: number, unitPrice: number, discount: number): number {
  const q = Math.max(0, Number(quantity) || 0);
  const p = Math.max(0, Number(unitPrice) || 0);
  const d = Math.max(0, Number(discount) || 0);
  return roundMoney(Math.max(0, q * p - d));
}

export function calcDocumentTotals(params: {
  items: LineItem[];
  overallDiscount: number;
  taxEnabled: boolean;
  taxRate: number;
  additionalCharges: number;
  amountPaid?: number;
}) {
  const subtotal = roundMoney(
    params.items.reduce((sum, item) => sum + calcLineTotal(item.quantity, item.unit_price, item.discount), 0)
  );
  const overallDiscount = roundMoney(Math.max(0, Number(params.overallDiscount) || 0));
  const taxableBase = Math.max(0, roundMoney(subtotal - overallDiscount));
  const taxRate = params.taxEnabled ? Math.max(0, Number(params.taxRate) || 0) : 0;
  const taxAmount = params.taxEnabled ? roundMoney(taxableBase * (taxRate / 100)) : 0;
  const additionalCharges = roundMoney(Math.max(0, Number(params.additionalCharges) || 0));
  const grandTotal = roundMoney(Math.max(0, subtotal - overallDiscount + taxAmount + additionalCharges));
  const amountPaid = roundMoney(Math.max(0, Number(params.amountPaid) || 0));
  const balanceDue = roundMoney(Math.max(0, grandTotal - amountPaid));

  return {
    subtotal,
    overallDiscount,
    taxRate,
    taxAmount,
    additionalCharges,
    grandTotal,
    amountPaid,
    balanceDue,
  };
}

export function computeInvoiceStatus(
  grandTotal: number,
  amountPaid: number,
  dueDate: string,
  referenceDate: string = todayISO()
): PaymentStatus {
  const total = roundMoney(grandTotal);
  const paid = roundMoney(amountPaid);
  if (total > 0 && paid >= total - 0.005) {
    return 'Paid';
  }
  if (total === 0 && paid === 0) {
    return 'Paid';
  }
  if (dueDate && dueDate < referenceDate) {
    return 'Overdue';
  }
  if (paid > 0.005) {
    return 'Partially Paid';
  }
  return 'Unpaid';
}

export function computeEstimateStatus(estimate: Estimate, referenceDate: string = todayISO()): EstimateStatus {
  if (
    estimate.status === 'Converted to Invoice' ||
    estimate.status === 'Accepted' ||
    estimate.status === 'Rejected'
  ) {
    return estimate.status;
  }
  if (estimate.valid_until && estimate.valid_until < referenceDate && estimate.status === 'Sent') {
    return 'Expired';
  }
  return estimate.status;
}

export function normalizeWhatsAppNumber(raw: string): string {
  const digits = (raw || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) {
    return digits.slice(1);
  }
  if (digits.startsWith('00')) {
    return digits.slice(2);
  }
  // If 7-digit Maldives local number, prefix 960
  if (digits.length === 7) {
    return `960${digits}`;
  }
  return digits;
}

export function getDateRangeBounds(
  preset: DateFilterPreset,
  customStart: string,
  customEnd: string
): { start: string; end: string } {
  const today = todayISO();
  const now = new Date(`${today}T00:00:00`);
  if (preset === 'today') {
    return { start: today, end: today };
  }
  if (preset === 'week') {
    const day = now.getDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    const monday = new Date(now);
    monday.setDate(now.getDate() + diffToMon);
    const y = monday.getFullYear();
    const m = String(monday.getMonth() + 1).padStart(2, '0');
    const d = String(monday.getDate()).padStart(2, '0');
    return { start: `${y}-${m}-${d}`, end: today };
  }
  if (preset === 'month') {
    return { start: `${today.slice(0, 7)}-01`, end: today };
  }
  if (preset === 'year') {
    return { start: `${today.slice(0, 4)}-01-01`, end: today };
  }
  if (preset === 'custom') {
    return { start: customStart || '1900-01-01', end: customEnd || '2999-12-31' };
  }
  return { start: '1900-01-01', end: '2999-12-31' };
}

export function isDateInRange(dateStr: string, start: string, end: string): boolean {
  if (!dateStr) return false;
  const d = dateStr.slice(0, 10);
  return d >= start && d <= end;
}

export function getInvoiceEffectiveStatus(inv: Invoice): PaymentStatus {
  return computeInvoiceStatus(inv.grand_total, inv.amount_paid, inv.due_date);
}
