export type UserRole = 'Administrator' | 'Staff';
export type UserStatus = 'Active' | 'Disabled';

export type PaymentStatus = 'Unpaid' | 'Partially Paid' | 'Paid' | 'Overdue';
export type PaymentMethod = 'Cash' | 'Bank Transfer' | 'Card' | 'Other';
export type EstimateStatus = 'Draft' | 'Sent' | 'Accepted' | 'Rejected' | 'Expired' | 'Converted to Invoice';
export type ShareMode = 'private' | 'anyoneWithLink';

export type NavSection =
  | 'dashboard'
  | 'create-invoice'
  | 'invoice-history'
  | 'create-estimate'
  | 'estimate-history'
  | 'customers'
  | 'products'
  | 'reports'
  | 'settings'
  | 'users';

export type DocumentThemeId =
  | 'classic-navy'
  | 'emerald-ledger'
  | 'modern-minimal'
  | 'royal-burgundy'
  | 'ocean-slate';

export interface CompanyProfileSlot {
  slot: 1 | 2;
  profile_id: string;
  company_name: string;
  spreadsheet_id: string;
  spreadsheet_url: string;
}

export interface CompanySettings {
  company_name: string;
  registration_number: string;
  address: string;
  contact_number: string;
  country: string;
  default_currency: string;
  additional_currencies: string[]; // e.g. ['USD', 'EUR']
  email: string;
  website: string;
  tax_registration_number: string;
  slogan: string;
  bank_name: string;
  bank_account_name: string;
  bank_account_number: string;
  bank_branch: string;
  payment_instructions: string;
  tax_enabled: boolean;
  tax_label: string;
  tax_rate: number;
  invoice_prefix: string;
  invoice_start_number: number;
  estimate_prefix: string;
  estimate_start_number: number;
  default_invoice_terms: string;
  default_estimate_terms: string;
  logo_drive_file_id: string;
  logo_data_url: string;
  seal_data_url: string;
  default_share_mode: ShareMode;
  allow_duplicate_estimate_conversion: boolean;
  invoice_theme: DocumentThemeId;
  estimate_theme: DocumentThemeId;
  updated_at: string;
  updated_by: string;
}

export interface AppUser {
  user_id: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  can_record_payments: boolean;
  created_at: string;
  updated_at: string;
  last_login: string;
}

export interface Customer {
  customer_id: string;
  name: string;
  business_name: string;
  customer_type: string;
  default_currency: string;
  contact_number: string;
  whatsapp_number: string;
  email: string;
  address: string;
  registration_number: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface ProductService {
  product_id: string;
  code: string;
  name: string;
  description: string;
  unit: string;
  default_price: number;
  status: 'Active' | 'Inactive';
  track_inventory: boolean;
  stock_qty: number;
  created_at: string;
  updated_at: string;
}

export interface LineItem {
  item_id: string;
  parent_id: string;
  line_order: number;
  product_id: string;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  discount: number;
  line_total: number;
}

export interface InvoicePayment {
  payment_id: string;
  invoice_id: string;
  invoice_number: string;
  payment_date: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  notes: string;
  recorded_by: string;
  created_at: string;
}

export interface Invoice {
  invoice_id: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  customer_id: string;
  customer_name: string;
  customer_contact: string;
  customer_email: string;
  customer_address: string;
  customer_reg_no: string;
  reference_po: string;
  currency: string;
  subtotal: number;
  overall_discount: number;
  tax_enabled: boolean;
  tax_rate: number;
  tax_amount: number;
  additional_charges: number;
  grand_total: number;
  amount_paid: number;
  balance_due: number;
  payment_status: PaymentStatus;
  notes: string;
  terms: string;
  source_estimate_id: string;
  source_estimate_number: string;
  pdf_drive_file_id: string;
  pdf_drive_link: string;
  share_mode: ShareMode;
  archived: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
  items: LineItem[];
  payments: InvoicePayment[];
}

export interface Estimate {
  estimate_id: string;
  estimate_number: string;
  estimate_date: string;
  valid_until: string;
  customer_id: string;
  customer_name: string;
  customer_contact: string;
  customer_email: string;
  customer_address: string;
  customer_reg_no: string;
  currency: string;
  subtotal: number;
  overall_discount: number;
  tax_enabled: boolean;
  tax_rate: number;
  tax_amount: number;
  additional_charges: number;
  grand_total: number;
  status: EstimateStatus;
  notes: string;
  terms: string;
  converted_invoice_id: string;
  converted_invoice_number: string;
  pdf_drive_file_id: string;
  pdf_drive_link: string;
  share_mode: ShareMode;
  archived: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
  items: LineItem[];
}

export interface DocumentCounter {
  counter_key: string;
  prefix: string;
  year: number;
  last_number: number;
  updated_at: string;
}

export interface ActivityLog {
  log_id: string;
  timestamp: string;
  user_email: string;
  user_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  entity_number: string;
  details: string;
}

export interface DatabaseState {
  spreadsheetId: string;
  spreadsheetUrl: string;
  settings: CompanySettings;
  users: AppUser[];
  customers: Customer[];
  products: ProductService[];
  invoices: Invoice[];
  estimates: Estimate[];
  counters: DocumentCounter[];
  activityLogs: ActivityLog[];
}

export type DateFilterPreset = 'today' | 'week' | 'month' | 'year' | 'all' | 'custom';
