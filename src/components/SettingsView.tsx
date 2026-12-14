import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  CloudUpload,
  Eye,
  Globe,
  Link2,
  Palette,
  PlusCircle,
  RotateCcw,
  Save,
  ShieldAlert,
  Stamp,
  Trash2,
  X,
} from 'lucide-react';
import {
  CompanyProfileSlot,
  CompanySettings,
  DocumentThemeId,
  ShareMode,
} from '../types';
import { uploadFileToDrive } from '../services/googleWorkspaceService';
import { compressLogoToDataUrl, compressSealToDataUrl } from '../services/firestoreService';
import { ConfirmDialog } from './ConfirmDialog';
import { DocumentPreviewModal } from './DocumentPreviewModal';
import { useLanguage } from '../i18n';
import {
  buildSampleEstimate,
  buildSampleInvoice,
  DOCUMENT_THEME_LIST,
} from '../themes/documentThemes';

interface CreateSecondProfileInput {
  companyName: string;
  registrationNumber?: string;
  defaultCurrency?: string;
  address?: string;
  contactNumber?: string;
  invoiceTheme?: DocumentThemeId;
  estimateTheme?: DocumentThemeId;
  existingSheetIdOrUrl?: string;
}

interface SettingsViewProps {
  settings: CompanySettings;
  isAdmin: boolean;
  profiles?: CompanyProfileSlot[];
  activeSlot?: 1 | 2;
  gasMode?: boolean;
  onSwitchProfile?: (slot: 1 | 2) => Promise<void>;
  onCreateSecondProfile?: (input: CreateSecondProfileInput) => Promise<void>;
  onUnlinkSecondProfile?: () => Promise<void>;
  onSaveSettings: (updated: CompanySettings) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const DEFAULT_BOLI_LOGO = '/assets/boli-logo.svg';

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  isAdmin,
  profiles = [],
  activeSlot = 1,
  gasMode = false,
  onSwitchProfile,
  onCreateSecondProfile,
  onUnlinkSecondProfile,
  onSaveSettings,
  onNotify,
}) => {
  const { lang, isDv, setLang, t } = useLanguage();
  const [form, setForm] = useState<CompanySettings>(settings);
  const [additionalCurrenciesText, setAdditionalCurrenciesText] = useState(
    (settings.additional_currencies || []).join(', ')
  );
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingSeal, setIsUploadingSeal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  // Dual Company Profile states
  const [switchingSlot, setSwitchingSlot] = useState<1 | 2 | null>(null);
  const [createProfileModalOpen, setCreateProfileModalOpen] = useState(false);
  const [confirmUnlinkOpen, setConfirmUnlinkOpen] = useState(false);
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [isUnlinking, setIsUnlinking] = useState(false);
  const [newProfileForm, setNewProfileForm] = useState<{
    companyName: string;
    registrationNumber: string;
    defaultCurrency: string;
    contactNumber: string;
    address: string;
    theme: DocumentThemeId;
    linkExisting: boolean;
    existingSheetIdOrUrl: string;
  }>({
    companyName: '',
    registrationNumber: '',
    defaultCurrency: settings.default_currency || 'MVR',
    contactNumber: '',
    address: '',
    theme: 'classic-navy',
    linkExisting: false,
    existingSheetIdOrUrl: '',
  });

  // Theme sample preview states
  const [sampleKind, setSampleKind] = useState<'INVOICE' | 'ESTIMATE'>('INVOICE');
  const [fullSampleModal, setFullSampleModal] = useState<{
    open: boolean;
    themeId: DocumentThemeId;
    kind: 'INVOICE' | 'ESTIMATE';
  }>({
    open: false,
    themeId: settings.invoice_theme || 'classic-navy',
    kind: 'INVOICE',
  });

  useEffect(() => {
    setForm(settings);
    setAdditionalCurrenciesText((settings.additional_currencies || []).join(', '));
  }, [settings]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify(t.settings.logoTypeErr, 'error');
      return;
    }

    try {
      setIsUploadingLogo(true);
      if (gasMode) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Failed to read image file'));
          reader.readAsDataURL(file);
        });

        const uploaded = await uploadFileToDrive({
          blob: file,
          fileName: `boli-logo-${Date.now()}-${file.name}`,
          mimeType: file.type,
          folderType: 'assets',
          shareMode: 'private',
        });

        setForm((prev) => ({
          ...prev,
          logo_drive_file_id: uploaded.fileId,
          logo_data_url: dataUrl,
        }));
      } else {
        const dataUrl = await compressLogoToDataUrl(file);
        setForm((prev) => ({
          ...prev,
          logo_drive_file_id: '',
          logo_data_url: dataUrl,
        }));
      }
      onNotify(t.settings.logoUploadedToast, 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Logo upload failed', 'error');
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleSealUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify(t.settings.sealTypeErr, 'error');
      return;
    }

    try {
      setIsUploadingSeal(true);
      const dataUrl = await compressSealToDataUrl(file);
      if (gasMode) {
        await uploadFileToDrive({
          blob: file,
          fileName: `boli-seal-${Date.now()}-${file.name}`,
          mimeType: file.type,
          folderType: 'assets',
          shareMode: 'private',
        });
      }
      setForm((prev) => ({
        ...prev,
        seal_data_url: dataUrl,
      }));
      onNotify(t.settings.sealUploadedToast, 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Company seal upload failed', 'error');
    } finally {
      setIsUploadingSeal(false);
    }
  };

  const handleConfirmSave = async () => {
    try {
      setIsSaving(true);
      const parsedCurrencies = additionalCurrenciesText
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter((c) => c.length > 0 && c !== form.default_currency.toUpperCase());

      const updated: CompanySettings = {
        ...form,
        additional_currencies: Array.from(new Set(parsedCurrencies)),
      };
      await onSaveSettings(updated);
      setConfirmSaveOpen(false);
      onNotify(t.settings.savedToast, 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Failed to save settings', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSwitchProfileClick = async (slot: 1 | 2) => {
    if (!onSwitchProfile || slot === activeSlot) return;
    try {
      setSwitchingSlot(slot);
      await onSwitchProfile(slot);
    } catch (err: any) {
      onNotify(err?.message || 'Failed to switch company profile', 'error');
    } finally {
      setSwitchingSlot(null);
    }
  };

  const handleCreateSecondSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateSecondProfile) return;
    if (profiles.length >= 2) {
      onNotify(t.profiles.maxReachedErr, 'error');
      return;
    }
    if (!newProfileForm.companyName.trim() && !newProfileForm.linkExisting) {
      onNotify(t.profiles.companyNamePlaceholder, 'error');
      return;
    }
    try {
      setIsCreatingProfile(true);
      await onCreateSecondProfile({
        companyName: newProfileForm.companyName.trim() || 'Second Company',
        registrationNumber: newProfileForm.registrationNumber.trim(),
        defaultCurrency: newProfileForm.defaultCurrency.trim() || 'MVR',
        address: newProfileForm.address.trim(),
        contactNumber: newProfileForm.contactNumber.trim(),
        invoiceTheme: newProfileForm.theme,
        estimateTheme: newProfileForm.theme,
        existingSheetIdOrUrl: newProfileForm.linkExisting
          ? newProfileForm.existingSheetIdOrUrl.trim()
          : undefined,
      });
      setCreateProfileModalOpen(false);
      setNewProfileForm({
        companyName: '',
        registrationNumber: '',
        defaultCurrency: settings.default_currency || 'MVR',
        contactNumber: '',
        address: '',
        theme: 'classic-navy',
        linkExisting: false,
        existingSheetIdOrUrl: '',
      });
    } catch (err: any) {
      onNotify(err?.message || 'Could not create 2nd company profile', 'error');
    } finally {
      setIsCreatingProfile(false);
    }
  };

  const handleConfirmUnlink = async () => {
    if (!onUnlinkSecondProfile) return;
    try {
      setIsUnlinking(true);
      await onUnlinkSecondProfile();
      setConfirmUnlinkOpen(false);
    } catch (err: any) {
      onNotify(err?.message || 'Could not unlink profile', 'error');
    } finally {
      setIsUnlinking(false);
    }
  };

  const activeInvTheme = form.invoice_theme || 'classic-navy';
  const activeEstTheme = form.estimate_theme || 'classic-navy';

  const sampleSettings: CompanySettings = {
    ...form,
    invoice_theme: fullSampleModal.themeId,
    estimate_theme: fullSampleModal.themeId,
  };
  const sampleDoc =
    fullSampleModal.kind === 'INVOICE'
      ? buildSampleInvoice(sampleSettings)
      : buildSampleEstimate(sampleSettings);

  return (
    <div className="space-y-5 sm:space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0B3C5D] tracking-tight">
            {t.settings.title}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">{t.settings.subtitle}</p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setConfirmSaveOpen(true)}
            className="w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-5 py-2.5 text-sm font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-xs btn-tactile inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4 text-[#1FB5B0]" />
            <span>{t.settings.saveSettings}</span>
          </button>
        )}
      </div>

      {/* Language & Direction (Available to all users) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-[#F4EBDD] text-[#0B3C5D] shrink-0">
            <Globe className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#0B3C5D]">
              {t.settings.languageSection}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{t.settings.languageSectionSub}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`text-start min-h-[58px] p-4 rounded-2xl border transition-colors flex items-center justify-between gap-3 btn-tactile ${
              lang === 'en'
                ? 'bg-[#F4EBDD]/70 border-[#0B3C5D]'
                : 'bg-white border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div>
              <div className="text-sm font-semibold text-[#0B3C5D]">{t.settings.englishOption}</div>
              <div className="text-xs text-slate-500 mt-0.5">{t.settings.englishDesc}</div>
            </div>
            {lang === 'en' && <Check className="w-4 h-4 text-[#1FB5B0] shrink-0" />}
          </button>

          <button
            type="button"
            onClick={() => setLang('dv')}
            className={`text-start min-h-[58px] p-4 rounded-2xl border transition-colors flex items-center justify-between gap-3 btn-tactile ${
              lang === 'dv'
                ? 'bg-[#F4EBDD]/70 border-[#0B3C5D]'
                : 'bg-white border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div>
              <div className="text-sm font-semibold text-[#0B3C5D]">{t.settings.dhivehiOption}</div>
              <div className="text-xs text-slate-500 mt-0.5">{t.settings.dhivehiDesc}</div>
            </div>
            {lang === 'dv' && <Check className="w-4 h-4 text-[#1FB5B0] shrink-0" />}
          </button>
        </div>
      </div>

      {!isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
          <ShieldAlert className="w-8 h-8 text-amber-600 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">{t.settings.adminRequired}</h2>
          <p className="text-sm text-slate-600">{t.settings.adminOnlyDesc}</p>
        </div>
      )}

      {isAdmin && (
        <>
          {/* Company Profiles (Up to 2 per user) */}
          {!gasMode && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-[#F4EBDD] text-[#0B3C5D] shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-semibold text-[#0B3C5D]">
                        {t.profiles.sectionTitle}
                      </h2>
                      <span className="text-xs font-mono-num font-semibold text-[#1FB5B0]">
                        {t.profiles.limitBadge.replace(
                          '{count}',
                          String(Math.max(1, Math.min(2, profiles.length || 1)))
                        )}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{t.profiles.sectionDesc}</p>
                  </div>
                </div>

                {profiles.length < 2 && onCreateSecondProfile && (
                  <button
                    type="button"
                    onClick={() => setCreateProfileModalOpen(true)}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-xs font-semibold bg-[#1FB5B0] text-[#0B3C5D] rounded-xl hover:bg-[#8ADBCB] btn-tactile inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>{t.profiles.addSecondBtn}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(profiles.length > 0
                  ? profiles
                  : [
                      {
                        slot: 1 as const,
                        profile_id: 'primary',
                        company_name: settings.company_name,
                        spreadsheet_id: '',
                        spreadsheet_url: '',
                      },
                    ]
                ).map((profile) => {
                  const isCurrent = profile.slot === activeSlot;
                  const isBusy = switchingSlot === profile.slot;
                  return (
                    <div
                      key={profile.slot}
                      className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                        isCurrent
                          ? 'bg-[#F4EBDD]/60 border-[#0B3C5D]'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-[#1FB5B0]">
                            {t.profiles.slotLabel.replace('{slot}', String(profile.slot))}
                          </div>
                          <div className="text-sm font-bold text-[#0B3C5D] truncate mt-0.5">
                            {profile.company_name}
                          </div>
                        </div>
                        {isCurrent && (
                          <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-[#0B3C5D] text-[#F4EBDD] shrink-0">
                            {t.profiles.activeLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                        {!isCurrent && onSwitchProfile ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSwitchProfileClick(profile.slot)}
                            className="min-h-[42px] sm:min-h-[36px] px-3.5 py-1.5 text-xs font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] btn-tactile whitespace-nowrap"
                          >
                            {isBusy ? t.common.processing : t.profiles.switchBtn}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-500">
                            {isCurrent ? t.profiles.activeLabel : ''}
                          </span>
                        )}

                        {profile.slot === 2 && onUnlinkSecondProfile && (
                          <button
                            type="button"
                            onClick={() => setConfirmUnlinkOpen(true)}
                            className="min-h-[42px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-xl btn-tactile inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{t.profiles.removeBtn}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Invoice & Estimate Themes */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-[#F4EBDD] text-[#0B3C5D] shrink-0">
                  <Palette className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#0B3C5D]">
                    {t.settings.themesSection}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">{t.settings.themesSectionSub}</p>
                </div>
              </div>

              <div className="w-full sm:w-auto flex items-center bg-[#F4EBDD] p-1 rounded-xl self-start shrink-0">
                <button
                  type="button"
                  onClick={() => setSampleKind('INVOICE')}
                  className={`flex-1 sm:flex-initial min-h-[38px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap btn-tactile ${
                    sampleKind === 'INVOICE'
                      ? 'bg-[#0B3C5D] text-[#F4EBDD]'
                      : 'text-[#0B3C5D] hover:bg-white/60'
                  }`}
                >
                  {t.settings.invoiceSampleTab}
                </button>
                <button
                  type="button"
                  onClick={() => setSampleKind('ESTIMATE')}
                  className={`flex-1 sm:flex-initial min-h-[38px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap btn-tactile ${
                    sampleKind === 'ESTIMATE'
                      ? 'bg-[#0B3C5D] text-[#F4EBDD]'
                      : 'text-[#0B3C5D] hover:bg-white/60'
                  }`}
                >
                  {t.settings.estimateSampleTab}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {DOCUMENT_THEME_LIST.map((theme) => {
                const isInvSelected = activeInvTheme === theme.id;
                const isEstSelected = activeEstTheme === theme.id;
                const isSampleActive =
                  sampleKind === 'INVOICE' ? isInvSelected : isEstSelected;

                return (
                  <div
                    key={theme.id}
                    className={`rounded-xl border p-4 space-y-3 transition-colors ${
                      isSampleActive
                        ? 'bg-[#F4EBDD]/40 border-[#0B3C5D]'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#0B3C5D]">
                          {isDv ? theme.nameDv : theme.name}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {isDv ? theme.taglineDv : theme.tagline}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 pt-0.5">
                        <span
                          className="w-4 h-4 rounded border border-slate-200"
                          style={{ backgroundColor: theme.primaryHex }}
                          title={theme.primaryHex}
                        />
                        <span
                          className="w-4 h-4 rounded border border-slate-200"
                          style={{ backgroundColor: theme.accentHex }}
                          title={theme.accentHex}
                        />
                        <span
                          className="w-4 h-4 rounded border border-slate-200"
                          style={{ backgroundColor: theme.surfaceHex }}
                          title={theme.surfaceHex}
                        />
                      </div>
                    </div>

                    {/* Mini Sample Document Thumbnail */}
                    <div
                      className="rounded-lg border bg-white overflow-hidden"
                      style={{ borderColor: theme.borderHex }}
                    >
                      {theme.headerStyle === 'top-stripe' && (
                        <div
                          className="h-1.5 w-full"
                          style={{
                            background: `linear-gradient(90deg, ${theme.primaryHex} 0%, ${theme.accentHex} 100%)`,
                          }}
                        />
                      )}
                      <div
                        className="p-3 space-y-2"
                        style={
                          theme.headerStyle === 'framed-band'
                            ? { borderTop: `4px solid ${theme.primaryHex}` }
                            : undefined
                        }
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-slate-800 truncate">
                            {form.company_name || 'Boli'}
                          </span>
                          <span
                            className="font-bold font-mono-num"
                            style={{ color: theme.primaryHex }}
                          >
                            {sampleKind === 'INVOICE'
                              ? `${form.invoice_prefix || 'INV'}-2026-0042`
                              : `${form.estimate_prefix || 'EST'}-2026-0019`}
                          </span>
                        </div>

                        <div
                          className="rounded px-2 py-1 text-[10px] font-semibold flex justify-between"
                          style={
                            theme.solidTableHead
                              ? { backgroundColor: theme.primaryHex, color: '#FFFFFF' }
                              : {
                                  backgroundColor: theme.surfaceHex,
                                  color: theme.primaryHex,
                                  borderBottom: `1px solid ${theme.primaryHex}`,
                                }
                          }
                        >
                          <span>{t.common.description}</span>
                          <span>{t.common.total}</span>
                        </div>

                        <div className="flex justify-between text-[10px] text-slate-600 px-2">
                          <span>
                            {sampleKind === 'INVOICE'
                              ? 'Monthly Retainer'
                              : 'Annual Service Plan'}
                          </span>
                          <span className="font-mono-num font-semibold">
                            {form.default_currency || 'MVR'} 14,500.00
                          </span>
                        </div>

                        <div
                          className="rounded px-2 py-1 text-[10px] font-bold flex justify-between"
                          style={{
                            backgroundColor: theme.surfaceHex,
                            color: theme.primaryHex,
                          }}
                        >
                          <span>
                            {sampleKind === 'INVOICE'
                              ? t.common.balanceDue
                              : t.common.grandTotal}
                          </span>
                          <span className="font-mono-num">
                            {form.default_currency || 'MVR'} 14,500.00
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, invoice_theme: theme.id }))}
                        className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-xl border inline-flex items-center gap-1.5 whitespace-nowrap btn-tactile ${
                          isInvSelected
                            ? 'bg-[#0B3C5D] text-[#F4EBDD] border-[#0B3C5D]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {isInvSelected && <Check className="w-3.5 h-3.5 text-[#1FB5B0]" />}
                        <span>
                          {isInvSelected
                            ? t.settings.activeForInvoice
                            : t.settings.useForInvoice}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, estimate_theme: theme.id }))}
                        className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-xl border inline-flex items-center gap-1.5 whitespace-nowrap btn-tactile ${
                          isEstSelected
                            ? 'bg-[#0B3C5D] text-[#F4EBDD] border-[#0B3C5D]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {isEstSelected && <Check className="w-3.5 h-3.5 text-[#1FB5B0]" />}
                        <span>
                          {isEstSelected
                            ? t.settings.activeForEstimate
                            : t.settings.useForEstimate}
                        </span>
                      </button>

                      {(!isInvSelected || !isEstSelected) && (
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              invoice_theme: theme.id,
                              estimate_theme: theme.id,
                            }))
                          }
                          className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#1FB5B0]/15 text-[#0B3C5D] hover:bg-[#1FB5B0]/25 whitespace-nowrap btn-tactile"
                        >
                          {t.settings.applyBoth}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setFullSampleModal({
                            open: true,
                            themeId: theme.id,
                            kind: sampleKind,
                          })
                        }
                        className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold text-[#0B3C5D] hover:bg-slate-100 rounded-xl inline-flex items-center gap-1.5 ms-auto whitespace-nowrap btn-tactile"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#1FB5B0]" />
                        <span>{t.settings.viewFullSample}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Logo & Identity */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#0B3C5D]">{t.settings.logoAndProfile}</h2>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 bg-slate-50 border border-slate-200 rounded-2xl">
              <img
                src={form.logo_data_url || DEFAULT_BOLI_LOGO}
                alt="Company logo preview"
                referrerPolicy="no-referrer"
                className="h-14 w-auto object-contain bg-white border border-slate-200 rounded-xl p-2"
              />
              <div className="flex-1 space-y-2">
                <div className="text-xs text-slate-600">
                  {form.logo_drive_file_id ||
                  (form.logo_data_url && form.logo_data_url !== DEFAULT_BOLI_LOGO)
                    ? t.settings.logoDriveStored.replace(
                        '{id}',
                        (form.logo_drive_file_id || 'cloud').slice(0, 12)
                      )
                    : t.settings.logoDefaultDesc}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-h-[44px] sm:min-h-[40px] px-4 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-xl text-[#0B3C5D] hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1.5 btn-tactile">
                    <CloudUpload className="w-4 h-4 text-[#1FB5B0]" />
                    <span>{isUploadingLogo ? t.settings.uploadingLogo : t.settings.uploadLogo}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      disabled={isUploadingLogo}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        logo_drive_file_id: '',
                        logo_data_url: DEFAULT_BOLI_LOGO,
                      })
                    }
                    className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-white rounded-xl inline-flex items-center gap-1.5 btn-tactile"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t.settings.resetDefault}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Company Seal / Stamp Upload */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 bg-slate-50 border border-slate-200 rounded-2xl">
              {form.seal_data_url ? (
                <img
                  src={form.seal_data_url}
                  alt="Company seal preview"
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 object-contain bg-white border border-slate-200 rounded-xl p-1.5 shrink-0"
                />
              ) : (
                <div className="h-16 w-16 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-400 shrink-0">
                  <Stamp className="w-6 h-6" />
                </div>
              )}
              <div className="flex-1 space-y-2">
                <div className="text-xs font-semibold text-[#0B3C5D]">{t.settings.sealTitle}</div>
                <div className="text-xs text-slate-600">
                  {form.seal_data_url ? t.settings.sealUploadedDesc : t.settings.sealEmptyDesc}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-h-[44px] sm:min-h-[40px] px-4 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-xl text-[#0B3C5D] hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1.5 btn-tactile">
                    <CloudUpload className="w-4 h-4 text-[#1FB5B0]" />
                    <span>{isUploadingSeal ? t.settings.uploadingSeal : t.settings.uploadSeal}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleSealUpload}
                      disabled={isUploadingSeal}
                      className="hidden"
                    />
                  </label>
                  {form.seal_data_url && (
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          seal_data_url: '',
                        })
                      }
                      className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-xl inline-flex items-center gap-1.5 btn-tactile"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t.settings.removeSeal}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.companyName}
                </label>
                <input
                  type="text"
                  value={form.company_name}
                  onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.registrationNumber}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.registration_number}
                  onChange={(e) => setForm({ ...form, registration_number: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.contactNumber}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={form.contact_number}
                  onChange={(e) => setForm({ ...form, contact_number: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.emailOptional}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder={t.settings.leaveBlank}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.websiteOptional}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  placeholder="https://..."
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.taxRegOptional}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.tax_registration_number}
                  onChange={(e) => setForm({ ...form, tax_registration_number: e.target.value })}
                  placeholder={t.settings.onlyIfEntered}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.sloganOptional}
                </label>
                <input
                  type="text"
                  value={form.slogan}
                  onChange={(e) => setForm({ ...form, slogan: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.businessAddress}
                </label>
                <textarea
                  rows={2}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* Bank & Payment Instructions */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#0B3C5D]">{t.settings.bankSection}</h2>
              <p className="text-xs text-slate-500">{t.settings.bankSectionSub}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.bankName}
                </label>
                <input
                  type="text"
                  value={form.bank_name}
                  onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.bankAccountName}
                </label>
                <input
                  type="text"
                  value={form.bank_account_name}
                  onChange={(e) => setForm({ ...form, bank_account_name: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.bankAccountNumber}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.bank_account_number}
                  onChange={(e) => setForm({ ...form, bank_account_number: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.bankBranch}
                </label>
                <input
                  type="text"
                  value={form.bank_branch}
                  onChange={(e) => setForm({ ...form, bank_branch: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.paymentInstructions}
                </label>
                <textarea
                  rows={2}
                  value={form.payment_instructions}
                  onChange={(e) => setForm({ ...form, payment_instructions: e.target.value })}
                  placeholder={t.settings.paymentInstrPlaceholder}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* Tax, Currencies, Numbering & Sharing Controls */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-5">
            <h2 className="text-base font-semibold text-[#0B3C5D]">
              {t.settings.taxCurrencySection}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.defaultCurrency}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.default_currency}
                  onChange={(e) =>
                    setForm({ ...form, default_currency: e.target.value.toUpperCase() })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.additionalCurrencies}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={additionalCurrenciesText}
                  onChange={(e) => setAdditionalCurrenciesText(e.target.value)}
                  placeholder="USD, EUR"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <label className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.tax_enabled}
                  onChange={(e) => setForm({ ...form, tax_enabled: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300"
                />
                <span>{t.settings.enableTaxDefault}</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.settings.taxLabel}
                  </label>
                  <input
                    type="text"
                    value={form.tax_label}
                    onChange={(e) => setForm({ ...form, tax_label: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-1.5 text-base sm:text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.settings.taxRate}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={form.tax_rate}
                    onChange={(e) => setForm({ ...form, tax_rate: parseFloat(e.target.value) || 0 })}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-1.5 text-base sm:text-sm bg-white border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.invoicePrefix}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.invoice_prefix}
                  onChange={(e) =>
                    setForm({ ...form, invoice_prefix: e.target.value.toUpperCase() })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.invoiceStart}
                </label>
                <input
                  type="number"
                  dir="ltr"
                  min="1"
                  value={form.invoice_start_number}
                  onChange={(e) =>
                    setForm({ ...form, invoice_start_number: parseInt(e.target.value, 10) || 1 })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.estimatePrefix}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.estimate_prefix}
                  onChange={(e) =>
                    setForm({ ...form, estimate_prefix: e.target.value.toUpperCase() })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.estimateStart}
                </label>
                <input
                  type="number"
                  dir="ltr"
                  min="1"
                  value={form.estimate_start_number}
                  onChange={(e) =>
                    setForm({ ...form, estimate_start_number: parseInt(e.target.value, 10) || 1 })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>

            <div className={`grid grid-cols-1 ${gasMode ? 'sm:grid-cols-2' : ''} gap-3`}>
              {gasMode && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.settings.drivePolicy}
                  </label>
                  <select
                    value={form.default_share_mode}
                    onChange={(e) =>
                      setForm({ ...form, default_share_mode: e.target.value as ShareMode })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="private">{t.settings.policyPrivate}</option>
                    <option value="anyoneWithLink">{t.settings.policyPublic}</option>
                  </select>
                </div>
              )}
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.allow_duplicate_estimate_conversion}
                    onChange={(e) =>
                      setForm({ ...form, allow_duplicate_estimate_conversion: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  <span>{t.settings.allowDuplicateConv}</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.defaultInvTerms}
                </label>
                <textarea
                  rows={3}
                  value={form.default_invoice_terms}
                  onChange={(e) => setForm({ ...form, default_invoice_terms: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.settings.defaultEstTerms}
                </label>
                <textarea
                  rows={3}
                  value={form.default_estimate_terms}
                  onChange={(e) => setForm({ ...form, default_estimate_terms: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* Mobile-friendly bottom Save CTA */}
          <div className="sm:hidden pt-1">
            <button
              type="button"
              onClick={() => setConfirmSaveOpen(true)}
              className="w-full min-h-[48px] px-5 py-3 text-sm font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-2xl hover:bg-[#092F4A] shadow-sm btn-tactile inline-flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4 text-[#1FB5B0]" />
              <span>{t.settings.saveSettings}</span>
            </button>
          </div>
        </>
      )}

      {/* Save Settings Confirmation */}
      <ConfirmDialog
        open={confirmSaveOpen}
        title={t.settings.confirmTitle}
        description={t.settings.confirmDesc}
        confirmLabel={t.settings.saveSettings}
        isBusy={isSaving}
        onConfirm={handleConfirmSave}
        onCancel={() => setConfirmSaveOpen(false)}
      />

      {/* Unlink Profile 2 Confirmation */}
      <ConfirmDialog
        open={confirmUnlinkOpen}
        title={t.profiles.removeConfirmTitle}
        description={t.profiles.removeConfirmDesc}
        confirmLabel={t.profiles.removeBtn}
        tone="danger"
        isBusy={isUnlinking}
        onConfirm={handleConfirmUnlink}
        onCancel={() => setConfirmUnlinkOpen(false)}
      />

      {/* Create 2nd Company Profile Modal */}
      {createProfileModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4">
          <form
            onSubmit={handleCreateSecondSubmit}
            className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl p-4 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto pb-safe"
          >
            <div className="sm:hidden flex justify-center -mt-1 pb-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" />
            </div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#0B3C5D]">{t.profiles.createTitle}</h2>
                <p className="text-xs text-slate-500 mt-0.5">{t.profiles.createDesc}</p>
              </div>
              <button
                type="button"
                onClick={() => setCreateProfileModalOpen(false)}
                aria-label={t.common.close}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:bg-slate-100 rounded-xl btn-tactile"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.profiles.companyNameLabel}
                </label>
                <input
                  type="text"
                  required={!newProfileForm.linkExisting}
                  value={newProfileForm.companyName}
                  onChange={(e) =>
                    setNewProfileForm({ ...newProfileForm, companyName: e.target.value })
                  }
                  placeholder={t.profiles.companyNamePlaceholder}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.profiles.regNoLabel}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={newProfileForm.registrationNumber}
                  onChange={(e) =>
                    setNewProfileForm({ ...newProfileForm, registrationNumber: e.target.value })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.profiles.currencyLabel}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={newProfileForm.defaultCurrency}
                  onChange={(e) =>
                    setNewProfileForm({
                      ...newProfileForm,
                      defaultCurrency: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.profiles.contactLabel}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={newProfileForm.contactNumber}
                  onChange={(e) =>
                    setNewProfileForm({ ...newProfileForm, contactNumber: e.target.value })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.profiles.themeLabel}
                </label>
                <select
                  value={newProfileForm.theme}
                  onChange={(e) =>
                    setNewProfileForm({
                      ...newProfileForm,
                      theme: e.target.value as DocumentThemeId,
                    })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {DOCUMENT_THEME_LIST.map((th) => (
                    <option key={th.id} value={th.id}>
                      {isDv ? th.nameDv : th.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.profiles.addressLabel}
                </label>
                <input
                  type="text"
                  value={newProfileForm.address}
                  onChange={(e) =>
                    setNewProfileForm({ ...newProfileForm, address: e.target.value })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 space-y-2">
              <label className="flex items-center gap-2 text-xs font-medium text-[#0B3C5D] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newProfileForm.linkExisting}
                  onChange={(e) =>
                    setNewProfileForm({ ...newProfileForm, linkExisting: e.target.checked })
                  }
                  className="w-4 h-4 rounded border-slate-300"
                />
                <Link2 className="w-3.5 h-3.5 text-[#1FB5B0]" />
                <span>{t.profiles.linkExistingToggle}</span>
              </label>

              {newProfileForm.linkExisting && (
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={newProfileForm.existingSheetIdOrUrl}
                  onChange={(e) =>
                    setNewProfileForm({
                      ...newProfileForm,
                      existingSheetIdOrUrl: e.target.value,
                    })
                  }
                  placeholder={t.profiles.existingSheetPlaceholder}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateProfileModalOpen(false)}
                className="w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 btn-tactile"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={isCreatingProfile}
                className="w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-5 py-2 text-sm font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] btn-tactile"
              >
                {isCreatingProfile ? t.profiles.creating : t.profiles.createAction}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full Sample Invoice/Estimate Preview Modal */}
      <DocumentPreviewModal
        open={fullSampleModal.open}
        kind={fullSampleModal.kind}
        document={sampleDoc}
        settings={sampleSettings}
        isAdmin={isAdmin}
        gasMode={gasMode}
        sampleMode={true}
        onClose={() => setFullSampleModal((prev) => ({ ...prev, open: false }))}
        onDriveLinked={async () => {}}
        onNotify={onNotify}
      />
    </div>
  );
};
