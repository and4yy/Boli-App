import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  BarChart3,
  Building2,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  FileText,
  History,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Package,
  Plus,
  PlusCircle,
  RefreshCw,
  Settings,
  Shield,
  Users,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  AppUser,
  CompanyProfileSlot,
  CompanySettings,
  Customer,
  DatabaseState,
  DocumentThemeId,
  Estimate,
  EstimateStatus,
  Invoice,
  InvoicePayment,
  NavSection,
  ProductService,
  ShareMode,
} from './types';
import {
  googleSignIn,
  initAuth,
  logout,
} from './services/authService';
import { testConnection } from './firebase';
import { isGasRuntime } from './services/gasBridge';
import {
  allocateNextDocumentNumber,
  appendActivityLog,
  extractSpreadsheetId,
  findOrCreateSpreadsheet,
  getGasActiveUser,
  getStoredWorkspaceSheetId,
  loadDatabase,
  recordInvoicePayment,
  saveCompanySettings,
  saveCustomerRecord,
  saveEstimateRecord,
  saveInvoiceRecord,
  saveProductRecord,
  saveUserRecord,
  setStoredWorkspaceSheetId,
  syncWorkspaceDriveAccess,
} from './services/googleWorkspaceService';
import {
  allocateNextDocumentNumberFs,
  appendActivityLogFs,
  createSecondCompanyProfileFs,
  extractWorkspaceId,
  getStoredWorkspaceId,
  loadWorkspaceDatabase,
  recordInvoicePaymentFs,
  removeSecondCompanyProfileFs,
  resolveOrCreateWorkspaceForUser,
  saveCompanySettingsFs,
  saveCustomerRecordFs,
  saveEstimateRecordFs,
  saveInvoiceRecordFs,
  saveProductRecordFs,
  saveWorkspaceMemberFs,
  setActiveCompanySlotPref,
  setStoredWorkspaceId,
  updateProfileSlotNameFs,
} from './services/firestoreService';
import { addDaysISO, calcDocumentTotals, computeInvoiceStatus, todayISO } from './utils/formatters';
import { DashboardView } from './components/DashboardView';
import { InvoiceEditor } from './components/InvoiceEditor';
import { EstimateEditor } from './components/EstimateEditor';
import { EstimateHistoryView, InvoiceHistoryView } from './components/HistoryView';
import { CustomersView } from './components/CustomersView';
import { ProductsView } from './components/ProductsView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { UsersView } from './components/UsersView';
import { DocumentPreviewModal } from './components/DocumentPreviewModal';
import { WelcomeScreen } from './components/WelcomeScreen';
import { useLanguage } from './i18n';

function parseErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return raw;
}

