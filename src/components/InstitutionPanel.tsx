import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  Copy,
  KeyRound,
  MailCheck,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import type {
  AuditLogEntry,
  InstitutionJoinPolicy,
  InstitutionLevel,
  InstitutionMember,
  InstitutionSummary,
  UserAccount,
} from '../types/exam';
import {
  addInstitutionWhitelistApi,
  ApiError,
  confirmEmailVerificationApi,
  createMemberResetCodeApi,
  fetchInstitutionAuditLogsApi,
  fetchInstitutionSummary,
  joinInstitutionByCode,
  leaveInstitution,
  regenerateJoinCode,
  removeInstitutionMember,
  removeInstitutionWhitelistApi,
  requestEmailVerificationApi,
  updateInstitutionMemberApi,
  updateInstitutionSettingsApi,
  updateUserProfileApi,
} from '../utils/api';
import {
  formatGradingScaleSummary,
  getInstitutionProfile,
  INSTITUTION_TIER_PROFILES,
} from '../utils/institutionProfile';
import { GradingSystemEditor } from './GradingSystemEditor';
import { ResultCompilationPanel } from './ResultCompilationPanel';

interface InstitutionPanelProps {
  user: UserAccount;
  onUserUpdated: (user: UserAccount) => void;
  onInspectAttemptId?: (attemptId: string) => void;
  onOpenSecurity?: () => void;
  onSignOut: () => void;
}

const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  MEMBER_JOINED: 'Member Joined',
  MEMBER_LEFT: 'Member Left',
  MEMBER_APPROVED: 'Member Approved',
  MEMBER_UPDATED: 'Member Updated',
  MEMBER_REMOVED: 'Member Removed',
  MEMBER_RESET_CODE: 'Password Reset Issued',
  SETTINGS_UPDATE: 'Settings Updated',
  GRADING_UPDATE: 'Grading Scale Updated',
  GRADING_RESET: 'Grading Scale Reset',
  JOIN_CODE_ROTATED: 'Join Code Rotated',
  WHITELIST_UPDATED: 'Pre-Approved Roster Updated',
  WHITELIST_REMOVED: 'Roster Entry Removed',
  ENTRY_CODE_ROTATED: 'Entry Code Rotated',
  ENTRY_CODE_RELEASED: 'Entry Code Released',
  ENTRY_CODE_HELD: 'Entry Code Held',
  RESULTS_PUBLISHED: 'Results Published',
  RESULTS_HELD: 'Results Held',
  ATTEMPT_DELETED: 'Submission Deleted',
  GRADE_OVERRIDE: 'Mark Adjusted',
};

