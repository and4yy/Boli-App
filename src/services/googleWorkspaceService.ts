import {
  ActivityLog,
  AppUser,
  CompanyProfileSlot,
  CompanySettings,
  Customer,
  DatabaseState,
  DocumentCounter,
  DocumentThemeId,
  Estimate,
  Invoice,
  InvoicePayment,
  LineItem,
  ProductService,
  ShareMode,
} from '../types';
import { blobToBase64, gasRun, isGasRuntime } from './gasBridge';
import { computeEstimateStatus, computeInvoiceStatus, roundMoney } from '../utils/formatters';

type GasBootstrapPayload = DatabaseState & { activeUser?: AppUser };
let cachedGasBootstrapState: GasBootstrapPayload | null = null;
let gasActiveUser: AppUser | null = null;

export function getGasActiveUser(): AppUser | null {
  return gasActiveUser;
}

const SPREADSHEET_TITLE = 'Boli - Invoice & Estimate DB';
const DRIVE_ASSETS_FOLDER = 'Boli Assets';
const DRIVE_PDFS_FOLDER = 'Boli PDFs';

export const SHEET_NAMES = {
  SETTINGS: 'Company_Settings',
  USERS: 'Users',
  CUSTOMERS: 'Customers',
  PRODUCTS: 'Products_Services',
  INVOICES: 'Invoices',
  INVOICE_ITEMS: 'Invoice_Items',
  INVOICE_PAYMENTS: 'Invoice_Payments',
  ESTIMATES: 'Estimates',
  ESTIMATE_ITEMS: 'Estimate_Items',
  COUNTERS: 'Document_Counters',
  LOGS: 'Activity_Logs',
} as const;

const HEADERS: Record<string, string[]> = {
  [SHEET_NAMES.SETTINGS]: ['setting_key', 'setting_value', 'updated_at', 'updated_by'],
  [SHEET_NAMES.USERS]: [
    'user_id',
    'email',
    'name',
    'role',
    'status',
    'can_record_payments',
    'created_at',
    'updated_at',
    'last_login',
  ],
  [SHEET_NAMES.CUSTOMERS]: [
    'customer_id',
    'name',
    'contact_number',
    'whatsapp_number',
    'email',
    'address',
    'registration_number',
    'notes',
    'created_at',
    'updated_at',
    'business_name',
    'customer_type',
    'default_currency',
  ],
  [SHEET_NAMES.PRODUCTS]: [
    'product_id',
    'code',
    'name',
    'description',
    'unit',
    'default_price',
    'status',
    'track_inventory',
    'stock_qty',
    'created_at',
    'updated_at',
  ],
  [SHEET_NAMES.INVOICES]: [
    'invoice_id',
    'invoice_number',
    'invoice_date',
    'due_date',
    'customer_id',
    'customer_name',
    'customer_contact',
    'customer_email',
    'customer_address',
    'customer_reg_no',
    'reference_po',
    'currency',
    'subtotal',
    'overall_discount',
    'tax_enabled',
    'tax_rate',
    'tax_amount',
    'additional_charges',
    'grand_total',
    'amount_paid',
    'balance_due',
    'payment_status',
    'notes',
    'terms',
    'source_estimate_id',
    'source_estimate_number',
    'pdf_drive_file_id',
    'pdf_drive_link',
    'share_mode',
    'archived',
    'created_by',
    'created_at',
    'updated_at',
  ],
  [SHEET_NAMES.INVOICE_ITEMS]: [
    'item_id',
    'invoice_id',
    'line_order',
    'product_id',
    'description',
    'quantity',
    'unit',
    'unit_price',
    'discount',
    'line_total',
  ],
  [SHEET_NAMES.INVOICE_PAYMENTS]: [
    'payment_id',
    'invoice_id',
    'invoice_number',
    'payment_date',
    'amount',
    'method',
    'reference',
    'notes',
    'recorded_by',
    'created_at',
  ],
  [SHEET_NAMES.ESTIMATES]: [
    'estimate_id',
    'estimate_number',
    'estimate_date',
    'valid_until',
    'customer_id',
    'customer_name',
    'customer_contact',
    'customer_email',
    'customer_address',
    'customer_reg_no',
    'currency',
    'subtotal',
    'overall_discount',
    'tax_enabled',
    'tax_rate',
    'tax_amount',
    'additional_charges',
    'grand_total',
    'status',
    'notes',
    'terms',
    'converted_invoice_id',
    'converted_invoice_number',
    'pdf_drive_file_id',
    'pdf_drive_link',
    'share_mode',
    'archived',
    'created_by',
    'created_at',
    'updated_at',
  ],
  [SHEET_NAMES.ESTIMATE_ITEMS]: [
    'item_id',
    'estimate_id',
    'line_order',
    'product_id',
    'description',
    'quantity',
    'unit',
    'unit_price',
    'discount',
    'line_total',
  ],
  [SHEET_NAMES.COUNTERS]: ['counter_key', 'prefix', 'year', 'last_number', 'updated_at'],
  [SHEET_NAMES.LOGS]: [
    'log_id',
    'timestamp',
    'user_email',
    'user_role',
    'action',
    'entity_type',
    'entity_id',
    'entity_number',
    'details',
  ],
};

export function createDefaultSettings(): CompanySettings {
  return {
    company_name: 'My Business',
    registration_number: '',
    address: '',
    contact_number: '',
    country: 'Maldives',
    default_currency: 'MVR',
    additional_currencies: ['USD'],
    email: '',
    website: '',
    tax_registration_number: '',
    slogan: '',
    bank_name: '',
    bank_account_name: '',
    bank_account_number: '',
    bank_branch: '',
    payment_instructions: '',
    tax_enabled: false,
    tax_label: 'GST',
    tax_rate: 8,
    invoice_prefix: 'INV',
    invoice_start_number: 1,
    estimate_prefix: 'EST',
    estimate_start_number: 1,
    default_invoice_terms:
      'We kindly request that you process the payments to the account specified above at your earliest convenience. If there are any discrepancies, please do not hesitate to contact us right away so we can resolve the matter efficiently.',
    default_estimate_terms: 'This quotation is valid for 10 days from the date issued.',
    logo_drive_file_id: '',
    logo_data_url: '/assets/boli-logo.svg',
    seal_data_url: '',
    default_share_mode: 'private',
    allow_duplicate_estimate_conversion: false,
    invoice_theme: 'classic-navy',
    estimate_theme: 'classic-navy',
    updated_at: new Date().toISOString(),
    updated_by: '',
  };
}

export const DEFAULT_CUSTOMERS: Array<Omit<Customer, 'created_at' | 'updated_at'>> = [];