export default function App() {
  const { t, translateRole } = useLanguage();
  const gasMode = isGasRuntime();
  const [authReady, setAuthReady] = useState(gasMode);
  const [needsAuth, setNeedsAuth] = useState(!gasMode);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);

  const [db, setDb] = useState<DatabaseState | null>(null);
  const [sheetMap, setSheetMap] = useState<Record<string, number>>({});
  const [isLoadingDb, setIsLoadingDb] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);

  const [nav, setNav] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [editingEstimate, setEditingEstimate] = useState<Estimate | null>(null);

  const [previewState, setPreviewState] = useState<{
    open: boolean;
    kind: 'INVOICE' | 'ESTIMATE';
    id: string;
  }>({ open: false, kind: 'INVOICE', id: '' });

  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [sheetConnectInput, setSheetConnectInput] = useState('');
  const [profiles, setProfiles] = useState<CompanyProfileSlot[]>([]);
  const [activeSlot, setActiveSlot] = useState<1 | 2>(1);

  // Verify Firestore connection on startup (outside GAS runtime)
  useEffect(() => {
    if (!gasMode) {
      void testConnection();
    }
  }, [gasMode]);

  // Capture ?ws=<workspaceId> (or legacy ?db=/?sheet=) invite link param on initial load
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const param = params.get('ws') || params.get('db') || params.get('sheet');
    if (param && param.trim()) {
      if (gasMode) {
        setStoredWorkspaceSheetId(extractSpreadsheetId(param));
      } else {
        setStoredWorkspaceId(extractWorkspaceId(param));
      }
    }
  }, [gasMode]);

  const notify = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 4500);
  }, []);

  const reloadActiveDb = useCallback(
    async (workspaceId: string, spreadsheetUrl: string): Promise<DatabaseState> => {
      return gasMode
        ? loadDatabase(workspaceId, spreadsheetUrl)
        : loadWorkspaceDatabase(workspaceId);
    },
    [gasMode]
  );

  const bootstrapDatabase = useCallback(
    async (
      user: Pick<User, 'uid' | 'email' | 'displayName'> | null,
      overrideWorkspaceId?: string | null,
      fromInviteOverride?: boolean,
      targetSlotOverride?: 1 | 2
    ) => {
      const email = (user?.email || '').toLowerCase().trim();
      const displayName = user?.displayName || email;
      const urlParams =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const urlWsParam =
        urlParams?.get('ws') || urlParams?.get('db') || urlParams?.get('sheet');

      if (!gasMode) {
        if (!user?.uid || !email) return;
        const explicitWsId =
          overrideWorkspaceId !== undefined
            ? overrideWorkspaceId
            : urlWsParam
              ? extractWorkspaceId(urlWsParam)
              : undefined;
        const fromInvite =
          fromInviteOverride !== undefined
            ? fromInviteOverride
            : Boolean(urlWsParam || overrideWorkspaceId);

        try {
          setIsLoadingDb(true);
          setDbError(null);
          const resolved = await resolveOrCreateWorkspaceForUser({
            uid: user.uid,
            email,
            displayName,
            overrideWorkspaceId: explicitWsId,
            fromInvite,
            targetSlot: targetSlotOverride,
          });
          const loaded = await loadWorkspaceDatabase(resolved.workspaceId);
          setSheetMap({});
          setDb(loaded);
          setProfiles(resolved.profiles);
          setActiveSlot(resolved.activeSlot);
        } catch (err: any) {
          setDbError(parseErrorMessage(err, 'Failed to connect to Boli Cloud Workspace.'));
        } finally {
          setIsLoadingDb(false);
        }
        return;
      }

      // Google Apps Script runtime fallback
      const targetSheetId =
        overrideWorkspaceId !== undefined
          ? overrideWorkspaceId
          : (urlWsParam ? extractSpreadsheetId(urlWsParam) : null) ||
            getStoredWorkspaceSheetId();
      const fromInvite =
        fromInviteOverride !== undefined
          ? fromInviteOverride
          : Boolean(urlWsParam || overrideWorkspaceId);

      try {
        setIsLoadingDb(true);
        setDbError(null);
        const { spreadsheetId, spreadsheetUrl, sheetMap: map } = await findOrCreateSpreadsheet(
          email,
          displayName,
          targetSheetId,
          fromInvite
        );
        setSheetMap(map);
        const loaded = await loadDatabase(spreadsheetId, spreadsheetUrl);
        setDb(loaded);
      } catch (err: any) {
        setDbError(parseErrorMessage(err, 'Failed to connect to Google Sheets database.'));
      } finally {
        setIsLoadingDb(false);
      }
    },
    [gasMode]
  );

  const handleConnectSharedSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (gasMode) {
      const extracted = extractSpreadsheetId(sheetConnectInput);
      if (!extracted) return;
      setStoredWorkspaceSheetId(extracted);
      setConnectModalOpen(false);
      setSheetConnectInput('');
      await bootstrapDatabase(firebaseUser, extracted, true, activeSlot);
      return;
    }
    const extractedWs = extractWorkspaceId(sheetConnectInput);
    if (!extractedWs) return;
    setStoredWorkspaceId(extractedWs);
    setConnectModalOpen(false);
    setSheetConnectInput('');
    await bootstrapDatabase(firebaseUser, extractedWs, true, activeSlot);
  };

  const handleUseOwnSheet = async () => {
    if (!firebaseUser) return;
    if (gasMode) {
      setStoredWorkspaceSheetId(null);
    } else {
      setStoredWorkspaceId(null);
    }
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    setConnectModalOpen(false);
    await bootstrapDatabase(firebaseUser, null, false, 1);
  };

  const handleSwitchProfile = async (slot: 1 | 2) => {
    if (!firebaseUser?.uid || gasMode) return;
    const target = profiles.find((p) => p.slot === slot);
    if (!target) return;
    setActiveCompanySlotPref(firebaseUser.uid, slot);
    setStoredWorkspaceId(target.spreadsheet_id);
    setEditingInvoice(null);
    setEditingEstimate(null);
    setPreviewState({ open: false, kind: 'INVOICE', id: '' });
    await bootstrapDatabase(firebaseUser, target.spreadsheet_id, false, slot);
    notify(t.profiles.switchedToast.replace('{name}', target.company_name), 'success');
  };

  const handleCreateSecondProfile = async (input: {
    companyName: string;
    registrationNumber?: string;
    defaultCurrency?: string;
    address?: string;
    contactNumber?: string;
    invoiceTheme?: DocumentThemeId;
    estimateTheme?: DocumentThemeId;
    existingSheetIdOrUrl?: string;
  }) => {
    if (!firebaseUser?.uid || !firebaseUser?.email) return;
    const email = firebaseUser.email.toLowerCase();
    setIsLoadingDb(true);
    try {
      const created = await createSecondCompanyProfileFs({
        uid: firebaseUser.uid,
        userEmail: email,
        userName: firebaseUser.displayName || email,
        companyName: input.companyName,
        registrationNumber: input.registrationNumber,
        defaultCurrency: input.defaultCurrency,
        address: input.address,
        contactNumber: input.contactNumber,
        invoiceTheme: input.invoiceTheme,
        estimateTheme: input.estimateTheme,
        existingWorkspaceIdOrUrl: input.existingSheetIdOrUrl,
      });
      const loaded = await loadWorkspaceDatabase(created.workspaceId);
      setDb(loaded);
      setProfiles(created.profiles);
      setActiveSlot(2);
      setEditingInvoice(null);
      setEditingEstimate(null);
      setNav('dashboard');
      notify(
        t.profiles.createdToast.replace(
          '{name}',
          loaded.settings.company_name || input.companyName
        ),
        'success'
      );
    } finally {
      setIsLoadingDb(false);
    }
  };

  const handleUnlinkSecondProfile = async () => {
    if (!firebaseUser?.uid) return;
    const remaining = await removeSecondCompanyProfileFs(firebaseUser.uid);
    setProfiles(remaining);
    setActiveSlot(1);
    if (remaining[0]?.spreadsheet_id) {
      await bootstrapDatabase(firebaseUser, remaining[0].spreadsheet_id, false, 1);
    } else {
      await bootstrapDatabase(firebaseUser, null, false, 1);
    }
    notify(t.profiles.unlinkedToast, 'success');
  };

  useEffect(() => {
    if (gasMode) {
      setAuthReady(true);
      setNeedsAuth(false);
      void bootstrapDatabase(null);
      return;
    }
    const unsubscribe = initAuth((user) => {
      setAuthReady(true);
      if (user) {
        setFirebaseUser(user);
        setNeedsAuth(false);
        void bootstrapDatabase(user);
      } else {
        setFirebaseUser(null);
        setDb(null);
        setProfiles([]);
        setActiveSlot(1);
        setNeedsAuth(true);
      }
    });
    return () => unsubscribe();
  }, [bootstrapDatabase, gasMode]);

  const handleLogin = async (sharedSheetInput?: string) => {
    setIsLoggingIn(true);
    setDbError(null);
    try {
      const cleaned = sharedSheetInput ? extractWorkspaceId(sharedSheetInput) : '';
      if (cleaned) {
        setStoredWorkspaceId(cleaned);
      }
      const user = await googleSignIn();
      setFirebaseUser(user);
      setNeedsAuth(false);
      await bootstrapDatabase(
        user,
        cleaned || undefined,
        Boolean(cleaned),
        cleaned ? 1 : undefined
      );
    } catch (err: any) {
      const msg = parseErrorMessage(err, t.googleSignInFailed);
      if (err?.code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setDbError(
          `Domain "${host}" must be added to Firebase Authentication Authorized Domains to sign in from this link.`
        );
      } else {
        setDbError(msg || t.googleSignInFailed);
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setStoredWorkspaceId(null);
    setStoredWorkspaceSheetId(null);
    setDb(null);
    setFirebaseUser(null);
    setProfiles([]);
    setActiveSlot(1);
    setNeedsAuth(true);
  };

  const refreshDb = useCallback(async () => {
    if (!db) return;
    try {
      setIsLoadingDb(true);
      const reloaded = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
      setDb(reloaded);
      notify(t.syncedMsg, 'success');
    } catch (err: any) {
      notify(parseErrorMessage(err, t.syncFailed), 'error');
    } finally {
      setIsLoadingDb(false);
    }
  }, [db, notify, reloadActiveDb, t.syncedMsg, t.syncFailed]);

  // Resolve current AppUser from Users sheet; in Apps Script mode use active GAS session user
  const currentUser = useMemo<AppUser | null>(() => {
    if (!db) return null;
    if (gasMode) {
      const gasUser = getGasActiveUser();
      if (gasUser) return gasUser;
      const firstActive = db.users.find((u) => u.status === 'Active');
      if (firstActive) return firstActive;
      const now = new Date().toISOString();
      return {
        user_id: 'gas-link-user',
        email: db.settings.email || 'workspace@boli.app',
        name: db.settings.company_name || 'Boli Workspace',
        role: 'Administrator',
        status: 'Active',
        can_record_payments: true,
        created_at: now,
        updated_at: now,
        last_login: now,
      };
    }
    if (!firebaseUser?.email) return null;
    const email = firebaseUser.email.toLowerCase().trim();
    const matched = db.users.find((u) => u.email.toLowerCase().trim() === email);
    if (matched) return matched;
    const now = new Date().toISOString();
    return {
      user_id: 'link-user',
      email,
      name: firebaseUser.displayName || email,
      role: 'Administrator',
      status: 'Active',
      can_record_payments: true,
      created_at: now,
      updated_at: now,
      last_login: now,
    };
  }, [db, firebaseUser, gasMode]);

  // Any active signed-in Google account can access all Boli functions
  const isAdmin = Boolean(currentUser && currentUser.status !== 'Disabled');

  // Handlers
  const handleSaveInvoice = async (
    invoice: Invoice,
    isNew: boolean,
    initialPayment?: InvoicePayment | null,
    saveNewCustomer?: Customer | null
  ): Promise<Invoice> => {
    if (!db || !currentUser) throw new Error('Database not connected');

    if (saveNewCustomer) {
      if (gasMode) {
        await saveCustomerRecord(
          db.spreadsheetId,
          saveNewCustomer,
          currentUser.email,
          currentUser.role
        );
      } else {
        await saveCustomerRecordFs(
          db.spreadsheetId,
          saveNewCustomer,
          currentUser.email,
          currentUser.role
        );
      }
    }

    let finalInvoice = { ...invoice };
    if (isNew || !finalInvoice.invoice_number) {
      finalInvoice.invoice_number = gasMode
        ? await allocateNextDocumentNumber(db.spreadsheetId, 'INVOICE', db.settings)
        : await allocateNextDocumentNumberFs(db.spreadsheetId, 'INVOICE', db.settings);
    }

    if (gasMode) {
      await saveInvoiceRecord(
        db.spreadsheetId,
        sheetMap,
        finalInvoice,
        currentUser.email,
        currentUser.role,
        isNew
      );
    } else {
      await saveInvoiceRecordFs(
        db.spreadsheetId,
        finalInvoice,
        currentUser.email,
        currentUser.role,
        isNew
      );
    }

    if (initialPayment && initialPayment.amount > 0) {
      const paymentWithNum = {
        ...initialPayment,
        invoice_number: finalInvoice.invoice_number,
      };
      finalInvoice = gasMode
        ? await recordInvoicePayment(
            db.spreadsheetId,
            finalInvoice,
            paymentWithNum,
            currentUser.email,
            currentUser.role
          )
        : await recordInvoicePaymentFs(
            db.spreadsheetId,
            finalInvoice,
            paymentWithNum,
            currentUser.email,
            currentUser.role
          );
    }

    const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
    setDb(updatedDb);
    const persisted =
      updatedDb.invoices.find((i) => i.invoice_id === finalInvoice.invoice_id) || finalInvoice;
    setEditingInvoice(persisted);
    return persisted;
  };

  const handleRecordPayment = async (
    invoice: Invoice,
    payment: InvoicePayment
  ): Promise<Invoice> => {
    if (!db || !currentUser) throw new Error('Database not connected');
    if (currentUser.status === 'Disabled') {
      throw new Error('Your account is currently disabled.');
    }
    const updated = gasMode
      ? await recordInvoicePayment(
          db.spreadsheetId,
          invoice,
          payment,
          currentUser.email,
          currentUser.role
        )
      : await recordInvoicePaymentFs(
          db.spreadsheetId,
          invoice,
          payment,
          currentUser.email,
          currentUser.role
        );
    const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
    setDb(updatedDb);
    const persisted =
      updatedDb.invoices.find((i) => i.invoice_id === updated.invoice_id) || updated;
    setEditingInvoice(persisted);
    return persisted;
  };

  const handleSaveEstimate = async (
    estimate: Estimate,
    isNew: boolean,
    saveNewCustomer?: Customer | null
  ): Promise<Estimate> => {
    if (!db || !currentUser) throw new Error('Database not connected');

    if (saveNewCustomer) {
      if (gasMode) {
        await saveCustomerRecord(
          db.spreadsheetId,
          saveNewCustomer,
          currentUser.email,
          currentUser.role
        );
      } else {
        await saveCustomerRecordFs(
          db.spreadsheetId,
          saveNewCustomer,
          currentUser.email,
          currentUser.role
        );
      }
    }

    const finalEstimate = { ...estimate };
    if (isNew || !finalEstimate.estimate_number) {
      finalEstimate.estimate_number = gasMode
        ? await allocateNextDocumentNumber(db.spreadsheetId, 'ESTIMATE', db.settings)
        : await allocateNextDocumentNumberFs(db.spreadsheetId, 'ESTIMATE', db.settings);
    }

    if (gasMode) {
      await saveEstimateRecord(
        db.spreadsheetId,
        sheetMap,
        finalEstimate,
        currentUser.email,
        currentUser.role,
        isNew
      );
    } else {
      await saveEstimateRecordFs(
        db.spreadsheetId,
        finalEstimate,
        currentUser.email,
        currentUser.role,
        isNew
      );
    }

    const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
    setDb(updatedDb);
    const persisted =
      updatedDb.estimates.find((e) => e.estimate_id === finalEstimate.estimate_id) || finalEstimate;
    setEditingEstimate(persisted);
    return persisted;
  };

  const handleConvertEstimateToInvoice = async (estimate: Estimate) => {
    if (!db || !currentUser) return;
    if (
      estimate.converted_invoice_id &&
      !(isAdmin && db.settings.allow_duplicate_estimate_conversion)
    ) {
      notify(
        `Estimate ${estimate.estimate_number} has already been converted to Invoice ${estimate.converted_invoice_number}.`,
        'error'
      );
      return;
    }

    try {
      const newInvoiceId = crypto.randomUUID();
      const newInvoiceNumber = gasMode
        ? await allocateNextDocumentNumber(db.spreadsheetId, 'INVOICE', db.settings)
        : await allocateNextDocumentNumberFs(db.spreadsheetId, 'INVOICE', db.settings);
      const today = todayISO();
      const newItems = estimate.items.map((it, idx) => ({
        ...it,
        item_id: crypto.randomUUID(),
        parent_id: newInvoiceId,
        line_order: idx + 1,
      }));
      const totals = calcDocumentTotals({
        items: newItems,
        overallDiscount: estimate.overall_discount,
        taxEnabled: estimate.tax_enabled,
        taxRate: estimate.tax_rate,
        additionalCharges: estimate.additional_charges,
      });

      const newInvoice: Invoice = {
        invoice_id: newInvoiceId,
        invoice_number: newInvoiceNumber,
        invoice_date: today,
        due_date: addDaysISO(today, 14),
        customer_id: estimate.customer_id,
        customer_name: estimate.customer_name,
        customer_contact: estimate.customer_contact,
        customer_email: estimate.customer_email,
        customer_address: estimate.customer_address,
        customer_reg_no: estimate.customer_reg_no,
        reference_po: '',
        currency: estimate.currency,
        subtotal: totals.subtotal,
        overall_discount: totals.overallDiscount,
        tax_enabled: estimate.tax_enabled,
        tax_rate: totals.taxRate,
        tax_amount: totals.taxAmount,
        additional_charges: totals.additionalCharges,
        grand_total: totals.grandTotal,
        amount_paid: 0,
        balance_due: totals.grandTotal,
        payment_status: computeInvoiceStatus(totals.grandTotal, 0, addDaysISO(today, 14)),
        notes: estimate.notes,
        terms: db.settings.default_invoice_terms || estimate.terms,
        source_estimate_id: estimate.estimate_id,
        source_estimate_number: estimate.estimate_number,
        pdf_drive_file_id: '',
        pdf_drive_link: '',
        share_mode: db.settings.default_share_mode || 'private',
        archived: false,
        created_by: currentUser.email,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        items: newItems,
        payments: [],
      };

      const updatedEstimate: Estimate = {
        ...estimate,
        status: 'Converted to Invoice',
        converted_invoice_id: newInvoiceId,
        converted_invoice_number: newInvoiceNumber,
        updated_at: new Date().toISOString(),
      };

      if (gasMode) {
        await saveInvoiceRecord(
          db.spreadsheetId,
          sheetMap,
          newInvoice,
          currentUser.email,
          currentUser.role,
          true
        );
        await saveEstimateRecord(
          db.spreadsheetId,
          sheetMap,
          updatedEstimate,
          currentUser.email,
          currentUser.role,
          false
        );
        await appendActivityLog(db.spreadsheetId, {
          user_email: currentUser.email,
          user_role: currentUser.role,
          action: 'CONVERT_ESTIMATE',
          entity_type: 'Estimate',
          entity_id: estimate.estimate_id,
          entity_number: estimate.estimate_number,
          details: `Converted Estimate ${estimate.estimate_number} to Invoice ${newInvoiceNumber}`,
        });
      } else {
        await saveInvoiceRecordFs(
          db.spreadsheetId,
          newInvoice,
          currentUser.email,
          currentUser.role,
          true
        );
        await saveEstimateRecordFs(
          db.spreadsheetId,
          updatedEstimate,
          currentUser.email,
          currentUser.role,
          false
        );
        await appendActivityLogFs(db.spreadsheetId, {
          user_email: currentUser.email,
          user_role: currentUser.role,
          action: 'CONVERT_ESTIMATE',
          entity_type: 'Estimate',
          entity_id: estimate.estimate_id,
          entity_number: estimate.estimate_number,
          details: `Converted Estimate ${estimate.estimate_number} to Invoice ${newInvoiceNumber}`,
        });
      }

      const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
      setDb(updatedDb);
      setEditingInvoice(
        updatedDb.invoices.find((i) => i.invoice_id === newInvoiceId) || newInvoice
      );
      setNav('create-invoice');
      notify(
        `Converted ${estimate.estimate_number} → Invoice ${newInvoiceNumber}`,
        'success'
      );
    } catch (err: any) {
      notify(parseErrorMessage(err, 'Conversion failed'), 'error');
    }
  };

  const handleDuplicateInvoice = (inv: Invoice) => {
    const newId = crypto.randomUUID();
    const today = todayISO();
    const clone: Invoice = {
      ...inv,
      invoice_id: '',
      invoice_number: '',
      invoice_date: today,
      due_date: addDaysISO(today, 14),
      amount_paid: 0,
      balance_due: inv.grand_total,
      payment_status: 'Unpaid',
      source_estimate_id: '',
      source_estimate_number: '',
      pdf_drive_file_id: '',
      pdf_drive_link: '',
      archived: false,
      payments: [],
      items: inv.items.map((it, idx) => ({
        ...it,
        item_id: crypto.randomUUID(),
        parent_id: newId,
        line_order: idx + 1,
      })),
    };
    setEditingInvoice(clone);
    setNav('create-invoice');
  };

  const handleDuplicateEstimate = (est: Estimate) => {
    const newId = crypto.randomUUID();
    const today = todayISO();
    const clone: Estimate = {
      ...est,
      estimate_id: '',
      estimate_number: '',
      estimate_date: today,
      valid_until: addDaysISO(today, 30),
      status: 'Draft',
      converted_invoice_id: '',
      converted_invoice_number: '',
      pdf_drive_file_id: '',
      pdf_drive_link: '',
      archived: false,
      items: est.items.map((it, idx) => ({
        ...it,
        item_id: crypto.randomUUID(),
        parent_id: newId,
        line_order: idx + 1,
      })),
    };
    setEditingEstimate(clone);
    setNav('create-estimate');
  };

  const handleDriveLinked = async (
    fileId: string,
    webViewLink: string,
    shareMode: ShareMode
  ) => {
    if (!db || !currentUser) return;
    if (previewState.kind === 'INVOICE') {
      const inv = db.invoices.find((i) => i.invoice_id === previewState.id);
      if (!inv) return;
      const updated = {
        ...inv,
        pdf_drive_file_id: fileId,
        pdf_drive_link: webViewLink,
        share_mode: shareMode,
      };
      if (gasMode) {
        await saveInvoiceRecord(
          db.spreadsheetId,
          sheetMap,
          updated,
          currentUser.email,
          currentUser.role,
          false
        );
      } else {
        await saveInvoiceRecordFs(
          db.spreadsheetId,
          updated,
          currentUser.email,
          currentUser.role,
          false
        );
      }
    } else {
      const est = db.estimates.find((e) => e.estimate_id === previewState.id);
      if (!est) return;
      const updated = {
        ...est,
        pdf_drive_file_id: fileId,
        pdf_drive_link: webViewLink,
        share_mode: shareMode,
      };
      if (gasMode) {
        await saveEstimateRecord(
          db.spreadsheetId,
          sheetMap,
          updated,
          currentUser.email,
          currentUser.role,
          false
        );
      } else {
        await saveEstimateRecordFs(
          db.spreadsheetId,
          updated,
          currentUser.email,
          currentUser.role,
          false
        );
      }
    }
    const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
    setDb(updatedDb);
  };

  const previewDoc = useMemo(() => {
    if (!db || !previewState.open) return null;
    if (previewState.kind === 'INVOICE') {
      return db.invoices.find((i) => i.invoice_id === previewState.id) || null;
    }
    return db.estimates.find((e) => e.estimate_id === previewState.id) || null;
  }, [db, previewState]);

  const previewCustomer = useMemo(() => {
    if (!db || !previewDoc) return undefined;
    return db.customers.find(
      (c) =>
        c.customer_id === previewDoc.customer_id ||
        c.name.toLowerCase() === previewDoc.customer_name.toLowerCase()
    );
  }, [db, previewDoc]);

  const navigateTo = (section: NavSection) => {
    if (section === 'create-invoice') {
      setEditingInvoice(null);
    } else if (section === 'create-estimate') {
      setEditingEstimate(null);
    }
    setNav(section);
    setMobileMenuOpen(false);
  };

  // Wait for Firebase Auth initial state before flashing WelcomeScreen
  if (!gasMode && !authReady) {
    return (
      <div className="min-h-screen bg-[#0B3C5D] text-[#F4EBDD] flex flex-col items-center justify-center p-6 text-center">
        <RefreshCw className="w-8 h-8 text-[#1FB5B0] animate-spin mb-3" />
        <p className="text-sm font-semibold">{t.appName}</p>
      </div>
    );
  }

  // Welcome, App Functions & Google Sign-In Flow (outside Google Apps Script)
  if (!gasMode && (needsAuth || !firebaseUser)) {
    const initialInvite =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('ws') ||
          new URLSearchParams(window.location.search).get('db') ||
          new URLSearchParams(window.location.search).get('sheet') ||
          ''
        : '';
    return (
      <WelcomeScreen
        isLoggingIn={isLoggingIn}
        dbError={dbError}
        initialSharedSheetInput={initialInvite}
        onGoogleSignIn={handleLogin}
      />
    );
  }

  // Loading DB State
  if (isLoadingDb && !db) {
    return (
      <div className="min-h-screen bg-[#F7F5F0] flex flex-col items-center justify-center p-6 text-center">
        <RefreshCw className="w-8 h-8 text-[#0B3C5D] animate-spin mb-3" />
        <h2 className="text-base font-bold text-[#0B3C5D]">{t.initializingDb}</h2>
        <p className="text-xs text-slate-600 mt-1">{t.verifyingSheets}</p>
      </div>
    );
  }

  // Error State
  if (dbError && !db) {
    return (
      <div className="min-h-screen bg-[#F7F5F0] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-center">
          <AlertCircle className="w-10 h-10 text-red-600 mx-auto" />
          <h2 className="text-base font-bold text-[#0B3C5D]">{t.unableToLoadDb}</h2>
          <p className="text-xs text-slate-600">{dbError}</p>
          <div className="flex flex-wrap gap-2 justify-center">
            <button
              type="button"
              onClick={() => (firebaseUser || gasMode) && bootstrapDatabase(firebaseUser)}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl"
            >
              {t.retryConnection}
            </button>
            {!gasMode && (
              <>
                <button
                  type="button"
                  onClick={handleUseOwnSheet}
                  className="min-h-[42px] px-4 py-2 text-xs font-medium border border-slate-300 rounded-xl"
                >
                  {t.users.disconnectWorkspaceAction}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="min-h-[42px] px-4 py-2 text-xs font-medium border border-slate-300 rounded-xl"
                >
                  {t.signOut}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Access Denied only if user is explicitly marked Disabled in Users sheet
  if (db && currentUser && currentUser.status === 'Disabled') {
    return (
      <div className="min-h-screen bg-[#F7F5F0] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-center">
          <Shield className="w-10 h-10 text-red-600 mx-auto" />
          <h2 className="text-base font-bold text-[#0B3C5D]">{t.accessRestricted}</h2>
          <p className="text-xs text-slate-600">
            {t.accountLabel} <strong>{firebaseUser?.email}</strong> {t.currentlyDisabled}.{' '}
            {t.contactAdmin}
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[42px] px-4 py-2 text-xs font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl"
          >
            {t.signOut}
          </button>
        </div>
      </div>
    );
  }

  if (!db || !currentUser) return null;

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.FC<{ className?: string }>;
    adminOnly?: boolean;
  }> = [
    { id: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
    { id: 'create-invoice', label: t.nav['create-invoice'], icon: PlusCircle },
    { id: 'invoice-history', label: t.nav['invoice-history'], icon: History },
    { id: 'create-estimate', label: t.nav['create-estimate'], icon: FilePlus2 },
    { id: 'estimate-history', label: t.nav['estimate-history'], icon: FileCheck2 },
    { id: 'customers', label: t.nav.customers, icon: Users },
    { id: 'products', label: t.nav.products, icon: Package },
    { id: 'reports', label: t.nav.reports, icon: BarChart3 },
    { id: 'settings', label: t.nav.settings, icon: Settings },
    { id: 'users', label: t.nav.users, icon: Shield, adminOnly: true },
  ];

  const visibleNavItems = navItems.filter((item) => !item.adminOnly || isAdmin);

  return (
    <div className="min-h-screen bg-[#F7F5F0] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:start-0 bg-[#0B3C5D] text-[#F4EBDD] z-30">
        <div className="p-4 border-b border-white/10 space-y-3">
          <div className="flex items-center gap-3">
            <img
              src={db.settings.logo_data_url || '/assets/boli-logo.svg'}
              alt={db.settings.company_name || 'Boli'}
              referrerPolicy="no-referrer"
              className="h-9 w-auto object-contain bg-[#F4EBDD] rounded-md p-1 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-[#F4EBDD] truncate">
                {t.appName}
              </div>
              <div className="text-[10px] font-semibold tracking-wider text-[#8ADBCB] truncate">
                {t.appTagline}
              </div>
            </div>
          </div>

          {/* Active Company Profile Switcher (Max 2 profiles per user) */}
          {!gasMode && (
            <div className="bg-white/10 rounded-xl p-2 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] text-[#8ADBCB] px-1">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Building2 className="w-3 h-3" />
                  <span>{t.profiles.slotLabel.replace('{slot}', String(activeSlot))}</span>
                </span>
                <span className="font-mono-num">{Math.max(1, profiles.length || 1)}/2</span>
              </div>
              <div className="text-xs font-semibold text-[#F4EBDD] px-1 truncate">
                {db.settings.company_name}
              </div>
              {profiles.length > 1 ? (
                <div className="grid grid-cols-2 gap-1 pt-0.5">
                  {profiles.map((p) => (
                    <button
                      key={p.slot}
                      type="button"
                      onClick={() => p.slot !== activeSlot && handleSwitchProfile(p.slot)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold truncate transition-colors ${
                        p.slot === activeSlot
                          ? 'bg-[#1FB5B0] text-[#0B3C5D]'
                          : 'bg-white/10 text-[#F4EBDD]/80 hover:bg-white/20'
                      }`}
                      title={p.company_name}
                    >
                      {p.company_name}
                    </button>
                  ))}
                </div>
              ) : (
                isAdmin && (
                  <button
                    type="button"
                    onClick={() => navigateTo('settings')}
                    className="w-full px-2 py-1 rounded-lg text-[11px] font-medium text-[#8ADBCB] hover:bg-white/10 text-start truncate"
                  >
                    + {t.profiles.addSecondBtn}
                  </button>
                )
              )}
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = nav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1FB5B0] text-[#0B3C5D] font-bold'
                    : 'text-[#F4EBDD]/85 hover:bg-white/10'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10">
          <div className="px-3 py-2 bg-white/10 rounded-xl flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F4EBDD] truncate">{currentUser.name}</div>
              <div className="text-[11px] text-[#8ADBCB] truncate">
                {translateRole(currentUser.role)}
              </div>
            </div>
            {!gasMode && (
              <button
                type="button"
                onClick={handleLogout}
                title={t.signOut}
                className="p-2 text-[#F4EBDD]/80 hover:text-white hover:bg-white/10 rounded-lg"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Sticky Top App Bar (50px) */}
      <header className="lg:hidden sticky top-0 z-30 h-[50px] bg-[#0B3C5D]/95 backdrop-blur-md text-[#F4EBDD] px-3 flex items-center justify-between gap-2.5 shrink-0 border-b border-white/10">
        <div className="flex items-center gap-2.5 min-w-0">
          {nav === 'create-invoice' || nav === 'create-estimate' ? (
            <button
              type="button"
              onClick={() =>
                navigateTo(nav === 'create-invoice' ? 'invoice-history' : 'estimate-history')
              }
              aria-label={t.common.cancel}
              className="btn-tactile min-h-[44px] min-w-[44px] -ms-1 flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/15 text-[#F4EBDD] shrink-0"
            >
              <ArrowLeft className="w-5 h-5 rtl:rotate-180" />
            </button>
          ) : (
            <img
              src={db.settings.logo_data_url || '/assets/boli-logo.svg'}
              alt={db.settings.company_name || 'Boli'}
              referrerPolicy="no-referrer"
              className="h-7 w-auto max-w-[44px] object-contain bg-[#F4EBDD] rounded-lg px-1 py-0.5 shrink-0"
            />
          )}
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight truncate">
              {visibleNavItems.find((n) => n.id === nav)?.label || db.settings.company_name}
            </div>
            <div className="text-[10px] font-medium text-[#8ADBCB] leading-tight truncate">
              {db.settings.company_name || t.appName}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={refreshDb}
            aria-label={t.syncSheets}
            className="btn-tactile min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/15"
          >
            <RefreshCw className={`w-4 h-4 ${isLoadingDb ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label={t.menuMobile}
            className="btn-tactile min-h-[44px] min-w-[44px] -me-1 flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/15"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 lg:ps-64 flex flex-col min-w-0">
        {/* Desktop Top Utility Strip */}
        <div className="hidden lg:flex items-center justify-between px-8 py-3.5 bg-white border-b border-slate-200">
          <div className="text-xs text-slate-500">
            {visibleNavItems.find((n) => n.id === nav)?.label}
          </div>
          <div className="flex items-center gap-3">
            {db.spreadsheetUrl && (
              <a
                href={db.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-slate-600 hover:text-[#0F2744] inline-flex items-center gap-1"
              >
                <span>{t.googleSheetDb}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {!gasMode && (
              <button
                type="button"
                onClick={() => setConnectModalOpen(true)}
                className="min-h-[36px] px-3 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{t.users.connectWorkspaceBtn}</span>
              </button>
            )}
            <button
              type="button"
              onClick={refreshDb}
              disabled={isLoadingDb}
              className="min-h-[36px] px-3 py-1.5 text-xs font-semibold bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingDb ? 'animate-spin' : ''}`} />
              <span>{isLoadingDb ? t.syncing : t.syncSheets}</span>
            </button>
          </div>
        </div>

        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto pb-28 lg:pb-10">
          {nav === 'dashboard' && (
            <DashboardView
              db={db}
              onNavigate={navigateTo}
              onPreviewInvoice={(inv) =>
                setPreviewState({ open: true, kind: 'INVOICE', id: inv.invoice_id })
              }
              onPreviewEstimate={(est) =>
                setPreviewState({ open: true, kind: 'ESTIMATE', id: est.estimate_id })
              }
            />
          )}

          {nav === 'create-invoice' && (
            <InvoiceEditor
              initialInvoice={editingInvoice}
              customers={db.customers}
              products={db.products}
              settings={db.settings}
              currentUser={currentUser}
              onSaveInvoice={handleSaveInvoice}
              onRecordPayment={handleRecordPayment}
              onPreview={(inv) =>
                setPreviewState({ open: true, kind: 'INVOICE', id: inv.invoice_id })
              }
              onCancel={() => navigateTo('invoice-history')}
              onNotify={notify}
            />
          )}

          {nav === 'invoice-history' && (
            <InvoiceHistoryView
              invoices={db.invoices}
              settings={db.settings}
              isAdmin={isAdmin}
              onCreateNew={() => navigateTo('create-invoice')}
              onView={(inv) =>
                setPreviewState({ open: true, kind: 'INVOICE', id: inv.invoice_id })
              }
              onEdit={(inv) => {
                setEditingInvoice(inv);
                setNav('create-invoice');
              }}
              onDuplicate={handleDuplicateInvoice}
              onArchive={async (inv) => {
                if (gasMode) {
                  await saveInvoiceRecord(
                    db.spreadsheetId,
                    sheetMap,
                    { ...inv, archived: true },
                    currentUser.email,
                    currentUser.role,
                    false
                  );
                  await appendActivityLog(db.spreadsheetId, {
                    user_email: currentUser.email,
                    user_role: currentUser.role,
                    action: 'ARCHIVE_INVOICE',
                    entity_type: 'Invoice',
                    entity_id: inv.invoice_id,
                    entity_number: inv.invoice_number,
                    details: `Archived invoice ${inv.invoice_number}`,
                  });
                } else {
                  await saveInvoiceRecordFs(
                    db.spreadsheetId,
                    { ...inv, archived: true },
                    currentUser.email,
                    currentUser.role,
                    false
                  );
                  await appendActivityLogFs(db.spreadsheetId, {
                    user_email: currentUser.email,
                    user_role: currentUser.role,
                    action: 'ARCHIVE_INVOICE',
                    entity_type: 'Invoice',
                    entity_id: inv.invoice_id,
                    entity_number: inv.invoice_number,
                    details: `Archived invoice ${inv.invoice_number}`,
                  });
                }
                const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
                setDb(updatedDb);
              }}
              onNotify={notify}
            />
          )}

          {nav === 'create-estimate' && (
            <EstimateEditor
              initialEstimate={editingEstimate}
              customers={db.customers}
              products={db.products}
              settings={db.settings}
              currentUser={currentUser}
              onSaveEstimate={handleSaveEstimate}
              onConvertToInvoice={handleConvertEstimateToInvoice}
              onPreview={(est) =>
                setPreviewState({ open: true, kind: 'ESTIMATE', id: est.estimate_id })
              }
              onCancel={() => navigateTo('estimate-history')}
              onNotify={notify}
            />
          )}

          {nav === 'estimate-history' && (
            <EstimateHistoryView
              estimates={db.estimates}
              settings={db.settings}
              isAdmin={isAdmin}
              onCreateNew={() => navigateTo('create-estimate')}
              onView={(est) =>
                setPreviewState({ open: true, kind: 'ESTIMATE', id: est.estimate_id })
              }
              onEdit={(est) => {
                setEditingEstimate(est);
                setNav('create-estimate');
              }}
              onDuplicate={handleDuplicateEstimate}
              onUpdateStatus={async (est, newStatus: EstimateStatus) => {
                if (gasMode) {
                  await saveEstimateRecord(
                    db.spreadsheetId,
                    sheetMap,
                    { ...est, status: newStatus },
                    currentUser.email,
                    currentUser.role,
                    false
                  );
                } else {
                  await saveEstimateRecordFs(
                    db.spreadsheetId,
                    { ...est, status: newStatus },
                    currentUser.email,
                    currentUser.role,
                    false
                  );
                }
                const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
                setDb(updatedDb);
                notify(`Estimate ${est.estimate_number} marked as ${newStatus}`, 'success');
              }}
              onConvertToInvoice={handleConvertEstimateToInvoice}
              onArchive={async (est) => {
                if (gasMode) {
                  await saveEstimateRecord(
                    db.spreadsheetId,
                    sheetMap,
                    { ...est, archived: true },
                    currentUser.email,
                    currentUser.role,
                    false
                  );
                } else {
                  await saveEstimateRecordFs(
                    db.spreadsheetId,
                    { ...est, archived: true },
                    currentUser.email,
                    currentUser.role,
                    false
                  );
                }
                const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
                setDb(updatedDb);
              }}
              onNotify={notify}
            />
          )}

          {nav === 'customers' && (
            <CustomersView
              customers={db.customers}
              invoices={db.invoices}
              estimates={db.estimates}
              settings={db.settings}
              onSaveCustomer={async (cust) => {
                if (gasMode) {
                  await saveCustomerRecord(
                    db.spreadsheetId,
                    cust,
                    currentUser.email,
                    currentUser.role
                  );
                } else {
                  await saveCustomerRecordFs(
                    db.spreadsheetId,
                    cust,
                    currentUser.email,
                    currentUser.role
                  );
                }
                const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
                setDb(updatedDb);
              }}
              onPreviewInvoice={(inv) =>
                setPreviewState({ open: true, kind: 'INVOICE', id: inv.invoice_id })
              }
              onPreviewEstimate={(est) =>
                setPreviewState({ open: true, kind: 'ESTIMATE', id: est.estimate_id })
              }
              onNotify={notify}
            />
          )}

          {nav === 'products' && (
            <ProductsView
              products={db.products}
              settings={db.settings}
              onSaveProduct={async (prod) => {
                if (gasMode) {
                  await saveProductRecord(
                    db.spreadsheetId,
                    prod,
                    currentUser.email,
                    currentUser.role
                  );
                } else {
                  await saveProductRecordFs(
                    db.spreadsheetId,
                    prod,
                    currentUser.email,
                    currentUser.role
                  );
                }
                const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
                setDb(updatedDb);
              }}
              onNotify={notify}
            />
          )}

          {nav === 'reports' && <ReportsView db={db} onNotify={notify} />}

          {nav === 'settings' && (
            <SettingsView
              settings={db.settings}
              isAdmin={isAdmin}
              profiles={profiles}
              activeSlot={activeSlot}
              gasMode={gasMode}
              onSwitchProfile={handleSwitchProfile}
              onCreateSecondProfile={handleCreateSecondProfile}
              onUnlinkSecondProfile={handleUnlinkSecondProfile}
              onSaveSettings={async (updated: CompanySettings) => {
                if (gasMode) {
                  await saveCompanySettings(
                    db.spreadsheetId,
                    updated,
                    currentUser.email,
                    currentUser.role
                  );
                } else {
                  await saveCompanySettingsFs(
                    db.spreadsheetId,
                    updated,
                    currentUser.email,
                    currentUser.role
                  );
                }
                const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
                setDb(updatedDb);
                if (!gasMode && firebaseUser?.uid) {
                  const updatedProfiles = await updateProfileSlotNameFs(
                    firebaseUser.uid,
                    activeSlot,
                    db.spreadsheetId,
                    updatedDb.settings.company_name
                  );
                  setProfiles(updatedProfiles);
                }
              }}
              onNotify={notify}
            />
          )}

          {nav === 'users' && (
            <UsersView
              users={db.users}
              currentUser={currentUser}
              spreadsheetId={db.spreadsheetId}
              companyName={db.settings.company_name}
              gasMode={gasMode}
              onSaveUser={async (u) => {
                const shareRes = gasMode
                  ? await saveUserRecord(
                      db.spreadsheetId,
                      u,
                      currentUser.email,
                      currentUser.role
                    )
                  : await saveWorkspaceMemberFs(
                      db.spreadsheetId,
                      u,
                      currentUser.email,
                      currentUser.role
                    );
                const updatedDb = await reloadActiveDb(db.spreadsheetId, db.spreadsheetUrl);
                setDb(updatedDb);
                return shareRes;
              }}
              onSyncDriveAccess={async () => {
                if (!gasMode) return db.users.filter((u) => u.status === 'Active').length;
                return syncWorkspaceDriveAccess(db.spreadsheetId, db.users, currentUser.email);
              }}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation (60px, hidden on full-screen editors so editor CTA bar has clean bottom dock) */}
      {nav !== 'create-invoice' && nav !== 'create-estimate' && (
        <nav
          aria-label="Primary Mobile Navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-xl border-t border-slate-200/90 shadow-[0_-4px_20px_-4px_rgba(11,60,93,0.08)] pb-safe"
        >
          <div className="h-[60px] grid grid-cols-5 items-center px-1.5">
            <button
              type="button"
              onClick={() => navigateTo('dashboard')}
              className={`btn-tactile relative flex flex-col items-center justify-center min-h-[48px] rounded-xl ${
                nav === 'dashboard' ? 'text-[#0B3C5D] font-bold' : 'text-slate-500 font-medium'
              }`}
            >
              {nav === 'dashboard' && (
                <span className="absolute top-0.5 w-6 h-0.5 rounded-full bg-[#1FB5B0]" />
              )}
              <LayoutDashboard className="w-[21px] h-[21px]" />
              <span className="text-[10px] tracking-tight mt-1 truncate max-w-full px-0.5">
                {t.homeMobile}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('invoice-history')}
              className={`btn-tactile relative flex flex-col items-center justify-center min-h-[48px] rounded-xl ${
                nav === 'invoice-history'
                  ? 'text-[#0B3C5D] font-bold'
                  : 'text-slate-500 font-medium'
              }`}
            >
              {nav === 'invoice-history' && (
                <span className="absolute top-0.5 w-6 h-0.5 rounded-full bg-[#1FB5B0]" />
              )}
              <FileText className="w-[21px] h-[21px]" />
              <span className="text-[10px] tracking-tight mt-1 truncate max-w-full px-0.5">
                {t.invoicesMobile}
              </span>
            </button>

            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={() => navigateTo('create-invoice')}
                aria-label={t.newInvMobile}
                className="btn-tactile w-12 h-11 rounded-2xl bg-[#0B3C5D] text-[#F4EBDD] shadow-md shadow-[#0B3C5D]/25 ring-2 ring-[#1FB5B0]/35 flex flex-col items-center justify-center"
              >
                <Plus className="w-5 h-5 text-[#1FB5B0]" strokeWidth={2.5} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => navigateTo('estimate-history')}
              className={`btn-tactile relative flex flex-col items-center justify-center min-h-[48px] rounded-xl ${
                nav === 'estimate-history'
                  ? 'text-[#0B3C5D] font-bold'
                  : 'text-slate-500 font-medium'
              }`}
            >
              {nav === 'estimate-history' && (
                <span className="absolute top-0.5 w-6 h-0.5 rounded-full bg-[#1FB5B0]" />
              )}
              <FileCheck2 className="w-[21px] h-[21px]" />
              <span className="text-[10px] tracking-tight mt-1 truncate max-w-full px-0.5">
                {t.estimatesMobile}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className={`btn-tactile relative flex flex-col items-center justify-center min-h-[48px] rounded-xl ${
                mobileMenuOpen ? 'text-[#0B3C5D] font-bold' : 'text-slate-500 font-medium'
              }`}
            >
              <Menu className="w-[21px] h-[21px]" />
              <span className="text-[10px] tracking-tight mt-1 truncate max-w-full px-0.5">
                {t.menuMobile}
              </span>
            </button>
          </div>
        </nav>
      )}

      {/* Modern Mobile Bottom Sheet Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-end"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-[#F7F5F0] rounded-t-3xl flex flex-col shadow-2xl max-h-[88dvh] overflow-hidden pb-safe"
          >
            {/* Drag Handle */}
            <div className="pt-2.5 pb-1 flex justify-center bg-[#0B3C5D]">
              <span className="w-10 h-1.5 rounded-full bg-white/25" />
            </div>

            {/* Navy Company Identity Header */}
            <div className="px-4 pb-4 pt-1 bg-[#0B3C5D] text-[#F4EBDD] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={db.settings.logo_data_url || '/assets/boli-logo.svg'}
                  alt={db.settings.company_name || 'Boli'}
                  referrerPolicy="no-referrer"
                  className="h-9 w-auto max-w-[52px] object-contain bg-[#F4EBDD] rounded-xl p-1 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">{db.settings.company_name}</div>
                  <div className="text-[11px] text-[#8ADBCB] truncate">
                    {currentUser.email} · {translateRole(currentUser.role)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={t.common.close}
                className="btn-tactile min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {!gasMode && profiles.length > 1 && (
                <div className="p-3 rounded-2xl bg-[#F4EBDD] border border-[#0B3C5D]/15 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#0B3C5D]/70">
                    <span className="inline-flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-[#1FB5B0]" />
                      <span>{t.profiles.sectionTitle}</span>
                    </span>
                    <span className="font-mono-num">{profiles.length}/2</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {profiles.map((p) => (
                      <button
                        key={p.slot}
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          if (p.slot !== activeSlot) handleSwitchProfile(p.slot);
                        }}
                        className={`btn-tactile min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold truncate ${
                          p.slot === activeSlot
                            ? 'bg-[#0B3C5D] text-[#F4EBDD] shadow-xs'
                            : 'bg-white text-[#0B3C5D] border border-slate-200'
                        }`}
                      >
                        {p.company_name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 2-Column Tactile Navigation Tile Grid */}
              <div className="grid grid-cols-2 gap-2.5">
                {visibleNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = nav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`btn-tactile min-h-[56px] px-3.5 py-3 rounded-2xl text-start flex items-center gap-3 border ${
                        active
                          ? 'bg-[#0B3C5D] text-[#F4EBDD] border-[#0B3C5D] shadow-sm'
                          : 'bg-white text-[#0B3C5D] border-slate-200/90 hover:border-slate-300'
                      }`}
                    >
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          active ? 'bg-white/15 text-[#1FB5B0]' : 'bg-[#F4EBDD]/70 text-[#0B3C5D]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-bold leading-snug line-clamp-2">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {!gasMode && (
                <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setConnectModalOpen(true);
                    }}
                    className="btn-tactile w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-[#0B3C5D] flex items-center justify-center gap-2"
                  >
                    <Link2 className="w-4 h-4 text-[#1FB5B0]" />
                    <span>{t.users.connectWorkspaceBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="btn-tactile w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{t.signOut}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Document Preview & Share Modal */}
      <DocumentPreviewModal
        open={previewState.open}
        kind={previewState.kind}
        document={previewDoc}
        customer={previewCustomer}
        settings={db.settings}
        isAdmin={isAdmin}
        gasMode={gasMode}
        onClose={() => setPreviewState({ ...previewState, open: false })}
        onDriveLinked={handleDriveLinked}
        onNotify={notify}
      />

      {/* Connect Shared Workspace Modal */}
      {connectModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-0 sm:p-4">
          <form
            onSubmit={handleConnectSharedSheet}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl p-4 sm:p-6 space-y-4 pb-safe"
          >
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0B3C5D]">
                {t.users.connectWorkspaceTitle}
              </h2>
              <button
                type="button"
                onClick={() => setConnectModalOpen(false)}
                className="btn-tactile min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">{t.users.connectWorkspaceDesc}</p>
            <input
              type="text"
              dir="ltr"
              required
              value={sheetConnectInput}
              onChange={(e) => setSheetConnectInput(e.target.value)}
              placeholder={t.users.connectWorkspacePlaceholder}
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
            <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-1">
              {(gasMode ? getStoredWorkspaceSheetId() : getStoredWorkspaceId()) ? (
                <button
                  type="button"
                  onClick={handleUseOwnSheet}
                  className="btn-tactile w-full sm:w-auto min-h-[46px] px-4 py-2 text-xs font-semibold border border-slate-300 rounded-xl text-slate-700"
                >
                  {t.users.disconnectWorkspaceAction}
                </button>
              ) : (
                <div />
              )}
              <div className="flex flex-col-reverse sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(false)}
                  className="btn-tactile w-full sm:w-auto min-h-[46px] px-4 py-2 text-xs font-semibold border border-slate-300 rounded-xl text-slate-700"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className="btn-tactile w-full sm:w-auto min-h-[46px] px-5 py-2 text-xs font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl shadow-xs"
                >
                  {t.users.connectWorkspaceAction}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-[58px] inset-x-3 sm:inset-x-auto sm:top-4 sm:end-4 z-[60] sm:max-w-sm bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg rounded-2xl px-4 py-3 flex items-center gap-2.5 text-sm">
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          )}
          <span className="font-medium text-slate-800">{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
