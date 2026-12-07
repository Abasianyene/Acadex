import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  Trash2,
  UserMinus,
} from 'lucide-react';
import type { InstitutionLevel, InstitutionSummary, UserAccount } from '../types/exam';
import {
  ApiError,
  createMemberResetCodeApi,
  fetchInstitutionSummary,
  joinInstitutionByCode,
  leaveInstitution,
  regenerateJoinCode,
  removeInstitutionMember,
  updateInstitutionLevelApi,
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

export function InstitutionPanel({
  user,
  onUserUpdated,
  onInspectAttemptId,
  onOpenSecurity,
  onSignOut,
}: InstitutionPanelProps) {
  const [institutionTab, setInstitutionTab] = useState<'roster' | 'grading' | 'compilation'>('roster');
  const [institution, setInstitution] = useState<InstitutionSummary | null>(null);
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

  useEffect(() => {
    loadInstitution();
  }, [loadInstitution]);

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
      const res = await updateInstitutionLevelApi(nextLevel);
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
            Signed in with server-verified session authentication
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
              <span>Password &amp; Recovery Key</span>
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
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 print:hidden">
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
          ) : (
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
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-2.5 px-4">Member</th>
                        <th className="py-2.5 px-4">Email</th>
                        <th className="py-2.5 px-4">Role</th>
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
                        return (
                          <tr key={member.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-medium text-slate-900">{member.name}</td>
                            <td className="py-2.5 px-4 text-slate-600">{member.email}</td>
                            <td className="py-2.5 px-4 text-slate-700">{memberRoleText}</td>
                            <td className="py-2.5 px-4 text-xs font-mono tabular-nums text-slate-500">
                              {new Date(member.joinedAt).toLocaleDateString()}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {member.id === institution.ownerId ? (
                                <span className="text-xs text-slate-400">Owner</span>
                              ) : (
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    disabled={issuingResetId === member.id}
                                    onClick={() => handleIssueMemberResetCode(member.id)}
                                    aria-label={`Issue password reset code for ${member.name}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-60"
                                  >
                                    <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Reset Code</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveMember(member.id)}
                                    aria-label={`Remove ${member.name}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md transition-colors"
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
              )}
            </div>
          </div>
          )}
        </section>
      ) : (
        <>
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">Institution Membership</h2>
            <p className="text-sm text-slate-600">
              Link your {user.role} account to a school or organization using its join code to
              access private institution exams.
            </p>
          </div>

          {user.institutionId ? (
            <div className="p-4 rounded-xl bg-brand-50 border border-brand-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-brand-900">Linked Institution</div>
                <div className="text-base font-bold text-slate-900">{user.institutionName}</div>
                {user.institutionCode && (
                  <div className="text-xs font-mono text-slate-600">
                    Code: {user.institutionCode}
                  </div>
                )}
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
