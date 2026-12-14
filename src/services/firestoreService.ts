import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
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
} from '../types';
import { computeEstimateStatus, computeInvoiceStatus, roundMoney } from '../utils/formatters';

const ACTIVE_SLOT_PREF_PREFIX = 'boli_active_slot_v1_';
const ACTIVE_WS_PREF_KEY = 'boli_active_workspace_v1';

const VALID_THEMES: DocumentThemeId[] = [
  'classic-navy',
  'emerald-ledger',
  'modern-minimal',
  'royal-burgundy',
  'ocean-slate',
];

function safeTheme(val: string | undefined): DocumentThemeId {
  return VALID_THEMES.includes(val as DocumentThemeId)
    ? (val as DocumentThemeId)
    : 'classic-navy';
}

function trunc(val: unknown, maxLen: number): string {
  return String(val ?? '').slice(0, maxLen);
}

function truncReq(val: unknown, fallback: string, maxLen: number): string {
  const s = String(val ?? '').trim();
  return (s || fallback).slice(0, maxLen);
}

export function extractWorkspaceId(input: string): string {
  const trimmed = (input || '').trim();
  if (!trimmed) return '';
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const u = new URL(trimmed);
      const ws = u.searchParams.get('ws') || u.searchParams.get('db') || u.searchParams.get('sheet');
      if (ws) return ws.trim();
      const match = trimmed.match(/\/d\/([a-zA-Z0-9-_]+)/);
      if (match?.[1]) return match[1];
    }
  } catch {
    // Fallback below
  }
  const qMatch = trimmed.match(/[?&](?:ws|db|sheet)=([a-zA-Z0-9_.-]+)/);
  if (qMatch?.[1]) return qMatch[1];
  return trimmed.replace(/[^a-zA-Z0-9_@.-]/g, '').slice(0, 128);
}

export function getStoredWorkspaceId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_WS_PREF_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredWorkspaceId(workspaceId: string | null): void {
  try {
    if (workspaceId && workspaceId.trim()) {
      localStorage.setItem(ACTIVE_WS_PREF_KEY, workspaceId.trim());
    } else {
      localStorage.removeItem(ACTIVE_WS_PREF_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getActiveCompanySlotPref(uid: string): 1 | 2 {
  try {
    return localStorage.getItem(`${ACTIVE_SLOT_PREF_PREFIX}${uid}`) === '2' ? 2 : 1;
  } catch {
    return 1;
  }
}

export function setActiveCompanySlotPref(uid: string, slot: 1 | 2): void {
  try {
    localStorage.setItem(`${ACTIVE_SLOT_PREF_PREFIX}${uid}`, String(slot));
  } catch {
    // Ignore storage errors
  }
}

export function createCleanDefaultSettings(
  companyName = 'My Business',
  email = ''
): CompanySettings {
  return {
    company_name: truncReq(companyName, 'My Business', 200),
    registration_number: '',
    address: '',
    contact_number: '',
    country: 'Maldives',
    default_currency: 'MVR',
    additional_currencies: ['USD'],
    email: trunc(email, 200),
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
    updated_by: trunc(email, 200),
  };
}

export function sanitizeSettings(raw: Partial<CompanySettings>): CompanySettings {
  const base = createCleanDefaultSettings(raw.company_name || 'My Business', raw.email || '');
  const merged = { ...base, ...raw };
  const taxRate = Number(merged.tax_rate);
  const clampedTax = Number.isFinite(taxRate) ? Math.min(100, Math.max(0, taxRate)) : 0;
  const invStart = Math.max(1, Math.round(Number(merged.invoice_start_number) || 1));
  const estStart = Math.max(1, Math.round(Number(merged.estimate_start_number) || 1));
  const addCurrencies = Array.isArray(merged.additional_currencies)
    ? merged.additional_currencies
        .map((c) => String(c || '').trim().toUpperCase().slice(0, 12))
        .filter(Boolean)
        .slice(0, 20)
    : ['USD'];

  const logoUrl = String(merged.logo_data_url || '/assets/boli-logo.svg');
  const safeLogo = logoUrl.length <= 440000 ? logoUrl : '/assets/boli-logo.svg';
  const sealUrl = String(merged.seal_data_url || '');
  const safeSeal = sealUrl.length <= 290000 ? sealUrl : '';

  return {
    company_name: truncReq(merged.company_name, 'My Business', 200),
    registration_number: trunc(merged.registration_number, 100),
    address: trunc(merged.address, 500),
    contact_number: trunc(merged.contact_number, 60),
    country: trunc(merged.country, 100),
    default_currency: truncReq(merged.default_currency, 'MVR', 12).toUpperCase(),
    additional_currencies: addCurrencies,
    email: trunc(merged.email, 200),
    website: trunc(merged.website, 200),
    tax_registration_number: trunc(merged.tax_registration_number, 100),
    slogan: trunc(merged.slogan, 200),
    bank_name: trunc(merged.bank_name, 200),
    bank_account_name: trunc(merged.bank_account_name, 200),
    bank_account_number: trunc(merged.bank_account_number, 100),
    bank_branch: trunc(merged.bank_branch, 150),
    payment_instructions: trunc(merged.payment_instructions, 2000),
    tax_enabled: Boolean(merged.tax_enabled),
    tax_label: trunc(merged.tax_label || 'GST', 50),
    tax_rate: clampedTax,
    invoice_prefix: truncReq(merged.invoice_prefix, 'INV', 20).toUpperCase(),
    invoice_start_number: invStart,
    estimate_prefix: truncReq(merged.estimate_prefix, 'EST', 20).toUpperCase(),
    estimate_start_number: estStart,
    default_invoice_terms: trunc(merged.default_invoice_terms, 4000),
    default_estimate_terms: trunc(merged.default_estimate_terms, 4000),
    logo_drive_file_id: trunc(merged.logo_drive_file_id, 200),
    logo_data_url: safeLogo,
    seal_data_url: safeSeal,
    default_share_mode: merged.default_share_mode === 'anyoneWithLink' ? 'anyoneWithLink' : 'private',
    allow_duplicate_estimate_conversion: Boolean(merged.allow_duplicate_estimate_conversion),
    invoice_theme: safeTheme(merged.invoice_theme),
    estimate_theme: safeTheme(merged.estimate_theme),
    updated_at: trunc(merged.updated_at || new Date().toISOString(), 64),
    updated_by: trunc(merged.updated_by, 200),
  };
}

export async function compressLogoToDataUrl(
  file: File,
  options: { maxDim?: number; maxLength?: number; preserveAlpha?: boolean } = {}
): Promise<string> {
  const maxDim = options.maxDim ?? 320;
  const maxLength = options.maxLength ?? 400000;
  const preserveAlpha = Boolean(options.preserveAlpha);

  if (file.type === 'image/svg+xml') {
    const text = await file.text();
    if (text.length <= 200000) {
      const encoded = `data:image/svg+xml;utf8,${encodeURIComponent(text)}`;
      if (encoded.length <= Math.min(350000, maxLength)) return encoded;
    }
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not initialize image canvas'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/png');
        if (dataUrl.length > Math.min(300000, maxLength) && !preserveAlpha) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        }
        if (dataUrl.length > maxLength) {
          reject(new Error('Image is still too large after compression. Please use a smaller image.'));
          return;
        }
        resolve(dataUrl);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to load selected image.'));
    };
    img.src = objectUrl;
  });
}

