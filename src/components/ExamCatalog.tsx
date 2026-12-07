import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  Check,
  Clock,
  Copy,
  Download,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ActiveExamSession,
  Exam,
  ExamAttempt,
  ExamMode,
  UserAccount,
} from '../types/exam';
import { ApiError, fetchFullExamForAuthor } from '../utils/api';
import { getInstitutionProfile } from '../utils/institutionProfile';
import { ExamAnalyticsModal } from './ExamAnalyticsModal';
import {
  exportExamAsJson,
  formatTimeRemaining,
  getTotalExamPoints,
  parseImportedExamsJson,
} from '../utils/storage';

interface ExamCatalogProps {
  exams: Exam[];
  attempts: ExamAttempt[];
  activeSession: ActiveExamSession | null;
  currentUser: UserAccount | null;
  isLoading: boolean;
  onResumeSession: () => void;
  onDiscardSession: () => void;
  onSelectExam: (exam: Exam) => void;
  onEditExam: (exam: Exam) => void;
  onDeleteExam: (examId: string) => void;
  onImportExams: (exams: Exam[]) => Promise<void>;
  onRotateEntryCode?: (examId: string) => Promise<void>;
  onToggleEntryRelease?: (
    examId: string,
    released: boolean,
    windowMinutes?: number
  ) => Promise<void>;
  onPublishResults?: (examId: string, published: boolean) => Promise<void>;
  onCreateNew: () => void;
  onOpenAuth: () => void;
}

