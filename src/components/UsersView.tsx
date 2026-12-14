import React, { useState } from 'react';
import {
  Check,
  Edit3,
  Info,
  Link2,
  Mail,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AppUser, UserRole, UserStatus } from '../types';
import { formatDisplayDate } from '../utils/formatters';
import { sendEmailViaGmail } from '../services/googleWorkspaceService';
import { useLanguage } from '../i18n';

interface UsersViewProps {
  users: AppUser[];
  currentUser: AppUser;
  spreadsheetId: string;
  companyName: string;
  gasMode?: boolean;
  onSaveUser: (user: AppUser) => Promise<{ driveShared: boolean; shareWarning?: string }>;
  onSyncDriveAccess: () => Promise<number>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const UsersView: React.FC<UsersViewProps> = ({
  users,
  currentUser,
  spreadsheetId,
  companyName,
  gasMode = false,
  onSaveUser,
  onSyncDriveAccess,
  onNotify,
}) => {
  const { t, translateRole, translateStatus } = useLanguage();
  const [editing, setEditing] = useState<AppUser | null>(null);
  const [sendInviteOnSave, setSendInviteOnSave] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [copiedUserId, setCopiedUserId] = useState<string | null>(null);
  const [sendingInviteId, setSendingInviteId] = useState<string | null>(null);

  if (currentUser.role !== 'Administrator') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 max-w-lg mx-auto mt-8">
        <ShieldAlert className="w-8 h-8 text-red-600 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">{t.users.adminRequired}</h2>
        <p className="text-sm text-slate-600">{t.users.adminOnlyDesc}</p>
      </div>
    );
  }

  const getLoginLink = () => {
    if (typeof window === 'undefined') return '';
    const param = gasMode ? 'db' : 'ws';
    return `${window.location.origin}/?${param}=${encodeURIComponent(spreadsheetId)}`;
  };

  const buildInviteEmailBody = (user: AppUser) => {
    const loginLink = getLoginLink();
    return [
      `Hello ${user.name || user.email},`,
      '',
      `You have been granted ${user.role} access to ${companyName || 'Boli'} Invoice & Estimate Management.`,
      '',
      `Sign in with your Google account (${user.email}) using this link:`,
      loginLink,
      '',
      `Regards,`,
      `${companyName || 'Boli'}`,
    ].join('\n');
  };

  const startNew = () => {
    const now = new Date().toISOString();
    setSendInviteOnSave(true);
    setEditing({
      user_id: crypto.randomUUID(),
      email: '',
      name: '',
      role: 'Staff',
      status: 'Active',
      can_record_payments: true,
      created_at: now,
      updated_at: now,
      last_login: '',
    });
  };

  const startEdit = (u: AppUser) => {
    setSendInviteOnSave(false);
    setEditing(u);
  };

  const handleCopyLoginLink = async (u: AppUser) => {
    const link = getLoginLink();
    try {
      await navigator.clipboard.writeText(link);
      setCopiedUserId(u.user_id);
      setTimeout(() => setCopiedUserId((curr) => (curr === u.user_id ? null : curr)), 2500);
      onNotify(t.users.linkCopiedToast.replace('{email}', u.email), 'success');
    } catch {
      onNotify(link, 'success');
    }
  };

  const openMailtoInvite = (u: AppUser) => {
    const subject = `${companyName || 'Boli'} — Your Google Sign-In Access`;
    const body = buildInviteEmailBody(u);
    const mailtoUrl = `mailto:${encodeURIComponent(u.email.trim())}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`;
    const a = document.createElement('a');
    a.href = mailtoUrl;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleSendInvite = async (u: AppUser) => {
    try {
      setSendingInviteId(u.user_id);
      if (gasMode) {
        await sendEmailViaGmail({
          to: u.email.trim(),
          subject: `${companyName || 'Boli'} — Your Google Sign-In Access`,
          bodyText: buildInviteEmailBody(u),
        });
      } else {
        openMailtoInvite(u);
      }
      onNotify(t.users.inviteSentToast.replace('{email}', u.email), 'success');
    } catch (err: any) {
      onNotify(t.users.inviteFailedToast.replace('{err}', err?.message || 'Error'), 'error');
    } finally {
      setSendingInviteId(null);
    }
  };

  const handleSyncAccess = async () => {
    try {
      setIsSyncing(true);
      const count = await onSyncDriveAccess();
      onNotify(t.users.syncDriveDone.replace('{count}', String(count)), 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Failed to sync Drive access', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.email.trim()) {
      onNotify(t.users.emailReqErr, 'error');
      return;
    }
    const normalizedUser: AppUser = {
      ...editing,
      email: editing.email.toLowerCase().trim(),
    };
    try {
      setIsSaving(true);
      const shareRes = await onSaveUser(normalizedUser);
      const isSelf = normalizedUser.email === currentUser.email.toLowerCase().trim();

      if (normalizedUser.status === 'Active' && !isSelf) {
        if (shareRes.driveShared) {
          onNotify(t.users.savedAndSharedToast.replace('{email}', normalizedUser.email), 'success');
        } else if (shareRes.shareWarning) {
          onNotify(
            t.users.savedShareWarnToast
              .replace('{email}', normalizedUser.email)
              .replace('{err}', shareRes.shareWarning),
            'error'
          );
        } else {
          onNotify(t.users.savedToast.replace('{email}', normalizedUser.email), 'success');
        }

        if (sendInviteOnSave) {
          try {
            if (gasMode) {
              await sendEmailViaGmail({
                to: normalizedUser.email,
                subject: `${companyName || 'Boli'} — Your Google Sign-In Access`,
                bodyText: buildInviteEmailBody(normalizedUser),
              });
            } else {
              openMailtoInvite(normalizedUser);
            }
            onNotify(t.users.inviteSentToast.replace('{email}', normalizedUser.email), 'success');
          } catch (inviteErr: any) {
            onNotify(
              t.users.inviteFailedToast.replace('{err}', inviteErr?.message || 'Error'),
              'error'
            );
          }
        }
      } else {
        onNotify(t.users.savedToast.replace('{email}', normalizedUser.email), 'success');
      }
      setEditing(null);
    } catch (err: any) {
      onNotify(err?.message || 'Failed to save user', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0B3C5D] tracking-tight">
            {t.users.title}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">{t.users.subtitle}</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
          {gasMode && (
            <button
              type="button"
              onClick={handleSyncAccess}
              disabled={isSyncing}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[42px] px-3.5 py-2 text-xs sm:text-sm font-semibold border border-slate-300 bg-white text-[#0B3C5D] rounded-xl hover:bg-[#F4EBDD]/50 btn-tactile inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <RefreshCw className={`w-4 h-4 text-[#1FB5B0] ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? t.users.syncingAccess : t.users.syncDriveAccess}</span>
            </button>
          )}
          <button
            type="button"
            onClick={startNew}
            className="w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-xs btn-tactile inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 text-[#1FB5B0]" />
            <span>{t.users.addTeamUser}</span>
          </button>
        </div>
      </div>

      <div className="bg-[#F4EBDD]/60 border border-[#E2D6C3] rounded-2xl px-4 py-3 flex items-start gap-2.5 text-xs text-[#0B3C5D]">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#1FB5B0]" />
        <span>{t.users.autoShareBanner}</span>
      </div>

      {/* Mobile User Card List */}
      <div className="lg:hidden space-y-3">
        {users.map((u) => (
          <div
            key={u.user_id}
            className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#0B3C5D] truncate">
                  {u.name || u.email}
                </div>
                <div className="text-xs text-slate-500 font-mono-num truncate mt-0.5" dir="ltr">
                  {u.email}
                </div>
              </div>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded-md border shrink-0 ${
                  u.status === 'Active'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                {translateStatus(u.status)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1 font-semibold text-[#0B3C5D]">
                <Shield className="w-3.5 h-3.5 text-[#1FB5B0]" />
                <span>{translateRole(u.role)}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {t.users.recordPaymentsCol}:{' '}
                <strong className="font-semibold text-slate-800">
                  {u.role === 'Administrator' || u.can_record_payments
                    ? t.users.allowed
                    : t.users.restricted}
                </strong>
              </span>
              {u.last_login && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num text-slate-500">
                    {formatDisplayDate(u.last_login)}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              {u.status === 'Active' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleCopyLoginLink(u)}
                    className="flex-1 min-h-[44px] px-3 py-2 text-xs font-semibold bg-[#F7F5F0] border border-slate-200 text-[#0B3C5D] rounded-xl hover:bg-[#F4EBDD] btn-tactile inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    {copiedUserId === u.user_id ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Link2 className="w-4 h-4 text-[#1FB5B0]" />
                    )}
                    <span>{t.users.copyLoginLink}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSendInvite(u)}
                    disabled={sendingInviteId === u.user_id}
                    className="flex-1 min-h-[44px] px-3 py-2 text-xs font-semibold bg-[#1FB5B0]/15 text-[#0B3C5D] rounded-xl hover:bg-[#1FB5B0]/25 disabled:opacity-50 btn-tactile inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Mail className="w-4 h-4 text-[#0B3C5D]" />
                    <span>{t.users.sendInviteEmail}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => startEdit(u)}
                aria-label={t.common.edit}
                className={`${
                  u.status === 'Active' ? 'min-w-[44px] px-3' : 'flex-1 px-4'
                } min-h-[44px] py-2 text-xs font-semibold bg-white border border-slate-200 text-[#0B3C5D] rounded-xl hover:bg-[#F4EBDD]/60 btn-tactile inline-flex items-center justify-center gap-1.5 whitespace-nowrap`}
              >
                <Edit3 className="w-4 h-4" />
                {u.status !== 'Active' && <span>{t.common.edit}</span>}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Desktop User Table */}
      <div className="hidden lg:block bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 text-start">{t.users.userCol}</th>
                <th className="py-3 px-4 text-start">{t.users.roleCol}</th>
                <th className="py-3 px-4 text-start">{t.users.recordPaymentsCol}</th>
                <th className="py-3 px-4 text-start">{t.users.statusCol}</th>
                <th className="py-3 px-4 text-start">{t.users.lastLoginCol}</th>
                <th className="py-3 px-4 text-end">{t.common.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.user_id} className="hover:bg-slate-50/80">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{u.name || u.email}</div>
                    <div className="text-xs text-slate-500 font-mono-num" dir="ltr">
                      {u.email}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md border ${
                        u.role === 'Administrator'
                          ? 'bg-[#0B3C5D] text-[#F4EBDD] border-[#0B3C5D]'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      <Shield className="w-3 h-3" />
                      <span>{translateRole(u.role)}</span>
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700">
                    {u.role === 'Administrator' || u.can_record_payments
                      ? t.users.allowed
                      : t.users.restricted}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-md border ${
                        u.status === 'Active'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-red-50 text-red-700 border-red-200'
                      }`}
                    >
                      {translateStatus(u.status)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs font-mono-num text-slate-500">
                    {u.last_login ? formatDisplayDate(u.last_login) : '—'}
                  </td>
                  <td className="py-3 px-4 text-end">
                    <div className="inline-flex items-center gap-1">
                      {u.status === 'Active' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCopyLoginLink(u)}
                            title={t.users.copyLoginLink}
                            className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                          >
                            {copiedUserId === u.user_id ? (
                              <Check className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Link2 className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSendInvite(u)}
                            disabled={sendingInviteId === u.user_id}
                            title={t.users.sendInviteEmail}
                            className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg disabled:opacity-50"
                          >
                            <Mail className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(u)}
                        title={t.common.edit}
                        className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto pb-safe"
          >
            <div className="sm:hidden flex justify-center -mt-1 pb-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" />
            </div>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#0B3C5D]">
                {users.some((u) => u.user_id === editing.user_id)
                  ? t.users.editUser
                  : t.users.addUser}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label={t.common.close}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:bg-slate-100 rounded-xl btn-tactile"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.users.googleEmailReq}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={editing.email}
                  onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.users.fullName}
                </label>
                <input
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.users.role}
                  </label>
                  <select
                    value={editing.role}
                    onChange={(e) => setEditing({ ...editing, role: e.target.value as UserRole })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Administrator">{translateRole('Administrator')}</option>
                    <option value="Staff">{translateRole('Staff')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.common.status}
                  </label>
                  <select
                    value={editing.status}
                    onChange={(e) =>
                      setEditing({ ...editing, status: e.target.value as UserStatus })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Active">{translateStatus('Active')}</option>
                    <option value="Disabled">{translateStatus('Disabled')}</option>
                  </select>
                </div>
              </div>

              {editing.role === 'Staff' && (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.can_record_payments}
                    onChange={(e) =>
                      setEditing({ ...editing, can_record_payments: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  <span>{t.users.allowStaffPay}</span>
                </label>
              )}

              {editing.status === 'Active' &&
                editing.email.toLowerCase().trim() !== currentUser.email.toLowerCase().trim() && (
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sendInviteOnSave}
                      onChange={(e) => setSendInviteOnSave(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300"
                    />
                    <span>{t.users.sendInviteCheckbox}</span>
                  </label>
                )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 btn-tactile"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-5 py-2 text-sm font-semibold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] btn-tactile"
              >
                {isSaving ? t.common.saving : t.users.saveUser}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
