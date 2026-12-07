import { useEffect, useState } from 'react';
import { AlertCircle, BarChart3, X } from 'lucide-react';
import type { ExamAnalyticsReport } from '../types/exam';
import { ApiError, fetchExamAnalyticsApi } from '../utils/api';

interface ExamAnalyticsModalProps {
  examId: string;
  examTitle?: string;
  onClose: () => void;
}

const QUESTION_TYPE_LABELS: Record<string, string> = {
  single: 'Single Choice',
  multiple: 'Multiple Select',
  boolean: 'True / False',
  short_answer: 'Short Answer',
  theory: 'Theory / Essay',
};

export function ExamAnalyticsModal({ examId, examTitle, onClose }: ExamAnalyticsModalProps) {
  const [report, setReport] = useState<ExamAnalyticsReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);
    fetchExamAnalyticsApi(examId)
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMessage(
            err instanceof ApiError ? err.message : 'Unable to load item analytics.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [examId]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exam-analytics-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto print:hidden"
    >
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden my-8">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <BarChart3 className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="exam-analytics-title" className="text-base font-bold text-slate-900 truncate">
                Item &amp; Difficulty Analytics — {report?.examTitle || examTitle || 'Assessment'}
              </h2>
              <p className="text-xs text-slate-500">
                {report
                  ? `${report.courseCode ? `${report.courseCode} · ` : ''}${report.subject} · Pass mark ${report.passingScore}%`
                  : 'Loading per-question performance metrics...'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close analytics modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          {isLoading ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Analyzing candidate submissions...
            </div>
          ) : errorMessage ? (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-center gap-2.5 text-xs font-medium text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : report ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <div className="text-xs text-slate-500">Submissions</div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {report.totalAttempts}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Mean Score</div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {report.averageScore !== null ? `${report.averageScore}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Pass Rate</div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {report.passRate !== null ? `${report.passRate}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Score Range</div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {report.lowestScore !== null && report.highestScore !== null
                      ? `${report.lowestScore}% – ${report.highestScore}%`
                      : '—'}
                  </div>
                </div>
              </div>

              {report.totalAttempts === 0 ? (
                <div className="p-8 rounded-xl border border-slate-200 text-center text-sm text-slate-600">
                  No candidate submissions recorded for this assessment yet. Item accuracy will appear
                  once candidates submit attempts.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Question-Level Item Analysis ({report.questions.length})
                    </h3>
                    <span className="text-xs text-slate-500">
                      Sorted hardest-first by average accuracy
                    </span>
                  </div>

                  <div className="space-y-3">
                    {report.questions.map((q, index) => {
                      const isHard = q.accuracyPercent < 50;
                      const isModerate = q.accuracyPercent >= 50 && q.accuracyPercent < 75;
                      return (
                        <article
                          key={q.questionId}
                          className="p-4 rounded-xl border border-slate-200 bg-white space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                <span className="font-mono font-semibold text-slate-900">
                                  Item {String(index + 1).padStart(2, '0')}
                                </span>
                                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                                  {QUESTION_TYPE_LABELS[q.type] || q.type}
                                </span>
                                <span>{q.topic}</span>
                              </div>
                              <p className="text-sm font-medium text-slate-900 leading-snug">
                                {q.prompt}
                              </p>
                            </div>

                            <div className="text-right shrink-0">
                              <div
                                className={`text-lg font-bold font-mono tabular-nums ${
                                  isHard
                                    ? 'text-red-700'
                                    : isModerate
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                }`}
                              >
                                {q.accuracyPercent}%
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                                Avg {q.averagePoints} / {q.maxPoints} pts
                              </div>
                            </div>
                          </div>

                          <div className="h-2 w-full bg-slate-100 rounded-md overflow-hidden">
                            <div
                              className={`h-full rounded-md ${
                                isHard
                                  ? 'bg-red-500'
                                  : isModerate
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-600'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, q.accuracyPercent))}%` }}
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-600">
                            <span>Responses: {q.totalResponses}</span>
                            <span className="text-emerald-700">Correct: {q.correctCount}</span>
                            {q.partialCount > 0 && (
                              <span className="text-amber-700">Partial: {q.partialCount}</span>
                            )}
                            <span className="text-red-700">Incorrect: {q.incorrectCount}</span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
