import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Eye, Trash2, XCircle } from 'lucide-react';
import { ExamAttempt } from '../types/exam';
import { exportAttemptsAsCsv, formatDurationCompact } from '../utils/storage';

interface ResultsHistoryProps {
  attempts: ExamAttempt[];
  onViewAttempt: (attempt: ExamAttempt) => void;
  onDeleteAttempt: (attemptId: string) => void;
  onBrowseExams: () => void;
}

export function ResultsHistory({
  attempts,
  onViewAttempt,
  onDeleteAttempt,
  onBrowseExams,
}: ResultsHistoryProps) {
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'passed' | 'failed'>('all');

  const filteredAttempts = useMemo(() => {
    return attempts.filter((item) => {
      if (outcomeFilter === 'passed') return item.passed;
      if (outcomeFilter === 'failed') return !item.passed;
      return true;
    });
  }, [attempts, outcomeFilter]);

  return (
    <div className="max-w-6xl mx-auto px-6 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Examination Results
          </h1>
          <p className="text-sm text-slate-600">
            Review past attempts, topic mastery diagnostics, or export records as CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            {(
              [
                { id: 'all', label: 'All Attempts' },
                { id: 'passed', label: 'Passed' },
                { id: 'failed', label: 'Did Not Pass' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setOutcomeFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  outcomeFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {filteredAttempts.length > 0 && (
            <button
              type="button"
              onClick={() => exportAttemptsAsCsv(filteredAttempts)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          )}
        </div>
      </div>

      {attempts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">No completed assessments yet</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Complete a timed examination or practice quiz to view your score breakdown and answer
            key diagnostics here.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onBrowseExams}
              className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
            >
              Browse Assessments
            </button>
          </div>
        </div>
      ) : filteredAttempts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
          No attempts match the selected outcome filter.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5">Assessment</th>
                  <th className="py-3 px-4">Candidate</th>
                  <th className="py-3 px-4">Completed</th>
                  <th className="py-3 px-4 text-right">Score</th>
                  <th className="py-3 px-4 text-right">Duration</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredAttempts.map((attempt) => (
                  <tr key={attempt.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-5">
                      <div className="font-semibold text-slate-900">{attempt.examTitle}</div>
                      <div className="text-xs text-slate-500">
                        {attempt.subject} · {attempt.mode === 'exam' ? 'Timed Exam' : 'Practice'}
                        {typeof attempt.tabSwitchCount === 'number' &&
                          attempt.tabSwitchCount > 0 &&
                          ` · ${attempt.tabSwitchCount} tab switch${
                            attempt.tabSwitchCount === 1 ? '' : 'es'
                          }`}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">{attempt.candidateName}</td>
                    <td className="py-3.5 px-4 text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(attempt.completedAt).toLocaleDateString()}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {attempt.scorePercentage}%
                      <span className="block text-xs font-normal text-slate-500">
                        {attempt.pointsEarned}/{attempt.maxPoints} pts
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDurationCompact(attempt.durationSecondsUsed)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                          attempt.passed ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {attempt.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{attempt.passed ? 'Passed' : 'Did Not Pass'}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onViewAttempt(attempt)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-brand-700 hover:bg-brand-50 rounded-md transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Review</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAttempt(attempt.id)}
                          aria-label={`Delete attempt for ${attempt.examTitle}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