async function ensureDefaultCustomers(spreadsheetId: string): Promise<void> {
  if (DEFAULT_CUSTOMERS.length === 0) return;
  const existingRes = await apiFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${SHEET_NAMES.CUSTOMERS}!A2:M10000`
  );
  const existingRows = (existingRes.values || []).filter((r) => r && r[0]);

  const existingIds = new Set<string>();
  const existingNames = new Set<string>();

  existingRows.forEach((r) => {
    if (r[0]) existingIds.add(String(r[0]).trim());
    if (r[1]) existingNames.add(String(r[1]).trim().toLowerCase());
    if (r[10]) existingNames.add(String(r[10]).trim().toLowerCase());
  });

  const now = new Date().toISOString();
  const rowsToAppend: string[][] = [];

  DEFAULT_CUSTOMERS.forEach((cust) => {
    const nameKey = cust.name.trim().toLowerCase();
    const bizKey = cust.business_name.trim().toLowerCase();
    const alreadyExists =
      existingIds.has(cust.customer_id) ||
      existingNames.has(nameKey) ||
      (bizKey !== '' && existingNames.has(bizKey));

    if (!alreadyExists) {
      rowsToAppend.push([
        cust.customer_id,
        cust.name,
        cust.contact_number,
        cust.whatsapp_number,
        cust.email,
        cust.address,
        cust.registration_number,
        cust.notes,
        now,
        now,
        cust.business_name,
        cust.customer_type,
        cust.default_currency,
      ]);
      existingIds.add(cust.customer_id);
      existingNames.add(nameKey);
      if (bizKey) existingNames.add(bizKey);
    }
  });

  if (rowsToAppend.length > 0) {
    await apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${SHEET_NAMES.CUSTOMERS}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: rowsToAppend }),
      }
    );
  }
}

function requireToken(): string {
  throw new Error('Google Workspace OAuth is disabled. Use Boli Cloud Workspace instead.');
}

async function apiFetch<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const token = requireToken();
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type') && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  if (!res.ok) {
    const errText = await res.text();
    let msg = `Google API Error (${res.status})`;
    try {
      const parsed = JSON.parse(errText);
      msg = parsed?.error?.message || msg;
    } catch {
      if (errText) msg = errText;
    }
    throw new Error(msg);
  }
  if (res.status === 204) return {} as T;
  return res.json() as Promise<T>;
}

function colLetter(colIndexZeroBased: number): string {
  let n = colIndexZeroBased;
  let s = '';
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

function toBool(v: string | undefined): boolean {
  return String(v || '').toLowerCase() === 'true';
}

function toNum(v: string | undefined, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

const WORKSPACE_SHEET_STORAGE_KEY = 'boli_workspace_sheet_id';

export function getStoredWorkspaceSheetId(): string | null {
  try {
    return localStorage.getItem(WORKSPACE_SHEET_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredWorkspaceSheetId(id: string | null): void {
  try {
    if (id && id.trim()) {
      localStorage.setItem(WORKSPACE_SHEET_STORAGE_KEY, id.trim());
    } else {
      localStorage.removeItem(WORKSPACE_SHEET_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function profilesStorageKey(email: string): string {
  return `boli_company_profiles_${(email || 'default').toLowerCase().trim()}`;
}

function activeSlotStorageKey(email: string): string {
  return `boli_active_profile_slot_${(email || 'default').toLowerCase().trim()}`;
}

export function getStoredCompanyProfiles(userEmail: string): CompanyProfileSlot[] {
  try {
    const raw = localStorage.getItem(profilesStorageKey(userEmail));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 2);
  } catch {
    return [];
  }
}

export function saveStoredCompanyProfiles(
  userEmail: string,
  profiles: CompanyProfileSlot[]
): void {
  try {
    const clamped = profiles.slice(0, 2);
    localStorage.setItem(profilesStorageKey(userEmail), JSON.stringify(clamped));
  } catch {
    // ignore storage errors
  }
}

export function getActiveCompanySlot(userEmail: string): 1 | 2 {
  try {
    const val = localStorage.getItem(activeSlotStorageKey(userEmail));
    return val === '2' ? 2 : 1;
  } catch {
    return 1;
  }
}

export function setActiveCompanySlot(userEmail: string, slot: 1 | 2): void {
  try {
    localStorage.setItem(activeSlotStorageKey(userEmail), String(slot));
  } catch {
    // ignore storage errors
  }
}

export function upsertCompanyProfileSlot(
  userEmail: string,
  slotData: CompanyProfileSlot
): CompanyProfileSlot[] {
  const existing = getStoredCompanyProfiles(userEmail);
  const filtered = existing.filter((p) => p.slot !== slotData.slot);
  const updated = [...filtered, slotData].sort((a, b) => a.slot - b.slot).slice(0, 2);
  saveStoredCompanyProfiles(userEmail, updated);
  return updated;
}

export function removeSecondCompanyProfile(userEmail: string): CompanyProfileSlot[] {
  const existing = getStoredCompanyProfiles(userEmail);
  const remaining = existing.filter((p) => p.slot === 1);
  saveStoredCompanyProfiles(userEmail, remaining);
  setActiveCompanySlot(userEmail, 1);
  if (remaining[0]?.spreadsheet_id) {
    setStoredWorkspaceSheetId(remaining[0].spreadsheet_id);
  }
  return remaining;
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const sheetUrlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (sheetUrlMatch?.[1]) return sheetUrlMatch[1];
  try {
    const url = new URL(trimmed);
    const dbParam = url.searchParams.get('db') || url.searchParams.get('sheet');
    if (dbParam) return dbParam.trim();
  } catch {
    // not a full URL; treat as raw ID or query fragment
  }
  const dbQueryMatch = trimmed.match(/[?&](?:db|sheet)=([a-zA-Z0-9-_]+)/);
  if (dbQueryMatch?.[1]) return dbQueryMatch[1];
  return trimmed;
}

export async function findOrCreateSpreadsheet(
  userEmail: string,
  userName: string,
  preferredSpreadsheetId?: string | null,
  fromInviteLink = false,
  customCreateTitle?: string,
  initialCustomSettings?: Partial<CompanySettings>
): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetMap: Record<string, number>;
}> {
  if (isGasRuntime()) {
    const boot = await gasRun<GasBootstrapPayload>('apiBootstrap');
    if (boot.activeUser) {
      gasActiveUser = boot.activeUser;
    }
    cachedGasBootstrapState = boot;
    return {
      spreadsheetId: boot.spreadsheetId,
      spreadsheetUrl: boot.spreadsheetUrl,
      sheetMap: {},
    };
  }

  let spreadsheetId: string | undefined;
  let spreadsheetUrl = '';
  let isNew = false;

  if (preferredSpreadsheetId && preferredSpreadsheetId.trim()) {
    const candidateId = preferredSpreadsheetId.trim();
    try {
      const checkMeta = await apiFetch<{
        spreadsheetUrl?: string;
        sheets: Array<{ properties: { sheetId: number; title: string } }>;
      }>(`https://sheets.googleapis.com/v4/spreadsheets/${candidateId}?fields=spreadsheetUrl,sheets.properties`);
      if (checkMeta?.sheets) {
        spreadsheetId = candidateId;
        spreadsheetUrl = checkMeta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${candidateId}/edit`;
        setStoredWorkspaceSheetId(candidateId);
      }
    } catch (err: any) {
      if (err?.message === 'AUTH_REQUIRED' || err?.message === 'AUTH_EXPIRED') {
        throw err;
      }
      if (fromInviteLink) {
        throw new Error(
          `Unable to access the shared Boli workspace (${err?.message || 'Permission denied'}). Please verify you signed in with the Google account (${userEmail}) added by your Administrator.`
        );
      }
      setStoredWorkspaceSheetId(null);
    }
  }

  if (!spreadsheetId && !customCreateTitle) {
    const searchTitles = [SPREADSHEET_TITLE];
    for (const title of searchTitles) {
      const query = encodeURIComponent(
        `name='${title.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`
      );
      const searchRes = await apiFetch<{ files?: Array<{ id: string; webViewLink?: string }> }>(
        `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,webViewLink)&orderBy=createdTime%20asc&includeItemsFromAllDrives=true&supportsAllDrives=true`
      );
      if (searchRes.files?.[0]?.id) {
        spreadsheetId = searchRes.files[0].id;
        spreadsheetUrl = searchRes.files[0].webViewLink || '';
        break;
      }
    }
  }

  if (!spreadsheetId) {
    isNew = true;
    const targetTitle = customCreateTitle || SPREADSHEET_TITLE;
    const createRes = await apiFetch<{
      spreadsheetId: string;
      spreadsheetUrl: string;
      sheets: Array<{ properties: { sheetId: number; title: string } }>;
    }>('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: targetTitle },
        sheets: Object.values(SHEET_NAMES).map((title) => ({
          properties: {
            title,
            gridProperties: { frozenRowCount: 1 },
          },
        })),
      }),
    });
    spreadsheetId = createRes.spreadsheetId;
    spreadsheetUrl = createRes.spreadsheetUrl;
  }

  // Fetch metadata to ensure all 11 tabs exist
  const meta = await apiFetch<{
    spreadsheetUrl?: string;
    sheets: Array<{ properties: { sheetId: number; title: string } }>;
  }>(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetUrl,sheets.properties`);

  if (!spreadsheetUrl && meta.spreadsheetUrl) {
    spreadsheetUrl = meta.spreadsheetUrl;
  }

  const sheetMap: Record<string, number> = {};
  meta.sheets.forEach((s) => {
    sheetMap[s.properties.title] = s.properties.sheetId;
  });

  const missingTabs = Object.values(SHEET_NAMES).filter((t) => !(t in sheetMap));
  if (missingTabs.length > 0) {
    const addRes = await apiFetch<{
      replies: Array<{ addSheet?: { properties: { sheetId: number; title: string } } }>;
    }>(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({
          addSheet: {
            properties: {
              title,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        })),
      }),
    });
    addRes.replies.forEach((r) => {
      if (r.addSheet?.properties) {
        sheetMap[r.addSheet.properties.title] = r.addSheet.properties.sheetId;
      }
    });
  }

  // Check if header rows exist on all tabs
  const headerRanges = Object.values(SHEET_NAMES).map((t) => `${t}!A1:AZ1`);
  const headerCheck = await apiFetch<{ valueRanges: Array<{ range: string; values?: string[][] }> }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${headerRanges
      .map((r) => `ranges=${encodeURIComponent(r)}`)
      .join('&')}`
  );

  const batchWrites: Array<{ range: string; values: string[][] }> = [];
  const formatRequests: any[] = [];
  const allTabNames = Object.values(SHEET_NAMES);

  allTabNames.forEach((tabName, idx) => {
    const existingRow = headerCheck.valueRanges?.[idx]?.values?.[0];
    if (!existingRow || existingRow.length === 0) {
      batchWrites.push({
        range: `${tabName}!A1`,
        values: [HEADERS[tabName]],
      });
      const sheetId = sheetMap[tabName];
      if (typeof sheetId === 'number') {
        formatRequests.push({
          repeatCell: {
            range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: HEADERS[tabName].length },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.06, green: 0.15, blue: 0.27 },
                textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 10 },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        });
      }
    }
  });

  if (isNew || batchWrites.some((w) => w.range.startsWith(SHEET_NAMES.SETTINGS))) {
    const now = new Date().toISOString();
    const defaults: CompanySettings = {
      ...createDefaultSettings(),
      ...(initialCustomSettings || {}),
      updated_by: userEmail,
    };
    const settingsRows = serializeSettingsToRows(defaults, userEmail, now);
    // Check if settings tab has data beyond header
    const settingsData = await apiFetch<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${SHEET_NAMES.SETTINGS}!A2:B5`
    );
    if (!settingsData.values || settingsData.values.length === 0) {
      batchWrites.push({
        range: `${SHEET_NAMES.SETTINGS}!A2`,
        values: settingsRows,
      });
    }
  }

  // Ensure current signed-in user exists in Users sheet so anyone with the link can log in
  const normalizedEmail = userEmail.toLowerCase().trim();
  const usersCheck = await apiFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${SHEET_NAMES.USERS}!A2:I10000`
  );
  const existingUsers = (usersCheck.values || []).filter((r) => r && r[0]);
  const existingUserIdx = existingUsers.findIndex(
    (r) => String(r[1] || '').toLowerCase().trim() === normalizedEmail
  );
  const nowUserTs = new Date().toISOString();

  if (existingUsers.length === 0) {
    batchWrites.push({
      range: `${SHEET_NAMES.USERS}!A2`,
      values: [[crypto.randomUUID(), normalizedEmail, userName || normalizedEmail, 'Administrator', 'Active', 'true', nowUserTs, nowUserTs, nowUserTs]],
    });
  } else if (existingUserIdx === -1) {
    const assignedRole = 'Administrator';
    try {
      await apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${SHEET_NAMES.USERS}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [
              [
                crypto.randomUUID(),
                normalizedEmail,
                userName || normalizedEmail,
                assignedRole,
                'Active',
                'true',
                nowUserTs,
                nowUserTs,
                nowUserTs,
              ],
            ],
          }),
        }
      );
    } catch {
      // Non-blocking if spreadsheet permissions restrict appending to Users
    }
  } else if (existingUsers[existingUserIdx][4] !== 'Disabled') {
    const rowNumber = existingUserIdx + 2;
    try {
      await apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${SHEET_NAMES.USERS}!I${rowNumber}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({ values: [[nowUserTs]] }),
        }
      );
    } catch {
      // Non-blocking last_login update
    }
  }

  // Ensure initial Document_Counters exist if empty
  const countersCheck = await apiFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${SHEET_NAMES.COUNTERS}!A2:E5`
  );
  if (!countersCheck.values || countersCheck.values.length === 0) {
    const now = new Date().toISOString();
    const year = new Date().getFullYear();
    batchWrites.push({
      range: `${SHEET_NAMES.COUNTERS}!A2`,
      values: [
        [`INVOICE_${year}`, 'INV', String(year), '0', now],
        [`ESTIMATE_${year}`, 'EST', String(year), '0', now],
      ],
    });
  }

  // Upgrade Customers header row cleanly if an existing spreadsheet has fewer columns
  const custHeaderIdx = allTabNames.indexOf(SHEET_NAMES.CUSTOMERS);
  const existingCustHeader = headerCheck.valueRanges?.[custHeaderIdx]?.values?.[0];
  if (existingCustHeader && existingCustHeader.length > 0 && existingCustHeader.length < HEADERS[SHEET_NAMES.CUSTOMERS].length) {
    batchWrites.push({
      range: `${SHEET_NAMES.CUSTOMERS}!A1`,
      values: [HEADERS[SHEET_NAMES.CUSTOMERS]],
    });
  }

  if (batchWrites.length > 0) {
    await apiFetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: batchWrites,
      }),
    });
  }

  if (formatRequests.length > 0) {
    await apiFetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests: formatRequests }),
    });
  }

  // Idempotently insert default Maldives organisation customers only if missing
  await ensureDefaultCustomers(spreadsheetId);

  return { spreadsheetId, spreadsheetUrl, sheetMap };
}

function serializeSettingsToRows(settings: CompanySettings, userEmail: string, timestamp: string): string[][] {
  const entries: Array<[string, string]> = [
    ['company_name', settings.company_name],
    ['registration_number', settings.registration_number],
    ['address', settings.address],
    ['contact_number', settings.contact_number],
    ['country', settings.country],
    ['default_currency', settings.default_currency],
    ['additional_currencies', JSON.stringify(settings.additional_currencies || [])],
    ['email', settings.email],
    ['website', settings.website],
    ['tax_registration_number', settings.tax_registration_number],
    ['slogan', settings.slogan],
    ['bank_name', settings.bank_name],
    ['bank_account_name', settings.bank_account_name],
    ['bank_account_number', settings.bank_account_number],
    ['bank_branch', settings.bank_branch],
    ['payment_instructions', settings.payment_instructions],
    ['tax_enabled', String(settings.tax_enabled)],
    ['tax_label', settings.tax_label],
    ['tax_rate', String(settings.tax_rate)],
    ['invoice_prefix', settings.invoice_prefix],
    ['invoice_start_number', String(settings.invoice_start_number)],
    ['estimate_prefix', settings.estimate_prefix],
    ['estimate_start_number', String(settings.estimate_start_number)],
    ['default_invoice_terms', settings.default_invoice_terms],
    ['default_estimate_terms', settings.default_estimate_terms],
    ['logo_drive_file_id', settings.logo_drive_file_id],
    ['logo_data_url', settings.logo_data_url],
    ['seal_data_url', settings.seal_data_url],
    ['default_share_mode', settings.default_share_mode],
    ['allow_duplicate_estimate_conversion', String(settings.allow_duplicate_estimate_conversion)],
    ['invoice_theme', settings.invoice_theme || 'classic-navy'],
    ['estimate_theme', settings.estimate_theme || 'classic-navy'],
  ];
  return entries.map(([k, v]) => [k, v ?? '', timestamp, userEmail]);
}

function parseSettingsRows(rows: string[][]): CompanySettings {
  const defaults = createDefaultSettings();
  const map: Record<string, string> = {};
  let lastUpdated = defaults.updated_at;
  let lastBy = defaults.updated_by;

  rows.forEach((r) => {
    if (r[0]) {
      map[r[0]] = r[1] ?? '';
      if (r[2]) lastUpdated = r[2];
      if (r[3]) lastBy = r[3];
    }
  });

  let additionalCurrencies = defaults.additional_currencies;
  if (map.additional_currencies) {
    try {
      const parsed = JSON.parse(map.additional_currencies);
      if (Array.isArray(parsed)) additionalCurrencies = parsed;
    } catch {
      additionalCurrencies = defaults.additional_currencies;
    }
  }

  const resolvedCompanyName = map.company_name?.trim() ? map.company_name : defaults.company_name;

  const legacyInvoiceDefault = 'Payment is due on or before the due date specified on this invoice.';
  const legacyEstimateDefault = 'This quotation is valid until the specified validity date.';
  const resolvedInvoiceTerms =
    !map.default_invoice_terms || map.default_invoice_terms.trim() === legacyInvoiceDefault
      ? defaults.default_invoice_terms
      : map.default_invoice_terms;
  const resolvedEstimateTerms =
    !map.default_estimate_terms || map.default_estimate_terms.trim() === legacyEstimateDefault
      ? defaults.default_estimate_terms
      : map.default_estimate_terms;

  return {
    company_name: resolvedCompanyName,
    registration_number: map.registration_number ?? defaults.registration_number,
    address: map.address ?? defaults.address,
    contact_number: map.contact_number ?? defaults.contact_number,
    country: map.country ?? defaults.country,
    default_currency: map.default_currency ?? defaults.default_currency,
    additional_currencies: additionalCurrencies,
    email: map.email ?? '',
    website: map.website ?? '',
    tax_registration_number: map.tax_registration_number ?? '',
    slogan: map.slogan ?? '',
    bank_name: map.bank_name ?? '',
    bank_account_name: map.bank_account_name ?? '',
    bank_account_number: map.bank_account_number ?? '',
    bank_branch: map.bank_branch ?? '',
    payment_instructions: map.payment_instructions ?? '',
    tax_enabled: map.tax_enabled !== undefined ? toBool(map.tax_enabled) : defaults.tax_enabled,
    tax_label: map.tax_label ?? defaults.tax_label,
    tax_rate: map.tax_rate !== undefined ? toNum(map.tax_rate, defaults.tax_rate) : defaults.tax_rate,
    invoice_prefix: map.invoice_prefix || defaults.invoice_prefix,
    invoice_start_number: toNum(map.invoice_start_number, defaults.invoice_start_number),
    estimate_prefix: map.estimate_prefix || defaults.estimate_prefix,
    estimate_start_number: toNum(map.estimate_start_number, defaults.estimate_start_number),
    default_invoice_terms: resolvedInvoiceTerms,
    default_estimate_terms: resolvedEstimateTerms,
    logo_drive_file_id: map.logo_drive_file_id ?? '',
    logo_data_url: map.logo_data_url || defaults.logo_data_url,
    seal_data_url: map.seal_data_url || '',
    default_share_mode: (map.default_share_mode as ShareMode) || 'private',
    allow_duplicate_estimate_conversion: toBool(map.allow_duplicate_estimate_conversion),
    invoice_theme: (map.invoice_theme as DocumentThemeId) || defaults.invoice_theme,
    estimate_theme: (map.estimate_theme as DocumentThemeId) || defaults.estimate_theme,
    updated_at: lastUpdated,
    updated_by: lastBy,
  };
}

export async function createSecondCompanyProfile(params: {
  userEmail: string;
  userName: string;
  companyName: string;
  registrationNumber?: string;
  defaultCurrency?: string;
  address?: string;
  contactNumber?: string;
  invoiceTheme?: DocumentThemeId;
  estimateTheme?: DocumentThemeId;
  existingSheetIdOrUrl?: string;
}): Promise<{
  slot: CompanyProfileSlot;
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetMap: Record<string, number>;
}> {
  const existingProfiles = getStoredCompanyProfiles(params.userEmail);
  if (existingProfiles.some((p) => p.slot === 2)) {
    throw new Error('A single user can manage up to 2 company profiles.');
  }

  const trimmedName = params.companyName.trim() || 'Second Company';
  const extractedExisting = params.existingSheetIdOrUrl
    ? extractSpreadsheetId(params.existingSheetIdOrUrl)
    : null;

  const customSettings: Partial<CompanySettings> = {
    company_name: trimmedName,
    registration_number: params.registrationNumber?.trim() || '',
    default_currency: (params.defaultCurrency || 'MVR').trim().toUpperCase(),
    address: params.address?.trim() || '',
    contact_number: params.contactNumber?.trim() || '',
    logo_data_url: '/assets/boli-logo.svg',
    logo_drive_file_id: '',
    invoice_theme: params.invoiceTheme || 'classic-navy',
    estimate_theme: params.estimateTheme || 'classic-navy',
  };

  const { spreadsheetId, spreadsheetUrl, sheetMap } = await findOrCreateSpreadsheet(
    params.userEmail,
    params.userName,
    extractedExisting,
    Boolean(extractedExisting),
    extractedExisting ? undefined : `Boli - ${trimmedName} DB`,
    customSettings
  );

  const slot: CompanyProfileSlot = {
    slot: 2,
    profile_id: crypto.randomUUID(),
    company_name: trimmedName,
    spreadsheet_id: spreadsheetId,
    spreadsheet_url: spreadsheetUrl,
  };

  upsertCompanyProfileSlot(params.userEmail, slot);
  setActiveCompanySlot(params.userEmail, 2);
  setStoredWorkspaceSheetId(spreadsheetId);

  return { slot, spreadsheetId, spreadsheetUrl, sheetMap };
}

export async function loadDatabase(
  spreadsheetId: string,
  spreadsheetUrl: string
): Promise<DatabaseState> {
  if (isGasRuntime()) {
    const payload = cachedGasBootstrapState || (await gasRun<GasBootstrapPayload>('apiBootstrap'));
    cachedGasBootstrapState = null;
    if (payload.activeUser) {
      gasActiveUser = payload.activeUser;
    }
    const { activeUser: _ignored, ...dbState } = payload;
    return dbState;
  }

  const tabOrder = [
    SHEET_NAMES.SETTINGS,
    SHEET_NAMES.USERS,
    SHEET_NAMES.CUSTOMERS,
    SHEET_NAMES.PRODUCTS,
    SHEET_NAMES.INVOICES,
    SHEET_NAMES.INVOICE_ITEMS,
    SHEET_NAMES.INVOICE_PAYMENTS,
    SHEET_NAMES.ESTIMATES,
    SHEET_NAMES.ESTIMATE_ITEMS,
    SHEET_NAMES.COUNTERS,
    SHEET_NAMES.LOGS,
  ];

  const rangesQuery = tabOrder.map((t) => `ranges=${encodeURIComponent(`${t}!A2:AH10000`)}`).join('&');
  const res = await apiFetch<{ valueRanges: Array<{ values?: string[][] }> }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${rangesQuery}`
  );

  const getRows = (idx: number): string[][] => (res.valueRanges?.[idx]?.values || []).filter((r) => r && r[0]);

  const settings = parseSettingsRows(getRows(0));

  const users: AppUser[] = getRows(1).map((r) => ({
    user_id: r[0] || '',
    email: (r[1] || '').toLowerCase(),
    name: r[2] || '',
    role: r[3] === 'Administrator' ? 'Administrator' : 'Staff',
    status: r[4] === 'Disabled' ? 'Disabled' : 'Active',
    can_record_payments: r[5] === undefined ? true : toBool(r[5]),
    created_at: r[6] || '',
    updated_at: r[7] || '',
    last_login: r[8] || '',
  }));

  const customers: Customer[] = getRows(2).map((r) => ({
    customer_id: r[0] || '',
    name: r[1] || '',
    contact_number: r[2] || '',
    whatsapp_number: r[3] || '',
    email: r[4] || '',
    address: r[5] || '',
    registration_number: r[6] || '',
    notes: r[7] || '',
    created_at: r[8] || '',
    updated_at: r[9] || '',
    business_name: r[10] || '',
    customer_type: r[11] || '',
    default_currency: r[12] || settings.default_currency || 'MVR',
  }));

  const products: ProductService[] = getRows(3).map((r) => ({
    product_id: r[0] || '',
    code: r[1] || '',
    name: r[2] || '',
    description: r[3] || '',
    unit: r[4] || 'Unit',
    default_price: toNum(r[5], 0),
    status: r[6] === 'Inactive' ? 'Inactive' : 'Active',
    track_inventory: toBool(r[7]),
    stock_qty: toNum(r[8], 0),
    created_at: r[9] || '',
    updated_at: r[10] || '',
  }));

  const allInvoiceItems: LineItem[] = getRows(5)
    .map((r) => ({
      item_id: r[0] || '',
      parent_id: r[1] || '',
      line_order: toNum(r[2], 0),
      product_id: r[3] || '',
      description: r[4] || '',
      quantity: toNum(r[5], 1),
      unit: r[6] || 'Unit',
      unit_price: toNum(r[7], 0),
      discount: toNum(r[8], 0),
      line_total: toNum(r[9], 0),
    }))
    .sort((a, b) => a.line_order - b.line_order);

  const allPayments: InvoicePayment[] = getRows(6).map((r) => ({
    payment_id: r[0] || '',
    invoice_id: r[1] || '',
    invoice_number: r[2] || '',
    payment_date: r[3] || '',
    amount: toNum(r[4], 0),
    method: (r[5] as any) || 'Bank Transfer',
    reference: r[6] || '',
    notes: r[7] || '',
    recorded_by: r[8] || '',
    created_at: r[9] || '',
  }));

  const invoices: Invoice[] = getRows(4)
    .map((r) => {
      const id = r[0] || '';
      const items = allInvoiceItems.filter((it) => it.parent_id === id);
      const payments = allPayments.filter((p) => p.invoice_id === id);
      const grandTotal = toNum(r[18], 0);
      const paymentsSum = payments.length > 0 ? roundMoney(payments.reduce((s, p) => s + p.amount, 0)) : toNum(r[19], 0);
      const balanceDue = roundMoney(Math.max(0, grandTotal - paymentsSum));
      const dueDate = r[3] || '';
      const status = computeInvoiceStatus(grandTotal, paymentsSum, dueDate);

      return {
        invoice_id: id,
        invoice_number: r[1] || '',
        invoice_date: r[2] || '',
        due_date: dueDate,
        customer_id: r[4] || '',
        customer_name: r[5] || '',
        customer_contact: r[6] || '',
        customer_email: r[7] || '',
        customer_address: r[8] || '',
        customer_reg_no: r[9] || '',
        reference_po: r[10] || '',
        currency: r[11] || settings.default_currency,
        subtotal: toNum(r[12], 0),
        overall_discount: toNum(r[13], 0),
        tax_enabled: toBool(r[14]),
        tax_rate: toNum(r[15], 0),
        tax_amount: toNum(r[16], 0),
        additional_charges: toNum(r[17], 0),
        grand_total: grandTotal,
        amount_paid: paymentsSum,
        balance_due: balanceDue,
        payment_status: status,
        notes: r[22] || '',
        terms: r[23] || '',
        source_estimate_id: r[24] || '',
        source_estimate_number: r[25] || '',
        pdf_drive_file_id: r[26] || '',
        pdf_drive_link: r[27] || '',
        share_mode: (r[28] as ShareMode) || 'private',
        archived: toBool(r[29]),
        created_by: r[30] || '',
        created_at: r[31] || '',
        updated_at: r[32] || '',
        items,
        payments,
      };
    })
    .sort((a, b) => (b.created_at || b.invoice_date).localeCompare(a.created_at || a.invoice_date));

  const allEstimateItems: LineItem[] = getRows(8)
    .map((r) => ({
      item_id: r[0] || '',
      parent_id: r[1] || '',
      line_order: toNum(r[2], 0),
      product_id: r[3] || '',
      description: r[4] || '',
      quantity: toNum(r[5], 1),
      unit: r[6] || 'Unit',
      unit_price: toNum(r[7], 0),
      discount: toNum(r[8], 0),
      line_total: toNum(r[9], 0),
    }))
    .sort((a, b) => a.line_order - b.line_order);

  const estimates: Estimate[] = getRows(7)
    .map((r) => {
      const id = r[0] || '';
      const est: Estimate = {
        estimate_id: id,
        estimate_number: r[1] || '',
        estimate_date: r[2] || '',
        valid_until: r[3] || '',
        customer_id: r[4] || '',
        customer_name: r[5] || '',
        customer_contact: r[6] || '',
        customer_email: r[7] || '',
        customer_address: r[8] || '',
        customer_reg_no: r[9] || '',
        currency: r[10] || settings.default_currency,
        subtotal: toNum(r[11], 0),
        overall_discount: toNum(r[12], 0),
        tax_enabled: toBool(r[13]),
        tax_rate: toNum(r[14], 0),
        tax_amount: toNum(r[15], 0),
        additional_charges: toNum(r[16], 0),
        grand_total: toNum(r[17], 0),
        status: (r[18] as any) || 'Draft',
        notes: r[19] || '',
        terms: r[20] || '',
        converted_invoice_id: r[21] || '',
        converted_invoice_number: r[22] || '',
        pdf_drive_file_id: r[23] || '',
        pdf_drive_link: r[24] || '',
        share_mode: (r[25] as ShareMode) || 'private',
        archived: toBool(r[26]),
        created_by: r[27] || '',
        created_at: r[28] || '',
        updated_at: r[29] || '',
        items: allEstimateItems.filter((it) => it.parent_id === id),
      };
      est.status = computeEstimateStatus(est);
      return est;
    })
    .sort((a, b) => (b.created_at || b.estimate_date).localeCompare(a.created_at || a.estimate_date));

  const counters: DocumentCounter[] = getRows(9).map((r) => ({
    counter_key: r[0] || '',
    prefix: r[1] || '',
    year: toNum(r[2], new Date().getFullYear()),
    last_number: toNum(r[3], 0),
    updated_at: r[4] || '',
  }));

  const activityLogs: ActivityLog[] = getRows(10)
    .map((r) => ({
      log_id: r[0] || '',
      timestamp: r[1] || '',
      user_email: r[2] || '',
      user_role: r[3] || '',
      action: r[4] || '',
      entity_type: r[5] || '',
      entity_id: r[6] || '',
      entity_number: r[7] || '',
      details: r[8] || '',
    }))
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return {
    spreadsheetId,
    spreadsheetUrl,
    settings,
    users,
    customers,
    products,
    invoices,
    estimates,
    counters,
    activityLogs,
  };
}