function formatActivityAction(action: string): string {
  if (ACTIVITY_ACTION_LABELS[action]) return ACTIVITY_ACTION_LABELS[action];
  return action
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function formatJoinPolicyLabel(policy: InstitutionJoinPolicy): string {
  if (policy === 'roster_only') return 'Pre-Approved Roster Only';
  if (policy === 'open') return 'Open Auto-Join';
  return 'Admin Approval';
}

export function InstitutionPanel({
  user,
  onUserUpdated,
  onInspectAttemptId,
  onOpenSecurity,
  onSignOut,
}: InstitutionPanelProps) {
  const [institutionTab, setInstitutionTab] = useState<
    'roster' | 'grading' | 'compilation' | 'audit'
  >('roster');
  const [institution, setInstitution] = useState<InstitutionSummary | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [issuedResetCode, setIssuedResetCode] = useState<{
    memberName: string;
    code: string;
    expiresAt: string;
  } | null>(null);
  const [issuingResetId, setIssuingResetId] = useState<string | null>(null);
  const [copiedResetCode, setCopiedResetCode] = useState(false);

  // Member inline editing
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editMemberRole, setEditMemberRole] = useState<'student' | 'teacher'>('student');
  const [editMemberRegNo, setEditMemberRegNo] = useState('');
  const [editMemberClass, setEditMemberClass] = useState('');

  // Whitelist inputs
  const [wlEmail, setWlEmail] = useState('');
  const [wlName, setWlName] = useState('');
  const [wlRole, setWlRole] = useState<'student' | 'teacher'>('student');
  const [wlRegNo, setWlRegNo] = useState('');
  const [wlClass, setWlClass] = useState('');
  const [wlBulkCsv, setWlBulkCsv] = useState('');
  const [showBulkWhitelist, setShowBulkWhitelist] = useState(false);

  // Individual profile & email verification
  const [profileName, setProfileName] = useState(user.name);
  const [profileRegNo, setProfileRegNo] = useState(user.studentRegNo ?? '');
  const [profileClass, setProfileClass] = useState(user.departmentOrClass ?? '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [verificationCodeInput, setVerificationCodeInput] = useState('');
  const [issuedVerificationDemoCode, setIssuedVerificationDemoCode] = useState<string | null>(null);
  const [isVerifyingEmail, setIsVerifyingEmail] = useState(false);

  useEffect(() => {
    setProfileName(user.name);
    setProfileRegNo(user.studentRegNo ?? '');
    setProfileClass(user.departmentOrClass ?? '');
  }, [user.name, user.studentRegNo, user.departmentOrClass]);

  const loadInstitution = useCallback(async () => {
    if (!user.institutionId) {
      setInstitution(null);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await fetchInstitutionSummary();
      setInstitution(data);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to load institution details.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [user.institutionId]);

  const loadAuditLogs = useCallback(async () => {
    if (user.role !== 'institution') return;
    setIsLoadingAudit(true);
    try {
      const logs = await fetchInstitutionAuditLogsApi();
      setAuditLogs(logs);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to load institution activity log.'
      );
    } finally {
      setIsLoadingAudit(false);
    }
  }, [user.role]);

  useEffect(() => {
    loadInstitution();
  }, [loadInstitution]);

  useEffect(() => {
    if (institutionTab === 'audit') {
      loadAuditLogs();
    }
  }, [institutionTab, loadAuditLogs]);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusMessage(`Institution code: ${code}`);
    }
  };

  const handleRegenerateCode = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await regenerateJoinCode();
      onUserUpdated(res.user);
      setInstitution((prev) => (prev ? { ...prev, code: res.code } : prev));
      setStatusMessage('Generated a new institution join code.');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Could not regenerate join code.'
      );
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    if (!joinCodeInput.trim()) {
      setErrorMessage('Enter an institution join code.');
      return;
    }
    try {
      const updatedUser = await joinInstitutionByCode(joinCodeInput.trim());
      onUserUpdated(updatedUser);
      setJoinCodeInput('');
      setStatusMessage(`Joined ${updatedUser.institutionName || 'institution'}.`);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to join institution.'
      );
    }
  };

  const handleLeave = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updatedUser = await leaveInstitution();
      onUserUpdated(updatedUser);
      setInstitution(null);
      setStatusMessage('You have unlinked from the institution.');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to leave institution.'
      );
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    setErrorMessage(null);
    try {
      const updated = await removeInstitutionMember(memberId);
      setInstitution(updated);
      setStatusMessage('Member removed from institution roster.');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Could not remove member.'
      );
    }
  };

  const handleIssueMemberResetCode = async (memberId: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setIssuingResetId(memberId);
    try {
      const res = await createMemberResetCodeApi(memberId);
      setIssuedResetCode(res);
      setCopiedResetCode(false);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Could not generate reset code.'
      );
    } finally {
      setIssuingResetId(null);
    }
  };

  const handleUpdateLevel = async (nextLevel: InstitutionLevel) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await updateInstitutionSettingsApi({ level: nextLevel });
      setInstitution(res.institution);
      onUserUpdated(res.user);
      setStatusMessage(
        `Institution interface updated to ${INSTITUTION_TIER_PROFILES[nextLevel].label}.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to update institution level.'
      );
    }
  };

  const handleUpdateJoinPolicy = async (nextPolicy: InstitutionJoinPolicy) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await updateInstitutionSettingsApi({ joinPolicy: nextPolicy });
      setInstitution(res.institution);
      onUserUpdated(res.user);
      setStatusMessage(
        `Member verification policy updated to ${formatJoinPolicyLabel(nextPolicy)}.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to update verification policy.'
      );
    }
  };

  const handleApproveMember = async (memberId: string, name: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await updateInstitutionMemberApi(memberId, {
        membershipStatus: 'approved',
      });
      setInstitution(updated);
      setStatusMessage(`Approved ${name} for institution access.`);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to approve member.'
      );
    }
  };

  const startEditingMember = (m: InstitutionMember) => {
    setEditingMemberId(m.id);
    setEditMemberRole(m.role === 'teacher' ? 'teacher' : 'student');
    setEditMemberRegNo(m.studentRegNo ?? '');
    setEditMemberClass(m.departmentOrClass ?? '');
  };

  const handleSaveMemberEdit = async (memberId: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await updateInstitutionMemberApi(memberId, {
        role: editMemberRole,
        studentRegNo: editMemberRegNo.trim(),
        departmentOrClass: editMemberClass.trim(),
      });
      setInstitution(updated);
      setEditingMemberId(null);
      setStatusMessage('Updated member roster details.');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to update member details.'
      );
    }
  };

  const handleAddWhitelistSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    if (!wlEmail.trim().includes('@')) {
      setErrorMessage('Enter a valid email address to add to the pre-approved roster.');
      return;
    }
    try {
      const res = await addInstitutionWhitelistApi([
        {
          email: wlEmail.trim().toLowerCase(),
          name: wlName.trim() || undefined,
          role: wlRole,
          studentRegNo: wlRegNo.trim() || undefined,
          departmentOrClass: wlClass.trim() || undefined,
        },
      ]);
      setInstitution(res.institution);
      setWlEmail('');
      setWlName('');
      setWlRegNo('');
      setWlClass('');
      setStatusMessage(
        `Added ${res.addedCount} roster ${res.addedCount === 1 ? 'entry' : 'entries'}${
          res.autoApprovedCount > 0
            ? ` (auto-approved ${res.autoApprovedCount} waiting ${res.autoApprovedCount === 1 ? 'user' : 'users'})`
            : ''
        }.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to add roster entry.'
      );
    }
  };

  const handleAddWhitelistBulk = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    const lines = wlBulkCsv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setErrorMessage('Paste at least one row (email, name, role, ID, class).');
      return;
    }
    const entries: Array<{
      email: string;
      name?: string;
      role: 'student' | 'teacher';
      studentRegNo?: string;
      departmentOrClass?: string;
    }> = [];
    for (const line of lines) {
      const cols = line.split(',').map((c) => c.trim());
      const emailCol = cols[0]?.toLowerCase() || '';
      if (!emailCol || emailCol === 'email' || !emailCol.includes('@')) continue;
      const roleCol = cols[2]?.toLowerCase() === 'teacher' ? 'teacher' : 'student';
      entries.push({
        email: emailCol,
        name: cols[1] || undefined,
        role: roleCol,
        studentRegNo: cols[3] || undefined,
        departmentOrClass: cols[4] || undefined,
      });
    }
    if (entries.length === 0) {
      setErrorMessage('No valid email rows found. Format: email, name, role, ID, class');
      return;
    }
    try {
      const res = await addInstitutionWhitelistApi(entries);
      setInstitution(res.institution);
      setWlBulkCsv('');
      setShowBulkWhitelist(false);
      setStatusMessage(
        `Imported ${res.addedCount} roster ${res.addedCount === 1 ? 'entry' : 'entries'}${
          res.autoApprovedCount > 0
            ? ` (${res.autoApprovedCount} pending ${res.autoApprovedCount === 1 ? 'account' : 'accounts'} approved)`
            : ''
        }.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to import pre-approved roster.'
      );
    }
  };

  const handleRemoveWhitelist = async (entryId: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await removeInstitutionWhitelistApi(entryId);
      setInstitution(updated);
      setStatusMessage('Removed entry from pre-approved roster.');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to remove roster entry.'
      );
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSavingProfile(true);
    try {
      const updatedUser = await updateUserProfileApi({
        name: profileName.trim() || undefined,
        studentRegNo: profileRegNo.trim(),
        departmentOrClass: profileClass.trim(),
      });
      onUserUpdated(updatedUser);
      setStatusMessage('Academic profile saved.');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to update profile.'
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleRequestEmailVerification = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsVerifyingEmail(true);
    try {
      const res = await requestEmailVerificationApi();
      onUserUpdated(res.user);
      if (res.alreadyVerified) {
        setStatusMessage('Your email address is already verified.');
      } else if (res.sentViaEmail) {
        setIssuedVerificationDemoCode(null);
        setStatusMessage(
          'A 6-digit verification code has been sent to your email address. Enter it below to confirm ownership.'
        );
      } else if (res.code) {
        setIssuedVerificationDemoCode(res.code);
        setStatusMessage('Verification code generated. Enter it below to confirm ownership.');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to start email verification.'
      );
    } finally {
      setIsVerifyingEmail(false);
    }
  };

  const handleConfirmEmailVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verificationCodeInput.trim()) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsVerifyingEmail(true);
    try {
      const res = await confirmEmailVerificationApi(verificationCodeInput.trim());
      onUserUpdated(res.user);
      setVerificationCodeInput('');
      setIssuedVerificationDemoCode(null);
      setStatusMessage('Email address verified successfully.');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Invalid or expired verification code.'
      );
    } finally {
      setIsVerifyingEmail(false);
    }
  };

  const activeLevel = institution?.level ?? user.institutionLevel;
  const tierProfile = getInstitutionProfile(activeLevel);

  const roleLabel =
    user.role === 'institution'
      ? 'Institution Administrator'
      : user.role === 'teacher'
        ? tierProfile.educatorSingular
        : tierProfile.learnerSingular;

  return (
    <div className="max-w-6xl mx-auto px-6 py-10 space-y-8">
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6 print:hidden">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <span>{roleLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{user.email}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{user.name}</h1>
          <p className="text-xs text-slate-500">
            Signed in securely to Acadex
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-center">
          {onOpenSecurity && (
            <button
              type="button"
              onClick={onOpenSecurity}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />
              <span>Password &amp; Security</span>
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            Sign Out
          </button>
        </div>
      </section>

      {errorMessage && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-center gap-2.5 text-xs font-medium text-red-800"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900"
        >
          {statusMessage}
        </div>
      )}

      {user.role === 'institution' ? (
        <section className="space-y-6">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 print:hidden">
            <button
              type="button"
              onClick={() => setInstitutionTab('roster')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                institutionTab === 'roster'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Roster &amp; Access Code
            </button>
            <button
              type="button"
              onClick={() => setInstitutionTab('grading')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                institutionTab === 'grading'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Grading System
            </button>
            <button
              type="button"
              onClick={() => setInstitutionTab('compilation')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                institutionTab === 'compilation'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Result Compilation Broadsheet
            </button>
            <button
              type="button"
              onClick={() => setInstitutionTab('audit')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                institutionTab === 'audit'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Activity Log
            </button>
          </div>

          {institutionTab === 'compilation' ? (
            <ResultCompilationPanel
              currentUser={user}
              onUserUpdated={onUserUpdated}
              onInspectAttemptId={onInspectAttemptId}
            />
          ) : institutionTab === 'grading' ? (
            <GradingSystemEditor
              user={user}
              initialSystem={institution?.gradingSystem ?? user.gradingSystem}
              isCustomOverride={institution?.isCustomGrading}
              onSaved={(updatedUser) => {
                onUserUpdated(updatedUser);
                loadInstitution();
              }}
            />
          ) : institutionTab === 'audit' ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Institution Activity &amp; Moderation Log
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tracks setting updates, entry code rotations, result publishing, roster
                    approvals, and grade adjustments.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isLoadingAudit}
                  onClick={loadAuditLogs}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isLoadingAudit ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Refresh</span>
                </button>
              </div>

              {isLoadingAudit ? (
                <div className="py-8 text-center text-xs text-slate-500">Loading activity log...</div>
              ) : auditLogs.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  No activity recorded yet.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="py-2.5 px-4">Timestamp</th>
                          <th className="py-2.5 px-4">Actor</th>
                          <th className="py-2.5 px-4">Action</th>
                          <th className="py-2.5 px-4">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {auditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                              {new Date(log.createdAt).toLocaleString()}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <span className="font-semibold text-slate-900">{log.actorName}</span>
                              <span className="ml-1.5 text-[11px] text-slate-500">
                                ({log.actorRole === 'institution'
                                  ? 'Administrator'
                                  : log.actorRole === 'teacher'
                                    ? tierProfile.educatorSingular
                                    : tierProfile.learnerSingular})
                              </span>
                            </td>
                            <td className="py-2.5 px-4 font-medium text-xs text-brand-700 whitespace-nowrap">
                              {formatActivityAction(log.action)}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-700">{log.details}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
          <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                  <Building2 className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                  <span>{tierProfile.label} Workspace</span>
                  {institution?.domain && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{institution.domain}</span>
                    </>
                  )}
                </div>
                <h2 className="text-xl font-bold text-slate-900">
                  {institution?.name || user.institutionName}
                </h2>
                <p className="text-xs text-slate-500">
                  {institution?.gradingSystem
                    ? formatGradingScaleSummary(institution.gradingSystem)
                    : tierProfile.gradingScaleSummary}
                </p>
              </div>

              {institution && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor="institution-level-select">
                    Institution Level
                  </label>
                  <select
                    id="institution-level-select"
                    value={institution.level}
                    onChange={(e) => handleUpdateLevel(e.target.value as InstitutionLevel)}
                    className="h-9 px-3 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                  >
                    <option value="primary">Primary School</option>
                    <option value="secondary">Secondary School</option>
                    <option value="tertiary">Tertiary Institution</option>
                  </select>
                  <label className="sr-only" htmlFor="institution-join-policy-select">
                    Member Verification Policy
                  </label>
                  <select
                    id="institution-join-policy-select"
                    value={institution.joinPolicy}
                    onChange={(e) =>
                      handleUpdateJoinPolicy(e.target.value as InstitutionJoinPolicy)
                    }
                    className="h-9 px-3 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                  >
                    <option value="approval_required">Policy: Admin Approval</option>
                    <option value="roster_only">Policy: Pre-Approved Roster Only</option>
                    <option value="open">Policy: Open Auto-Join</option>
                  </select>
                  <div className="px-3.5 py-2 rounded-lg bg-brand-50 border border-brand-200 font-mono text-sm font-semibold text-brand-900 tracking-wider">
                    {institution.code}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyCode(institution.code)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy Code</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleRegenerateCode}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Rotate Code</span>
                  </button>
                </div>
              )}
            </div>

            {institution &&
              institution.members.some((m) => m.membershipStatus === 'pending') && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-amber-900">
                      Pending Membership Approval Queue (
                      {
                        institution.members.filter((m) => m.membershipStatus === 'pending')
                          .length
                      }
                      )
                    </div>
                    <span className="text-[11px] text-amber-800">
                      Review domain/code signups before granting access to private school exams
                    </span>
                  </div>
                  <div className="divide-y divide-amber-200/70 bg-white rounded-lg border border-amber-200">
                    {institution.members
                      .filter((m) => m.membershipStatus === 'pending')
                      .map((pending) => (
                        <div
                          key={pending.id}
                          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-slate-900">
                              {pending.name}{' '}
                              <span className="font-normal text-slate-500">
                                ({pending.role === 'teacher' ? tierProfile.educatorSingular : tierProfile.learnerSingular})
                              </span>
                            </div>
                            <div className="text-slate-600">
                              {pending.email}
                              {pending.emailVerified ? ' · Email Verified' : ' · Unverified Email'}
                              {pending.studentRegNo ? ` · ID: ${pending.studentRegNo}` : ''}
                              {pending.departmentOrClass ? ` · ${pending.departmentOrClass}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleApproveMember(pending.id, pending.name)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-brand-600 rounded-md hover:bg-brand-700"
                            >
                              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveMember(pending.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Reject</span>
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  {tierProfile.educatorPlural} &amp; {tierProfile.learnerPlural} Roster (
                  {institution?.members.length ?? 0})
                </h3>
                <span className="text-xs text-slate-500">
                  Share the join code above with {tierProfile.educatorPlural.toLowerCase()} and{' '}
                  {tierProfile.learnerPlural.toLowerCase()}
                </span>
              </div>

              {issuedResetCode && (
                <div className="p-3.5 rounded-lg bg-brand-50 border border-brand-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 text-xs">
                    <div className="font-semibold text-slate-900">
                      One-time Password Reset Code for {issuedResetCode.memberName}
                    </div>
                    <div className="text-slate-600">
                      Share securely with the member. Expires at{' '}
                      {new Date(issuedResetCode.expiresAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      (valid 15 minutes).
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-3 py-1.5 rounded-md bg-white border border-brand-300 font-mono text-sm font-bold tracking-wider text-slate-900">
                      {issuedResetCode.code}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(issuedResetCode.code);
                          setCopiedResetCode(true);
                        } catch {
                          // Clipboard unavailable
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                    >
                      {copiedResetCode ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {isLoading ? (
                <div className="py-8 text-center text-xs text-slate-500">Loading roster...</div>
              ) : !institution || institution.members.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  No members have joined yet.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="py-2.5 px-4">Member</th>
                          <th className="py-2.5 px-4">ID / Class</th>
                          <th className="py-2.5 px-4">Role &amp; Status</th>
                          <th className="py-2.5 px-4">Joined</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {institution.members.map((member) => {
                          const memberRoleText =
                            member.role === 'institution'
                              ? 'Administrator'
                              : member.role === 'teacher'
                                ? tierProfile.educatorSingular
                                : tierProfile.learnerSingular;
                          const isEditing = editingMemberId === member.id;
                          return (
                            <tr key={member.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-4">
                                <div className="font-medium text-slate-900">{member.name}</div>
                                <div className="text-xs text-slate-500">
                                  {member.email}
                                  {member.emailVerified ? ' · Verified' : ''}
                                </div>
                              </td>
                              <td className="py-2.5 px-4 text-xs">
                                {isEditing ? (
                                  <div className="flex flex-col gap-1.5">
                                    <input
                                      type="text"
                                      value={editMemberRegNo}
                                      onChange={(e) => setEditMemberRegNo(e.target.value)}
                                      placeholder="Reg / Staff ID"
                                      className="h-7 px-2 text-xs font-mono bg-white border border-slate-300 rounded"
                                    />
                                    <input
                                      type="text"
                                      value={editMemberClass}
                                      onChange={(e) => setEditMemberClass(e.target.value)}
                                      placeholder="Class / Dept"
                                      className="h-7 px-2 text-xs bg-white border border-slate-300 rounded"
                                    />
                                  </div>
                                ) : (
                                  <div className="font-mono text-slate-600">
                                    {[member.studentRegNo, member.departmentOrClass]
                                      .filter(Boolean)
                                      .join(' · ') || '—'}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-xs">
                                {isEditing ? (
                                  <select
                                    value={editMemberRole}
                                    onChange={(e) =>
                                      setEditMemberRole(e.target.value as 'student' | 'teacher')
                                    }
                                    className="h-7 px-2 text-xs bg-white border border-slate-300 rounded"
                                  >
                                    <option value="student">{tierProfile.learnerSingular}</option>
                                    <option value="teacher">{tierProfile.educatorSingular}</option>
                                  </select>
                                ) : (
                                  <div>
                                    <span className="text-slate-700 font-medium">
                                      {memberRoleText}
                                    </span>
                                    {member.membershipStatus === 'pending' && (
                                      <span className="ml-1.5 text-amber-700 font-semibold">
                                        (Pending)
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-xs font-mono tabular-nums text-slate-500">
                                {new Date(member.joinedAt).toLocaleDateString()}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                {member.id === institution.ownerId ? (
                                  <span className="text-xs text-slate-400">Owner</span>
                                ) : isEditing ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleSaveMemberEdit(member.id)}
                                      className="px-2.5 py-1 text-xs font-semibold text-white bg-brand-600 rounded-md hover:bg-brand-700"
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingMemberId(null)}
                                      className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      onClick={() => startEditingMember(member)}
                                      aria-label={`Edit ${member.name}`}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                                    >
                                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Edit</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={issuingResetId === member.id}
                                      onClick={() => handleIssueMemberResetCode(member.id)}
                                      aria-label={`Issue password reset code for ${member.name}`}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-60"
                                    >
                                      <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Reset</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveMember(member.id)}
                                      aria-label={`Remove ${member.name}`}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md transition-colors"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Remove</span>
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Pre-Approved Roster ({institution?.whitelist.length ?? 0})
                </h3>
                <p className="text-xs text-slate-500">
                  Pre-approved emails automatically receive membership approval and pre-filled
                  ID and class fields on signup.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkWhitelist((prev) => !prev)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 self-start"
              >
                {showBulkWhitelist ? 'Single Entry Form' : 'Bulk Import'}
              </button>
            </div>

            {showBulkWhitelist ? (
              <div className="space-y-3">
                <label htmlFor="wl-bulk-csv" className="block text-xs font-semibold text-slate-700">
                  Paste comma-separated entries (email, name, role, ID, class)
                </label>
                <textarea
                  id="wl-bulk-csv"
                  rows={4}
                  value={wlBulkCsv}
                  onChange={(e) => setWlBulkCsv(e.target.value)}
                  placeholder="ada@school.edu,Ada Lovelace,student,CSC/2025/001,200 Level&#10;turing@school.edu,Alan Turing,teacher,STF-02,Computer Science"
                  className="w-full p-3 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                />
                <button
                  type="button"
                  onClick={handleAddWhitelistBulk}
                  className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700"
                >
                  Import Roster
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleAddWhitelistSingle}
                className="grid grid-cols-1 sm:grid-cols-6 gap-2.5"
              >
                <input
                  type="email"
                  required
                  value={wlEmail}
                  onChange={(e) => setWlEmail(e.target.value)}
                  placeholder="Email *"
                  aria-label="Pre-approved email"
                  className="sm:col-span-2 h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                />
                <input
                  type="text"
                  value={wlName}
                  onChange={(e) => setWlName(e.target.value)}
                  placeholder="Full Name"
                  aria-label="Pre-approved full name"
                  className="h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                />
                <select
                  value={wlRole}
                  onChange={(e) => setWlRole(e.target.value as 'student' | 'teacher')}
                  aria-label="Pre-approved role"
                  className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                >
                  <option value="student">{tierProfile.learnerSingular}</option>
                  <option value="teacher">{tierProfile.educatorSingular}</option>
                </select>
                <input
                  type="text"
                  value={wlRegNo}
                  onChange={(e) => setWlRegNo(e.target.value)}
                  placeholder="Reg / Staff ID"
                  aria-label="Pre-approved registration ID"
                  className="h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={wlClass}
                    onChange={(e) => setWlClass(e.target.value)}
                    placeholder="Class"
                    aria-label="Pre-approved class or department"
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                  />
                  <button
                    type="submit"
                    aria-label="Add to pre-approved roster"
                    className="px-3 h-9 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </form>
            )}

            {institution && institution.whitelist.length > 0 && (
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                        <th className="py-2 px-3">Email</th>
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-3">Role</th>
                        <th className="py-2 px-3">ID / Class</th>
                        <th className="py-2 px-3 text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {institution.whitelist.map((entry) => (
                        <tr key={entry.id}>
                          <td className="py-2 px-3 font-mono text-slate-800">{entry.email}</td>
                          <td className="py-2 px-3 text-slate-700">{entry.name || '—'}</td>
                          <td className="py-2 px-3 text-slate-700 capitalize">{entry.role}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">
                            {[entry.studentRegNo, entry.departmentOrClass]
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveWhitelist(entry.id)}
                              aria-label={`Remove ${entry.email} from pre-approved roster`}
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          </div>
          )}
        </section>
      ) : (
        <>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Academic Profile</h2>
              <p className="text-xs text-slate-600">
                Keep your name, student/staff ID, and class or department up to date for broadsheets
                and transcripts.
              </p>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="profile-name" className="block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  id="profile-name"
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="profile-reg-no"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {user.role === 'teacher' ? 'Staff ID' : 'Student ID / Matric No.'}
                  </label>
                  <input
                    id="profile-reg-no"
                    type="text"
                    value={profileRegNo}
                    onChange={(e) => setProfileRegNo(e.target.value)}
                    placeholder={
                      user.role === 'teacher' ? 'e.g., STAFF/CSC/014' : 'e.g., CSC/2025/014'
                    }
                    className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="profile-class"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {user.role === 'teacher' ? 'Department' : 'Class / Department'}
                  </label>
                  <input
                    id="profile-class"
                    type="text"
                    value={profileClass}
                    onChange={(e) => setProfileClass(e.target.value)}
                    placeholder={
                      user.role === 'teacher'
                        ? 'e.g., Computer Science Dept.'
                        : 'e.g., 200 Level / JSS 2'
                    }
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={isSavingProfile}
                className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-60"
              >
                {isSavingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </form>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Email Ownership Verification
                </h2>
                <p className="text-xs text-slate-600">
                  Confirm ownership of <strong>{user.email}</strong> for school approval and
                  account recovery.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                  user.emailVerified ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {user.emailVerified ? (
                  <>
                    <MailCheck className="w-4 h-4" aria-hidden="true" />
                    <span>Verified</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    <span>Unverified</span>
                  </>
                )}
              </span>
            </div>

            {!user.emailVerified && (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={isVerifyingEmail}
                  onClick={handleRequestEmailVerification}
                  className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60"
                >
                  {isVerifyingEmail ? 'Sending Code...' : 'Send Verification Code'}
                </button>

                {issuedVerificationDemoCode && (
                  <div className="p-3 rounded-lg bg-brand-50 border border-brand-200 text-xs text-slate-800">
                    Verification code:{' '}
                    <span className="font-mono font-bold text-brand-900">
                      {issuedVerificationDemoCode}
                    </span>
                  </div>
                )}

                <form onSubmit={handleConfirmEmailVerification} className="flex gap-2">
                  <input
                    type="text"
                    maxLength={12}
                    value={verificationCodeInput}
                    onChange={(e) => setVerificationCodeInput(e.target.value.toUpperCase())}
                    placeholder="Enter verification code"
                    className="flex-1 h-9 px-3 text-xs font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
                  />
                  <button
                    type="submit"
                    disabled={isVerifyingEmail}
                    className="px-4 h-9 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-60"
                  >
                    Verify
                  </button>
                </form>
              </div>
            )}
          </section>
        </div>

        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">Institution Membership</h2>
            <p className="text-sm text-slate-600">
              Link your {roleLabel.toLowerCase()} account to a school or organization using the
              join code provided by your administrator.
            </p>
          </div>

          {user.institutionId ? (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-brand-50 border border-brand-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-brand-900">
                    {user.membershipStatus === 'pending'
                      ? 'Pending Institution Approval'
                      : 'Linked Institution'}
                  </div>
                  <div className="text-base font-bold text-slate-900">{user.institutionName}</div>
                </div>

                <button
                  type="button"
                  onClick={handleLeave}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors self-start sm:self-center"
                >
                  <UserMinus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Leave Institution</span>
                </button>
              </div>

              {user.membershipStatus === 'pending' && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Your membership request is awaiting approval from your institution administrator.
                  Private school assessments will unlock once approved.
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleJoin} className="flex flex-col sm:flex-row gap-3 max-w-md">
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter join code (e.g. ACX-XXXX-XXXX)"
                className="flex-1 h-10 px-3.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:normal-case placeholder:font-sans focus:outline-none focus:border-brand-600"
              />
              <button
                type="submit"
                className="px-4 h-10 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors whitespace-nowrap shrink-0"
              >
                Join Institution
              </button>
            </form>
          )}
        </section>
        {user.role === 'teacher' && (
          <GradingSystemEditor
            user={user}
            initialSystem={user.gradingSystem}
            isCustomOverride={user.hasCustomTeacherGrading}
            onSaved={(updatedUser) => onUserUpdated(updatedUser)}
          />
        )}
        </>
      )}
    </div>
  );
}
