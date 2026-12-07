import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Flag,
  Pencil,
  Printer,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { CustomGradingSystem, ExamAttempt, InstitutionLevel, UserAccount } from '../types/exam';
import { ApiError, overrideAttemptGradeApi } from '../utils/api';
import { evaluateWithGradingSystem } from '../utils/institutionProfile';
import { computeTopicMastery, formatDurationCompact } from '../utils/storage';

interface ExamReviewProps {
  attempt: ExamAttempt;
  currentUser?: UserAccount | null;
  canRetake?: boolean;
  gradingSystem?: CustomGradingSystem;
  institutionLevel?: InstitutionLevel;
  onAttemptUpdated?: (attempt: ExamAttempt) => void;
  onBackToCatalog: () => void;
  onRetake: (examId: string) => void;
}

type ReviewFilter = 'all' | 'incorrect' | 'flagged';

export function ExamReview({
  attempt,
  currentUser,
  canRetake = true,
  gradingSystem,
  institutionLevel,
  onAttemptUpdated,
  onBackToCatalog,
  onRetake,
}: ExamReviewProps) {
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [overridePoints, setOverridePoints] = useState<string>('0');
  const [overrideNote, setOverrideNote] = useState<string>('');
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [isSavingOverride, setIsSavingOverride] = useState(false);

  const isStaffViewer = Boolean(
    currentUser && (currentUser.role === 'teacher' || currentUser.role === 'institution')
  );
  const isReviewingOtherCandidate = Boolean(
    currentUser && attempt.candidateId && currentUser.id !== attempt.candidateId
  );
  const showRetakeAction = Boolean(
    canRetake && currentUser?.role !== 'institution' && !isReviewingOtherCandidate
  );
  const responsePossessive =
    isReviewingOtherCandidate || currentUser?.role === 'institution' ? 'Candidate' : 'Your';

  const canModerate = Boolean(
    currentUser &&
      onAttemptUpdated &&
      isStaffViewer &&
      (attempt.lecturerId === currentUser.id ||
        (currentUser.role === 'institution' &&
          Boolean(currentUser.institutionId) &&
          attempt.institutionId === currentUser.institutionId))
  );

  const isResultsHidden = Boolean(attempt.resultsHidden);

  const gradeSummary = gradingSystem
    ? evaluateWithGradingSystem(attempt.scorePercentage, gradingSystem, institutionLevel)
    : null;

  const resultMap = useMemo(() => {
    return new Map(attempt.results.map((r) => [r.questionId, r]));
  }, [attempt.results]);

  const topicMastery = useMemo(() => computeTopicMastery(attempt), [attempt]);

  const filteredQuestions = useMemo(() => {
    return attempt.questionSnapshot.filter((q) => {
      const res = resultMap.get(q.id);
      if (!res) return false;
      if (filter === 'incorrect') return !res.isCorrect;
      if (filter === 'flagged') return res.flagged;
      return true;
    });
  }, [attempt.questionSnapshot, filter, resultMap]);

  const incorrectCount = attempt.totalQuestions - attempt.correctCount;
  const flaggedCount = attempt.results.filter((r) => r.flagged).length;

  const openModerator = (questionId: string, currentPoints: number, currentNote?: string) => {
    setEditingQuestionId(questionId);
    setOverridePoints(String(currentPoints));
    setOverrideNote(currentNote ?? '');
    setOverrideError(null);
  };

  const handleSaveOverride = async (questionId: string, maxPoints: number) => {
    const parsed = Number(overridePoints);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > maxPoints) {
      setOverrideError(`Points must be between 0 and ${maxPoints}.`);
      return;
    }
    setOverrideError(null);
    setIsSavingOverride(true);
    try {
      const updated = await overrideAttemptGradeApi({
        attemptId: attempt.id,
        questionId,
        pointsEarned: parsed,
        overrideNote: overrideNote.trim() || undefined,
      });
      onAttemptUpdated?.(updated);
      setEditingQuestionId(null);
    } catch (err) {
      setOverrideError(
        err instanceof ApiError ? err.message : 'Unable to save manual grade override.'
      );
    } finally {
      setIsSavingOverride(false);
    }
  };

  if (isResultsHidden) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-10 space-y-6">
        <button
          type="button"
          onClick={onBackToCatalog}
          className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Assessments</span>
        </button>

        <section className="bg-white border border-slate-200 rounded-xl p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-500">
                {attempt.subject} · {attempt.candidateName} ·{' '}
                {new Date(attempt.completedAt).toLocaleString()}
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {attempt.examTitle}
              </h1>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-900">
              Pending Moderation &amp; Release
            </span>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-sm text-slate-700">
            <div className="font-semibold text-slate-900">
              Your submission has been recorded securely.
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              This assessment is configured to hold scores and answer explanations until the{' '}
              {attempt.lecturerName ? `educator (${attempt.lecturerName})` : 'lecturer or school'} reviews and publishes the results.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 text-xs">
            <div>
              <div className="text-slate-500">Questions Submitted</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                {attempt.totalQuestions}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Time Taken</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                {formatDurationCompact(attempt.durationSecondsUsed)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Result Status</div>
              <div className="mt-1 text-sm font-semibold text-amber-800">
                Awaiting Publication
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-10 space-y-8 print:py-0 print:px-0">
      <div className="hidden print:block pb-4 border-b-2 border-slate-900">
        <div className="flex items-center justify-between">
          <div className="h-8 w-28 overflow-hidden flex items-center justify-start">
            <img
              src="/assets/aistudio/acadex_logo_d852abec.jpeg"
              alt="Acadex"
              className="w-[136px] max-w-none h-auto object-center mix-blend-multiply"
            />
          </div>
          <div className="text-xs font-mono text-slate-600">
            Official Assessment Score Report · {attempt.id}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <button
          type="button"
          onClick={onBackToCatalog}
          className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Assessments</span>
        </button>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print Report</span>
          </button>

          {showRetakeAction && (
            <button
              type="button"
              onClick={() => onRetake(attempt.examId)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retake Assessment</span>
            </button>
          )}
        </div>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-slate-200">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
              <span>{attempt.subject}</span>
              <span aria-hidden="true">·</span>
              <span>{attempt.candidateName}</span>
              <span aria-hidden="true">·</span>
              <span>{new Date(attempt.completedAt).toLocaleString()}</span>
              {isStaffViewer && typeof attempt.tabSwitchCount === 'number' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Tab switches: {attempt.tabSwitchCount}
                  </span>
                </>
              )}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {attempt.examTitle}
            </h1>
          </div>

          <div
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold shrink-0 ${
              attempt.passed
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {attempt.passed ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            ) : (
              <XCircle className="w-4 h-4 text-red-600" aria-hidden="true" />
            )}
            <span>
              {attempt.passed ? 'Passed' : 'Did Not Pass'} (Required {attempt.passingScore}%)
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
          <div>
            <div className="text-xs text-slate-500">Final Score</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {attempt.scorePercentage}%
              {gradeSummary && (
                <span className="ml-2 text-base font-semibold text-brand-700">
                  {gradeSummary.grade} ({gradeSummary.remark})
                </span>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Points Earned</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {attempt.pointsEarned} / {attempt.maxPoints}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Correct Answers</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {attempt.correctCount} / {attempt.totalQuestions}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Time Taken</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatDurationCompact(attempt.durationSecondsUsed)}
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">Topic Mastery Breakdown</h2>
          <span className="text-xs text-slate-500">
            Sorted from lowest to highest accuracy to highlight review areas
          </span>
        </div>

        <div className="space-y-4">
          {topicMastery.map((item) => {
            const isProficient = item.accuracy >= attempt.passingScore;
            return (
              <div key={item.topic} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{item.topic}</span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span
                      className={`font-medium ${
                        isProficient ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {isProficient ? 'Proficient' : 'Needs review'}
                    </span>
                  </div>
                  <div className="font-mono tabular-nums text-slate-600">
                    {item.pointsEarned}/{item.maxPoints} pts ({item.accuracy}%)
                  </div>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      isProficient ? 'bg-emerald-600' : 'bg-amber-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, item.accuracy))}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900">Answer Key & Explanations</h2>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 print:hidden">
            {(
              [
                { id: 'all', label: `All (${attempt.totalQuestions})` },
                { id: 'incorrect', label: `Incorrect (${incorrectCount})` },
                { id: 'flagged', label: `Flagged (${flaggedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredQuestions.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
            No questions match this filter.
          </div>
        ) : (
          <div className="space-y-4">
            {filteredQuestions.map((question) => {
              const result = resultMap.get(question.id);
              if (!result) return null;
              const originalIndex = attempt.questionSnapshot.findIndex(
                (item) => item.id === question.id
              );

              return (
                <article
                  key={question.id}
                  className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 break-inside-avoid"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        Q{String(originalIndex + 1).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{question.topic}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {result.pointsEarned} / {result.maxPoints} pts
                      </span>
                      {result.flagged && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            <Flag className="w-3 h-3" aria-hidden="true" />
                            Flagged
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <div
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                          result.isCorrect
                            ? 'text-emerald-700'
                            : result.pendingManualGrade && !result.manuallyOverridden
                              ? 'text-amber-700'
                              : result.partialCredit
                                ? 'text-amber-700'
                                : 'text-red-700'
                        }`}
                      >
                        {result.isCorrect ? (
                          <>
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            <span>Correct</span>
                          </>
                        ) : result.pendingManualGrade && !result.manuallyOverridden ? (
                          <>
                            <Clock className="w-4 h-4" aria-hidden="true" />
                            <span>Pending Grading</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-4 h-4" aria-hidden="true" />
                            <span>{result.partialCredit ? 'Partially Correct' : 'Incorrect'}</span>
                          </>
                        )}
                      </div>

                      {canModerate && (
                        <button
                          type="button"
                          onClick={() =>
                            editingQuestionId === question.id
                              ? setEditingQuestionId(null)
                              : openModerator(question.id, result.pointsEarned, result.overrideNote)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors print:hidden"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                          <span>
                            {editingQuestionId === question.id
                              ? 'Close'
                              : result.pendingManualGrade && !result.manuallyOverridden
                                ? 'Grade Answer'
                                : 'Adjust Mark'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  <h3 className="text-base font-semibold text-slate-900 leading-relaxed">
                    {question.prompt}
                  </h3>

                  {question.codeSnippet && (
                    <pre className="p-3.5 rounded-lg bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto">
                      <code>{question.codeSnippet}</code>
                    </pre>
                  )}

                  {question.type === 'theory' ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                        <div
                          className={`p-3.5 rounded-lg border ${
                            result.isCorrect
                              ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950'
                              : result.pendingManualGrade && !result.manuallyOverridden
                                ? 'border-amber-300 bg-amber-50/60 text-slate-900'
                                : result.partialCredit
                                  ? 'border-amber-300 bg-amber-50/70 text-amber-950'
                                  : 'border-red-300 bg-red-50/70 text-red-950'
                          }`}
                        >
                          <div className="text-xs font-semibold opacity-75 mb-1">
                            {responsePossessive} Written Response
                          </div>
                          <div className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap">
                            {result.textAnswer?.trim() ? result.textAnswer : '(No response)'}
                          </div>
                        </div>
                        <div className="p-3.5 rounded-lg border border-emerald-300 bg-emerald-50/40 text-emerald-950">
                          <div className="text-xs font-semibold opacity-75 mb-1">
                            Lecturer Reference Answer
                          </div>
                          <div className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap">
                            {result.modelAnswer || question.modelAnswer || '—'}
                          </div>
                        </div>
                      </div>

                      {(result.gradedByAi || result.aiFeedback) && (
                        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {result.gradedByAi
                                ? 'AI Theory Evaluation'
                                : result.pendingManualGrade && !result.manuallyOverridden
                                  ? 'Manual Grading Pending'
                                  : 'Theory Evaluation'}
                            </span>
                            {typeof result.relatabilityScore === 'number' && (
                              <span className="font-mono font-semibold text-brand-700 tabular-nums">
                                Relatability: {result.relatabilityScore}%
                              </span>
                            )}
                          </div>

                          {result.aiFeedback && (
                            <p className="text-slate-700 leading-relaxed">{result.aiFeedback}</p>
                          )}

                          {((result.matchedKeywords && result.matchedKeywords.length > 0) ||
                            (result.missingKeywords && result.missingKeywords.length > 0)) && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                              {result.matchedKeywords && result.matchedKeywords.length > 0 && (
                                <div className="space-y-1">
                                  <div className="text-[11px] font-semibold text-emerald-800">
                                    Matched Keywords / Concepts
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {result.matchedKeywords.map((kw) => (
                                      <span
                                        key={kw}
                                        className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono text-[11px]"
                                      >
                                        {kw}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                              {result.missingKeywords && result.missingKeywords.length > 0 && (
                                <div className="space-y-1">
                                  <div className="text-[11px] font-semibold text-amber-800">
                                    Missing Keywords / Concepts
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {result.missingKeywords.map((kw) => (
                                      <span
                                        key={kw}
                                        className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 font-mono text-[11px]"
                                      >
                                        {kw}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : question.type === 'short_answer' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                      <div
                        className={`p-3 rounded-lg border ${
                          result.isCorrect
                            ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950'
                            : 'border-red-300 bg-red-50/70 text-red-950'
                        }`}
                      >
                        <div className="text-xs font-semibold opacity-75 mb-1">
                          {responsePossessive} Answer
                        </div>
                        <div className="font-mono">
                          {result.textAnswer?.trim() ? result.textAnswer : '(No response)'}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50/40 text-emerald-950">
                        <div className="text-xs font-semibold opacity-75 mb-1">
                          Accepted Answers
                        </div>
                        <div className="font-mono">
                          {(result.acceptedAnswers ?? question.acceptedAnswers ?? []).join(' / ')}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {question.options.map((opt) => {
                        const isCorrectOption = result.correctOptionIds.includes(opt.id);
                        const wasSelected = result.selectedOptionIds.includes(opt.id);

                        let rowClass = 'border-slate-200 bg-white text-slate-700';
                        let annotation = '';
                        if (isCorrectOption && wasSelected) {
                          rowClass = 'border-emerald-300 bg-emerald-50/70 text-emerald-950';
                          annotation = `${responsePossessive} answer · Correct`;
                        } else if (isCorrectOption) {
                          rowClass = 'border-emerald-300 bg-emerald-50/40 text-emerald-950';
                          annotation = 'Correct answer';
                        } else if (wasSelected) {
                          rowClass = 'border-red-300 bg-red-50/70 text-red-950';
                          annotation = `${responsePossessive} answer`;
                        }

                        return (
                          <div
                            key={opt.id}
                            className={`px-4 py-2.5 rounded-lg border text-sm flex items-center justify-between gap-4 ${rowClass}`}
                          >
                            <span>{opt.text}</span>
                            {annotation && (
                              <span className="text-xs font-semibold shrink-0">{annotation}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {question.explanation && (
                    <div className="pt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
                      <span className="font-semibold text-slate-800">Explanation: </span>
                      {question.explanation}
                    </div>
                  )}

                  {result.manuallyOverridden && (
                    <div className="p-3 rounded-lg bg-brand-50/70 border border-brand-200 text-xs text-slate-800 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-brand-900">
                        <span>
                          Moderated by {result.overriddenByName || 'Educator'}
                        </span>
                        {result.overriddenAt && (
                          <span className="font-mono text-[11px] font-normal text-slate-600">
                            {new Date(result.overriddenAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                      {result.overrideNote && (
                        <p className="text-slate-700 leading-relaxed">
                          Note: {result.overrideNote}
                        </p>
                      )}
                    </div>
                  )}

                  {canModerate && editingQuestionId === question.id && (
                    <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3 print:hidden">
                      <div className="text-xs font-semibold text-slate-900">
                        Manual Grade Override (0 to {result.maxPoints} pts)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label
                            htmlFor={`override-pts-${question.id}`}
                            className="block text-[11px] font-semibold text-slate-700"
                          >
                            Awarded Points
                          </label>
                          <input
                            id={`override-pts-${question.id}`}
                            type="number"
                            min={0}
                            max={result.maxPoints}
                            step={0.5}
                            value={overridePoints}
                            onChange={(e) => setOverridePoints(e.target.value)}
                            className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                          />
                        </div>
                        <div className="sm:col-span-2 space-y-1">
                          <label
                            htmlFor={`override-note-${question.id}`}
                            className="block text-[11px] font-semibold text-slate-700"
                          >
                            Moderation Note (optional)
                          </label>
                          <input
                            id={`override-note-${question.id}`}
                            type="text"
                            maxLength={400}
                            value={overrideNote}
                            onChange={(e) => setOverrideNote(e.target.value)}
                            placeholder="Reason for mark adjustment..."
                            className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                          />
                        </div>
                      </div>
                      {overrideError && (
                        <div className="text-xs font-medium text-red-700">{overrideError}</div>
                      )}
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isSavingOverride}
                          onClick={() => setEditingQuestionId(null)}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isSavingOverride}
                          onClick={() => handleSaveOverride(question.id, result.maxPoints)}
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-brand-600 rounded-md hover:bg-brand-700 disabled:opacity-60"
                        >
                          {isSavingOverride ? 'Saving...' : 'Save Adjusted Mark'}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