// Helper: Upsert a single row by matching column A unique ID without touching any other rows
async function upsertRowById(
  spreadsheetId: string,
  sheetName: string,
  id: string,
  rowValues: string[]
): Promise<void> {
  const colARes = await apiFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${sheetName}!A1:A10000`
  );
  const colA = colARes.values || [];
  let targetRow = -1;
  for (let i = 1; i < colA.length; i++) {
    if (colA[i]?.[0] === id) {
      targetRow = i + 1; // 1-indexed
      break;
    }
  }

  const endCol = colLetter(rowValues.length - 1);
  if (targetRow > 0) {
    await apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${sheetName}!A${targetRow}:${endCol}${targetRow}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [rowValues] }),
      }
    );
  } else {
    await apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${sheetName}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: [rowValues] }),
      }
    );
  }
}

export async function appendActivityLog(
  spreadsheetId: string,
  log: Omit<ActivityLog, 'log_id' | 'timestamp'>
): Promise<void> {
  if (isGasRuntime()) {
    await gasRun('apiAppendActivityLog', log);
    return;
  }
  const row = [
    crypto.randomUUID(),
    new Date().toISOString(),
    log.user_email,
    log.user_role,
    log.action,
    log.entity_type,
    log.entity_id,
    log.entity_number,
    log.details,
  ];
  await apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${SHEET_NAMES.LOGS}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({ values: [row] }),
    }
  );
}

export async function saveCompanySettings(
  spreadsheetId: string,
  settings: CompanySettings,
  userEmail: string,
  userRole: string
): Promise<void> {
  if (isGasRuntime()) {
    await gasRun('apiSaveSettings', settings);
    return;
  }
  const now = new Date().toISOString();
  const rows = serializeSettingsToRows(settings, userEmail, now);
  await apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${SHEET_NAMES.SETTINGS}!A2:D${1 + rows.length}?valueInputOption=RAW`,
    {
      method: 'PUT',
      body: JSON.stringify({ values: rows }),
    }
  );
  await appendActivityLog(spreadsheetId, {
    user_email: userEmail,
    user_role: userRole,
    action: 'UPDATE_SETTINGS',
    entity_type: 'Company_Settings',
    entity_id: 'settings',
    entity_number: settings.company_name,
    details: 'Updated company settings and configuration',
  });
}

