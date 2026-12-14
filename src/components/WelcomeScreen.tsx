import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  Building2,
  Check,
  FileSpreadsheet,
  FileText,
  Palette,
} from 'lucide-react';
import { DOCUMENT_THEME_LIST, getDocumentTheme } from '../themes/documentThemes';
import { DocumentThemeId } from '../types';

interface WelcomeScreenProps {
  isLoggingIn: boolean;
  dbError: string | null;
  initialSharedSheetInput?: string;
  onGoogleSignIn: (sharedSheetInput?: string) => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  isLoggingIn,
  dbError,
  initialSharedSheetInput = '',
  onGoogleSignIn,
}) => {
  const [previewThemeId, setPreviewThemeId] = useState<DocumentThemeId>('classic-navy');
  const [previewKind, setPreviewKind] = useState<'INVOICE' | 'ESTIMATE'>('INVOICE');
  const [demoProfile, setDemoProfile] = useState<1 | 2>(1);

  const demoData =
    demoProfile === 1
      ? {
          company: 'Harbour Retail & Trading',
          docKind: 'INVOICE',
          docNumber: 'INV-2026-0042',
          balanceLabel: 'Balance Due',
          balanceAmount: 'MVR 9,500.00',
          items: [
            { label: 'Monthly Bookkeeping Retainer', amount: '8,500.00' },
            { label: 'Quarterly Financial Review', amount: '6,000.00' },
          ],
          paidLabel: 'Paid: MVR 5,000.00',
          statusLabel: 'Partially Paid',
        }
      : {
          company: 'Coral Coast Services',
          docKind: 'INVOICE',
          docNumber: 'INV-2026-0118',
          balanceLabel: 'Balance Due',
          balanceAmount: 'USD 2,400.00',
          items: [
            { label: 'Annual Maintenance Contract', amount: '1,800.00' },
            { label: 'Cloud Ledger Onboarding', amount: '600.00' },
          ],
          paidLabel: 'Paid: USD 0.00',
          statusLabel: 'Unpaid',
        };

  const activeTheme = getDocumentTheme(previewThemeId);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#0B3C5D] flex flex-col">
      {/* Top Bar (3 zones: Brand wordmark — concise nav links — 1 primary CTA) */}
      <header className="sticky top-0 z-30 bg-[#0B3C5D] text-[#F4EBDD] border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#welcome"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('welcome');
            }}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/boli-icon.svg"
              alt="Boli"
              className="w-8 h-8 rounded-lg shrink-0"
            />
            <span className="text-xl font-bold tracking-tight text-[#F4EBDD]">Boli</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#F4EBDD]/85">
            <a
              href="#welcome"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('welcome');
              }}
              className="hover:text-[#8ADBCB] transition-colors whitespace-nowrap shrink-0"
            >
              Welcome
            </a>
            <a
              href="#functions"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('functions');
              }}
              className="hover:text-[#8ADBCB] transition-colors whitespace-nowrap shrink-0"
            >
              App Functions
            </a>
            <a
              href="#themes"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('themes');
              }}
              className="hover:text-[#8ADBCB] transition-colors whitespace-nowrap shrink-0"
            >
              Themes
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onGoogleSignIn(initialSharedSheetInput || undefined)}
            disabled={isLoggingIn}
            className="min-h-[44px] sm:min-h-[40px] px-4 py-2 text-xs font-bold rounded-xl bg-[#1FB5B0] text-[#0B3C5D] hover:bg-[#8ADBCB] transition-colors whitespace-nowrap shrink-0 btn-tactile"
          >
            {isLoggingIn ? 'Connecting...' : 'Sign in with Google'}
          </button>
        </div>
      </header>

      <main className="flex-1">
        {/* Step 1: Welcome Screen */}
        <section id="welcome" className="bg-[#0B3C5D] text-[#F4EBDD] border-b border-[#0B3C5D]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-between space-y-8">
              <div className="space-y-4">
                <p className="text-xs sm:text-sm font-bold tracking-[0.16em] text-[#8ADBCB]">
                  SIMPLE BOOKS. CLEAR NUMBERS.
                </p>
                <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-[#F4EBDD] text-balance leading-[1.12]">
                  Welcome to Boli, your business finance ledger.
                </h1>
                <p className="text-sm sm:text-base text-[#F4EBDD]/80 max-w-2xl leading-relaxed">
                  Anyone with a Google account can sign in free and start immediately. Create A4
                  invoices and estimates, track payments and receipts, manage up to two company
                  profiles, and keep your financial records synced in the cloud.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onGoogleSignIn(initialSharedSheetInput || undefined)}
                    disabled={isLoggingIn}
                    className="w-full sm:w-auto min-h-[48px] px-6 py-3 rounded-xl bg-[#1FB5B0] text-[#0B3C5D] font-bold text-sm hover:bg-[#8ADBCB] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap btn-tactile shadow-sm"
                  >
                    <span>{isLoggingIn ? 'Signing in with Google...' : 'Continue with Google'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToSection('functions')}
                    className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-xl border border-[#F4EBDD]/30 text-[#F4EBDD] font-semibold text-sm hover:bg-white/10 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap btn-tactile"
                  >
                    <span>Explore App Functions</span>
                    <ArrowDown className="w-4 h-4 text-[#8ADBCB]" />
                  </button>
                </div>

                {dbError && (
                  <div className="p-3 bg-red-950/60 border border-red-400/40 rounded-xl text-xs text-red-100 flex items-start gap-2 max-w-xl">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                    <span>{dbError}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/15">
                <div>
                  <div className="text-lg sm:text-xl font-bold font-mono-num text-[#F4EBDD]">2 Profiles</div>
                  <div className="text-xs text-[#8ADBCB]">Per Google account</div>
                </div>
                <div>
                  <div className="text-lg sm:text-xl font-bold font-mono-num text-[#F4EBDD]">5 Themes</div>
                  <div className="text-xs text-[#8ADBCB]">Invoice &amp; estimate styles</div>
                </div>
                <div>
                  <div className="text-lg sm:text-xl font-bold text-[#F4EBDD]">Language</div>
                  <div className="text-xs text-[#8ADBCB]">Configurable in Settings</div>
                </div>
              </div>
            </div>

            {/* Right Showcase Card */}
            <div className="lg:col-span-5 flex">
              <div className="w-full bg-[#F4EBDD] text-[#0B3C5D] rounded-2xl p-5 sm:p-6 border border-[#E2D6C3] flex flex-col justify-between space-y-5">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#0B3C5D]/15">
                  <div>
                    <div className="text-xs font-semibold text-[#0B3C5D]/70">Active Workspace</div>
                    <div className="text-sm font-bold text-[#0B3C5D]">{demoData.company}</div>
                  </div>
                  <div className="flex items-center gap-1 bg-white/80 p-1 rounded-xl border border-[#0B3C5D]/10 text-[11px] font-semibold shrink-0">
                    <button
                      type="button"
                      onClick={() => setDemoProfile(1)}
                      className={`min-h-[40px] sm:min-h-[32px] px-3 py-1.5 rounded-lg transition-colors btn-tactile whitespace-nowrap ${
                        demoProfile === 1
                          ? 'bg-[#0B3C5D] text-[#F4EBDD]'
                          : 'text-[#0B3C5D]/75 hover:bg-[#0B3C5D]/10'
                      }`}
                    >
                      Profile 1
                    </button>
                    <button
                      type="button"
                      onClick={() => setDemoProfile(2)}
                      className={`min-h-[40px] sm:min-h-[32px] px-3 py-1.5 rounded-lg transition-colors btn-tactile whitespace-nowrap ${
                        demoProfile === 2
                          ? 'bg-[#0B3C5D] text-[#F4EBDD]'
                          : 'text-[#0B3C5D]/75 hover:bg-[#0B3C5D]/10'
                      }`}
                    >
                      Profile 2
                    </button>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-[#0B3C5D]/10 p-4 space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-xs font-bold text-[#0B3C5D]">{demoData.docKind}</div>
                      <div className="text-xs font-mono-num font-semibold text-[#1FB5B0]">
                        {demoData.docNumber}
                      </div>
                    </div>
                    <div className="text-end">
                      <div className="text-[11px] text-slate-500">{demoData.balanceLabel}</div>
                      <div className="text-base font-bold font-mono-num text-[#0B3C5D]">
                        {demoData.balanceAmount}
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-slate-100 pt-2.5 space-y-1.5 text-xs">
                    {demoData.items.map((item) => (
                      <div key={item.label} className="flex justify-between text-slate-700">
                        <span>{item.label}</span>
                        <span className="font-mono-num font-medium">{item.amount}</span>
                      </div>
                    ))}
                  </div>
                  <div className="bg-[#F4EBDD]/70 rounded-lg px-3 py-2 flex items-center justify-between text-xs font-semibold text-[#0B3C5D]">
                    <span>{demoData.paidLabel}</span>
                    <span className="text-[#1FB5B0]">{demoData.statusLabel}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Step 2: App Functions */}
        <section id="functions" className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-10">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0B3C5D] text-balance">
              Built for clear daily business finance
            </h2>
            <p className="text-sm sm:text-base text-slate-600">
              Every core tool needed to quote, bill, collect payments, and organize your business
              finance ledger without accounting bloat.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono-num text-[#1FB5B0]">01.</span>
                <FileText className="w-5 h-5 text-[#0B3C5D]" />
              </div>
              <h3 className="text-lg font-bold text-[#0B3C5D]">Invoices, Estimates &amp; Receipts</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Build itemized invoices and estimates with tax, line discounts, and additional
                charges. Convert accepted estimates into invoices in one click and issue PDF payment
                receipts.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono-num text-[#1FB5B0]">02.</span>
                <Building2 className="w-5 h-5 text-[#0B3C5D]" />
              </div>
              <h3 className="text-lg font-bold text-[#0B3C5D]">Two Company Profiles, One Login</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Manage up to 2 distinct business profiles from a single Google user account. Each
                company keeps its own customers, products, bank details, numbering prefixes, and
                financial reports.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono-num text-[#1FB5B0]">03.</span>
                <Palette className="w-5 h-5 text-[#0B3C5D]" />
              </div>
              <h3 className="text-lg font-bold text-[#0B3C5D]">Custom Invoice &amp; Estimate Themes</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Pick tailored visual themes for your invoices and estimates inside Settings. Preview
                sample A4 layouts before applying them to your business documents and PDF exports.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono-num text-[#1FB5B0]">04.</span>
                <FileSpreadsheet className="w-5 h-5 text-[#0B3C5D]" />
              </div>
              <h3 className="text-lg font-bold text-[#0B3C5D]">Cloud Sync, A4 PDFs &amp; Instant Sharing</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Your ledger syncs securely across devices with free Google sign-in, generates clean
                bilingual A4 PDFs offline-ready, and shares smoothly via WhatsApp or your email app.
              </p>
            </div>
          </div>

          {/* Interactive Sample Theme Showcase */}
          <div
            id="themes"
            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-[#0B3C5D]">
                  Sample Invoice &amp; Estimate Themes
                </h3>
                <p className="text-xs sm:text-sm text-slate-600">
                  Select a theme below to preview how your invoices and estimates look once signed in.
                </p>
              </div>
              <div className="w-full sm:w-auto flex items-center bg-[#F4EBDD] p-1 rounded-xl self-start">
                <button
                  type="button"
                  onClick={() => setPreviewKind('INVOICE')}
                  className={`flex-1 sm:flex-initial min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap btn-tactile ${
                    previewKind === 'INVOICE'
                      ? 'bg-[#0B3C5D] text-[#F4EBDD]'
                      : 'text-[#0B3C5D] hover:bg-white/60'
                  }`}
                >
                  Invoice Sample
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewKind('ESTIMATE')}
                  className={`flex-1 sm:flex-initial min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap btn-tactile ${
                    previewKind === 'ESTIMATE'
                      ? 'bg-[#0B3C5D] text-[#F4EBDD]'
                      : 'text-[#0B3C5D] hover:bg-white/60'
                  }`}
                >
                  Estimate Sample
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 space-y-2.5">
                {DOCUMENT_THEME_LIST.map((theme) => {
                  const selected = theme.id === previewThemeId;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => setPreviewThemeId(theme.id)}
                      className={`w-full text-start min-h-[56px] p-3.5 rounded-2xl border transition-colors flex items-center justify-between gap-3 btn-tactile ${
                        selected
                          ? 'bg-[#F4EBDD]/60 border-[#0B3C5D]'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className="w-4 h-7 rounded-s"
                            style={{ backgroundColor: theme.primaryHex }}
                          />
                          <span
                            className="w-2.5 h-7 rounded-e"
                            style={{ backgroundColor: theme.accentHex }}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#0B3C5D] truncate">
                            {theme.name}
                          </div>
                          <div className="text-xs text-slate-600 truncate">{theme.tagline}</div>
                        </div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-[#1FB5B0] shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-7">
                <div
                  className="rounded-xl border overflow-hidden bg-white shadow-xs"
                  style={{ borderColor: activeTheme.borderHex }}
                >
                  {activeTheme.headerStyle === 'top-stripe' && (
                    <div
                      className="h-2 w-full"
                      style={{
                        background: `linear-gradient(90deg, ${activeTheme.primaryHex} 0%, ${activeTheme.accentHex} 100%)`,
                      }}
                    />
                  )}
                  <div
                    className="p-5 sm:p-6 space-y-4"
                    style={
                      activeTheme.headerStyle === 'framed-band'
                        ? { borderTop: `6px solid ${activeTheme.primaryHex}` }
                        : undefined
                    }
                  >
                    <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
                      <div>
                        <div className="text-sm font-bold text-slate-900">Your Business Name</div>
                        <div className="text-xs text-slate-500">Reg. C-0001/2026 · Maldives</div>
                      </div>
                      <div className="text-end">
                        <div
                          className="text-lg font-bold tracking-tight"
                          style={{ color: activeTheme.primaryHex }}
                        >
                          {previewKind}
                        </div>
                        <div
                          className="text-xs font-mono-num font-bold"
                          style={{ color: activeTheme.accentHex }}
                        >
                          {previewKind === 'INVOICE' ? 'INV-2026-0042' : 'EST-2026-0019'}
                        </div>
                      </div>
                    </div>

                    <div className="overflow-hidden rounded-lg border border-slate-200">
                      <table className="w-full text-xs">
                        <thead>
                          <tr
                            style={
                              activeTheme.solidTableHead
                                ? { backgroundColor: activeTheme.primaryHex, color: '#FFFFFF' }
                                : {
                                    backgroundColor: activeTheme.surfaceHex,
                                    color: activeTheme.primaryHex,
                                    borderBottom: `2px solid ${activeTheme.primaryHex}`,
                                  }
                            }
                          >
                            <th className="py-2 px-3 text-start font-semibold">Description</th>
                            <th className="py-2 px-3 text-end font-semibold">Qty</th>
                            <th className="py-2 px-3 text-end font-semibold">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          <tr>
                            <td className="py-2 px-3 text-slate-800">
                              {previewKind === 'INVOICE'
                                ? 'Monthly Bookkeeping Retainer'
                                : 'Annual Accounting Setup'}
                            </td>
                            <td className="py-2 px-3 text-end font-mono-num">1</td>
                            <td className="py-2 px-3 text-end font-mono-num font-semibold">
                              8,500.00
                            </td>
                          </tr>
                          <tr style={{ backgroundColor: activeTheme.surfaceHex + '55' }}>
                            <td className="py-2 px-3 text-slate-800">
                              {previewKind === 'INVOICE'
                                ? 'Financial Review Session'
                                : 'Team Onboarding Workshop'}
                            </td>
                            <td className="py-2 px-3 text-end font-mono-num">2</td>
                            <td className="py-2 px-3 text-end font-mono-num font-semibold">
                              6,000.00
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <span className="text-xs text-slate-500">
                        {previewKind === 'INVOICE' ? 'Due in 14 days' : 'Valid for 14 days'}
                      </span>
                      <div
                        className="px-3.5 py-2 rounded-lg text-xs font-bold font-mono-num flex items-center gap-3"
                        style={{
                          backgroundColor: activeTheme.surfaceHex,
                          color: activeTheme.primaryHex,
                        }}
                      >
                        <span>{previewKind === 'INVOICE' ? 'Balance Due' : 'Grand Total'}</span>
                        <span>MVR 14,500.00</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#0B3C5D] text-[#F4EBDD]/75 py-5 px-4 sm:px-6 text-xs">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#F4EBDD]">Boli</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#8ADBCB] font-semibold">SIMPLE BOOKS. CLEAR NUMBERS.</span>
          </div>
          <span>Business Finance, Invoice &amp; Estimate Ledger</span>
        </div>
      </footer>
    </div>
  );
};
