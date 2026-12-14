import { CompanySettings, DocumentThemeId, Estimate, Invoice } from '../types';

export interface DocumentThemeConfig {
  id: DocumentThemeId;
  name: string;
  nameDv: string;
  tagline: string;
  taglineDv: string;
  primaryHex: string;
  accentHex: string;
  surfaceHex: string;
  borderHex: string;
  primaryRgb: [number, number, number];
  accentRgb: [number, number, number];
  surfaceRgb: [number, number, number];
  altRowRgb: [number, number, number];
  headerStyle: 'clean' | 'top-stripe' | 'framed-band' | 'minimal-rule';
  solidTableHead: boolean;
}

export const DOCUMENT_THEMES: Record<DocumentThemeId, DocumentThemeConfig> = {
  'classic-navy': {
    id: 'classic-navy',
    name: 'Boli Lagoon Navy',
    nameDv: 'ބޮލީ ލެގޫން ނޭވީ',
    tagline: 'Deep navy #0B3C5D headers with lagoon-teal #1FB5B0 & ivory highlights',
    taglineDv: 'ނޭވީ ހެޑަރ އަދި ލެގޫން ޓީލް ކުލައިގެ ނަންބަރުތައް',
    primaryHex: '#0B3C5D',
    accentHex: '#1FB5B0',
    surfaceHex: '#F4EBDD',
    borderHex: '#D8CDBB',
    primaryRgb: [11, 60, 93],
    accentRgb: [31, 181, 176],
    surfaceRgb: [244, 235, 221],
    altRowRgb: [250, 247, 241],
    headerStyle: 'top-stripe',
    solidTableHead: true,
  },
  'emerald-ledger': {
    id: 'emerald-ledger',
    name: 'Emerald Ledger',
    nameDv: 'އެމެރަލްޑް ލެޖަރ',
    tagline: 'Forest green ledger framing with soft sage balance highlights',
    taglineDv: 'ފެހި ކުލައިގެ ހެޑަރ އަދި ސާފު ލެޖަރ ސްޓައިލް',
    primaryHex: '#0E3B2E',
    accentHex: '#059669',
    surfaceHex: '#ECFDF5',
    borderHex: '#A7F3D0',
    primaryRgb: [14, 59, 46],
    accentRgb: [5, 150, 105],
    surfaceRgb: [236, 253, 245],
    altRowRgb: [245, 252, 249],
    headerStyle: 'top-stripe',
    solidTableHead: true,
  },
  'modern-minimal': {
    id: 'modern-minimal',
    name: 'Modern Minimal',
    nameDv: 'މޮޑަން މިނިމަލް',
    tagline: 'Monochrome obsidian typography with fine hairline rules',
    taglineDv: 'ސާދާ ކަޅު އަދި އަޅި ކުލައިގެ މިނިމަލް ޑިޒައިން',
    primaryHex: '#111827',
    accentHex: '#475569',
    surfaceHex: '#F8FAFC',
    borderHex: '#E2E8F0',
    primaryRgb: [17, 24, 39],
    accentRgb: [71, 85, 105],
    surfaceRgb: [248, 250, 252],
    altRowRgb: [250, 250, 250],
    headerStyle: 'minimal-rule',
    solidTableHead: false,
  },
  'royal-burgundy': {
    id: 'royal-burgundy',
    name: 'Executive Burgundy',
    nameDv: 'އެގްޒެކެޓިވް ބާގަންޑީ',
    tagline: 'Rich burgundy header band paired with warm amber accents',
    taglineDv: 'ބާގަންޑީ ހެޑަރ ބޭންޑް އަދި ރަން ކުލައިގެ ތަފްޞީލު',
    primaryHex: '#581C3C',
    accentHex: '#B45309',
    surfaceHex: '#FDF8F6',
    borderHex: '#E7D5CD',
    primaryRgb: [88, 28, 60],
    accentRgb: [180, 83, 9],
    surfaceRgb: [253, 248, 246],
    altRowRgb: [252, 249, 247],
    headerStyle: 'framed-band',
    solidTableHead: true,
  },
  'ocean-slate': {
    id: 'ocean-slate',
    name: 'Ocean Slate',
    nameDv: 'އޯޝަން ސްލޭޓް',
    tagline: 'Deep coastal teal header stripe with crisp sky blue focus',
    taglineDv: 'ނޫ ފެހި ކުލައިގެ ޓޮޕް ބާ އަދި ސާފު ސްލޭޓް ލޭއައުޓް',
    primaryHex: '#0F4C5C',
    accentHex: '#0284C7',
    surfaceHex: '#F0F9FF',
    borderHex: '#BAE6FD',
    primaryRgb: [15, 76, 92],
    accentRgb: [2, 132, 199],
    surfaceRgb: [240, 249, 255],
    altRowRgb: [246, 251, 254],
    headerStyle: 'top-stripe',
    solidTableHead: true,
  },
};

export const DOCUMENT_THEME_LIST: DocumentThemeConfig[] = Object.values(DOCUMENT_THEMES);

