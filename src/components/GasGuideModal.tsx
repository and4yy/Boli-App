import React, { useState } from 'react';
import { Check, Copy, ExternalLink, FileCode2, X } from 'lucide-react';

interface GasGuideModalProps {
  open: boolean;
  spreadsheetUrl: string;
  onClose: () => void;
}

const GAS_FILES = [
  {
    name: 'Code.gs',
    path: '/gas/Code.gs',
    summary: 'Complete Google Apps Script backend (doGet, 11-tab Sheets DB, Drive, LockService, MailApp).',
  },
  {
    name: 'Index.html',
    path: '/gas/Index.html',
    summary: 'Single-file self-contained React UI bundle for Apps Script HtmlService.',
  },
  {
    name: 'appsscript.json',
    path: '/gas/appsscript.json',
    summary: 'Manifest configured for Indian/Maldives timezone & V8 runtime.',
  },
];

export const GasGuideModal: React.FC<GasGuideModalProps> = ({
  open,
  spreadsheetUrl,
  onClose,
}) => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <FileCode2 className="w-5 h-5 text-[#0F2744]" />
              <span>Google Sheets &amp; Apps Script Deployment</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Your live Google Sheets database and standalone Apps Script backend reference
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {spreadsheetUrl && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-900">
                Connected Google Sheets Database
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Boli - Invoice &amp; Estimate DB (11 structured tabs)
              </div>
            </div>
            <a
              href={spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3.5 py-2 text-xs font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-lg hover:bg-[#092F4A] inline-flex items-center gap-1.5 shrink-0"
            >
              <span>Open Spreadsheet</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Google Apps Script Backend Modules (in <span className="font-mono-num">/gas/</span>)
          </h3>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {GAS_FILES.map((f, idx) => (
              <div key={f.name} className="p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold font-mono-num text-[#0F2744]">{f.name}</div>
                  <div className="text-xs text-slate-500">{f.summary}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(f.path);
                      setCopiedIdx(idx);
                      setTimeout(() => setCopiedIdx(null), 1500);
                    } catch {
                      // ignore
                    }
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1"
                >
                  {copiedIdx === idx ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedIdx === idx ? 'Copied' : 'Path'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="text-xs text-slate-600 space-y-2 bg-blue-50/60 border border-blue-100 rounded-xl p-4">
          <div className="font-semibold text-[#0F2744]">Apps Script Deployment Notes</div>
          <p>
            1. Deploy with <strong>Execute as: Me</strong> so <span className="font-mono-num">LockService</span> and <span className="font-mono-num">SpreadsheetApp</span> run atomically under the database owner.
          </p>
          <p>
            2. Run <span className="font-mono-num">ensureDatabaseSchema_()</span> once in the Apps Script Editor to generate the 11 tabs if deploying standalone.
          </p>
          <p>
            3. Consumer <span className="font-mono-num">@gmail.com</span> accounts restrict <span className="font-mono-num">Session.getActiveUser().getEmail()</span> for external visitors; Google Workspace domains or Firebase Google Sign-In (active in this app) populate user identity reliably.
          </p>
        </div>
      </div>
    </div>
  );
};