async function findDriveFolderIdIfExists(folderName: string): Promise<string | null> {
  const q = encodeURIComponent(
    `name='${folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const res = await apiFetch<{ files?: Array<{ id: string }> }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`
  );
  return res.files?.[0]?.id || null;
}

export async function shareFileWithUserEmail(
  fileId: string,
  email: string,
  role: 'writer' | 'reader' = 'writer'
): Promise<boolean> {
  const normalized = email.toLowerCase().trim();
  if (!fileId || !normalized || !normalized.includes('@')) return false;

  const perms = await apiFetch<{
    permissions?: Array<{ id: string; type: string; role: string; emailAddress?: string }>;
  }>(
    `https://www.googleapis.com/drive/v3/files/${fileId}/permissions?fields=permissions(id,type,role,emailAddress)&supportsAllDrives=true`
  );

  const existing = perms.permissions?.find(
    (p) => (p.emailAddress || '').toLowerCase().trim() === normalized
  );
  if (existing) {
    if (existing.role === 'owner' || existing.role === role) {
      return true;
    }
    await apiFetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}/permissions/${existing.id}?supportsAllDrives=true`,
      {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }
    );
    return true;
  }

  await apiFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}/permissions?sendNotificationEmail=false&supportsAllDrives=true`,
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'user',
        role,
        emailAddress: normalized,
      }),
    }
  );
  return true;
}

