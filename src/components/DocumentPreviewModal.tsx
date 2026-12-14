import React, { useMemo, useState } from 'react';
import {
  Check,
  CloudUpload,
  Copy,
  Download,
  Lock,
  Mail,
  MessageCircle,
  Printer,
  Share2,
  Unlock,
  X,
} from 'lucide-react';
import { CompanySettings, Customer, Estimate, Invoice, ShareMode } from '../types';
import { formatDisplayDate, formatMoney, normalizeWhatsAppNumber } from '../utils/formatters';
import { generateDocumentPdf } from '../services/pdfService';
import {
  sendEmailViaGmail,
  updateDriveSharePermission,
  uploadFileToDrive,
} from '../services/googleWorkspaceService';
import { StatusLabel } from './StatusBadge';
import { ConfirmDialog } from './ConfirmDialog';
import { useLanguage } from '../i18n';
import { getDocumentTheme } from '../themes/documentThemes';

interface DocumentPreviewModalProps {
  open: boolean;
  kind: 'INVOICE' | 'ESTIMATE';
  document: Invoice | Estimate | null;
  customer?: Customer;
  settings: CompanySettings;
  isAdmin: boolean;
  gasMode?: boolean;
  sampleMode?: boolean;
  onClose: () => void;
  onDriveLinked: (fileId: string, webViewLink: string, shareMode: ShareMode) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  open,
  kind,
  document: docData,
  customer,
  settings,
  isAdmin,
  gasMode = false,
  sampleMode = false,
  onClose,
  onDriveLinked,
  onNotify,
}) => {
  const { lang, isDv, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'preview' | 'share'>('preview');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const isInvoice = kind === 'INVOICE';
  const invoice = isInvoice ? (docData as Invoice | null) : null;
  const estimate = !isInvoice ? (docData as Estimate | null) : null;

  const theme = getDocumentTheme(isInvoice ? settings.invoice_theme : settings.estimate_theme);

  const docNumber = docData ? (isInvoice ? invoice!.invoice_number : estimate!.estimate_number) : '';
  const issueDate = docData ? (isInvoice ? invoice!.invoice_date : estimate!.estimate_date) : '';
  const dueDate = docData ? (isInvoice ? invoice!.due_date : estimate!.valid_until) : '';
  const currency = docData?.currency || settings.default_currency || 'MVR';

  const defaultWaNumber = customer?.whatsapp_number || docData?.customer_contact || '';
  const [waPhone, setWaPhone] = useState(defaultWaNumber);
  const [waConfirmedNote, setWaConfirmedNote] = useState(false);

  const [emailTo, setEmailTo] = useState(docData?.customer_email || '');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [attachPdfInEmail, setAttachPdfInEmail] = useState(true);
  const [confirmEmailOpen, setConfirmEmailOpen] = useState(false);
  const [confirmDriveOpen, setConfirmDriveOpen] = useState(false);
  const [pendingShareMode, setPendingShareMode] = useState<ShareMode>(
    docData?.share_mode || settings.default_share_mode || 'private'
  );
  const [isSendingEmail, setIsSendingEmail] = useState(false);

  // Sync share form fields whenever document or language changes
  React.useEffect(() => {
    if (!docData) return;
    setWaPhone(customer?.whatsapp_number || docData.customer_contact || '');
    setEmailTo(docData.customer_email || '');
    setPendingShareMode(docData.share_mode || settings.default_share_mode || 'private');
    const num = isInvoice ? (docData as Invoice).invoice_number : (docData as Estimate).estimate_number;
    const totalStr = formatMoney(docData.grand_total, docData.currency || settings.default_currency);
    if (isDv) {
      const kindDv = isInvoice ? 'އިންވޮއިސް' : 'އެސްޓިމޭޓް';
      setEmailSubject(`${settings.company_name} — ${kindDv} ${num}`);
      setEmailBody(
        `އައްސަލާމުޢަލައިކުމް ${docData.customer_name || ''},\n\n${settings.company_name} ގެ ފަރާތުން ފޮނުވާ ${kindDv} ${num} މިއާއެކު އެޓޭޗްކުރެވިފައި ވާނެއެވެ.\nޖުމްލަ ޢަދަދު: ${totalStr}\n` +
          (docData.pdf_drive_link && docData.share_mode === 'anyoneWithLink'
            ? `ލިޔުމުގެ ލިންކް: ${docData.pdf_drive_link}\n`
            : '') +
          `\nވިޔަފާރި ކުރެއްވީތީ ޝުކުރިއްޔާ!\n\n${settings.company_name}\n${settings.contact_number}`
      );
    } else {
      const docLabel = isInvoice ? 'invoice' : 'estimate';
      setEmailSubject(`${isInvoice ? 'Invoice' : 'Estimate'} ${num} from ${settings.company_name}`);
      setEmailBody(
        `Dear ${docData.customer_name || 'Customer'},\n\nPlease find attached your ${docLabel} ${num} from ${settings.company_name}.\nTotal Amount: ${totalStr}\n` +
          (docData.pdf_drive_link && docData.share_mode === 'anyoneWithLink'
            ? `Document Link: ${docData.pdf_drive_link}\n`
            : '') +
          `\nThank you for your business!\n\nBest regards,\n${settings.company_name}\n${settings.contact_number}`
      );
    }
  }, [docData, customer, isInvoice, settings, isDv]);

  const defaultWaMessage = useMemo(() => {
    if (!docData) return '';
    const totalStr = formatMoney(docData.grand_total, currency);
    if (isDv) {
      const kindDv = isInvoice ? 'އިންވޮއިސް' : 'އެސްޓިމޭޓް';
      let msg = `${settings.company_name} ގެ ފަރާތުން ${docData.customer_name || 'ކަސްޓަމަރު'} އަށް ފޮނުވާ ${kindDv} ${docNumber}. ޖުމްލަ ޢަދަދު: ${totalStr}.`;
      if (docData.pdf_drive_link && docData.share_mode === 'anyoneWithLink') {
        msg += ` ޕީޑީއެފް ބެއްލެވުމަށް: ${docData.pdf_drive_link}`;
      }
      msg += ' ޝުކުރިއްޔާ!';
      return msg;
    }
    const docLabel = isInvoice ? 'invoice' : 'estimate';
    let msg = `Dear ${docData.customer_name || 'Customer'}, please find your ${docLabel} ${docNumber} from ${settings.company_name}. Total amount: ${totalStr}.`;
    if (docData.pdf_drive_link && docData.share_mode === 'anyoneWithLink') {
      msg += ` View PDF: ${docData.pdf_drive_link}`;
    }
    msg += ' Thank you for your business.';
    return msg;
  }, [docData, isInvoice, currency, docNumber, settings.company_name, isDv]);

  const [waMessage, setWaMessage] = useState(defaultWaMessage);
  React.useEffect(() => {
    setWaMessage(defaultWaMessage);
  }, [defaultWaMessage]);

  if (!open || !docData) return null;

  const hasBankInfo =
    settings.bank_name ||
    settings.bank_account_name ||
    settings.bank_account_number ||
    settings.bank_branch ||
    settings.payment_instructions;

  const handleDownloadPdf = async () => {
    try {
      setIsGeneratingPdf(true);
      const { blob, filename } = await generateDocumentPdf(kind, docData, settings, lang);
      const url = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = filename;
      window.document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(t.history.downloadedToast.replace('{file}', filename), 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Failed to generate PDF', 'error');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleUploadPdfToDrive = async () => {
    try {
      setIsUploadingDrive(true);
      const { blob, filename } = await generateDocumentPdf(kind, docData, settings, lang);
      const { fileId, webViewLink } = await uploadFileToDrive({
        blob,
        fileName: filename,
        mimeType: 'application/pdf',
        folderType: 'pdfs',
        shareMode: pendingShareMode,
      });
      await onDriveLinked(fileId, webViewLink, pendingShareMode);
      setConfirmDriveOpen(false);
      onNotify(
        isDv
          ? `${filename} ގޫގުލް ޑްރައިވްގައި ރައްކާކުރެވިއްޖެ`
          : `Saved ${filename} to Google Drive`,
        'success'
      );
    } catch (err: any) {
      onNotify(err?.message || 'Failed to save PDF to Google Drive', 'error');
    } finally {
      setIsUploadingDrive(false);
    }
  };

  const handleToggleShareMode = async (mode: ShareMode) => {
    if (!isAdmin) return;
    setPendingShareMode(mode);
    if (docData.pdf_drive_file_id) {
      try {
        setIsUploadingDrive(true);
        await updateDriveSharePermission(docData.pdf_drive_file_id, mode);
        await onDriveLinked(docData.pdf_drive_file_id, docData.pdf_drive_link, mode);
        onNotify(
          mode === 'anyoneWithLink'
            ? isDv
              ? 'ލިންކް ލިބޭ ކޮންމެ މީހަކަށް މިހާރު މި ލިޔުން ބެލޭނެ'
              : 'Document link is now viewable by anyone with the link'
            : isDv
              ? 'ލިޔުމުގެ ހުއްދަ ހަމައެކަނި ޑްރައިވް ޔޫޒަރުންނަށް ހަނިކުރެވިއްޖެ'
              : 'Document link restricted to authorized Drive users only',
          'success'
        );
      } catch (err: any) {
        onNotify(err?.message || 'Failed to update sharing permission', 'error');
      } finally {
        setIsUploadingDrive(false);
      }
    }
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(waMessage);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
      onNotify(
        isDv ? 'ލިޔުމުގެ ޚުލާޞާ ކޮޕީކުރެވިއްޖެ' : 'Document summary copied to clipboard',
        'success'
      );
    } catch {
      onNotify(
        isDv ? 'ޚުލާޞާ ކޮޕީ ނުކުރެވުނު.' : 'Unable to copy summary automatically.',
        'error'
      );
    }
  };

  const handleCopyLink = async () => {
    if (!gasMode) {
      await handleCopySummary();
      return;
    }
    if (!docData.pdf_drive_link) {
      onNotify(
        isDv
          ? 'ލިންކް ހެދުމަށް ފުރަތަމަ ގޫގުލް ޑްރައިވްއަށް ޕީޑީއެފް ސޭވްކުރޭ.'
          : 'Save PDF to Google Drive first to generate a link.',
        'error'
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(docData.pdf_drive_link);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
      onNotify(
        isDv ? 'ލިޔުމުގެ ލިންކް ކޮޕީކުރެވިއްޖެ' : 'Document link copied to clipboard',
        'success'
      );
    } catch {
      onNotify(
        isDv ? 'ލިންކް ކޮޕީ ނުކުރެވުނު.' : 'Unable to copy link automatically.',
        'error'
      );
    }
  };

  const handleSendEmail = async () => {
    if (!emailTo.trim()) {
      onNotify(
        isDv ? 'ލިބޭ ފަރާތުގެ އީމެއިލް އެޑްރެސް ޖަހާ.' : 'Please enter a recipient email address.',
        'error'
      );
      return;
    }
    try {
      setIsSendingEmail(true);
      if (gasMode) {
        let pdfBlob: Blob | undefined;
        let pdfFilename: string | undefined;
        if (attachPdfInEmail) {
          const gen = await generateDocumentPdf(kind, docData, settings, lang);
          pdfBlob = gen.blob;
          pdfFilename = gen.filename;
        }
        await sendEmailViaGmail({
          to: emailTo.trim(),
          subject: emailSubject.trim(),
          bodyText: emailBody,
          pdfBlob,
          pdfFilename,
        });
        setConfirmEmailOpen(false);
        onNotify(
          isDv
            ? `${emailTo.trim()} އަށް ޖީމެއިލް މެދުވެރިކޮށް އީމެއިލް ފޮނުވިއްޖެ`
            : `Email sent to ${emailTo.trim()} via Gmail`,
          'success'
        );
      } else {
        if (attachPdfInEmail) {
          const { blob, filename } = await generateDocumentPdf(kind, docData, settings, lang);
          const url = URL.createObjectURL(blob);
          const dlLink = window.document.createElement('a');
          dlLink.href = url;
          dlLink.download = filename;
          window.document.body.appendChild(dlLink);
          dlLink.click();
          dlLink.remove();
          URL.revokeObjectURL(url);
        }
        const mailtoUrl = `mailto:${encodeURIComponent(emailTo.trim())}?subject=${encodeURIComponent(
          emailSubject.trim()
        )}&body=${encodeURIComponent(emailBody)}`;
        const mailAnchor = window.document.createElement('a');
        mailAnchor.href = mailtoUrl;
        window.document.body.appendChild(mailAnchor);
        mailAnchor.click();
        mailAnchor.remove();
        setConfirmEmailOpen(false);
        onNotify(t.users.inviteSentToast.replace('{email}', emailTo.trim()), 'success');
      }
    } catch (err: any) {
      onNotify(err?.message || 'Failed to prepare email', 'error');
    } finally {
      setIsSendingEmail(false);
    }
  };

  const normalizedWa = normalizeWhatsAppNumber(waPhone);
  const waHref = normalizedWa
    ? `https://wa.me/${normalizedWa}?text=${encodeURIComponent(waMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(waMessage)}`;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/70 backdrop-blur-xs">
      {/* Top Modal Header */}
      <div className="bg-white border-b border-slate-200 px-3 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2.5 shrink-0 pt-safe">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-sm font-bold text-[#0B3C5D] font-mono-num truncate">
            {docNumber}
          </span>
          <StatusLabel status={isInvoice ? invoice!.payment_status : estimate!.status} />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!sampleMode && (
            <div className="hidden sm:flex items-center bg-[#F4EBDD] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors btn-tactile ${
                  activeTab === 'preview' ? 'bg-[#0B3C5D] text-[#F4EBDD] shadow-xs' : 'text-[#0B3C5D]'
                }`}
              >
                {t.preview.documentPreview}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('share')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors btn-tactile ${
                  activeTab === 'share' ? 'bg-[#0B3C5D] text-[#F4EBDD] shadow-xs' : 'text-[#0B3C5D]'
                }`}
              >
                {t.preview.shareAndExport}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isGeneratingPdf}
            className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap btn-tactile"
          >
            <Download className="w-4 h-4 text-[#1FB5B0]" />
            <span>{isGeneratingPdf ? t.preview.generating : t.common.downloadPdf}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="hidden sm:inline-flex min-h-[40px] px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-[#0B3C5D] rounded-xl hover:bg-slate-50 transition-colors items-center gap-1.5 btn-tactile"
          >
            <Printer className="w-4 h-4" />
            <span>{t.common.print}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-[#0B3C5D] btn-tactile"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Mobile Tab Switcher */}
      {!sampleMode && (
        <div className="sm:hidden bg-[#F7F5F0] border-b border-slate-200 px-3 py-2 flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`flex-1 min-h-[42px] py-2 text-xs font-semibold rounded-xl btn-tactile transition-colors ${
              activeTab === 'preview'
                ? 'bg-[#0B3C5D] text-[#F4EBDD] shadow-xs'
                : 'bg-white text-[#0B3C5D] border border-slate-200'
            }`}
          >
            {t.preview.a4Preview}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('share')}
            className={`flex-1 min-h-[42px] py-2 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 btn-tactile transition-colors ${
              activeTab === 'share'
                ? 'bg-[#0B3C5D] text-[#F4EBDD] shadow-xs'
                : 'bg-white text-[#0B3C5D] border border-slate-200'
            }`}
          >
            <Share2 className="w-3.5 h-3.5 text-[#1FB5B0]" />
            <span>{t.preview.shareAndSend}</span>
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 pb-safe">
        {activeTab === 'preview' || sampleMode ? (
          <div className="max-w-[820px] mx-auto space-y-3 sm:space-y-4">
            {/* Quick Action Strip */}
            {!sampleMode && (
              <div className="bg-white border border-slate-200 rounded-2xl p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap">
                <button
                  type="button"
                  onClick={() => setActiveTab('share')}
                  className="min-h-[42px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 btn-tactile"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t.preview.whatsapp}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('share')}
                  className="min-h-[42px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 btn-tactile"
                >
                  <Mail className="w-4 h-4 text-[#1FB5B0]" />
                  <span>{t.preview.email}</span>
                </button>
                {gasMode && (
                  <button
                    type="button"
                    onClick={() => setConfirmDriveOpen(true)}
                    disabled={isUploadingDrive}
                    className="min-h-[42px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-[#0B3C5D] rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 btn-tactile"
                  >
                    <CloudUpload className="w-4 h-4 text-[#1FB5B0]" />
                    <span>
                      {docData.pdf_drive_file_id
                        ? t.preview.updateDrivePdf
                        : t.preview.savePdfToDrive}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="min-h-[42px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-[#0B3C5D] rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 btn-tactile"
                >
                  {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-[#1FB5B0]" />}
                  <span>{copiedLink ? t.preview.copied : t.preview.copyLink}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="sm:hidden min-h-[42px] px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-[#0B3C5D] rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 btn-tactile"
                >
                  <Printer className="w-4 h-4" />
                  <span>{t.common.print}</span>
                </button>
              </div>
              {gasMode && docData.pdf_drive_link && (
                <span className="text-xs text-slate-500 flex items-center gap-1 shrink-0">
                  {docData.share_mode === 'anyoneWithLink' ? (
                    <Unlock className="w-3.5 h-3.5 text-[#1FB5B0]" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  <span>
                    {docData.share_mode === 'anyoneWithLink'
                      ? t.preview.linkShared
                      : t.preview.privateInDrive}
                  </span>
                </span>
              )}
            </div>
            )}

            {/* Printable A4 Sheet */}
            <div
              id="printable-document"
              dir={isDv ? 'rtl' : 'ltr'}
              className="bg-white border rounded-xl shadow-sm overflow-hidden text-slate-900"
              style={{ borderColor: theme.borderHex }}
            >
              {theme.headerStyle === 'top-stripe' && (
                <div
                  className="h-2.5 w-full"
                  style={{
                    background: `linear-gradient(90deg, ${theme.primaryHex} 0%, ${theme.accentHex} 100%)`,
                  }}
                />
              )}
              {theme.headerStyle === 'framed-band' && (
                <div className="h-3.5 w-full" style={{ backgroundColor: theme.primaryHex }} />
              )}
              <div className="p-4 sm:p-10">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6 pb-6 border-b border-slate-200">
                <div>
                  <img
                    src={settings.logo_data_url || '/assets/boli-logo.svg'}
                    alt={`${settings.company_name} logo`}
                    referrerPolicy="no-referrer"
                    className="h-16 sm:h-20 max-w-[240px] w-auto object-contain mb-3"
                  />
                  <h2 className="text-lg font-bold text-slate-900">{settings.company_name}</h2>
                  {settings.slogan && <p className="text-xs text-slate-600 mt-0.5">{settings.slogan}</p>}
                  <div className="mt-1.5 text-xs text-slate-600 space-y-0.5">
                    {settings.registration_number && (
                      <p>
                        {t.common.regNo}:{' '}
                        <span className="font-mono-num">{settings.registration_number}</span>
                      </p>
                    )}
                    {settings.tax_registration_number && (
                      <p>
                        Tax Reg. No:{' '}
                        <span className="font-mono-num">{settings.tax_registration_number}</span>
                      </p>
                    )}
                    {settings.address && <p>{settings.address}</p>}
                    {settings.contact_number && (
                      <p>
                        {t.common.tel}:{' '}
                        <span className="font-mono-num">{settings.contact_number}</span>
                      </p>
                    )}
                    {settings.email && (
                      <p>
                        {t.common.email}: <span dir="ltr">{settings.email}</span>
                      </p>
                    )}
                    {settings.website && (
                      <p>
                        {t.common.web}: <span dir="ltr">{settings.website}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="sm:text-end">
                  <div
                    className="text-2xl font-bold tracking-tight"
                    style={{ color: theme.primaryHex }}
                  >
                    {isInvoice ? t.preview.invoiceKind : t.preview.estimateKind}
                  </div>
                  <div
                    className="text-sm font-bold font-mono-num mt-0.5"
                    style={{ color: theme.accentHex }}
                  >
                    {docNumber}
                  </div>
                  <dl className="mt-4 space-y-1 text-xs">
                    <div className="flex sm:justify-end gap-2">
                      <dt className="text-slate-500">
                        {isInvoice ? t.preview.invoiceDate : t.preview.estimateDate}
                      </dt>
                      <dd className="font-semibold font-mono-num">{formatDisplayDate(issueDate)}</dd>
                    </div>
                    <div className="flex sm:justify-end gap-2">
                      <dt className="text-slate-500">
                        {isInvoice ? t.preview.dueDate : t.preview.validUntil}
                      </dt>
                      <dd className="font-semibold font-mono-num">{formatDisplayDate(dueDate)}</dd>
                    </div>
                    {isInvoice && invoice?.reference_po && (
                      <div className="flex sm:justify-end gap-2">
                        <dt className="text-slate-500">{t.preview.referencePo}</dt>
                        <dd className="font-semibold font-mono-num">{invoice.reference_po}</dd>
                      </div>
                    )}
                    {isInvoice && invoice?.source_estimate_number && (
                      <div className="flex sm:justify-end gap-2">
                        <dt className="text-slate-500">{t.preview.fromEstimate}</dt>
                        <dd className="font-semibold font-mono-num">{invoice.source_estimate_number}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              </div>

              {/* Customer Section */}
              <div className="py-5 border-b border-slate-100">
                <div className="text-xs font-semibold text-slate-500 mb-1.5">
                  {isInvoice ? t.preview.billTo : t.preview.preparedFor}
                </div>
                <div className="text-base font-bold text-slate-900">{docData.customer_name}</div>
                <div className="mt-1 text-xs text-slate-600 space-y-0.5">
                  {docData.customer_reg_no && (
                    <p>
                      {t.common.regNo}:{' '}
                      <span className="font-mono-num">{docData.customer_reg_no}</span>
                    </p>
                  )}
                  {docData.customer_address && <p>{docData.customer_address}</p>}
                  {(docData.customer_contact || docData.customer_email) && (
                    <p>
                      {[
                        docData.customer_contact ? `${t.common.tel}: ${docData.customer_contact}` : '',
                        docData.customer_email ? `${t.common.email}: ${docData.customer_email}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              </div>

              {/* Items Table */}
              <div className="py-5 overflow-x-auto">
                <table className="w-full text-start border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr
                      style={
                        theme.solidTableHead
                          ? { backgroundColor: theme.primaryHex, color: '#FFFFFF' }
                          : {
                              backgroundColor: theme.surfaceHex,
                              color: theme.primaryHex,
                              borderBottom: `2px solid ${theme.primaryHex}`,
                            }
                      }
                    >
                      <th className="py-2.5 px-3 font-semibold rounded-ss-md w-10 whitespace-nowrap text-start">
                        {t.common.no}
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-start">
                        {t.common.description}
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-end whitespace-nowrap">
                        {t.common.qty}
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-center whitespace-nowrap">
                        {t.common.unit}
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-end whitespace-nowrap">
                        {t.common.unitPrice}
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-end whitespace-nowrap">
                        {t.common.discount}
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-end rounded-se-md whitespace-nowrap">
                        {t.common.total}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 border-b border-slate-200">
                    {docData.items.map((item, idx) => (
                      <tr
                        key={item.item_id || idx}
                        style={
                          idx % 2 === 1
                            ? { backgroundColor: `${theme.surfaceHex}4D` }
                            : undefined
                        }
                      >
                        <td className="py-2.5 px-3 font-mono-num text-slate-500 whitespace-nowrap">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 text-slate-900 font-medium">{item.description}</td>
                        <td className="py-2.5 px-3 text-end font-mono-num whitespace-nowrap">
                          {item.quantity}
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-600 whitespace-nowrap">
                          {item.unit}
                        </td>
                        <td className="py-2.5 px-3 text-end font-mono-num whitespace-nowrap">
                          {formatMoney(item.unit_price, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-end font-mono-num text-slate-600 whitespace-nowrap">
                          {item.discount > 0 ? formatMoney(item.discount, currency) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-end font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                          {formatMoney(item.line_total, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Financial Summary & Payment Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
                <div>
                  {isInvoice && hasBankInfo && (
                    <div
                      className="border rounded-lg p-4 text-xs space-y-1"
                      style={{
                        backgroundColor: `${theme.surfaceHex}66`,
                        borderColor: theme.borderHex,
                      }}
                    >
                      <div className="font-bold mb-1.5" style={{ color: theme.primaryHex }}>
                        {t.preview.paymentBankDetails}
                      </div>
                      {settings.bank_name && (
                        <p>
                          <span className="text-slate-500">{t.common.bank}:</span>{' '}
                          {settings.bank_name}
                        </p>
                      )}
                      {settings.bank_account_name && (
                        <p>
                          <span className="text-slate-500">{t.common.accountName}:</span>{' '}
                          {settings.bank_account_name}
                        </p>
                      )}
                      {settings.bank_account_number && (
                        <p>
                          <span className="text-slate-500">{t.common.accountNo}:</span>{' '}
                          <span className="font-mono-num">{settings.bank_account_number}</span>
                        </p>
                      )}
                      {settings.bank_branch && (
                        <p>
                          <span className="text-slate-500">{t.common.branch}:</span>{' '}
                          {settings.bank_branch}
                        </p>
                      )}
                      {settings.payment_instructions && (
                        <p className="pt-1 text-slate-600 whitespace-pre-line">
                          {settings.payment_instructions}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-2 text-sm">
                  <div className="flex justify-between gap-4 text-slate-600">
                    <span>{t.common.subtotal}</span>
                    <span className="font-mono-num font-medium text-slate-900 whitespace-nowrap">
                      {formatMoney(docData.subtotal, currency)}
                    </span>
                  </div>
                  {docData.overall_discount > 0 && (
                    <div className="flex justify-between gap-4 text-slate-600">
                      <span>{t.common.discount}</span>
                      <span className="font-mono-num font-medium text-red-700 whitespace-nowrap">
                        - {formatMoney(docData.overall_discount, currency)}
                      </span>
                    </div>
                  )}
                  {docData.tax_enabled && docData.tax_amount > 0 && (
                    <div className="flex justify-between gap-4 text-slate-600">
                      <span>
                        {settings.tax_label || 'Tax'} ({docData.tax_rate}%)
                      </span>
                      <span className="font-mono-num font-medium text-slate-900 whitespace-nowrap">
                        {formatMoney(docData.tax_amount, currency)}
                      </span>
                    </div>
                  )}
                  {docData.additional_charges > 0 && (
                    <div className="flex justify-between gap-4 text-slate-600">
                      <span>{t.common.additionalCharges}</span>
                      <span className="font-mono-num font-medium text-slate-900 whitespace-nowrap">
                        {formatMoney(docData.additional_charges, currency)}
                      </span>
                    </div>
                  )}
                  <div
                    className="pt-2 border-t border-slate-200 flex justify-between gap-4 text-base font-bold"
                    style={{ color: theme.primaryHex }}
                  >
                    <span>{t.common.grandTotal}</span>
                    <span className="font-mono-num whitespace-nowrap">
                      {formatMoney(docData.grand_total, currency)}
                    </span>
                  </div>
                  {isInvoice && invoice && (
                    <>
                      <div className="flex justify-between gap-4 text-sm text-emerald-700">
                        <span>{t.common.amountPaid}</span>
                        <span className="font-mono-num font-semibold whitespace-nowrap">
                          {formatMoney(invoice.amount_paid, currency)}
                        </span>
                      </div>
                      <div
                        className="p-2.5 rounded-lg flex justify-between gap-4 text-sm font-bold"
                        style={{
                          backgroundColor: theme.surfaceHex,
                          color: theme.primaryHex,
                        }}
                      >
                        <span>{t.common.balanceDue}</span>
                        <span className="font-mono-num whitespace-nowrap">
                          {formatMoney(invoice.balance_due, currency)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Notes & Terms */}
              {(docData.notes || docData.terms) && (
                <div className="mt-6 pt-5 border-t border-slate-200 space-y-3 text-xs text-slate-600">
                  {docData.notes && (
                    <div>
                      <div className="font-bold text-slate-800 mb-0.5">{t.common.notes}</div>
                      <p className="whitespace-pre-line">{docData.notes}</p>
                    </div>
                  )}
                  {docData.terms && (
                    <div>
                      <div className="font-bold text-slate-800 mb-0.5">{t.common.terms}</div>
                      <p className="whitespace-pre-line">{docData.terms}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Signature & Thank you */}
              <div
                className={`mt-10 pt-4 flex flex-col sm:flex-row sm:items-end gap-6 ${
                  isInvoice ? 'justify-between' : 'justify-end'
                }`}
              >
                {isInvoice && (
                  <div className="w-48">
                    {settings.seal_data_url && (
                      <img
                        src={settings.seal_data_url}
                        alt="Company Seal"
                        referrerPolicy="no-referrer"
                        className="h-24 w-24 object-contain mb-1 mx-auto select-none"
                      />
                    )}
                    <div className="w-full border-b border-slate-400 mb-1.5" />
                    <div className="text-xs text-slate-500 text-center">
                      {t.preview.authorizedSignature}
                    </div>
                  </div>
                )}
                <div className="text-sm font-semibold" style={{ color: theme.primaryHex }}>
                  {t.preview.thankYou}
                </div>
              </div>
              </div>
            </div>
          </div>
        ) : (
          /* Share & Export Panel */
          <div className="max-w-3xl mx-auto grid grid-cols-1 gap-4">
            {/* A4 PDF Export & Summary (or Google Drive Link in GAS Mode) */}
            {gasMode ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#0B3C5D]">
                      {t.preview.driveTitle}
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">{t.preview.driveSub}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmDriveOpen(true)}
                    disabled={isUploadingDrive}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-xs font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shrink-0 inline-flex items-center justify-center gap-1.5 btn-tactile"
                  >
                    <CloudUpload className="w-4 h-4 text-[#1FB5B0]" />
                    <span>
                      {docData.pdf_drive_file_id
                        ? t.preview.reuploadPdf
                        : t.preview.savePdfToDrive}
                    </span>
                  </button>
                </div>

                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-xs font-medium text-slate-700 me-2">
                      {t.preview.linkPermission}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleShareMode('private')}
                      className={`min-h-[40px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-xl border inline-flex items-center gap-1.5 btn-tactile ${
                        pendingShareMode === 'private'
                          ? 'bg-[#0B3C5D] text-[#F4EBDD] border-[#0B3C5D]'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>{t.preview.restrictedPrivate}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleShareMode('anyoneWithLink')}
                      className={`min-h-[40px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-xl border inline-flex items-center gap-1.5 btn-tactile ${
                        pendingShareMode === 'anyoneWithLink'
                          ? 'bg-[#1FB5B0] text-[#0B3C5D] border-[#1FB5B0]'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>{t.preview.anyoneWithLink}</span>
                    </button>
                  </div>
                )}

                {docData.pdf_drive_link && (
                  <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <input
                      type="text"
                      dir="ltr"
                      readOnly
                      value={docData.pdf_drive_link}
                      className="flex-1 bg-transparent text-xs font-mono-num text-slate-700 outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-xl hover:bg-slate-100 inline-flex items-center gap-1.5 btn-tactile"
                    >
                      <Copy className="w-3.5 h-3.5 text-[#1FB5B0]" />
                      <span>{copiedLink ? t.preview.copied : t.preview.copy}</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-[#0B3C5D]">
                    {t.preview.driveTitle}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">{t.preview.driveSub}</p>
                </div>
                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    disabled={isGeneratingPdf}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-xs font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] inline-flex items-center justify-center gap-1.5 btn-tactile"
                  >
                    <Download className="w-4 h-4 text-[#1FB5B0]" />
                    <span>{isGeneratingPdf ? t.preview.generating : t.common.downloadPdf}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-xs font-semibold bg-white border border-slate-300 text-[#0B3C5D] rounded-xl hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 btn-tactile"
                  >
                    {copiedLink ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4 text-[#1FB5B0]" />
                    )}
                    <span>{copiedLink ? t.preview.copied : t.preview.copyLink}</span>
                  </button>
                </div>
              </div>
            )}

            {/* WhatsApp Sharing */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-[#0B3C5D]">{t.preview.waTitle}</h3>
                <p className="text-xs text-slate-600 mt-0.5">{t.preview.waSub}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.preview.waPhoneLabel}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={waPhone}
                    onChange={(e) => setWaPhone(e.target.value)}
                    placeholder="+960 7xxxxxx"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono-num"
                  />
                  {normalizedWa && (
                    <p className="mt-1 text-xs text-slate-500 font-mono-num">
                      {t.preview.formattedPrefix} +{normalizedWa}
                    </p>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.preview.messagePreview}
                </label>
                <textarea
                  rows={3}
                  value={waMessage}
                  onChange={(e) => setWaMessage(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setWaConfirmedNote(true)}
                  className="w-full sm:w-auto min-h-[46px] sm:min-h-[44px] px-5 py-2.5 text-sm font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 transition-colors inline-flex items-center justify-center gap-2 btn-tactile"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t.preview.openWaChat}</span>
                </a>
                {waConfirmedNote && (
                  <span className="text-xs text-slate-600">{t.preview.waOpenedNote}</span>
                )}
              </div>
            </div>

            {/* Email Sharing via Gmail */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-[#0B3C5D]">{t.preview.gmailTitle}</h3>
                <p className="text-xs text-slate-600 mt-0.5">{t.preview.gmailSub}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.preview.recipientEmail}
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    value={emailTo}
                    onChange={(e) => setEmailTo(e.target.value)}
                    placeholder="customer@example.com"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1FB5B0]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.preview.subject}
                  </label>
                  <input
                    type="text"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1FB5B0]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.preview.message}
                </label>
                <textarea
                  rows={4}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1FB5B0]"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachPdfInEmail}
                  onChange={(e) => setAttachPdfInEmail(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#0B3C5D]"
                />
                <span>
                  {t.preview.attachPdfPrefix} ({settings.company_name.replace(/\s+/g, '-')}-{docNumber}.pdf)
                </span>
              </label>
              <div>
                <button
                  type="button"
                  onClick={() => setConfirmEmailOpen(true)}
                  className="w-full sm:w-auto min-h-[46px] sm:min-h-[44px] px-5 py-2.5 text-sm font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] transition-colors inline-flex items-center justify-center gap-2 btn-tactile"
                >
                  <Mail className="w-4 h-4 text-[#1FB5B0]" />
                  <span>{t.preview.sendEmailBtn}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmEmailOpen}
        title={t.preview.confirmEmailTitle}
        description={
          isDv
            ? `${emailTo || '(އީމެއިލް ނެތް)'} އަށް "${emailSubject}" ފޮނުވަންތޯ؟`
            : `Send "${emailSubject}" to ${emailTo || '(missing email)'}${
                attachPdfInEmail ? ' with PDF attached' : ''
              }?`
        }
        confirmLabel={t.preview.sendEmailConfirm}
        isBusy={isSendingEmail}
        onConfirm={handleSendEmail}
        onCancel={() => setConfirmEmailOpen(false)}
      />

      <ConfirmDialog
        open={confirmDriveOpen}
        title={t.preview.confirmDriveTitle}
        description={
          isDv
            ? `"Boli PDFs" ޑްރައިވް ފޯލްޑަރަށް ${docNumber} ޕީޑީއެފް އަޕްލޯޑްކުރަންތޯ؟`
            : `Upload ${docNumber} PDF into your "Boli PDFs" Drive folder with permission "${
                pendingShareMode === 'anyoneWithLink'
                  ? 'Anyone with link can view'
                  : 'Restricted (Private)'
              }"?`
        }
        confirmLabel={t.preview.saveToDriveConfirm}
        isBusy={isUploadingDrive}
        onConfirm={handleUploadPdfToDrive}
        onCancel={() => setConfirmDriveOpen(false)}
      />
    </div>
  );
};
