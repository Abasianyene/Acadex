import { useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { UserAccount } from '../types/exam';
import { ApiError, changePasswordApi, regenerateRecoveryKeyApi } from '../utils/api';

interface AccountSecurityModalProps {
  user: UserAccount;
  initialRecoveryKey?: string | null;
  onUserUpdated: (user: UserAccount) => void;
  onClose: () => void;
}

export function AccountSecurityModal({
  user,
  initialRecoveryKey = null,
  onUserUpdated,
  onClose,
}: AccountSecurityModalProps) {
  const [recoveryKey, setRecoveryKey] = useState<string | null>(initialRecoveryKey);
  const [copiedKey, setCopiedKey] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [keyStatus, setKeyStatus] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const hasMinLength = newPassword.length >= 8;
  const hasLetter = /[a-zA-Z]/.test(newPassword);
  const hasNumber = /\d/.test(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const handleCopyKey = async (key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      setKeyStatus(`Save this key securely: ${key}`);
    }
  };

  const handleRegenerateKey = async () => {
    setErrorMessage(null);
    setKeyStatus(null);
    setIsRegenerating(true);
    try {
      const res = await regenerateRecoveryKeyApi();
      setRecoveryKey(res.recoveryKey);
      onUserUpdated(res.user);
      setKeyStatus(
        'A new personal recovery key was issued. Your previous personal recovery key is now invalid.'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to regenerate personal recovery key.'
      );
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setPasswordStatus(null);

    if (!currentPassword) {
      setErrorMessage('Enter your current password.');
      return;
    }
    if (!hasMinLength || !hasLetter || !hasNumber) {
      setErrorMessage(
        'New password must be at least 8 characters and include a letter and a number.'
      );
      return;
    }
    if (!passwordsMatch) {
      setErrorMessage('New passwords do not match.');
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const res = await changePasswordApi({ currentPassword, newPassword });
      onUserUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordStatus('Password updated and active session refreshed.');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to update password right now.'
      );
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-security-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto print:hidden"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden my-8">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-brand-700" aria-hidden="true" />
            <div>
              <h2 id="account-security-title" className="text-base font-bold text-slate-900">
                Account Security &amp; Recovery
              </h2>
              <p className="text-xs text-slate-500">{user.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account security modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {errorMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs font-medium text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <section className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <KeyRound className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />
                  <span>Personal Recovery Key</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Store your recovery key somewhere safe. Use it on the sign-in screen under
                  &ldquo;Forgot password?&rdquo; if you ever lose access.
                </p>
              </div>
              <button
                type="button"
                disabled={isRegenerating}
                onClick={handleRegenerateKey}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-60 transition-colors shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRegenerating ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{recoveryKey ? 'Regenerate Key' : 'Issue New Key'}</span>
              </button>
            </div>

            {recoveryKey ? (
              <div className="p-3 rounded-lg bg-brand-50 border border-brand-200 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[11px] font-medium text-brand-900">
                    Copy now — shown once for your security
                  </div>
                  <div className="font-mono text-sm font-bold tracking-wider text-slate-900">
                    {recoveryKey}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyKey(recoveryKey)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors shrink-0"
                >
                  {copiedKey ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy Key</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                {user.hasRecoveryKey
                  ? 'A personal recovery key is active on your account (hashed on the server). Generate a new key anytime if you misplaced the original.'
                  : 'No personal recovery key is currently set. Generate one now so you can reset your password without admin help.'}
              </p>
            )}

            {keyStatus && (
              <div
                role="status"
                className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900"
              >
                {keyStatus}
              </div>
            )}
          </section>

          <form onSubmit={handleChangePassword} className="space-y-4 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Change Password</h3>
              <button
                type="button"
                onClick={() => setShowPasswords((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                {showPasswords ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Hide</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Show</span>
                  </>
                )}
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sec-current-password"
                className="block text-xs font-semibold text-slate-700"
              >
                Current Password
              </label>
              <input
                id="sec-current-password"
                type={showPasswords ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="sec-new-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  New Password
                </label>
                <input
                  id="sec-new-password"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="sec-confirm-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Confirm New Password
                </label>
                <input
                  id="sec-confirm-password"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {[
                { label: '8+ chars', ok: hasMinLength },
                { label: '1 letter', ok: hasLetter },
                { label: '1 number', ok: hasNumber },
                { label: 'Matches', ok: passwordsMatch },
              ].map((rule) => (
                <div
                  key={rule.label}
                  className={`flex items-center gap-1.5 ${
                    rule.ok ? 'text-emerald-700 font-medium' : 'text-slate-400'
                  }`}
                >
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{rule.label}</span>
                </div>
              ))}
            </div>

            {passwordStatus && (
              <div
                role="status"
                className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900"
              >
                {passwordStatus}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
              >
                Done
              </button>
              <button
                type="submit"
                disabled={isUpdatingPassword}
                className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-60 transition-colors"
              >
                {isUpdatingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
