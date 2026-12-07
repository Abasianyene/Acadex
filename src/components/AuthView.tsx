import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  Eye,
  EyeOff,
  GraduationCap,
  ShieldCheck,
  User,
} from 'lucide-react';
import type {
  AccountCategory,
  InstitutionJoinPolicy,
  InstitutionLevel,
  UserAccount,
} from '../types/exam';
import {
  ApiError,
  loginAccount,
  lookupInstitutionDomainHint,
  requestPasswordResetApi,
  resetPasswordWithRecoveryApi,
  signupIndividual,
  signupInstitution,
} from '../utils/api';
import { INSTITUTION_TIER_PROFILES } from '../utils/institutionProfile';

interface AuthViewProps {
  initialMode?: 'login' | 'signup';
  onAuthenticated: (user: UserAccount) => void;
  onContinueAsGuest: () => void;
}

export function AuthView({
  initialMode = 'login',
  onAuthenticated,
  onContinueAsGuest,
}: AuthViewProps) {
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'reset'>(initialMode);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [accountCategory, setAccountCategory] = useState<AccountCategory>('individual');
  const [individualRole, setIndividualRole] = useState<'student' | 'teacher'>('student');

  const [name, setName] = useState('');
  const [institutionName, setInstitutionName] = useState('');
  const [institutionLevel, setInstitutionLevel] = useState<InstitutionLevel>('tertiary');
  const [joinPolicy, setJoinPolicy] = useState<InstitutionJoinPolicy>('approval_required');
  const [domain, setDomain] = useState('');
  const [institutionCode, setInstitutionCode] = useState('');
  const [studentRegNo, setStudentRegNo] = useState('');
  const [departmentOrClass, setDepartmentOrClass] = useState('');
  const [email, setEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [recognizedSchool, setRecognizedSchool] = useState<{
    institutionName: string;
    joinPolicy?: InstitutionJoinPolicy | null;
  } | null>(null);

  useEffect(() => {
    const trimmed = email.trim().toLowerCase();
    const atIdx = trimmed.indexOf('@');
    if (atIdx === -1 || !trimmed.slice(atIdx + 1).includes('.')) {
      setRecognizedSchool(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const hint = await lookupInstitutionDomainHint(trimmed);
      if (!cancelled) {
        setRecognizedSchool(
          hint.institutionName
            ? { institutionName: hint.institutionName, joinPolicy: hint.joinPolicy }
            : null
        );
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [email]);

  const hasMinLength = password.length >= 8;
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  const switchMode = (nextMode: 'login' | 'signup' | 'reset') => {
    setAuthMode(nextMode);
    if (nextMode === 'reset') {
      setResetStep('request');
      setRecoveryCode('');
      setPassword('');
      setConfirmPassword('');
    }
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    if (authMode === 'login') {
      if (!password) {
        setErrorMessage('Please enter your password.');
        return;
      }

      setIsSubmitting(true);
      try {
        const res = await loginAccount({
          email: trimmedEmail,
          password,
          accountCategory,
        });
        onAuthenticated(res.user);
      } catch (err) {
        setErrorMessage(
          err instanceof ApiError ? err.message : 'Unable to sign in right now. Please try again.'
        );
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (authMode === 'reset') {
      if (resetStep === 'request') {
        setIsSubmitting(true);
        try {
          const res = await requestPasswordResetApi(trimmedEmail);
          setResetStep('confirm');
          setStatusMessage(res.message);
        } catch (err) {
          setErrorMessage(
            err instanceof ApiError
              ? err.message
              : 'Unable to send reset code right now. Please try again.'
          );
        } finally {
          setIsSubmitting(false);
        }
        return;
      }

      const cleanCode = recoveryCode.trim().toUpperCase();
      if (!cleanCode) {
        setErrorMessage('Enter the 6-digit verification code sent to your email.');
        return;
      }
      if (!hasMinLength || !hasLetter || !hasNumber) {
        setErrorMessage(
          'New password must be at least 8 characters and include both a letter and a number.'
        );
        return;
      }
      if (!passwordsMatch) {
        setErrorMessage('Passwords do not match.');
        return;
      }

      setIsSubmitting(true);
      try {
        await resetPasswordWithRecoveryApi({
          email: trimmedEmail,
          recoveryCode: cleanCode,
          newPassword: password,
        });
        setPassword('');
        setConfirmPassword('');
        setRecoveryCode('');
        setResetStep('request');
        setAuthMode('login');
        setStatusMessage('Password reset successfully. Sign in with your new password.');
      } catch (err) {
        setErrorMessage(
          err instanceof ApiError
            ? err.message
            : 'Unable to reset password. Verify your email and verification code.'
        );
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!hasMinLength || !hasLetter || !hasNumber) {
      setErrorMessage(
        'Password must be at least 8 characters and include both a letter and a number.'
      );
      return;
    }

    if (!passwordsMatch) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    if (accountCategory === 'institution') {
      if (institutionName.trim().length < 2) {
        setErrorMessage('Please enter your institution name.');
        return;
      }
      if (name.trim().length < 2) {
        setErrorMessage('Please enter the administrator full name.');
        return;
      }

      setIsSubmitting(true);
      try {
        const res = await signupInstitution({
          institutionName: institutionName.trim(),
          name: name.trim(),
          email: trimmedEmail,
          password,
          domain: domain.trim() || undefined,
          institutionLevel,
          joinPolicy,
        });
        onAuthenticated(res.user);
      } catch (err) {
        setErrorMessage(
          err instanceof ApiError
            ? err.message
            : 'Unable to create institution account right now.'
        );
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (name.trim().length < 2) {
      setErrorMessage('Please enter your full name.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await signupIndividual({
        name: name.trim(),
        email: trimmedEmail,
        password,
        role: individualRole,
        institutionCode: institutionCode.trim() || undefined,
        studentRegNo: studentRegNo.trim() || undefined,
        departmentOrClass: departmentOrClass.trim() || undefined,
      });
      onAuthenticated(res.user);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to create account right now.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-10 sm:py-14">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <section className="lg:col-span-5 space-y-6 pt-2">
          <div className="text-xs font-medium text-slate-500">
            Secure Computer-Based Testing
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
            Assessments built for students, teachers, and institutions
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            Sign in or create an account to unlock protected examination sessions, automated
            grading, custom test authoring, and institution join codes.
          </p>

          <div className="space-y-4 pt-4 border-t border-slate-200">
            <div className="flex items-start gap-3">
              <User className="w-4 h-4 text-brand-600 shrink-0 mt-1" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-slate-900">
                  Individual — Pupil, Student &amp; Educator
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Pupils and students sign in to take protected assessments. Class teachers,
                  subject teachers, and lecturers author exams and release entry codes at exam time.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Building2 className="w-4 h-4 text-brand-600 shrink-0 mt-1" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-slate-900">
                  Primary, Secondary &amp; Tertiary Portals
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Configure your school tier to unlock tailored grading rubrics, credit-weighted
                  GPAs or term positions, and multi-educator broadsheet compilation.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-brand-600 shrink-0 mt-1" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-slate-900">
                  Protected Answer Keys &amp; Exam Entry Codes
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Unique exam entry codes stay restricted to lecturers and the school until exam
                  time, and answer keys stay protected and inaccessible to candidates.
                </p>
              </div>
            </div>
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={onContinueAsGuest}
              className="text-xs font-semibold text-brand-700 hover:text-brand-800 underline underline-offset-4"
            >
              Browse public assessments as a guest
            </button>
          </div>
        </section>

        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-200">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  authMode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Log In
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  authMode === 'signup'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign Up
              </button>
            </div>

            <span className="text-xs text-slate-500">
              {authMode === 'login'
                ? 'Welcome back'
                : authMode === 'reset'
                  ? 'Account recovery'
                  : 'Create your account'}
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {authMode !== 'reset' ? (
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-slate-700">Account Type</span>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setAccountCategory('individual');
                      setErrorMessage(null);
                    }}
                    aria-pressed={accountCategory === 'individual'}
                    className={`p-3.5 rounded-xl border text-left transition-colors flex items-start gap-3 ${
                      accountCategory === 'individual'
                        ? 'border-brand-600 bg-brand-50/70 text-slate-900'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <GraduationCap
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        accountCategory === 'individual' ? 'text-brand-700' : 'text-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      <span className="block text-xs font-semibold">Individual</span>
                      <span className="block text-xs text-slate-500">Pupil, Student or Educator</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAccountCategory('institution');
                      setErrorMessage(null);
                    }}
                    aria-pressed={accountCategory === 'institution'}
                    className={`p-3.5 rounded-xl border text-left transition-colors flex items-start gap-3 ${
                      accountCategory === 'institution'
                        ? 'border-brand-600 bg-brand-50/70 text-slate-900'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Building2
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        accountCategory === 'institution' ? 'text-brand-700' : 'text-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      <span className="block text-xs font-semibold">Institution</span>
                      <span className="block text-xs text-slate-500">Primary, Secondary, Tertiary</span>
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                <div className="font-semibold text-slate-900">
                  {resetStep === 'request' ? 'Forgot Your Password?' : 'Reset Your Password'}
                </div>
                <p>
                  {resetStep === 'request'
                    ? 'Enter your account email address and we will send a 6-digit verification code to reset your password.'
                    : 'Enter the 6-digit verification code sent to your email (valid for 15 minutes) and choose a new password.'}
                </p>
              </div>
            )}

            {authMode === 'signup' && accountCategory === 'individual' && (
              <>
                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-slate-700">I am a</span>
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
                    {(
                      [
                        { id: 'student', label: 'Pupil / Student' },
                        { id: 'teacher', label: 'Teacher / Lecturer' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setIndividualRole(opt.id)}
                        className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors ${
                          individualRole === opt.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-full-name"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Full Name
                    </label>
                    <input
                      id="auth-full-name"
                      type="text"
                      required
                      maxLength={80}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ada Lovelace"
                      className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-inst-code"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Institution Code (optional)
                    </label>
                    <input
                      id="auth-inst-code"
                      type="text"
                      maxLength={24}
                      value={institutionCode}
                      onChange={(e) => setInstitutionCode(e.target.value.toUpperCase())}
                      placeholder="ACX-XXXX-XXXX"
                      className="w-full h-10 px-3.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:normal-case placeholder:font-sans focus:outline-none focus:border-brand-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-reg-no"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      {individualRole === 'teacher'
                        ? 'Staff ID (optional)'
                        : 'Student ID / Matric No. (optional)'}
                    </label>
                    <input
                      id="auth-reg-no"
                      type="text"
                      maxLength={40}
                      value={studentRegNo}
                      onChange={(e) => setStudentRegNo(e.target.value)}
                      placeholder={
                        individualRole === 'teacher' ? 'e.g., STF-1042' : 'e.g., CSC/2025/014'
                      }
                      className="w-full h-10 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:font-sans focus:outline-none focus:border-brand-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-dept-class"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Class / Department (optional)
                    </label>
                    <input
                      id="auth-dept-class"
                      type="text"
                      maxLength={60}
                      value={departmentOrClass}
                      onChange={(e) => setDepartmentOrClass(e.target.value)}
                      placeholder="e.g., JSS 2 / 200 Level CS"
                      className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                    />
                  </div>
                </div>
              </>
            )}

            {authMode === 'signup' && accountCategory === 'institution' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-slate-700">
                    Institution Level
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(['primary', 'secondary', 'tertiary'] as const).map((lvl) => {
                      const tier = INSTITUTION_TIER_PROFILES[lvl];
                      const selected = institutionLevel === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setInstitutionLevel(lvl)}
                          aria-pressed={selected}
                          className={`p-3 rounded-lg border text-left transition-colors ${
                            selected
                              ? 'border-brand-600 bg-brand-50/70 text-slate-900'
                              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <span className="block text-xs font-semibold">{tier.label}</span>
                          <span className="block text-[11px] text-slate-500 mt-0.5">
                            {tier.learnerPlural} · {tier.educatorPlural}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-institution-name"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Institution / School Name
                  </label>
                  <input
                    id="auth-institution-name"
                    type="text"
                    required
                    maxLength={120}
                    value={institutionName}
                    onChange={(e) => setInstitutionName(e.target.value)}
                    placeholder={
                      institutionLevel === 'primary'
                        ? 'e.g., Oakridge Primary School'
                        : institutionLevel === 'secondary'
                          ? 'e.g., Westbridge Grammar School'
                          : 'e.g., Westbridge University'
                    }
                    className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-admin-name"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Administrator Name
                    </label>
                    <input
                      id="auth-admin-name"
                      type="text"
                      required
                      maxLength={80}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Dr. Samuel Okon"
                      className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-domain"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      School Email Domain (optional)
                    </label>
                    <input
                      id="auth-domain"
                      type="text"
                      maxLength={100}
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                      placeholder="school.edu"
                      className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-join-policy"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Member Verification Policy
                  </label>
                  <select
                    id="auth-join-policy"
                    value={joinPolicy}
                    onChange={(e) => setJoinPolicy(e.target.value as InstitutionJoinPolicy)}
                    className="w-full h-10 px-3 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-brand-600"
                  >
                    <option value="approval_required">
                      Admin Approval Required (pre-approved emails auto-approve)
                    </option>
                    <option value="roster_only">
                      Pre-Approved Roster Only (strict pre-approved emails)
                    </option>
                    <option value="open">
                      Open Join (join code or matching domain auto-approves)
                    </option>
                  </select>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700">
                {accountCategory === 'institution' ? 'Official School Email' : 'School or Personal Email'}
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={
                  accountCategory === 'institution'
                    ? 'registry@university.edu'
                    : individualRole === 'teacher'
                      ? 'lecturer@university.edu'
                      : 'student@university.edu'
                }
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
              {recognizedSchool && accountCategory === 'individual' && (
                <div className="flex items-center gap-1.5 pt-1 text-xs font-medium text-brand-700">
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {authMode === 'signup'
                      ? recognizedSchool.joinPolicy === 'open'
                        ? `School domain recognized: ${recognizedSchool.institutionName} — your account will link automatically.`
                        : recognizedSchool.joinPolicy === 'roster_only'
                          ? `School domain recognized: ${recognizedSchool.institutionName} — roster pre-approval required to auto-link.`
                          : `School domain recognized: ${recognizedSchool.institutionName} — your membership will await administrator approval unless pre-approved.`
                      : `Recognized school domain: ${recognizedSchool.institutionName}`}
                  </span>
                </div>
              )}
            </div>

            {authMode === 'reset' && resetStep === 'confirm' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="auth-recovery-code"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Email Verification Code
                  </label>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={async () => {
                      const trimmedEmail = email.trim().toLowerCase();
                      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
                        setErrorMessage('Please enter a valid email address first.');
                        return;
                      }
                      setErrorMessage(null);
                      setStatusMessage(null);
                      setIsSubmitting(true);
                      try {
                        const res = await requestPasswordResetApi(trimmedEmail);
                        setStatusMessage(res.message);
                      } catch (err) {
                        setErrorMessage(
                          err instanceof ApiError
                            ? err.message
                            : 'Unable to resend verification code.'
                        );
                      } finally {
                        setIsSubmitting(false);
                      }
                    }}
                    className="text-xs font-medium text-brand-700 hover:text-brand-800 underline underline-offset-4 disabled:opacity-60"
                  >
                    Resend code
                  </button>
                </div>
                <input
                  id="auth-recovery-code"
                  type="text"
                  required
                  maxLength={64}
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                  placeholder="Enter 6-digit code from your email"
                  className="w-full h-10 px-3.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:normal-case placeholder:font-sans focus:outline-none focus:border-brand-600"
                />
              </div>
            )}

            {(authMode !== 'reset' || resetStep === 'confirm') && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {authMode === 'reset' ? 'New Password' : 'Password'}
                  </label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs font-medium text-brand-700 hover:text-brand-800 underline underline-offset-4"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={authMode === 'login' ? 'Enter your password' : 'Minimum 8 characters'}
                    className="w-full h-10 pl-3.5 pr-10 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {(authMode === 'signup' || (authMode === 'reset' && resetStep === 'confirm')) && (
              <>
                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-confirm-password"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    maxLength={128}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                  />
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
              </>
            )}

            {statusMessage && (
              <div
                role="status"
                className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900"
              >
                {statusMessage}
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs font-medium text-red-800"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-10 px-5 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-60 transition-colors"
            >
              <span>
                {isSubmitting
                  ? 'Please wait...'
                  : authMode === 'reset'
                    ? resetStep === 'request'
                      ? 'Send Reset Code'
                      : 'Reset Password'
                    : authMode === 'login'
                      ? `Sign In as ${
                          accountCategory === 'institution' ? 'Institution' : 'Individual'
                        }`
                      : accountCategory === 'institution'
                        ? 'Register Institution'
                        : `Create ${individualRole === 'teacher' ? 'Lecturer' : 'Student'} Account`}
              </span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            {authMode === 'reset' && (
              <div className="flex flex-wrap items-center justify-center gap-4 text-xs">
                {resetStep === 'request' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setResetStep('confirm');
                      setErrorMessage(null);
                      setStatusMessage(null);
                    }}
                    className="font-medium text-brand-700 hover:text-brand-800 underline underline-offset-4"
                  >
                    Already have a verification code?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setResetStep('request');
                      setErrorMessage(null);
                      setStatusMessage(null);
                    }}
                    className="font-medium text-brand-700 hover:text-brand-800 underline underline-offset-4"
                  >
                    Request a new code
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-medium text-slate-600 hover:text-slate-900 underline underline-offset-4"
                >
                  Back to Log In
                </button>
              </div>
            )}
          </form>
        </section>
      </div>
    </div>
  );
}