export function getDocumentTheme(id?: string): DocumentThemeConfig {
  if (id && id in DOCUMENT_THEMES) {
    return DOCUMENT_THEMES[id as DocumentThemeId];
  }
  return DOCUMENT_THEMES['classic-navy'];
}

export function buildSampleInvoice(settings: CompanySettings): Invoice {
  const currency = settings.default_currency || 'MVR';
  const taxRate = settings.tax_enabled ? settings.tax_rate || 8 : 8;
  const subtotal = 14500;
  const taxAmount = settings.tax_enabled ? Math.round(subtotal * (taxRate / 100) * 100) / 100 : 0;
  const grandTotal = subtotal + taxAmount;
  const amountPaid = 5000;

  return {
    invoice_id: 'sample-invoice-preview',
    invoice_number: `${settings.invoice_prefix || 'INV'}-2026-0042`,
    invoice_date: '2026-12-10',
    due_date: '2026-12-24',
    customer_id: 'sample-cust',
    customer_name: 'Island Harbour Logistics',
    customer_contact: '+960 332-4410',
    customer_email: 'accounts@islandharbour.mv',
    customer_address: 'Orchid Magu, Male 20212, Maldives',
    customer_reg_no: 'C-0814/2021',
    reference_po: 'PO-9084',
    currency,
    subtotal,
    overall_discount: 0,
    tax_enabled: settings.tax_enabled,
    tax_rate: taxRate,
    tax_amount: taxAmount,
    additional_charges: 0,
    grand_total: grandTotal,
    amount_paid: amountPaid,
    balance_due: grandTotal - amountPaid,
    payment_status: 'Partially Paid',
    notes: 'Monthly bookkeeping and financial review completed.',
    terms:
      settings.default_invoice_terms ||
      'Payment is due within 14 days to the nominated bank account.',
    source_estimate_id: '',
    source_estimate_number: 'EST-2026-0018',
    pdf_drive_file_id: '',
    pdf_drive_link: '',
    share_mode: 'private',
    archived: false,
    created_by: 'owner@boli.app',
    created_at: '2026-12-10T09:00:00Z',
    updated_at: '2026-12-10T09:00:00Z',
    items: [
      {
        item_id: 's-item-1',
        parent_id: 'sample-invoice-preview',
        line_order: 1,
        product_id: '',
        description: 'Monthly Bookkeeping & Ledger Setup',
        quantity: 1,
        unit: 'Package',
        unit_price: 8500,
        discount: 0,
        line_total: 8500,
      },
      {
        item_id: 's-item-2',
        parent_id: 'sample-invoice-preview',
        line_order: 2,
        product_id: '',
        description: 'Quarterly Financial Audit & Tax Filing',
        quantity: 2,
        unit: 'Session',
        unit_price: 3000,
        discount: 0,
        line_total: 6000,
      },
    ],
    payments: [],
  };
}

export function buildSampleEstimate(settings: CompanySettings): Estimate {
  const currency = settings.default_currency || 'MVR';
  const taxRate = settings.tax_enabled ? settings.tax_rate || 8 : 8;
  const subtotal = 24000;
  const taxAmount = settings.tax_enabled ? Math.round(subtotal * (taxRate / 100) * 100) / 100 : 0;
  const grandTotal = subtotal + taxAmount;

  return {
    estimate_id: 'sample-estimate-preview',
    estimate_number: `${settings.estimate_prefix || 'EST'}-2026-0019`,
    estimate_date: '2026-12-12',
    valid_until: '2026-12-26',
    customer_id: 'sample-cust',
    customer_name: 'Coral Reef Hospitality Group',
    customer_contact: '+960 660-8820',
    customer_email: 'procurement@coralreef.mv',
    customer_address: 'Baa Atoll, Maldives',
    customer_reg_no: 'C-1192/2020',
    currency,
    subtotal,
    overall_discount: 0,
    tax_enabled: settings.tax_enabled,
    tax_rate: taxRate,
    tax_amount: taxAmount,
    additional_charges: 0,
    grand_total: grandTotal,
    status: 'Sent',
    notes: 'Includes site inspection and onboarding support.',
    terms:
      settings.default_estimate_terms ||
      'This quotation is valid for 14 days from the date of issue.',
    converted_invoice_id: '',
    converted_invoice_number: '',
    pdf_drive_file_id: '',
    pdf_drive_link: '',
    share_mode: 'private',
    archived: false,
    created_by: 'owner@boli.app',
    created_at: '2026-12-12T10:00:00Z',
    updated_at: '2026-12-12T10:00:00Z',
    items: [
      {
        item_id: 'se-item-1',
        parent_id: 'sample-estimate-preview',
        line_order: 1,
        product_id: '',
        description: 'Annual Accounting & Inventory Retainer',
        quantity: 12,
        unit: 'Month',
        unit_price: 1500,
        discount: 0,
        line_total: 18000,
      },
      {
        item_id: 'se-item-2',
        parent_id: 'sample-estimate-preview',
        line_order: 2,
        product_id: '',
        description: 'Staff Training & System Migration',
        quantity: 4,
        unit: 'Hours',
        unit_price: 1500,
        discount: 0,
        line_total: 6000,
      },
    ],
  };
}