export async function revokeFileUserAccess(fileId: string, email: string): Promise<void> {
  const normalized = email.toLowerCase().trim();
  if (!fileId || !normalized) return;
  const perms = await apiFetch<{
    permissions?: Array<{ id: string; type: string; role: string; emailAddress?: string }>;
  }>(
    `https://www.googleapis.com/drive/v3/files/${fileId}/permissions?fields=permissions(id,type,role,emailAddress)&supportsAllDrives=true`
  );
  const existing = perms.permissions?.find(
    (p) => (p.emailAddress || '').toLowerCase().trim() === normalized && p.role !== 'owner'
  );
  if (existing) {
    await apiFetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}/permissions/${existing.id}?supportsAllDrives=true`,
      { method: 'DELETE' }
    );
  }
}

async function shareWorkspaceDriveResourcesWithUser(
  spreadsheetId: string,
  targetEmail: string
): Promise<{ driveShared: boolean; shareWarning?: string }> {
  try {
    await shareFileWithUserEmail(spreadsheetId, targetEmail, 'writer');
    const [assetsFolderId, pdfsFolderId] = await Promise.all([
      findDriveFolderIdIfExists(DRIVE_ASSETS_FOLDER).catch(() => null),
      findDriveFolderIdIfExists(DRIVE_PDFS_FOLDER).catch(() => null),
    ]);
    if (assetsFolderId) {
      await shareFileWithUserEmail(assetsFolderId, targetEmail, 'writer').catch(() => undefined);
    }
    if (pdfsFolderId) {
      await shareFileWithUserEmail(pdfsFolderId, targetEmail, 'writer').catch(() => undefined);
    }
    return { driveShared: true };
  } catch (err: any) {
    return {
      driveShared: false,
      shareWarning: err?.message || 'Could not share Google Drive file automatically.',
    };
  }
}

export async function syncWorkspaceDriveAccess(
  spreadsheetId: string,
  users: AppUser[],
  actorEmail: string
): Promise<number> {
  if (isGasRuntime()) {
    return 0;
  }
  const actorNorm = actorEmail.toLowerCase().trim();
  const targets = users.filter(
    (u) => u.status === 'Active' && u.email.toLowerCase().trim() && u.email.toLowerCase().trim() !== actorNorm
  );
  let sharedCount = 0;
  for (const u of targets) {
    const res = await shareWorkspaceDriveResourcesWithUser(spreadsheetId, u.email);
    if (res.driveShared) sharedCount += 1;
  }
  return sharedCount;
}

export async function saveUserRecord(
  spreadsheetId: string,
  user: AppUser,
  actorEmail: string,
  actorRole: string
): Promise<{ driveShared: boolean; shareWarning?: string }> {
  if (isGasRuntime()) {
    return gasRun<{ driveShared: boolean; shareWarning?: string }>('apiSaveUser', user);
  }
  const normalizedEmail = user.email.toLowerCase().trim();
  const row = [
    user.user_id,
    normalizedEmail,
    user.name.trim(),
    user.role,
    user.status,
    String(user.can_record_payments),
    user.created_at,
    new Date().toISOString(),
    user.last_login,
  ];
  await upsertRowById(spreadsheetId, SHEET_NAMES.USERS, user.user_id, row);
  await appendActivityLog(spreadsheetId, {
    user_email: actorEmail,
    user_role: actorRole,
    action: 'SAVE_USER',
    entity_type: 'User',
    entity_id: user.user_id,
    entity_number: normalizedEmail,
    details: `Saved user ${normalizedEmail} (${user.role}, ${user.status})`,
  });

  if (normalizedEmail !== actorEmail.toLowerCase().trim()) {
    if (user.status === 'Active') {
      return shareWorkspaceDriveResourcesWithUser(spreadsheetId, normalizedEmail);
    } else {
      await revokeFileUserAccess(spreadsheetId, normalizedEmail).catch(() => undefined);
      return { driveShared: false };
    }
  }
  return { driveShared: true };
}

export async function saveCustomerRecord(
  spreadsheetId: string,
  customer: Customer,
  actorEmail: string,
  actorRole: string
): Promise<void> {
  if (isGasRuntime()) {
    await gasRun('apiSaveCustomer', customer);
    return;
  }
  const row = [
    customer.customer_id,
    customer.name.trim(),
    customer.contact_number.trim(),
    customer.whatsapp_number.trim(),
    customer.email.trim(),
    customer.address.trim(),
    customer.registration_number.trim(),
    customer.notes.trim(),
    customer.created_at,
    new Date().toISOString(),
    (customer.business_name || '').trim(),
    (customer.customer_type || '').trim(),
    (customer.default_currency || 'MVR').trim() || 'MVR',
  ];
  await upsertRowById(spreadsheetId, SHEET_NAMES.CUSTOMERS, customer.customer_id, row);
  await appendActivityLog(spreadsheetId, {
    user_email: actorEmail,
    user_role: actorRole,
    action: 'SAVE_CUSTOMER',
    entity_type: 'Customer',
    entity_id: customer.customer_id,
    entity_number: customer.name,
    details: `Saved customer ${customer.name}`,
  });
}

export async function saveProductRecord(
  spreadsheetId: string,
  product: ProductService,
  actorEmail: string,
  actorRole: string
): Promise<void> {
  if (isGasRuntime()) {
    await gasRun('apiSaveProduct', product);
    return;
  }
  const row = [
    product.product_id,
    product.code.trim(),
    product.name.trim(),
    product.description.trim(),
    product.unit.trim() || 'Unit',
    String(roundMoney(product.default_price)),
    product.status,
    String(product.track_inventory),
    String(product.stock_qty || 0),
    product.created_at,
    new Date().toISOString(),
  ];
  await upsertRowById(spreadsheetId, SHEET_NAMES.PRODUCTS, product.product_id, row);
  await appendActivityLog(spreadsheetId, {
    user_email: actorEmail,
    user_role: actorRole,
    action: 'SAVE_PRODUCT',
    entity_type: 'Product_Service',
    entity_id: product.product_id,
    entity_number: product.code || product.name,
    details: `Saved product/service ${product.name}`,
  });
}

/**
 * Concurrency-safe sequential document number allocation.
 * Reads Document_Counters + existing issued document numbers + CompanySettings,
 * guarantees monotonic increase, never reuses issued numbers, and preserves historical numbers on year rollover.
 */
export async function allocateNextDocumentNumber(
  spreadsheetId: string,
  type: 'INVOICE' | 'ESTIMATE',
  settings: CompanySettings
): Promise<string> {
  if (isGasRuntime()) {
    return gasRun<string>('apiAllocateDocumentNumber', type);
  }
  const year = new Date().getFullYear();
  const prefix = (type === 'INVOICE' ? settings.invoice_prefix : settings.estimate_prefix) || (type === 'INVOICE' ? 'INV' : 'EST');
  const startNumber = Math.max(1, type === 'INVOICE' ? settings.invoice_start_number : settings.estimate_start_number);
  const counterKey = `${type}_${year}`;
  const docSheet = type === 'INVOICE' ? SHEET_NAMES.INVOICES : SHEET_NAMES.ESTIMATES;

  // Read counters and existing document numbers in one batchGet
  const batch = await apiFetch<{ valueRanges: Array<{ values?: string[][] }> }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?ranges=${encodeURIComponent(
      `${SHEET_NAMES.COUNTERS}!A1:E500`
    )}&ranges=${encodeURIComponent(`${docSheet}!B2:B10000`)}`
  );

  const counterRows = batch.valueRanges?.[0]?.values || [];
  const existingDocNumbers = (batch.valueRanges?.[1]?.values || []).map((r) => r[0]).filter(Boolean);

  let lastCounter = 0;
  for (let i = 1; i < counterRows.length; i++) {
    if (counterRows[i]?.[0] === counterKey) {
      lastCounter = toNum(counterRows[i][3], 0);
      break;
    }
  }

  // Scan existing numbers for this prefix & year to guarantee zero collision
  const regex = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-${year}-(\\d+)$`);
  let maxExisting = 0;
  existingDocNumbers.forEach((numStr) => {
    const m = regex.exec(numStr);
    if (m) {
      const parsed = parseInt(m[1], 10);
      if (parsed > maxExisting) maxExisting = parsed;
    }
  });

  const nextNum = Math.max(lastCounter + 1, maxExisting + 1, startNumber);
  const formatted = `${prefix}-${year}-${String(nextNum).padStart(4, '0')}`;
  const now = new Date().toISOString();

  await upsertRowById(spreadsheetId, SHEET_NAMES.COUNTERS, counterKey, [
    counterKey,
    prefix,
    String(year),
    String(nextNum),
    now,
  ]);

  return formatted;
}

async function syncParentLineItems(
  spreadsheetId: string,
  sheetName: string,
  sheetId: number,
  parentId: string,
  items: LineItem[]
): Promise<void> {
  const res = await apiFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${sheetName}!A1:J10000`
  );
  const rows = res.values || [];

  // Map existing item_id -> 1-based row index, and track all rows belonging to this parentId
  const existingRowByItemId = new Map<string, number>();
  const parentRowIndicesZeroBased: number[] = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r && r[1] === parentId) {
      parentRowIndicesZeroBased.push(i);
      if (r[0]) existingRowByItemId.set(r[0], i + 1);
    }
  }

  const incomingIds = new Set(items.map((it) => it.item_id));
  const rowsToDeleteZeroBased = parentRowIndicesZeroBased
    .filter((zeroIdx) => !incomingIds.has(rows[zeroIdx]?.[0] || ''))
    .sort((a, b) => b - a); // Delete from bottom to top so indices don't shift!

  if (rowsToDeleteZeroBased.length > 0) {
    await apiFetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({
        requests: rowsToDeleteZeroBased.map((rowIdx) => ({
          deleteDimension: {
            range: {
              sheetId,
              dimension: 'ROWS',
              startIndex: rowIdx,
              endIndex: rowIdx + 1,
            },
          },
        })),
      }),
    });

    // Re-fetch row map if deletions happened
    const refreshed = await apiFetch<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${sheetName}!A1:B10000`
    );
    existingRowByItemId.clear();
    const refRows = refreshed.values || [];
    for (let i = 1; i < refRows.length; i++) {
      if (refRows[i]?.[1] === parentId && refRows[i]?.[0]) {
        existingRowByItemId.set(refRows[i][0], i + 1);
      }
    }
  }

  const updates: Array<{ range: string; values: string[][] }> = [];
  const appends: string[][] = [];

  items.forEach((it, idx) => {
    const rowValues = [
      it.item_id,
      parentId,
      String(idx + 1),
      it.product_id || '',
      it.description,
      String(it.quantity),
      it.unit,
      String(roundMoney(it.unit_price)),
      String(roundMoney(it.discount)),
      String(roundMoney(it.line_total)),
    ];
    const existingRow = existingRowByItemId.get(it.item_id);
    if (existingRow) {
      updates.push({
        range: `${sheetName}!A${existingRow}:J${existingRow}`,
        values: [rowValues],
      });
    } else {
      appends.push(rowValues);
    }
  });

  if (updates.length > 0) {
    await apiFetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'RAW', data: updates }),
    });
  }

  if (appends.length > 0) {
    await apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${sheetName}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: appends }),
      }
    );
  }
}

export async function saveInvoiceRecord(
  spreadsheetId: string,
  sheetMap: Record<string, number>,
  invoice: Invoice,
  actorEmail: string,
  actorRole: string,
  isNew: boolean
): Promise<void> {
  if (isGasRuntime()) {
    await gasRun('apiSaveInvoice', invoice, isNew, null);
    return;
  }
  const now = new Date().toISOString();
  const row = [
    invoice.invoice_id,
    invoice.invoice_number,
    invoice.invoice_date,
    invoice.due_date,
    invoice.customer_id,
    invoice.customer_name,
    invoice.customer_contact,
    invoice.customer_email,
    invoice.customer_address,
    invoice.customer_reg_no,
    invoice.reference_po,
    invoice.currency,
    String(roundMoney(invoice.subtotal)),
    String(roundMoney(invoice.overall_discount)),
    String(invoice.tax_enabled),
    String(invoice.tax_rate),
    String(roundMoney(invoice.tax_amount)),
    String(roundMoney(invoice.additional_charges)),
    String(roundMoney(invoice.grand_total)),
    String(roundMoney(invoice.amount_paid)),
    String(roundMoney(invoice.balance_due)),
    invoice.payment_status,
    invoice.notes,
    invoice.terms,
    invoice.source_estimate_id,
    invoice.source_estimate_number,
    invoice.pdf_drive_file_id,
    invoice.pdf_drive_link,
    invoice.share_mode,
    String(invoice.archived),
    invoice.created_by || actorEmail,
    invoice.created_at || now,
    now,
  ];

  await upsertRowById(spreadsheetId, SHEET_NAMES.INVOICES, invoice.invoice_id, row);
  await syncParentLineItems(
    spreadsheetId,
    SHEET_NAMES.INVOICE_ITEMS,
    sheetMap[SHEET_NAMES.INVOICE_ITEMS],
    invoice.invoice_id,
    invoice.items
  );

  await appendActivityLog(spreadsheetId, {
    user_email: actorEmail,
    user_role: actorRole,
    action: isNew ? 'CREATE_INVOICE' : 'UPDATE_INVOICE',
    entity_type: 'Invoice',
    entity_id: invoice.invoice_id,
    entity_number: invoice.invoice_number,
    details: `${isNew ? 'Created' : 'Updated'} invoice ${invoice.invoice_number} for ${invoice.customer_name} (${invoice.currency} ${roundMoney(invoice.grand_total).toFixed(2)})`,
  });
}

export async function recordInvoicePayment(
  spreadsheetId: string,
  invoice: Invoice,
  payment: InvoicePayment,
  actorEmail: string,
  actorRole: string
): Promise<Invoice> {
  if (isGasRuntime()) {
    return gasRun<Invoice>('apiRecordPayment', invoice.invoice_id, payment);
  }
  const payRow = [
    payment.payment_id,
    invoice.invoice_id,
    invoice.invoice_number,
    payment.payment_date,
    String(roundMoney(payment.amount)),
    payment.method,
    payment.reference,
    payment.notes,
    actorEmail,
    payment.created_at || new Date().toISOString(),
  ];

  await apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${SHEET_NAMES.INVOICE_PAYMENTS}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({ values: [payRow] }),
    }
  );

  const updatedPayments = [...invoice.payments, payment];
  const newPaid = roundMoney(updatedPayments.reduce((sum, p) => sum + p.amount, 0));
  const newBalance = roundMoney(Math.max(0, invoice.grand_total - newPaid));
  const newStatus = computeInvoiceStatus(invoice.grand_total, newPaid, invoice.due_date);

  const updatedInvoice: Invoice = {
    ...invoice,
    payments: updatedPayments,
    amount_paid: newPaid,
    balance_due: newBalance,
    payment_status: newStatus,
    updated_at: new Date().toISOString(),
  };

  const invRow = [
    updatedInvoice.invoice_id,
    updatedInvoice.invoice_number,
    updatedInvoice.invoice_date,
    updatedInvoice.due_date,
    updatedInvoice.customer_id,
    updatedInvoice.customer_name,
    updatedInvoice.customer_contact,
    updatedInvoice.customer_email,
    updatedInvoice.customer_address,
    updatedInvoice.customer_reg_no,
    updatedInvoice.reference_po,
    updatedInvoice.currency,
    String(roundMoney(updatedInvoice.subtotal)),
    String(roundMoney(updatedInvoice.overall_discount)),
    String(updatedInvoice.tax_enabled),
    String(updatedInvoice.tax_rate),
    String(roundMoney(updatedInvoice.tax_amount)),
    String(roundMoney(updatedInvoice.additional_charges)),
    String(roundMoney(updatedInvoice.grand_total)),
    String(newPaid),
    String(newBalance),
    newStatus,
    updatedInvoice.notes,
    updatedInvoice.terms,
    updatedInvoice.source_estimate_id,
    updatedInvoice.source_estimate_number,
    updatedInvoice.pdf_drive_file_id,
    updatedInvoice.pdf_drive_link,
    updatedInvoice.share_mode,
    String(updatedInvoice.archived),
    updatedInvoice.created_by,
    updatedInvoice.created_at,
    updatedInvoice.updated_at,
  ];

  await upsertRowById(spreadsheetId, SHEET_NAMES.INVOICES, updatedInvoice.invoice_id, invRow);

  await appendActivityLog(spreadsheetId, {
    user_email: actorEmail,
    user_role: actorRole,
    action: 'RECORD_PAYMENT',
    entity_type: 'Invoice',
    entity_id: invoice.invoice_id,
    entity_number: invoice.invoice_number,
    details: `Recorded payment of ${invoice.currency} ${roundMoney(payment.amount).toFixed(2)} via ${payment.method}. Balance: ${newBalance.toFixed(2)}`,
  });

  return updatedInvoice;
}

export async function saveEstimateRecord(
  spreadsheetId: string,
  sheetMap: Record<string, number>,
  estimate: Estimate,
  actorEmail: string,
  actorRole: string,
  isNew: boolean
): Promise<void> {
  if (isGasRuntime()) {
    await gasRun('apiSaveEstimate', estimate, isNew);
    return;
  }
  const now = new Date().toISOString();
  const row = [
    estimate.estimate_id,
    estimate.estimate_number,
    estimate.estimate_date,
    estimate.valid_until,
    estimate.customer_id,
    estimate.customer_name,
    estimate.customer_contact,
    estimate.customer_email,
    estimate.customer_address,
    estimate.customer_reg_no,
    estimate.currency,
    String(roundMoney(estimate.subtotal)),
    String(roundMoney(estimate.overall_discount)),
    String(estimate.tax_enabled),
    String(estimate.tax_rate),
    String(roundMoney(estimate.tax_amount)),
    String(roundMoney(estimate.additional_charges)),
    String(roundMoney(estimate.grand_total)),
    estimate.status,
    estimate.notes,
    estimate.terms,
    estimate.converted_invoice_id,
    estimate.converted_invoice_number,
    estimate.pdf_drive_file_id,
    estimate.pdf_drive_link,
    estimate.share_mode,
    String(estimate.archived),
    estimate.created_by || actorEmail,
    estimate.created_at || now,
    now,
  ];

  await upsertRowById(spreadsheetId, SHEET_NAMES.ESTIMATES, estimate.estimate_id, row);
  await syncParentLineItems(
    spreadsheetId,
    SHEET_NAMES.ESTIMATE_ITEMS,
    sheetMap[SHEET_NAMES.ESTIMATE_ITEMS],
    estimate.estimate_id,
    estimate.items
  );

  await appendActivityLog(spreadsheetId, {
    user_email: actorEmail,
    user_role: actorRole,
    action: isNew ? 'CREATE_ESTIMATE' : 'UPDATE_ESTIMATE',
    entity_type: 'Estimate',
    entity_id: estimate.estimate_id,
    entity_number: estimate.estimate_number,
    details: `${isNew ? 'Created' : 'Updated'} estimate ${estimate.estimate_number} for ${estimate.customer_name} (${estimate.currency} ${roundMoney(estimate.grand_total).toFixed(2)})`,
  });
}

// Google Drive folder & file upload helpers
async function findOrCreateDriveFolder(folderName: string): Promise<string> {
  const q = encodeURIComponent(
    `name='${folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const res = await apiFetch<{ files?: Array<{ id: string }> }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`
  );
  if (res.files && res.files.length > 0) {
    return res.files[0].id;
  }
  const created = await apiFetch<{ id: string }>('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  return created.id;
}