export async function compressSealToDataUrl(file: File): Promise<string> {
  return compressLogoToDataUrl(file, {
    maxDim: 260,
    maxLength: 280000,
    preserveAlpha: true,
  });
}

async function listUserProfileSlots(uid: string): Promise<CompanyProfileSlot[]> {
  const path = `users/${uid}/profiles`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'profiles'), limit(2)));
    const list: CompanyProfileSlot[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      const slotNum = d.slot === 2 || docSnap.id === '2' ? 2 : 1;
      if (d.workspaceId) {
        list.push({
          slot: slotNum,
          profile_id: `profile-${slotNum}`,
          company_name: String(d.companyName || `Profile ${slotNum}`),
          spreadsheet_id: String(d.workspaceId),
          spreadsheet_url: '',
        });
      }
    });
    return list.sort((a, b) => a.slot - b.slot);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function saveUserProfileSlot(
  uid: string,
  slot: 1 | 2,
  workspaceId: string,
  companyName: string
): Promise<void> {
  const slotId = String(slot);
  const ref = doc(db, 'users', uid, 'profiles', slotId);
  const path = `users/${uid}/profiles/${slotId}`;
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        workspaceId,
        companyName: truncReq(companyName, `Profile ${slot}`, 200),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid,
        slot,
        workspaceId,
        companyName: truncReq(companyName, `Profile ${slot}`, 200),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function createWorkspaceWithDefaults(params: {
  uid: string;
  email: string;
  displayName: string;
  initialSettings?: Partial<CompanySettings>;
}): Promise<{ workspaceId: string; settings: CompanySettings }> {
  const emailLower = params.email.toLowerCase().trim();
  const workspaceId = `ws-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();

  const defaultBizName =
    params.initialSettings?.company_name?.trim() ||
    (params.displayName ? `${params.displayName.split(' ')[0]}'s Business` : 'My Business');

  const settings = sanitizeSettings({
    ...createCleanDefaultSettings(defaultBizName, emailLower),
    ...params.initialSettings,
    updated_at: now,
    updated_by: emailLower,
  });

  // Step 1: Create parent workspace doc first so isWorkspaceOwner(workspaceId) is true for subcollections
  const wsPath = `workspaces/${workspaceId}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId), {
      workspaceId,
      ownerUid: params.uid,
      ownerEmail: emailLower,
      companyName: settings.company_name,
      settings,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, wsPath);
  }

  // Step 2: Create initial admin member
  try {
    const batch = writeBatch(db);
    const memberRef = doc(db, 'workspaces', workspaceId, 'members', emailLower);
    batch.set(memberRef, {
      user_id: params.uid,
      email: emailLower,
      name: trunc(params.displayName || emailLower, 200),
      role: 'Administrator',
      status: 'Active',
      can_record_payments: true,
      created_at: now,
      updated_at: now,
      last_login: now,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${wsPath}/members`);
  }

  return { workspaceId, settings };
}