export function ExamCatalog({
  exams,
  attempts,
  activeSession,
  currentUser,
  isLoading,
  onResumeSession,
  onDiscardSession,
  onSelectExam,
  onEditExam,
  onDeleteExam,
  onImportExams,
  onRotateEntryCode,
  onToggleEntryRelease,
  onPublishResults,
  onCreateNew,
  onOpenAuth,
}: ExamCatalogProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | ExamMode>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [copiedExamId, setCopiedExamId] = useState<string | null>(null);
  const [rotatingExamId, setRotatingExamId] = useState<string | null>(null);
  const [togglingReleaseId, setTogglingReleaseId] = useState<string | null>(null);
  const [togglingPublishId, setTogglingPublishId] = useState<string | null>(null);
  const [releaseWindowByExam, setReleaseWindowByExam] = useState<Record<string, number>>({});
  const [analyticsExam, setAnalyticsExam] = useState<{ id: string; title: string } | null>(null);
  const [importStatus, setImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canAuthor = currentUser?.role === 'teacher' || currentUser?.role === 'institution';
  const isAdmin = currentUser?.role === 'institution';
  const isLecturer = currentUser?.role === 'teacher';
  const tierLevel = currentUser?.institutionLevel;
  const tierProfile = getInstitutionProfile(tierLevel);
  const hasInstitutionContext = Boolean(currentUser?.institutionId && tierLevel);

  const authoredCount = useMemo(() => {
    return exams.filter((e) => e.isCustom && e.hasAnswerKey).length;
  }, [exams]);

  const displayRoleLabel = useMemo(() => {
    if (!currentUser) return '';
    if (!hasInstitutionContext) return currentUser.role;
    if (currentUser.role === 'student') return tierProfile.learnerSingular;
    if (currentUser.role === 'teacher') return tierProfile.educatorSingular;
    return `${tierProfile.shortLabel} Admin`;
  }, [currentUser, hasInstitutionContext, tierProfile]);

  const subjects = useMemo(() => {
    return Array.from(new Set(exams.map((e) => e.subject))).sort();
  }, [exams]);

  const filteredExams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return exams.filter((exam) => {
      if (modeFilter !== 'all' && exam.mode !== modeFilter) return false;
      if (subjectFilter !== 'all' && exam.subject !== subjectFilter) return false;
      if (!q) return true;
      return (
        exam.title.toLowerCase().includes(q) ||
        exam.subject.toLowerCase().includes(q) ||
        (exam.courseCode?.toLowerCase().includes(q) ?? false) ||
        (exam.classLevel?.toLowerCase().includes(q) ?? false) ||
        exam.description.toLowerCase().includes(q)
      );
    });
  }, [exams, modeFilter, subjectFilter, searchQuery]);

  const attemptStatsByExam = useMemo(() => {
    const map = new Map<string, { count: number; bestScore: number | null }>();
    for (const attempt of attempts) {
      const current = map.get(attempt.examId);
      const visibleScore = attempt.resultsHidden ? null : attempt.scorePercentage;
      if (!current) {
        map.set(attempt.examId, { count: 1, bestScore: visibleScore });
      } else {
        const nextBest =
          visibleScore === null
            ? current.bestScore
            : current.bestScore === null
              ? visibleScore
              : Math.max(current.bestScore, visibleScore);
        map.set(attempt.examId, {
          count: current.count + 1,
          bestScore: nextBest,
        });
      }
    }
    return map;
  }, [attempts]);

  const averageScore = useMemo(() => {
    const visibleAttempts = attempts.filter((a) => !a.resultsHidden);
    if (visibleAttempts.length === 0) return null;
    const total = visibleAttempts.reduce((sum, item) => sum + item.scorePercentage, 0);
    return Math.round(total / visibleAttempts.length);
  }, [attempts]);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const imported = parseImportedExamsJson(text);
      await onImportExams(imported);
      setImportStatus({
        type: 'success',
        message: `Imported ${imported.length} assessment${imported.length === 1 ? '' : 's'} from ${file.name}.`,
      });
    } catch (err) {
      setImportStatus({
        type: 'error',
        message:
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Unable to read this assessment file. Please choose a valid exported file.',
      });
    }
  };

  const handleExportExam = async (exam: Exam) => {
    try {
      const fullExam = await fetchFullExamForAuthor(exam.id);
      exportExamAsJson(fullExam);
    } catch (err) {
      setImportStatus({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Unable to export assessment.',
      });
    }
  };

  const handleCopyEntryCode = async (examId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedExamId(examId);
      window.setTimeout(() => {
        setCopiedExamId((prev) => (prev === examId ? null : prev));
      }, 2000);
    } catch {
      // Clipboard blocked in some headless browsers
    }
  };

  const handleRotateCode = async (examId: string) => {
    if (!onRotateEntryCode) return;
    setRotatingExamId(examId);
    try {
      await onRotateEntryCode(examId);
    } finally {
      setRotatingExamId(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-10 space-y-8">
      {!currentUser && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-slate-900">Guest Preview Mode</div>
            <p className="text-xs text-slate-600">
              Sign in as a Pupil / Student, Teacher / Lecturer, or Primary, Secondary, or Tertiary
              Institution to save attempts and compile results.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            Sign In / Create Account
          </button>
        </section>
      )}

      {currentUser?.institutionId && currentUser.membershipStatus === 'pending' && (
        <section
          role="status"
          className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-900"
        >
          <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              Institution Membership Pending Approval ({currentUser.institutionName})
            </div>
            <p className="text-amber-800">
              Your account is waiting for administrator approval. Private {currentUser.institutionName} exams and institutional privileges will unlock once approved.
            </p>
          </div>
        </section>
      )}

      {activeSession && (
        <section
          aria-label="In-progress assessment"
          className="bg-brand-50 border border-brand-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-brand-900">
              <Clock className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />
              <span>Assessment In Progress · Auto-saved</span>
            </div>
            <div className="text-sm font-semibold text-slate-900">
              {activeSession.examSnapshot.title}
            </div>
            <div className="text-xs text-slate-600 font-mono tabular-nums">
              {formatTimeRemaining(activeSession.secondsLeft)} remaining ·{' '}
              {Object.keys(activeSession.answers).length +
                Object.keys(activeSession.textAnswers).filter(
                  (k) => activeSession.textAnswers[k]?.trim().length > 0
                ).length}{' '}
              / {activeSession.questions.length} answered
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onDiscardSession}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={onResumeSession}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
            >
              <span>Resume Session</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 pb-8 border-b border-slate-200">
        <div className="space-y-3 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
            <span>
              {hasInstitutionContext
                ? `${tierProfile.label} Examination Workspace`
                : 'Computer-Based Examination & Quiz Workspace'}
            </span>
            {currentUser && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-700">
                  {currentUser.name} ({displayRoleLabel})
                </span>
              </>
            )}
            {currentUser?.institutionName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-brand-700">{currentUser.institutionName}</span>
              </>
            )}
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
            {isAdmin
              ? 'Institution Assessment & Oversight'
              : isLecturer
                ? 'Educator Assessment Studio'
                : 'Focused assessments with instant grading'}
          </h1>
          <p className="text-base text-slate-600 leading-relaxed">
            {isAdmin
              ? `Author ${tierProfile.assessmentPlural.toLowerCase()}, manage entry code release windows, and oversee institution-wide grading.`
              : isLecturer
                ? `Create timed ${tierProfile.assessmentPlural.toLowerCase()} and practice quizzes, control entry release windows, and moderate candidate submissions.`
                : hasInstitutionContext
                  ? `Select a ${tierProfile.assessmentSingular.toLowerCase()} or practice quiz below, review items with keyboard navigation, and inspect mastery upon completion.`
                  : 'Select a timed examination or practice quiz below, review questions with keyboard navigation, and inspect topic mastery upon completion.'}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-6 sm:gap-8 shrink-0 pt-2 lg:pt-0">
          <div>
            <div className="text-xs text-slate-500">
              {isAdmin || isLecturer ? 'Catalog' : 'Available'}
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {exams.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              {isAdmin ? 'Submissions' : isLecturer ? 'My Authored' : 'Completed'}
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {isLecturer ? authoredCount : attempts.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              {isAdmin ? 'School Avg.' : isLecturer ? 'Submissions' : 'Avg. Score'}
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {isLecturer
                ? attempts.length
                : averageScore !== null
                  ? `${averageScore}%`
                  : '—'}
            </div>
          </div>
        </div>
      </section>

      <section aria-label="Workspace controls and filters" className="space-y-4">
        {canAuthor && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs font-medium text-slate-600">
              {hasInstitutionContext
                ? `${tierProfile.shortLabel} authoring enabled · ${tierProfile.gradingScaleSummary}`
                : `Authoring tools enabled for ${currentUser?.role} accounts`}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Import Exam</span>
              </button>
              <button
                type="button"
                onClick={onCreateNew}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {hasInstitutionContext
                    ? `Author ${tierProfile.assessmentSingular}`
                    : 'Author Assessment'}
                </span>
              </button>
            </div>
          </div>
        )}

        {importStatus && (
          <div
            role="status"
            className={`p-3 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
              importStatus.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <span>{importStatus.message}</span>
            <button
              type="button"
              onClick={() => setImportStatus(null)}
              className="underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
              {(
                [
                  { id: 'all', label: 'All Assessments' },
                  { id: 'exam', label: 'Timed Exams' },
                  { id: 'practice', label: 'Practice Quizzes' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setModeFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    modeFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <label className="sr-only" htmlFor="subject-filter">
              Filter by subject
            </label>
            <select
              id="subject-filter"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-brand-600"
            >
              <option value="all">
                {tierLevel === 'tertiary' ? 'All Departments / Subjects' : 'All Subjects'}
              </option>
              {subjects.map((subject) => (
                <option key={subject} value={subject}>
                  {subject}
                </option>
              ))}
            </select>
          </div>

          <div className="relative w-full md:w-72">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                tierLevel === 'tertiary'
                  ? 'Search course code, title, or topic...'
                  : 'Search subject, class, or topic...'
              }
              aria-label="Search exams or topics"
              className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-brand-600"
            />
          </div>
        </div>
      </section>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[1, 2, 3, 4].map((skeleton) => (
            <div
              key={skeleton}
              className="h-48 bg-white border border-slate-200 rounded-xl p-6 animate-pulse"
            />
          ))}
        </div>
      ) : filteredExams.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">No matching assessments</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Try clearing your search filters or author a new custom quiz or examination.
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setModeFilter('all');
                setSubjectFilter('all');
              }}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Reset Filters
            </button>
            {canAuthor && (
              <button
                type="button"
                onClick={onCreateNew}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Create {tierProfile.assessmentSingular}
              </button>
            )}
          </div>
        </div>
      ) : (
        <section aria-label="Assessment list" className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredExams.map((exam) => {
            const totalPoints = getTotalExamPoints(exam);
            const stats = attemptStatsByExam.get(exam.id);
            const canManageThisExam = Boolean(exam.isCustom && exam.hasAnswerKey);
            const canViewAnalytics = Boolean(
              canManageThisExam || (isAdmin && !exam.isCustom)
            );
            const nowMs = Date.now();
            const opensMs = exam.availableFrom ? Date.parse(exam.availableFrom) : NaN;
            const closesMs = exam.availableUntil ? Date.parse(exam.availableUntil) : NaN;
            const codeExpiresMs = exam.entryCodeExpiresAt ? Date.parse(exam.entryCodeExpiresAt) : NaN;
            const isEntryReleased = exam.entryCodeReleased !== false;
            const isEntryWindowExpired = Boolean(
              exam.requiresEntryCode && Number.isFinite(codeExpiresMs) && nowMs > codeExpiresMs
            );
            const isNotOpenYet = Number.isFinite(opensMs) && nowMs < opensMs;
            const isClosed = Number.isFinite(closesMs) && nowMs > closesMs;
            const attemptsUsed = exam.userAttemptsUsed ?? stats?.count ?? 0;
            const limitReached =
              typeof exam.maxAttempts === 'number' &&
              exam.maxAttempts >= 1 &&
              attemptsUsed >= exam.maxAttempts;
            const isBlockedForCandidate =
              !canManageThisExam &&
              ((exam.requiresEntryCode && (!isEntryReleased || isEntryWindowExpired)) ||
                isNotOpenYet ||
                isClosed ||
                limitReached);
            const selectedWindow =
              releaseWindowByExam[exam.id] ?? exam.entryCodeWindowMinutes ?? 0;
            const isAfterReview = exam.resultReleaseMode === 'after_review';
            const resultsPublished =
              typeof exam.resultsPublished === 'boolean'
                ? exam.resultsPublished
                : !isAfterReview;
            const assessmentModeText =
              exam.mode === 'practice'
                ? 'Practice Quiz'
                : exam.assessmentCategory === 'ca'
                  ? 'Continuous Assessment (CA)'
                  : tierLevel === 'primary'
                    ? 'Terminal Test'
                    : tierLevel === 'secondary'
                      ? 'Terminal Exam'
                      : 'Course Exam';

            return (
              <article
                key={exam.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-500 min-w-0">
                      {exam.courseCode && (
                        <>
                          <span className="font-mono font-semibold text-slate-800">
                            {exam.courseCode}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{exam.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span>{assessmentModeText}</span>
                      {exam.classLevel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{exam.classLevel}</span>
                        </>
                      )}
                      {exam.examTerm && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{exam.examTerm}</span>
                        </>
                      )}
                      {exam.visibility === 'institution' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-brand-700">
                            <Lock className="w-3 h-3" aria-hidden="true" />
                            {exam.institutionName || 'Institution'}
                          </span>
                        </>
                      )}
                      {exam.isCustom && exam.visibility !== 'institution' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-brand-700">Custom</span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {canViewAnalytics && (
                        <button
                          type="button"
                          onClick={() => setAnalyticsExam({ id: exam.id, title: exam.title })}
                          aria-label={`View item analytics for ${exam.title}`}
                          title="Item & Score Analytics"
                          className="p-1.5 text-slate-500 hover:text-brand-700 rounded-md hover:bg-brand-50 transition-colors"
                        >
                          <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {(canManageThisExam || (canAuthor && !exam.isCustom)) && (
                        <button
                          type="button"
                          onClick={() => handleExportExam(exam)}
                          aria-label={`Export ${exam.title}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {canManageThisExam && (
                        <>
                          <button
                            type="button"
                            onClick={() => onEditExam(exam)}
                            aria-label={`Edit ${exam.title}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteExam(exam.id)}
                            aria-label={`Delete ${exam.title}`}
                            className="p-1.5 text-slate-500 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <h2 className="text-lg font-semibold text-slate-900 leading-snug">
                      {exam.title}
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed line-clamp-2">
                      {exam.description}
                    </p>
                  </div>

                  {exam.canViewEntryCode && exam.entryCode ? (
                    <div className="p-3 rounded-lg bg-brand-50/70 border border-brand-200 space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-slate-600">
                            Entry Code ({tierProfile.educatorSingular} &amp; School only) ·{' '}
                            <span
                              className={
                                !isEntryReleased
                                  ? 'text-amber-700 font-semibold'
                                  : isEntryWindowExpired
                                    ? 'text-red-700 font-semibold'
                                    : 'text-emerald-700 font-semibold'
                              }
                            >
                              {!isEntryReleased
                                ? 'Held (Locked)'
                                : isEntryWindowExpired
                                  ? 'Window Expired'
                                  : Number.isFinite(codeExpiresMs)
                                    ? `Released until ${new Date(codeExpiresMs).toLocaleTimeString([], {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}`
                                    : 'Released'}
                            </span>
                          </div>
                          <div className="font-mono text-sm font-bold tracking-wider text-slate-900">
                            {exam.entryCode}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyEntryCode(exam.id, exam.entryCode!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
                          >
                            {copiedExamId === exam.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" aria-hidden="true" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                          {onRotateEntryCode && (
                            <button
                              type="button"
                              disabled={rotatingExamId === exam.id}
                              onClick={() => handleRotateCode(exam.id)}
                              aria-label={`Rotate entry code for ${exam.title}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60 transition-colors"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${
                                  rotatingExamId === exam.id ? 'animate-spin' : ''
                                }`}
                                aria-hidden="true"
                              />
                              <span>Rotate</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {onToggleEntryRelease && exam.isCustom && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-brand-200/70">
                          <select
                            aria-label={`Entry code validity window for ${exam.title}`}
                            value={selectedWindow}
                            onChange={(e) =>
                              setReleaseWindowByExam((prev) => ({
                                ...prev,
                                [exam.id]: Number(e.target.value),
                              }))
                            }
                            className="h-7 px-2 text-[11px] font-medium bg-white border border-slate-300 rounded text-slate-700 focus:outline-none focus:border-brand-600"
                          >
                            <option value={0}>No expiry limit</option>
                            <option value={15}>15 min window</option>
                            <option value={30}>30 min window</option>
                            <option value={60}>60 min window</option>
                            <option value={120}>2 hr window</option>
                          </select>
                          <button
                            type="button"
                            disabled={togglingReleaseId === exam.id}
                            onClick={async () => {
                              setTogglingReleaseId(exam.id);
                              try {
                                await onToggleEntryRelease(
                                  exam.id,
                                  !isEntryReleased || isEntryWindowExpired,
                                  selectedWindow >= 5 ? selectedWindow : undefined
                                );
                              } finally {
                                setTogglingReleaseId(null);
                              }
                            }}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors disabled:opacity-60 ${
                              isEntryReleased && !isEntryWindowExpired
                                ? 'bg-white border-amber-300 text-amber-800 hover:bg-amber-50'
                                : 'bg-brand-600 border-brand-600 text-white hover:bg-brand-700'
                            }`}
                          >
                            {togglingReleaseId === exam.id
                              ? 'Updating...'
                              : isEntryReleased && !isEntryWindowExpired
                                ? 'Hold Entry Lock'
                                : 'Release Entry Code'}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    exam.requiresEntryCode && (
                      <div className="flex items-center gap-1.5 text-xs font-medium text-amber-800">
                        <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {!isEntryReleased
                            ? 'Entry locked until exam begins'
                            : isEntryWindowExpired
                              ? 'Entry code release window closed'
                              : `Entry code required (${tierProfile.entryCodeHint.toLowerCase()})`}
                        </span>
                      </div>
                    )
                  )}

                  {canManageThisExam && onPublishResults && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                      <span className="font-medium text-slate-700">
                        Results:{' '}
                        <span
                          className={
                            resultsPublished
                              ? 'text-emerald-700 font-semibold'
                              : 'text-amber-800 font-semibold'
                          }
                        >
                          {resultsPublished
                            ? isAfterReview
                              ? 'Published to Students'
                              : 'Immediate Release'
                            : 'Draft (Held for Review)'}
                        </span>
                      </span>
                      {(isAfterReview || !resultsPublished) && (
                        <button
                          type="button"
                          disabled={togglingPublishId === exam.id}
                          onClick={async () => {
                            setTogglingPublishId(exam.id);
                            try {
                              await onPublishResults(exam.id, !resultsPublished);
                            } finally {
                              setTogglingPublishId(null);
                            }
                          }}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors disabled:opacity-60 ${
                            resultsPublished
                              ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                              : 'bg-brand-600 border-brand-600 text-white hover:bg-brand-700'
                          }`}
                        >
                          {togglingPublishId === exam.id
                            ? 'Updating...'
                            : resultsPublished
                              ? 'Hold Results'
                              : 'Publish Results'}
                        </button>
                      )}
                    </div>
                  )}

                  {(exam.availableFrom || exam.availableUntil || exam.maxAttempts) && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {(exam.availableFrom || exam.availableUntil) && (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-medium ${
                            isClosed
                              ? 'bg-red-50 border-red-200 text-red-800'
                              : isNotOpenYet
                                ? 'bg-amber-50 border-amber-200 text-amber-900'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {isClosed
                              ? `Closed ${new Date(closesMs).toLocaleString()}`
                              : isNotOpenYet
                                ? `Opens ${new Date(opensMs).toLocaleString()}`
                                : Number.isFinite(closesMs)
                                  ? `Closes ${new Date(closesMs).toLocaleString()}`
                                  : `Opened ${new Date(opensMs).toLocaleString()}`}
                          </span>
                        </span>
                      )}

                      {typeof exam.maxAttempts === 'number' && exam.maxAttempts >= 1 && (
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-md border font-mono text-[11px] font-semibold ${
                            limitReached && !canManageThisExam
                              ? 'bg-red-50 border-red-200 text-red-800'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {currentUser && !canManageThisExam
                            ? `${attemptsUsed}/${exam.maxAttempts} attempts used`
                            : `Max ${exam.maxAttempts} attempt${exam.maxAttempts === 1 ? '' : 's'}`}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                    <span>{exam.questions.length} Qs</span>
                    <span aria-hidden="true">·</span>
                    <span>{exam.durationMinutes} min</span>
                    <span aria-hidden="true">·</span>
                    <span>{totalPoints} pts</span>
                    {tierLevel === 'tertiary' && typeof exam.creditUnits === 'number' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-700 font-medium">{exam.creditUnits} CU</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{exam.passingScore}% pass</span>
                    {stats && (
                      canManageThisExam || isAdmin ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-700 font-medium">
                            {stats.count} submission{stats.count === 1 ? '' : 's'}
                          </span>
                        </>
                      ) : (
                        stats.bestScore !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-700 font-medium">
                              Best {stats.bestScore}%
                            </span>
                          </>
                        )
                      )
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isBlockedForCandidate}
                    onClick={() => onSelectExam(exam)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>
                      {isBlockedForCandidate
                        ? !isEntryReleased
                          ? 'Locked'
                          : isEntryWindowExpired
                            ? 'Window Closed'
                            : isClosed
                              ? 'Closed'
                              : isNotOpenYet
                                ? 'Scheduled'
                                : 'Limit Reached'
                        : isAdmin || canManageThisExam
                          ? 'Preview'
                          : 'Start'}
                    </span>
                    {!isBlockedForCandidate && <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {analyticsExam && (
        <ExamAnalyticsModal
          examId={analyticsExam.id}
          examTitle={analyticsExam.title}
          onClose={() => setAnalyticsExam(null)}
        />
      )}
    </div>
  );
}