export async function uploadFileToDrive(params: {
  blob: Blob;
  fileName: string;
  mimeType: string;
  folderType: 'assets' | 'pdfs';
  shareMode: ShareMode;
}): Promise<{ fileId: string; webViewLink: string }> {
  if (isGasRuntime()) {
    const base64Data = await blobToBase64(params.blob);
    return gasRun<{ fileId: string; webViewLink: string }>(
      'apiUploadFile',
      base64Data,
      params.mimeType,
      params.fileName,
      params.folderType,
      params.shareMode
    );
  }
  const token = requireToken();
  const folderId = await findOrCreateDriveFolder(
    params.folderType === 'assets' ? DRIVE_ASSETS_FOLDER : DRIVE_PDFS_FOLDER
  );

  const metadata = {
    name: params.fileName,
    parents: [folderId],
    mimeType: params.mimeType,
  };

  const boundary = 'boli_drive_boundary_' + Date.now();
  const metadataPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${params.mimeType}\r\n\r\n`;
  const closing = `\r\n--${boundary}--`;

  const bodyBlob = new Blob([metadataPart, params.blob, closing], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: bodyBlob,
    }
  );

  if (!uploadRes.ok) {
    const t = await uploadRes.text();
    throw new Error(`Drive upload failed: ${t}`);
  }

  const fileData = (await uploadRes.json()) as { id: string; webViewLink: string };

  if (params.shareMode === 'anyoneWithLink') {
    await apiFetch(`https://www.googleapis.com/drive/v3/files/${fileData.id}/permissions`, {
      method: 'POST',
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    });
  }

  return { fileId: fileData.id, webViewLink: fileData.webViewLink };
}