async function touchMemberLogin(
  workspaceId: string,
  emailLower: string,
  displayName: string
): Promise<void> {
  if (!emailLower) return;
  const ref = doc(db, 'workspaces', workspaceId, 'members', emailLower);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const now = new Date().toISOString();
    const existing = snap.data();
    await updateDoc(ref, {
      name: existing.name || trunc(displayName || emailLower, 200),
      last_login: now,
      updated_at: now,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if member doc is owned or restricted
  }
}

export async function resolveOrCreateWorkspaceForUser(params: {
  uid: string;
  email: string;
  displayName: string;
  overrideWorkspaceId?: string | null;
  fromInvite?: boolean;
  targetSlot?: 1 | 2;
}): Promise<{
  workspaceId: string;
  profiles: CompanyProfileSlot[];
  activeSlot: 1 | 2;
}> {
  const emailLower = params.email.toLowerCase().trim();
  const existingSlots = await listUserProfileSlots(params.uid);
  const preferredSlot: 1 | 2 =
    params.targetSlot || (params.overrideWorkspaceId ? 1 : getActiveCompanySlotPref(params.uid));

  const slotRecord = existingSlots.find((p) => p.slot === preferredSlot);
  const candidateWsId =
    params.overrideWorkspaceId !== undefined
      ? params.overrideWorkspaceId
      : slotRecord?.spreadsheet_id || getStoredWorkspaceId();

  // Case 1: Connecting to an explicit / saved workspace ID
  if (candidateWsId) {
    const wsRef = doc(db, 'workspaces', candidateWsId);
    try {
      const wsSnap = await getDoc(wsRef);
      if (wsSnap.exists()) {
        const wsData = wsSnap.data();
        const companyName = String(
          wsData.companyName || wsData.settings?.company_name || `Profile ${preferredSlot}`
        );
        await touchMemberLogin(candidateWsId, emailLower, params.displayName);
        await saveUserProfileSlot(params.uid, preferredSlot, candidateWsId, companyName);
        const refreshedProfiles = await listUserProfileSlots(params.uid);
        setActiveCompanySlotPref(params.uid, preferredSlot);
        setStoredWorkspaceId(candidateWsId);
        return {
          workspaceId: candidateWsId,
          profiles: refreshedProfiles,
          activeSlot: preferredSlot,
        };
      }
      if (params.fromInvite) {
        throw new Error(
          `Workspace "${candidateWsId}" was not found. Please check the invite link or create your own workspace.`
        );
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (params.fromInvite && (err?.code === 'permission-denied' || msg.includes('permissions'))) {
        throw new Error(
          `Access to workspace "${candidateWsId}" is restricted. Ask the workspace Administrator to add "${emailLower}" in User Management first.`
        );
      }
      if (params.fromInvite) {
        throw err;
      }
      // If saved preference is stale/unaccessible, fall through to user's own workspace below
      setStoredWorkspaceId(null);
    }
  }

  // Case 2: Reconnect to an already-loaded slot if candidate failed
  if (existingSlots.length > 0) {
    const fallbackSlot = existingSlots[0];
    setActiveCompanySlotPref(params.uid, fallbackSlot.slot);
    setStoredWorkspaceId(fallbackSlot.spreadsheet_id);
    await touchMemberLogin(fallbackSlot.spreadsheet_id, emailLower, params.displayName);
    return {
      workspaceId: fallbackSlot.spreadsheet_id,
      profiles: existingSlots,
      activeSlot: fallbackSlot.slot,
    };
  }

  // Case 3: Check if user owns an existing workspace before creating a new one
  try {
    const ownedSnap = await getDocs(
      query(collection(db, 'workspaces'), where('ownerUid', '==', params.uid), limit(2))
    );
    if (!ownedSnap.empty) {
      const first = ownedSnap.docs[0];
      const companyName = String(first.data().companyName || 'My Business');
      await saveUserProfileSlot(params.uid, 1, first.id, companyName);
      if (ownedSnap.docs.length > 1) {
        const second = ownedSnap.docs[1];
        await saveUserProfileSlot(
          params.uid,
          2,
          second.id,
          String(second.data().companyName || 'Profile 2')
        );
      }
      const profiles = await listUserProfileSlots(params.uid);
      setActiveCompanySlotPref(params.uid, 1);
      setStoredWorkspaceId(first.id);
      return {
        workspaceId: first.id,
        profiles,
        activeSlot: 1,
      };
    }
  } catch {
    // Proceed to create a fresh workspace
  }

  // Case 4: Brand-new user — create Profile 1 workspace automatically
  const created = await createWorkspaceWithDefaults({
    uid: params.uid,
    email: emailLower,
    displayName: params.displayName,
  });
  await saveUserProfileSlot(params.uid, 1, created.workspaceId, created.settings.company_name);
  const profiles = await listUserProfileSlots(params.uid);
  setActiveCompanySlotPref(params.uid, 1);
  setStoredWorkspaceId(created.workspaceId);

  return {
    workspaceId: created.workspaceId,
    profiles,
    activeSlot: 1,
  };
}

export async function loadWorkspaceDatabase(workspaceId: string): Promise<DatabaseState> {
  const wsPath = `workspaces/${workspaceId}`;
  try {
    const wsSnap = await getDoc(doc(db, 'workspaces', workspaceId));
    if (!wsSnap.exists()) {
      throw new Error(`Workspace "${workspaceId}" does not exist.`);
    }
    const wsData = wsSnap.data();
    const settings = sanitizeSettings(wsData.settings || { company_name: wsData.companyName });

    const [
      membersSnap,
      customersSnap,
      productsSnap,
      invoicesSnap,
      invoiceItemsSnap,
      paymentsSnap,
      estimatesSnap,
      estimateItemsSnap,
      countersSnap,
      logsSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'workspaces', workspaceId, 'members'), limit(200))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'customers'), limit(1000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'products'), limit(1000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'invoices'), limit(2000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'invoiceItems'), limit(10000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'invoicePayments'), limit(5000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'estimates'), limit(2000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'estimateItems'), limit(10000))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'counters'), limit(100))),
      getDocs(
        query(
          collection(db, 'workspaces', workspaceId, 'logs'),
          orderBy('createdAt', 'desc'),
          limit(200)
        )
      ),
    ]);

    const users: AppUser[] = membersSnap.docs.map((d) => {
      const r = d.data();
      return {
        user_id: String(r.user_id || d.id),
        email: String(r.email || d.id).toLowerCase(),
        name: String(r.name || ''),
        role: r.role === 'Staff' ? 'Staff' : 'Administrator',
        status: r.status === 'Disabled' ? 'Disabled' : 'Active',
        can_record_payments: Boolean(r.can_record_payments),
        created_at: String(r.created_at || ''),
        updated_at: String(r.updated_at || ''),
        last_login: String(r.last_login || ''),
      };
    });

    const customers: Customer[] = customersSnap.docs
      .map((d) => {
        const r = d.data();
        return {
          customer_id: String(r.customer_id || d.id),
          name: String(r.name || ''),
          business_name: String(r.business_name || ''),
          customer_type: String(r.customer_type || ''),
          default_currency: String(r.default_currency || 'MVR'),
          contact_number: String(r.contact_number || ''),
          whatsapp_number: String(r.whatsapp_number || ''),
          email: String(r.email || ''),
          address: String(r.address || ''),
          registration_number: String(r.registration_number || ''),
          notes: String(r.notes || ''),
          created_at: String(r.created_at || ''),
          updated_at: String(r.updated_at || ''),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const products: ProductService[] = productsSnap.docs
      .map((d): ProductService => {
        const r = d.data();
        return {
          product_id: String(r.product_id || d.id),
          code: String(r.code || ''),
          name: String(r.name || ''),
          description: String(r.description || ''),
          unit: String(r.unit || 'Unit'),
          default_price: Number(r.default_price) || 0,
          status: r.status === 'Inactive' ? 'Inactive' : 'Active',
          track_inventory: Boolean(r.track_inventory),
          stock_qty: Number(r.stock_qty) || 0,
          created_at: String(r.created_at || ''),
          updated_at: String(r.updated_at || ''),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const invoiceItemsByParent = new Map<string, LineItem[]>();
    invoiceItemsSnap.docs.forEach((d) => {
      const r = d.data();
      const item: LineItem = {
        item_id: String(r.item_id || d.id),
        parent_id: String(r.parent_id || ''),
        line_order: Number(r.line_order) || 0,
        product_id: String(r.product_id || ''),
        description: String(r.description || ''),
        quantity: Number(r.quantity) || 0,
        unit: String(r.unit || 'Unit'),
        unit_price: Number(r.unit_price) || 0,
        discount: Number(r.discount) || 0,
        line_total: Number(r.line_total) || 0,
      };
      const arr = invoiceItemsByParent.get(item.parent_id) || [];
      arr.push(item);
      invoiceItemsByParent.set(item.parent_id, arr);
    });

    const paymentsByInvoice = new Map<string, InvoicePayment[]>();
    paymentsSnap.docs.forEach((d) => {
      const r = d.data();
      const p: InvoicePayment = {
        payment_id: String(r.payment_id || d.id),
        invoice_id: String(r.invoice_id || ''),
        invoice_number: String(r.invoice_number || ''),
        payment_date: String(r.payment_date || ''),
        amount: Number(r.amount) || 0,
        method: (r.method as InvoicePayment['method']) || 'Cash',
        reference: String(r.reference || ''),
        notes: String(r.notes || ''),
        recorded_by: String(r.recorded_by || ''),
        created_at: String(r.created_at || ''),
      };
      const arr = paymentsByInvoice.get(p.invoice_id) || [];
      arr.push(p);
      paymentsByInvoice.set(p.invoice_id, arr);
    });

    const invoices: Invoice[] = invoicesSnap.docs
      .map((d): Invoice => {
        const r = d.data();
        const invId = String(r.invoice_id || d.id);
        const items = (invoiceItemsByParent.get(invId) || []).sort(
          (a, b) => a.line_order - b.line_order
        );
        const payments = (paymentsByInvoice.get(invId) || []).sort((a, b) =>
          (b.payment_date || '').localeCompare(a.payment_date || '')
        );
        const grandTotal = Number(r.grand_total) || 0;
        const amountPaid = roundMoney(
          payments.reduce((sum, p) => sum + p.amount, 0) || Number(r.amount_paid) || 0
        );
        const balanceDue = roundMoney(Math.max(0, grandTotal - amountPaid));
        const dueDate = String(r.due_date || '');
        return {
          invoice_id: invId,
          invoice_number: String(r.invoice_number || ''),
          invoice_date: String(r.invoice_date || ''),
          due_date: dueDate,
          customer_id: String(r.customer_id || ''),
          customer_name: String(r.customer_name || ''),
          customer_contact: String(r.customer_contact || ''),
          customer_email: String(r.customer_email || ''),
          customer_address: String(r.customer_address || ''),
          customer_reg_no: String(r.customer_reg_no || ''),
          reference_po: String(r.reference_po || ''),
          currency: String(r.currency || settings.default_currency || 'MVR'),
          subtotal: Number(r.subtotal) || 0,
          overall_discount: Number(r.overall_discount) || 0,
          tax_enabled: Boolean(r.tax_enabled),
          tax_rate: Number(r.tax_rate) || 0,
          tax_amount: Number(r.tax_amount) || 0,
          additional_charges: Number(r.additional_charges) || 0,
          grand_total: grandTotal,
          amount_paid: amountPaid,
          balance_due: balanceDue,
          payment_status: computeInvoiceStatus(grandTotal, amountPaid, dueDate),
          notes: String(r.notes || ''),
          terms: String(r.terms || ''),
          source_estimate_id: String(r.source_estimate_id || ''),
          source_estimate_number: String(r.source_estimate_number || ''),
          pdf_drive_file_id: String(r.pdf_drive_file_id || ''),
          pdf_drive_link: String(r.pdf_drive_link || ''),
          share_mode: r.share_mode === 'anyoneWithLink' ? 'anyoneWithLink' : 'private',
          archived: Boolean(r.archived),
          created_by: String(r.created_by || ''),
          created_at: String(r.created_at || ''),
          updated_at: String(r.updated_at || ''),
          items,
          payments,
        };
      })
      .sort((a, b) => (b.invoice_date || '').localeCompare(a.invoice_date || ''));

    const estimateItemsByParent = new Map<string, LineItem[]>();
    estimateItemsSnap.docs.forEach((d) => {
      const r = d.data();
      const item: LineItem = {
        item_id: String(r.item_id || d.id),
        parent_id: String(r.parent_id || ''),
        line_order: Number(r.line_order) || 0,
        product_id: String(r.product_id || ''),
        description: String(r.description || ''),
        quantity: Number(r.quantity) || 0,
        unit: String(r.unit || 'Unit'),
        unit_price: Number(r.unit_price) || 0,
        discount: Number(r.discount) || 0,
        line_total: Number(r.line_total) || 0,
      };
      const arr = estimateItemsByParent.get(item.parent_id) || [];
      arr.push(item);
      estimateItemsByParent.set(item.parent_id, arr);
    });

    const estimates: Estimate[] = estimatesSnap.docs
      .map((d): Estimate => {
        const r = d.data();
        const estId = String(r.estimate_id || d.id);
        const items = (estimateItemsByParent.get(estId) || []).sort(
          (a, b) => a.line_order - b.line_order
        );
        const validUntil = String(r.valid_until || '');
        const rawStatus = (r.status as Estimate['status']) || 'Draft';
        const baseEst: Estimate = {
          estimate_id: estId,
          estimate_number: String(r.estimate_number || ''),
          estimate_date: String(r.estimate_date || ''),
          valid_until: validUntil,
          customer_id: String(r.customer_id || ''),
          customer_name: String(r.customer_name || ''),
          customer_contact: String(r.customer_contact || ''),
          customer_email: String(r.customer_email || ''),
          customer_address: String(r.customer_address || ''),
          customer_reg_no: String(r.customer_reg_no || ''),
          currency: String(r.currency || settings.default_currency || 'MVR'),
          subtotal: Number(r.subtotal) || 0,
          overall_discount: Number(r.overall_discount) || 0,
          tax_enabled: Boolean(r.tax_enabled),
          tax_rate: Number(r.tax_rate) || 0,
          tax_amount: Number(r.tax_amount) || 0,
          additional_charges: Number(r.additional_charges) || 0,
          grand_total: Number(r.grand_total) || 0,
          status: rawStatus,
          notes: String(r.notes || ''),
          terms: String(r.terms || ''),
          converted_invoice_id: String(r.converted_invoice_id || ''),
          converted_invoice_number: String(r.converted_invoice_number || ''),
          pdf_drive_file_id: String(r.pdf_drive_file_id || ''),
          pdf_drive_link: String(r.pdf_drive_link || ''),
          share_mode: r.share_mode === 'anyoneWithLink' ? 'anyoneWithLink' : 'private',
          archived: Boolean(r.archived),
          created_by: String(r.created_by || ''),
          created_at: String(r.created_at || ''),
          updated_at: String(r.updated_at || ''),
          items,
        };
        return {
          ...baseEst,
          status: computeEstimateStatus(baseEst),
        };
      })
      .sort((a, b) => (b.estimate_date || '').localeCompare(a.estimate_date || ''));

    const counters: DocumentCounter[] = countersSnap.docs.map((d) => {
      const r = d.data();
      return {
        counter_key: String(r.counter_key || d.id),
        prefix: String(r.prefix || ''),
        year: Number(r.year) || new Date().getFullYear(),
        last_number: Number(r.last_number) || 0,
        updated_at: String(r.updated_at || ''),
      };
    });

    const activityLogs: ActivityLog[] = logsSnap.docs.map((d) => {
      const r = d.data();
      return {
        log_id: String(r.log_id || d.id),
        timestamp: String(r.timestamp || ''),
        user_email: String(r.user_email || ''),
        user_role: String(r.user_role || ''),
        action: String(r.action || ''),
        entity_type: String(r.entity_type || ''),
        entity_id: String(r.entity_id || ''),
        entity_number: String(r.entity_number || ''),
        details: String(r.details || ''),
      };
    });

    return {
      spreadsheetId: workspaceId,
      spreadsheetUrl: '',
      settings,
      users,
      customers,
      products,
      invoices,
      estimates,
      counters,
      activityLogs,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, wsPath);
  }
}

export async function createSecondCompanyProfileFs(input: {
  uid: string;
  userEmail: string;
  userName: string;
  companyName: string;
  registrationNumber?: string;
  defaultCurrency?: string;
  address?: string;
  contactNumber?: string;
  invoiceTheme?: DocumentThemeId;
  estimateTheme?: DocumentThemeId;
  existingWorkspaceIdOrUrl?: string;
}): Promise<{
  workspaceId: string;
  profiles: CompanyProfileSlot[];
}> {
  const existingSlots = await listUserProfileSlots(input.uid);
  if (existingSlots.length >= 2) {
    throw new Error('A single user can manage up to 2 company profiles.');
  }

  let workspaceId = '';
  let companyName = input.companyName.trim() || 'Second Company';

  if (input.existingWorkspaceIdOrUrl && input.existingWorkspaceIdOrUrl.trim()) {
    workspaceId = extractWorkspaceId(input.existingWorkspaceIdOrUrl);
    if (!workspaceId) {
      throw new Error('Please enter a valid Workspace ID or invite link.');
    }
    const wsSnap = await getDoc(doc(db, 'workspaces', workspaceId));
    if (!wsSnap.exists()) {
      throw new Error(`Workspace "${workspaceId}" was not found.`);
    }
    companyName = String(wsSnap.data().companyName || companyName);
  } else {
    const created = await createWorkspaceWithDefaults({
      uid: input.uid,
      email: input.userEmail,
      displayName: input.userName,
      initialSettings: {
        company_name: companyName,
        registration_number: input.registrationNumber || '',
        default_currency: input.defaultCurrency || 'MVR',
        address: input.address || '',
        contact_number: input.contactNumber || '',
        invoice_theme: input.invoiceTheme || 'classic-navy',
        estimate_theme: input.estimateTheme || 'classic-navy',
      },
    });
    workspaceId = created.workspaceId;
    companyName = created.settings.company_name;
  }

  await saveUserProfileSlot(input.uid, 2, workspaceId, companyName);
  const profiles = await listUserProfileSlots(input.uid);
  setActiveCompanySlotPref(input.uid, 2);
  setStoredWorkspaceId(workspaceId);

  return { workspaceId, profiles };
}

export async function removeSecondCompanyProfileFs(uid: string): Promise<CompanyProfileSlot[]> {
  const path = `users/${uid}/profiles/2`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'profiles', '2'));
    setActiveCompanySlotPref(uid, 1);
    const remaining = await listUserProfileSlots(uid);
    if (remaining[0]?.spreadsheet_id) {
      setStoredWorkspaceId(remaining[0].spreadsheet_id);
    }
    return remaining;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateProfileSlotNameFs(
  uid: string,
  slot: 1 | 2,
  workspaceId: string,
  companyName: string
): Promise<CompanyProfileSlot[]> {
  await saveUserProfileSlot(uid, slot, workspaceId, companyName);
  return listUserProfileSlots(uid);
}

export async function allocateNextDocumentNumberFs(
  workspaceId: string,
  kind: 'INVOICE' | 'ESTIMATE',
  settings: CompanySettings
): Promise<string> {
  const prefix = (
    kind === 'INVOICE' ? settings.invoice_prefix || 'INV' : settings.estimate_prefix || 'EST'
  )
    .trim()
    .toUpperCase()
    .slice(0, 20);
  const startNo = Math.max(
    1,
    Math.round(
      kind === 'INVOICE' ? settings.invoice_start_number || 1 : settings.estimate_start_number || 1
    )
  );
  const year = new Date().getFullYear();
  const counterKey = `${prefix}-${year}`;
  const ref = doc(db, 'workspaces', workspaceId, 'counters', counterKey);
  const path = `workspaces/${workspaceId}/counters/${counterKey}`;

  try {
    const nextNum = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const now = new Date().toISOString();
      if (!snap.exists()) {
        tx.set(ref, {
          counter_key: counterKey,
          prefix,
          year,
          last_number: startNo,
          updated_at: now,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return startNo;
      }
      const existingNum = Number(snap.data().last_number) || 0;
      const allocated = Math.max(existingNum + 1, startNo);
      tx.update(ref, {
        prefix,
        year,
        last_number: allocated,
        updated_at: now,
        updatedAt: serverTimestamp(),
      });
      return allocated;
    });

    return `${prefix}-${year}-${String(nextNum).padStart(4, '0')}`;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function appendActivityLogFs(
  workspaceId: string,
  entry: Omit<ActivityLog, 'log_id' | 'timestamp'>
): Promise<void> {
  const logId = `log-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const path = `workspaces/${workspaceId}/logs/${logId}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'logs', logId), {
      log_id: logId,
      timestamp: now,
      user_email: trunc(entry.user_email, 200),
      user_role: trunc(entry.user_role, 64),
      action: truncReq(entry.action, 'ACTION', 64),
      entity_type: truncReq(entry.entity_type, 'System', 64),
      entity_id: trunc(entry.entity_id, 128),
      entity_number: trunc(entry.entity_number, 64),
      details: trunc(entry.details, 2000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveCompanySettingsFs(
  workspaceId: string,
  updated: CompanySettings,
  userEmail: string,
  userRole: string
): Promise<CompanySettings> {
  const now = new Date().toISOString();
  const sanitized = sanitizeSettings({
    ...updated,
    updated_at: now,
    updated_by: userEmail,
  });
  const path = `workspaces/${workspaceId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId), {
      companyName: sanitized.company_name,
      settings: sanitized,
      updatedAt: serverTimestamp(),
    });
    await appendActivityLogFs(workspaceId, {
      user_email: userEmail,
      user_role: userRole,
      action: 'UPDATE_SETTINGS',
      entity_type: 'CompanySettings',
      entity_id: workspaceId,
      entity_number: sanitized.company_name,
      details: `Updated settings for ${sanitized.company_name}`,
    });
    return sanitized;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveCustomerRecordFs(
  workspaceId: string,
  customer: Customer,
  userEmail: string,
  userRole: string
): Promise<void> {
  const now = new Date().toISOString();
  const custId = customer.customer_id || `cust-${crypto.randomUUID().slice(0, 12)}`;
  const ref = doc(db, 'workspaces', workspaceId, 'customers', custId);
  const path = `workspaces/${workspaceId}/customers/${custId}`;

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        name: truncReq(customer.name, 'Customer', 200),
        business_name: trunc(customer.business_name, 200),
        customer_type: trunc(customer.customer_type, 100),
        default_currency: trunc(customer.default_currency || 'MVR', 12),
        contact_number: trunc(customer.contact_number, 60),
        whatsapp_number: trunc(customer.whatsapp_number, 60),
        email: trunc(customer.email, 200),
        address: trunc(customer.address, 500),
        registration_number: trunc(customer.registration_number, 100),
        notes: trunc(customer.notes, 2000),
        updated_at: now,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        customer_id: custId,
        name: truncReq(customer.name, 'Customer', 200),
        business_name: trunc(customer.business_name, 200),
        customer_type: trunc(customer.customer_type, 100),
        default_currency: trunc(customer.default_currency || 'MVR', 12),
        contact_number: trunc(customer.contact_number, 60),
        whatsapp_number: trunc(customer.whatsapp_number, 60),
        email: trunc(customer.email, 200),
        address: trunc(customer.address, 500),
        registration_number: trunc(customer.registration_number, 100),
        notes: trunc(customer.notes, 2000),
        created_at: trunc(customer.created_at || now, 64),
        updated_at: now,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await appendActivityLogFs(workspaceId, {
      user_email: userEmail,
      user_role: userRole,
      action: snap.exists() ? 'UPDATE_CUSTOMER' : 'CREATE_CUSTOMER',
      entity_type: 'Customer',
      entity_id: custId,
      entity_number: customer.name,
      details: `${snap.exists() ? 'Updated' : 'Created'} customer ${customer.name}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveProductRecordFs(
  workspaceId: string,
  product: ProductService,
  userEmail: string,
  userRole: string
): Promise<void> {
  const now = new Date().toISOString();
  const prodId = product.product_id || `prod-${crypto.randomUUID().slice(0, 12)}`;
  const ref = doc(db, 'workspaces', workspaceId, 'products', prodId);
  const path = `workspaces/${workspaceId}/products/${prodId}`;

  try {
    const snap = await getDoc(ref);
    const defaultPrice = Math.max(0, Number(product.default_price) || 0);
    const stockQty = Number(product.stock_qty) || 0;

    if (snap.exists()) {
      await updateDoc(ref, {
        code: trunc(product.code, 64),
        name: truncReq(product.name, 'Item', 200),
        description: trunc(product.description, 2000),
        unit: trunc(product.unit || 'Unit', 50),
        default_price: defaultPrice,
        status: product.status === 'Inactive' ? 'Inactive' : 'Active',
        track_inventory: Boolean(product.track_inventory),
        stock_qty: stockQty,
        updated_at: now,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        product_id: prodId,
        code: trunc(product.code, 64),
        name: truncReq(product.name, 'Item', 200),
        description: trunc(product.description, 2000),
        unit: trunc(product.unit || 'Unit', 50),
        default_price: defaultPrice,
        status: product.status === 'Inactive' ? 'Inactive' : 'Active',
        track_inventory: Boolean(product.track_inventory),
        stock_qty: stockQty,
        created_at: trunc(product.created_at || now, 64),
        updated_at: now,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await appendActivityLogFs(workspaceId, {
      user_email: userEmail,
      user_role: userRole,
      action: snap.exists() ? 'UPDATE_PRODUCT' : 'CREATE_PRODUCT',
      entity_type: 'ProductService',
      entity_id: prodId,
      entity_number: product.name,
      details: `${snap.exists() ? 'Updated' : 'Created'} item ${product.name}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveInvoiceRecordFs(
  workspaceId: string,
  invoice: Invoice,
  userEmail: string,
  userRole: string,
  isNew: boolean
): Promise<void> {
  const now = new Date().toISOString();
  const invId = invoice.invoice_id || `inv-${crypto.randomUUID().slice(0, 12)}`;
  const invRef = doc(db, 'workspaces', workspaceId, 'invoices', invId);
  const path = `workspaces/${workspaceId}/invoices/${invId}`;

  try {
    const existingSnap = isNew ? null : await getDoc(invRef);
    const exists = Boolean(existingSnap?.exists());
    const computedStatus = computeInvoiceStatus(
      invoice.grand_total,
      invoice.amount_paid,
      invoice.due_date
    );

    const existingItemsSnap = exists
      ? await getDocs(
          query(
            collection(db, 'workspaces', workspaceId, 'invoiceItems'),
            where('parent_id', '==', invId),
            limit(500)
          )
        )
      : null;

    const batch = writeBatch(db);

    if (exists) {
      batch.update(invRef, {
        invoice_number: truncReq(invoice.invoice_number, invId, 64),
        invoice_date: truncReq(invoice.invoice_date, now.slice(0, 10), 32),
        due_date: trunc(invoice.due_date, 32),
        customer_id: trunc(invoice.customer_id, 128),
        customer_name: truncReq(invoice.customer_name, 'Customer', 200),
        customer_contact: trunc(invoice.customer_contact, 60),
        customer_email: trunc(invoice.customer_email, 200),
        customer_address: trunc(invoice.customer_address, 500),
        customer_reg_no: trunc(invoice.customer_reg_no, 100),
        reference_po: trunc(invoice.reference_po, 100),
        currency: truncReq(invoice.currency, 'MVR', 12),
        subtotal: Number(invoice.subtotal) || 0,
        overall_discount: Number(invoice.overall_discount) || 0,
        tax_enabled: Boolean(invoice.tax_enabled),
        tax_rate: Number(invoice.tax_rate) || 0,
        tax_amount: Number(invoice.tax_amount) || 0,
        additional_charges: Number(invoice.additional_charges) || 0,
        grand_total: Number(invoice.grand_total) || 0,
        amount_paid: Number(invoice.amount_paid) || 0,
        balance_due: Number(invoice.balance_due) || 0,
        payment_status: computedStatus,
        notes: trunc(invoice.notes, 4000),
        terms: trunc(invoice.terms, 4000),
        source_estimate_id: trunc(invoice.source_estimate_id, 128),
        source_estimate_number: trunc(invoice.source_estimate_number, 64),
        pdf_drive_file_id: trunc(invoice.pdf_drive_file_id, 200),
        pdf_drive_link: trunc(invoice.pdf_drive_link, 500),
        share_mode: invoice.share_mode === 'anyoneWithLink' ? 'anyoneWithLink' : 'private',
        archived: Boolean(invoice.archived),
        updated_at: now,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(invRef, {
        invoice_id: invId,
        invoice_number: truncReq(invoice.invoice_number, invId, 64),
        invoice_date: truncReq(invoice.invoice_date, now.slice(0, 10), 32),
        due_date: trunc(invoice.due_date, 32),
        customer_id: trunc(invoice.customer_id, 128),
        customer_name: truncReq(invoice.customer_name, 'Customer', 200),
        customer_contact: trunc(invoice.customer_contact, 60),
        customer_email: trunc(invoice.customer_email, 200),
        customer_address: trunc(invoice.customer_address, 500),
        customer_reg_no: trunc(invoice.customer_reg_no, 100),
        reference_po: trunc(invoice.reference_po, 100),
        currency: truncReq(invoice.currency, 'MVR', 12),
        subtotal: Number(invoice.subtotal) || 0,
        overall_discount: Number(invoice.overall_discount) || 0,
        tax_enabled: Boolean(invoice.tax_enabled),
        tax_rate: Number(invoice.tax_rate) || 0,
        tax_amount: Number(invoice.tax_amount) || 0,
        additional_charges: Number(invoice.additional_charges) || 0,
        grand_total: Number(invoice.grand_total) || 0,
        amount_paid: Number(invoice.amount_paid) || 0,
        balance_due: Number(invoice.balance_due) || 0,
        payment_status: computedStatus,
        notes: trunc(invoice.notes, 4000),
        terms: trunc(invoice.terms, 4000),
        source_estimate_id: trunc(invoice.source_estimate_id, 128),
        source_estimate_number: trunc(invoice.source_estimate_number, 64),
        pdf_drive_file_id: trunc(invoice.pdf_drive_file_id, 200),
        pdf_drive_link: trunc(invoice.pdf_drive_link, 500),
        share_mode: invoice.share_mode === 'anyoneWithLink' ? 'anyoneWithLink' : 'private',
        archived: Boolean(invoice.archived),
        created_by: trunc(invoice.created_by || userEmail, 200),
        created_at: trunc(invoice.created_at || now, 64),
        updated_at: now,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const existingItemMap = new Map<string, boolean>();
    existingItemsSnap?.docs.forEach((d) => existingItemMap.set(d.id, true));

    const keptIds = new Set<string>();
    invoice.items.forEach((it, idx) => {
      const itemId = it.item_id || `item-${crypto.randomUUID().slice(0, 12)}`;
      keptIds.add(itemId);
      const itemRef = doc(db, 'workspaces', workspaceId, 'invoiceItems', itemId);
      const lineOrder = Math.max(0, Math.round(it.line_order || idx + 1));

      if (existingItemMap.has(itemId)) {
        batch.update(itemRef, {
          parent_id: invId,
          line_order: lineOrder,
          product_id: trunc(it.product_id, 128),
          description: truncReq(it.description, 'Item', 1000),
          quantity: Math.max(0, Number(it.quantity) || 0),
          unit: trunc(it.unit || 'Unit', 50),
          unit_price: Math.max(0, Number(it.unit_price) || 0),
          discount: Math.max(0, Number(it.discount) || 0),
          line_total: Number(it.line_total) || 0,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(itemRef, {
          item_id: itemId,
          parent_id: invId,
          line_order: lineOrder,
          product_id: trunc(it.product_id, 128),
          description: truncReq(it.description, 'Item', 1000),
          quantity: Math.max(0, Number(it.quantity) || 0),
          unit: trunc(it.unit || 'Unit', 50),
          unit_price: Math.max(0, Number(it.unit_price) || 0),
          discount: Math.max(0, Number(it.discount) || 0),
          line_total: Number(it.line_total) || 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    existingItemsSnap?.docs.forEach((d) => {
      if (!keptIds.has(d.id)) {
        batch.delete(d.ref);
      }
    });

    await batch.commit();

    await appendActivityLogFs(workspaceId, {
      user_email: userEmail,
      user_role: userRole,
      action: exists ? 'UPDATE_INVOICE' : 'CREATE_INVOICE',
      entity_type: 'Invoice',
      entity_id: invId,
      entity_number: invoice.invoice_number,
      details: `${exists ? 'Updated' : 'Created'} invoice ${invoice.invoice_number} (${invoice.currency} ${invoice.grand_total})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function recordInvoicePaymentFs(
  workspaceId: string,
  invoice: Invoice,
  payment: InvoicePayment,
  userEmail: string,
  userRole: string
): Promise<Invoice> {
  const now = new Date().toISOString();
  const paymentId = payment.payment_id || `pay-${crypto.randomUUID().slice(0, 12)}`;
  const payPath = `workspaces/${workspaceId}/invoicePayments/${paymentId}`;

  try {
    const paymentAmount = Math.max(0.01, roundMoney(Number(payment.amount) || 0));
    const newPaid = roundMoney((Number(invoice.amount_paid) || 0) + paymentAmount);
    const newBalance = roundMoney(Math.max(0, invoice.grand_total - newPaid));
    const newStatus = computeInvoiceStatus(invoice.grand_total, newPaid, invoice.due_date);

    const batch = writeBatch(db);
    batch.set(doc(db, 'workspaces', workspaceId, 'invoicePayments', paymentId), {
      payment_id: paymentId,
      invoice_id: invoice.invoice_id,
      invoice_number: trunc(payment.invoice_number || invoice.invoice_number, 64),
      payment_date: truncReq(payment.payment_date, now.slice(0, 10), 32),
      amount: paymentAmount,
      method: payment.method || 'Bank Transfer',
      reference: trunc(payment.reference, 200),
      notes: trunc(payment.notes, 2000),
      recorded_by: truncReq(payment.recorded_by || userEmail, userEmail, 200),
      created_at: trunc(payment.created_at || now, 64),
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, 'workspaces', workspaceId, 'invoices', invoice.invoice_id), {
      amount_paid: newPaid,
      balance_due: newBalance,
      payment_status: newStatus,
      updated_at: now,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    await appendActivityLogFs(workspaceId, {
      user_email: userEmail,
      user_role: userRole,
      action: 'RECORD_PAYMENT',
      entity_type: 'Invoice',
      entity_id: invoice.invoice_id,
      entity_number: invoice.invoice_number,
      details: `Recorded payment of ${invoice.currency} ${paymentAmount} (${payment.method})`,
    });

    return {
      ...invoice,
      amount_paid: newPaid,
      balance_due: newBalance,
      payment_status: newStatus,
      payments: [{ ...payment, payment_id: paymentId, amount: paymentAmount }, ...invoice.payments],
      updated_at: now,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, payPath);
  }
}

export async function saveEstimateRecordFs(
  workspaceId: string,
  estimate: Estimate,
  userEmail: string,
  userRole: string,
  isNew: boolean
): Promise<void> {
  const now = new Date().toISOString();
  const estId = estimate.estimate_id || `est-${crypto.randomUUID().slice(0, 12)}`;
  const estRef = doc(db, 'workspaces', workspaceId, 'estimates', estId);
  const path = `workspaces/${workspaceId}/estimates/${estId}`;

  try {
    const existingSnap = isNew ? null : await getDoc(estRef);
    const exists = Boolean(existingSnap?.exists());
    const computedStatus = computeEstimateStatus(estimate);

    const existingItemsSnap = exists
      ? await getDocs(
          query(
            collection(db, 'workspaces', workspaceId, 'estimateItems'),
            where('parent_id', '==', estId),
            limit(500)
          )
        )
      : null;

    const batch = writeBatch(db);

    if (exists) {
      batch.update(estRef, {
        estimate_number: truncReq(estimate.estimate_number, estId, 64),
        estimate_date: truncReq(estimate.estimate_date, now.slice(0, 10), 32),
        valid_until: trunc(estimate.valid_until, 32),
        customer_id: trunc(estimate.customer_id, 128),
        customer_name: truncReq(estimate.customer_name, 'Customer', 200),
        customer_contact: trunc(estimate.customer_contact, 60),
        customer_email: trunc(estimate.customer_email, 200),
        customer_address: trunc(estimate.customer_address, 500),
        customer_reg_no: trunc(estimate.customer_reg_no, 100),
        currency: truncReq(estimate.currency, 'MVR', 12),
        subtotal: Number(estimate.subtotal) || 0,
        overall_discount: Number(estimate.overall_discount) || 0,
        tax_enabled: Boolean(estimate.tax_enabled),
        tax_rate: Number(estimate.tax_rate) || 0,
        tax_amount: Number(estimate.tax_amount) || 0,
        additional_charges: Number(estimate.additional_charges) || 0,
        grand_total: Number(estimate.grand_total) || 0,
        status: computedStatus,
        notes: trunc(estimate.notes, 4000),
        terms: trunc(estimate.terms, 4000),
        converted_invoice_id: trunc(estimate.converted_invoice_id, 128),
        converted_invoice_number: trunc(estimate.converted_invoice_number, 64),
        pdf_drive_file_id: trunc(estimate.pdf_drive_file_id, 200),
        pdf_drive_link: trunc(estimate.pdf_drive_link, 500),
        share_mode: estimate.share_mode === 'anyoneWithLink' ? 'anyoneWithLink' : 'private',
        archived: Boolean(estimate.archived),
        updated_at: now,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(estRef, {
        estimate_id: estId,
        estimate_number: truncReq(estimate.estimate_number, estId, 64),
        estimate_date: truncReq(estimate.estimate_date, now.slice(0, 10), 32),
        valid_until: trunc(estimate.valid_until, 32),
        customer_id: trunc(estimate.customer_id, 128),
        customer_name: truncReq(estimate.customer_name, 'Customer', 200),
        customer_contact: trunc(estimate.customer_contact, 60),
        customer_email: trunc(estimate.customer_email, 200),
        customer_address: trunc(estimate.customer_address, 500),
        customer_reg_no: trunc(estimate.customer_reg_no, 100),
        currency: truncReq(estimate.currency, 'MVR', 12),
        subtotal: Number(estimate.subtotal) || 0,
        overall_discount: Number(estimate.overall_discount) || 0,
        tax_enabled: Boolean(estimate.tax_enabled),
        tax_rate: Number(estimate.tax_rate) || 0,
        tax_amount: Number(estimate.tax_amount) || 0,
        additional_charges: Number(estimate.additional_charges) || 0,
        grand_total: Number(estimate.grand_total) || 0,
        status: computedStatus,
        notes: trunc(estimate.notes, 4000),
        terms: trunc(estimate.terms, 4000),
        converted_invoice_id: trunc(estimate.converted_invoice_id, 128),
        converted_invoice_number: trunc(estimate.converted_invoice_number, 64),
        pdf_drive_file_id: trunc(estimate.pdf_drive_file_id, 200),
        pdf_drive_link: trunc(estimate.pdf_drive_link, 500),
        share_mode: estimate.share_mode === 'anyoneWithLink' ? 'anyoneWithLink' : 'private',
        archived: Boolean(estimate.archived),
        created_by: trunc(estimate.created_by || userEmail, 200),
        created_at: trunc(estimate.created_at || now, 64),
        updated_at: now,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const existingItemMap = new Map<string, boolean>();
    existingItemsSnap?.docs.forEach((d) => existingItemMap.set(d.id, true));

    const keptIds = new Set<string>();
    estimate.items.forEach((it, idx) => {
      const itemId = it.item_id || `item-${crypto.randomUUID().slice(0, 12)}`;
      keptIds.add(itemId);
      const itemRef = doc(db, 'workspaces', workspaceId, 'estimateItems', itemId);
      const lineOrder = Math.max(0, Math.round(it.line_order || idx + 1));

      if (existingItemMap.has(itemId)) {
        batch.update(itemRef, {
          parent_id: estId,
          line_order: lineOrder,
          product_id: trunc(it.product_id, 128),
          description: truncReq(it.description, 'Item', 1000),
          quantity: Math.max(0, Number(it.quantity) || 0),
          unit: trunc(it.unit || 'Unit', 50),
          unit_price: Math.max(0, Number(it.unit_price) || 0),
          discount: Math.max(0, Number(it.discount) || 0),
          line_total: Number(it.line_total) || 0,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(itemRef, {
          item_id: itemId,
          parent_id: estId,
          line_order: lineOrder,
          product_id: trunc(it.product_id, 128),
          description: truncReq(it.description, 'Item', 1000),
          quantity: Math.max(0, Number(it.quantity) || 0),
          unit: trunc(it.unit || 'Unit', 50),
          unit_price: Math.max(0, Number(it.unit_price) || 0),
          discount: Math.max(0, Number(it.discount) || 0),
          line_total: Number(it.line_total) || 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    existingItemsSnap?.docs.forEach((d) => {
      if (!keptIds.has(d.id)) {
        batch.delete(d.ref);
      }
    });

    await batch.commit();

    await appendActivityLogFs(workspaceId, {
      user_email: userEmail,
      user_role: userRole,
      action: exists ? 'UPDATE_ESTIMATE' : 'CREATE_ESTIMATE',
      entity_type: 'Estimate',
      entity_id: estId,
      entity_number: estimate.estimate_number,
      details: `${exists ? 'Updated' : 'Created'} estimate ${estimate.estimate_number} (${estimate.currency} ${estimate.grand_total})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveWorkspaceMemberFs(
  workspaceId: string,
  member: AppUser,
  actorEmail: string,
  actorRole: string
): Promise<{ driveShared: boolean; shareWarning?: string }> {
  const emailLower = member.email.toLowerCase().trim();
  const now = new Date().toISOString();
  const ref = doc(db, 'workspaces', workspaceId, 'members', emailLower);
  const path = `workspaces/${workspaceId}/members/${emailLower}`;

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        name: trunc(member.name || emailLower, 200),
        role: member.role === 'Staff' ? 'Staff' : 'Administrator',
        status: member.status === 'Disabled' ? 'Disabled' : 'Active',
        can_record_payments: Boolean(member.can_record_payments),
        updated_at: now,
        last_login: trunc(member.last_login, 64),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        user_id: truncReq(member.user_id, `usr-${crypto.randomUUID().slice(0, 12)}`, 128),
        email: emailLower,
        name: trunc(member.name || emailLower, 200),
        role: member.role === 'Staff' ? 'Staff' : 'Administrator',
        status: member.status === 'Disabled' ? 'Disabled' : 'Active',
        can_record_payments: Boolean(member.can_record_payments),
        created_at: trunc(member.created_at || now, 64),
        updated_at: now,
        last_login: trunc(member.last_login, 64),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await appendActivityLogFs(workspaceId, {
      user_email: actorEmail,
      user_role: actorRole,
      action: snap.exists() ? 'UPDATE_USER' : 'ADD_USER',
      entity_type: 'User',
      entity_id: member.user_id || emailLower,
      entity_number: emailLower,
      details: `${snap.exists() ? 'Updated' : 'Authorized'} ${emailLower} (${member.role})`,
    });

    return { driveShared: member.status === 'Active' };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
