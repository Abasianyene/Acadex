import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Eye,
  KeyRound,
  Maximize2,
  ShieldCheck,
} from 'lucide-react';
import {
  Exam,
  ExamSessionConfig,
  InstitutionLevel,
  ServerActiveSessionPayload,
  UserAccount,
} from '../types/exam';
import { getInstitutionProfile } from '../utils/institutionProfile';
import { formatTimeRemaining, getTotalExamPoints } from '../utils/storage';

interface ExamBriefingProps {
  exam: Exam;
  currentUser?: UserAccount | null;
  initialCandidateName: string;
  institutionLevel?: InstitutionLevel;
  errorMessage?: string | null;
  conflictingSession?: ServerActiveSessionPayload | null;
  isStarting?: boolean;
  onBack: () => void;
  onStart: (config: ExamSessionConfig) => Promise<void> | void;
  onResumeConflictingSession?: (session: ServerActiveSessionPayload) => void;
}

export function ExamBriefing({
  exam,
  currentUser = null,
  initialCandidateName,
  institutionLevel,
  errorMessage = null,
  conflictingSession = null,
  isStarting = false,
  onBack,
  onStart,
  onResumeConflictingSession,
}: ExamBriefingProps) {
  const [candidateName, setCandidateName] = useState(currentUser?.name || initialCandidateName);
  const [entryCode, setEntryCode] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [enableInstantCheck, setEnableInstantCheck] = useState(exam.mode === 'practice');
  const [enterFullscreen, setEnterFullscreen] = useState(
    Boolean(exam.requireFullscreenPrompt)
  );

  const tierProfile = getInstitutionProfile(institutionLevel);
  const totalPoints = getTotalExamPoints(exam);
  const displayedError = localError || errorMessage;
  const educatorLower = tierProfile.educatorSingular.toLowerCase();

  const nowMs = Date.now();
  const opensMs = exam.availableFrom ? Date.parse(exam.availableFrom) : NaN;
  const closesMs = exam.availableUntil ? Date.parse(exam.availableUntil) : NaN;
  const codeExpiresMs = exam.entryCodeExpiresAt ? Date.parse(exam.entryCodeExpiresAt) : NaN;
  const isEntryHeld = Boolean(exam.requiresEntryCode && exam.entryCodeReleased === false);
  const isEntryWindowExpired = Boolean(
    exam.requiresEntryCode && Number.isFinite(codeExpiresMs) && nowMs > codeExpiresMs
  );
  const isNotOpenYet = Number.isFinite(opensMs) && nowMs < opensMs;
  const isClosed = Number.isFinite(closesMs) && nowMs > closesMs;
  const attemptsUsed = exam.userAttemptsUsed ?? 0;
  const limitReached =
    typeof exam.maxAttempts === 'number' &&
    exam.maxAttempts >= 1 &&
    attemptsUsed >= exam.maxAttempts;
  const isBlocked =
    !exam.hasAnswerKey &&
    (isEntryHeld || isEntryWindowExpired || isNotOpenYet || isClosed || limitReached);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const normalizedCode = entryCode.trim().toUpperCase();
    if (exam.requiresEntryCode && !normalizedCode) {
      setLocalError(
        `Please enter the exam entry code given by your ${educatorLower} or school.`
      );
      return;
    }

    const resolvedName = currentUser?.name || candidateName.trim() || tierProfile.learnerSingular;
    onStart({
      candidateName: resolvedName,
      entryCode: exam.requiresEntryCode ? normalizedCode : undefined,
      shuffleQuestions,
      shuffleOptions,
      enableInstantCheck: exam.mode === 'practice' ? enableInstantCheck : false,
      tabSwitchDetection: exam.mode === 'exam',
      enterFullscreen,
    });
  };

  return (
    <div className="max-w-3xl mx-auto px-6 py-10 space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Back to Assessments</span>
      </button>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-8 space-y-8"
      >
        <div className="space-y-3 pb-6 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
            {exam.institutionName && (
              <>
                <span className="text-brand-700 font-semibold">{exam.institutionName}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            {exam.courseCode && (
              <>
                <span className="font-mono font-semibold text-slate-800">{exam.courseCode}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>{exam.subject}</span>
            <span aria-hidden="true">·</span>
            <span>
              {exam.mode === 'practice'
                ? 'Practice Quiz'
                : exam.assessmentCategory === 'ca'
                  ? 'Continuous Assessment (CA)'
                  : tierProfile.assessmentSingular}
            </span>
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
            {institutionLevel === 'tertiary' && typeof exam.creditUnits === 'number' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-700">{exam.creditUnits} Credit Units</span>
              </>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            {exam.title}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">{exam.description}</p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 py-2">
          <div>
            <div className="text-xs text-slate-500">Questions</div>
            <div className="mt-1 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {exam.questions.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Time Limit</div>
            <div className="mt-1 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {exam.durationMinutes} min
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Total Points</div>
            <div className="mt-1 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {totalPoints}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              {institutionLevel === 'primary' ? 'Proficiency Mark' : 'Passing Score'}
            </div>
            <div className="mt-1 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {exam.passingScore}%
            </div>
          </div>
        </div>

        {(exam.availableFrom || exam.availableUntil || exam.maxAttempts) && (
          <div
            className={`p-3.5 rounded-lg border text-xs space-y-1 ${
              isNotOpenYet || isClosed || limitReached
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Schedule &amp; Attempt Policy</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {Number.isFinite(opensMs) && (
                <span>Opens: {new Date(opensMs).toLocaleString()}</span>
              )}
              {Number.isFinite(closesMs) && (
                <span>Closes: {new Date(closesMs).toLocaleString()}</span>
              )}
              {typeof exam.maxAttempts === 'number' && exam.maxAttempts >= 1 && (
                <span>
                  Attempts: {attemptsUsed} used / {exam.maxAttempts} allowed
                </span>
              )}
            </div>
            {exam.hasAnswerKey && (isNotOpenYet || isClosed || limitReached) && (
              <div className="text-[11px] font-medium text-brand-700">
                Author preview enabled — schedule and attempt caps are bypassed for your account.
              </div>
            )}
          </div>
        )}

        {exam.resultReleaseMode === 'after_review' && !exam.resultsPublished && (
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
            <span className="font-semibold text-slate-900">Reviewed Result Release:</span>{' '}
            Your submission will be recorded immediately, and scores/answer explanations will become visible once published by your {educatorLower} or school.
          </div>
        )}

        <div className="space-y-5 pt-4 border-t border-slate-200">
          {exam.requiresEntryCode && (
            <div className="p-4 rounded-xl bg-brand-50/60 border border-brand-200 space-y-3">
              <div className="flex items-start gap-2.5">
                <KeyRound className="w-4 h-4 text-brand-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <label
                    htmlFor="exam-entry-code"
                    className="block text-xs font-semibold text-slate-900"
                  >
                    Exam Entry Code Required
                  </label>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {isEntryHeld
                      ? `Entry is currently held by your ${educatorLower} or school until exam start.`
                      : isEntryWindowExpired
                        ? `The entry code window closed at ${new Date(codeExpiresMs).toLocaleTimeString()}.`
                        : `${tierProfile.entryCodeHint}.`}
                  </p>
                </div>
              </div>

              <input
                id="exam-entry-code"
                type="text"
                autoComplete="off"
                maxLength={32}
                value={entryCode}
                disabled={isBlocked}
                onChange={(e) => {
                  setEntryCode(e.target.value.toUpperCase());
                  if (localError) setLocalError(null);
                }}
                placeholder="EXM-XXXX-XX"
                className="w-full h-10 px-3.5 text-sm font-mono uppercase tracking-wider bg-white border border-slate-300 rounded-lg text-slate-900 disabled:bg-slate-100 placeholder:normal-case placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:border-brand-600"
              />

              {exam.canViewEntryCode && exam.entryCode && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-700">
                  <span>
                    {tierProfile.educatorSingular} / School code:{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {exam.entryCode}
                    </span>
                    {exam.entryCodeReleased === false && (
                      <span className="ml-2 text-amber-700 font-medium">(Currently Held)</span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryCode(exam.entryCode ?? '');
                      setLocalError(null);
                    }}
                    className="text-xs font-semibold text-brand-700 hover:text-brand-800 underline underline-offset-4"
                  >
                    Fill code
                  </button>
                </div>
              )}
            </div>
          )}

          {currentUser ? (
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div className="text-slate-500 font-medium">
                  {currentUser.role === 'institution'
                    ? 'Previewing As Administrator'
                    : currentUser.role === 'teacher'
                      ? `Previewing As ${tierProfile.educatorSingular}`
                      : institutionLevel
                        ? `Verified ${tierProfile.learnerSingular}`
                        : 'Verified Candidate'}
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-0.5">
                  {currentUser.name}
                </div>
              </div>
              {(currentUser.studentRegNo || currentUser.departmentOrClass) && (
                <div className="text-right font-mono text-[11px] text-slate-600">
                  {[currentUser.studentRegNo, currentUser.departmentOrClass]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <label
                htmlFor="candidate-name"
                className="block text-xs font-semibold text-slate-700"
              >
                {institutionLevel ? `${tierProfile.learnerSingular} Name` : 'Candidate Name'}
              </label>
              <input
                id="candidate-name"
                type="text"
                value={candidateName}
                onChange={(e) => setCandidateName(e.target.value)}
                placeholder="Enter full name (optional)"
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-brand-600"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
              />
              <span className="space-y-0.5">
                <span className="block text-xs font-semibold text-slate-900">
                  Shuffle Question Order
                </span>
                <span className="block text-xs text-slate-500">
                  Present items in a randomized sequence
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={shuffleOptions}
                onChange={(e) => setShuffleOptions(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
              />
              <span className="space-y-0.5">
                <span className="block text-xs font-semibold text-slate-900">
                  Shuffle Answer Choices
                </span>
                <span className="block text-xs text-slate-500">
                  Randomize option labels for multiple choice
                </span>
              </span>
            </label>

            {exam.mode === 'practice' && (
              <label className="sm:col-span-2 flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={enableInstantCheck}
                  onChange={(e) => setEnableInstantCheck(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                />
                <span className="space-y-0.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <CheckCircle2 className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                    Enable Instant &ldquo;Check Answer&rdquo; Feedback
                  </span>
                  <span className="block text-xs text-slate-500">
                    Verify your answer and read the explanation immediately on each question
                  </span>
                </span>
              </label>
            )}

            {exam.mode === 'exam' && (
              <>
                <div className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 bg-slate-50/80">
                  <Eye className="w-4 h-4 text-brand-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-slate-900">
                      Automatic Tab-Switch Detection
                    </div>
                    <div className="text-xs text-slate-500">
                      Always active on timed exams — window focus changes are logged automatically
                    </div>
                  </div>
                </div>

                <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={enterFullscreen}
                    onChange={(e) => setEnterFullscreen(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                  />
                  <span className="space-y-0.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <Maximize2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      Launch in Full-Screen
                    </span>
                    <span className="block text-xs text-slate-500">
                      Request distraction-free full-screen view on start
                    </span>
                  </span>
                </label>
              </>
            )}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 space-y-3 text-xs text-slate-600">
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Your timer and answers are saved continuously, so accidental refreshes do not erase
              your work.
            </span>
          </div>
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Keyboard shortcuts: press <span className="font-mono text-slate-800">1–4</span> to
              select options, <span className="font-mono text-slate-800">← / →</span> to navigate,
              and <span className="font-mono text-slate-800">F</span> to flag for review.
            </span>
          </div>
        </div>

        {conflictingSession && onResumeConflictingSession && (
          <div className="p-4 rounded-xl bg-brand-50 border border-brand-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <div className="font-semibold text-slate-900">
                Active Sitting In Progress
              </div>
              <p className="text-slate-600 font-mono tabular-nums">
                {formatTimeRemaining(conflictingSession.secondsRemaining)} remaining ·{' '}
                {Object.keys(conflictingSession.answers ?? {}).length +
                  Object.keys(conflictingSession.textAnswers ?? {}).filter(
                    (k) => conflictingSession.textAnswers[k]?.trim().length > 0
                  ).length}{' '}
                / {conflictingSession.questions.length} answered
              </p>
            </div>
            <button
              type="button"
              onClick={() => onResumeConflictingSession(conflictingSession)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors shrink-0"
            >
              <span>Resume Active Sitting</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {displayedError && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs font-medium text-red-800"
          >
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{displayedError}</span>
          </div>
        )}

        <div className="pt-4 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={isStarting}
            onClick={onBack}
            className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isStarting || isBlocked}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed transition-colors"
          >
            <span>
              {isBlocked
                ? isEntryHeld
                  ? 'Entry Locked'
                  : isEntryWindowExpired
                    ? 'Entry Window Closed'
                    : isClosed
                      ? 'Assessment Closed'
                      : isNotOpenYet
                        ? 'Not Open Yet'
                        : 'Attempt Limit Reached'
                : isStarting
                  ? exam.requiresEntryCode
                    ? 'Checking Code...'
                    : 'Starting...'
                  : currentUser?.role === 'institution' || exam.hasAnswerKey
                    ? 'Begin Preview'
                    : 'Begin Assessment'}
            </span>
            {!isBlocked && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
          </button>
        </div>
      </form>
    </div>
  );
}