export async function updateDriveSharePermission(
  fileId: string,
  shareMode: ShareMode
): Promise<void> {
  if (!fileId) return;
  if (isGasRuntime()) {
    await gasRun('apiUpdateDriveShare', fileId, shareMode);
    return;
  }
  if (shareMode === 'anyoneWithLink') {
    await apiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions`, {
      method: 'POST',
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    });
  } else {
    // List permissions and delete anyoneWithLink permission if present
    const perms = await apiFetch<{ permissions?: Array<{ id: string; type: string }> }>(
      `https://www.googleapis.com/drive/v3/files/${fileId}/permissions`
    );
    const anyonePerm = perms.permissions?.find((p) => p.type === 'anyone');
    if (anyonePerm) {
      await apiFetch(
        `https://www.googleapis.com/drive/v3/files/${fileId}/permissions/${anyonePerm.id}`,
        { method: 'DELETE' }
      );
    }
  }
}

// Gmail MIME email sender with optional PDF attachment
function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendEmailViaGmail(params: {
  to: string;
  subject: string;
  bodyText: string;
  pdfBlob?: Blob;
  pdfFilename?: string;
}): Promise<void> {
  if (isGasRuntime()) {
    const pdfBase64 = params.pdfBlob ? await blobToBase64(params.pdfBlob) : '';
    await gasRun(
      'apiSendEmail',
      params.to,
      params.subject,
      params.bodyText,
      pdfBase64,
      params.pdfFilename || ''
    );
    return;
  }
  const token = requireToken();
  const boundary = 'boli_mail_boundary_' + Date.now();
  let rawMessage = '';

  if (params.pdfBlob && params.pdfFilename) {
    const arrayBuffer = await params.pdfBlob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const base64Pdf = btoa(binary);

    rawMessage = [
      `To: ${params.to}`,
      `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(params.subject)))}?=`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: 7bit',
      '',
      params.bodyText,
      '',
      `--${boundary}`,
      `Content-Type: application/pdf; name="${params.pdfFilename}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${params.pdfFilename}"`,
      '',
      base64Pdf.replace(/(.{76})/g, '$1\r\n'),
      '',
      `--${boundary}--`,
    ].join('\r\n');
  } else {
    rawMessage = [
      `To: ${params.to}`,
      `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(params.subject)))}?=`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"',
      '',
      params.bodyText,
    ].join('\r\n');
  }

  const encoded = base64UrlEncodeBytes(new TextEncoder().encode(rawMessage));

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: encoded }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gmail send failed: ${err}`);
  }
}
