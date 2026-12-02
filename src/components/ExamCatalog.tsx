import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { ActiveExamSession, Exam, ExamAttempt, ExamMode, WorkspaceRole } from '../types/exam';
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
  workspaceRole: WorkspaceRole;
  onChangeWorkspaceRole: (role: WorkspaceRole) => void;
  onResumeSession: () => void;
  onDiscardSession: () => void;
  onSelectExam: (exam: Exam) => void;
  onEditExam: (exam: Exam) => void;
  onDeleteExam: (examId: string) => void;
  onImportExams: (exams: Exam[]) => void;
  onCreateNew: () => void;
}

export function ExamCatalog({
  exams,
  attempts,
  activeSession,
  workspaceRole,
  onChangeWorkspaceRole,
  onResumeSession,
  onDiscardSession,
  onSelectExam,
  onEditExam,
  onDeleteExam,
  onImportExams,
  onCreateNew,
}: ExamCatalogProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | ExamMode>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [importStatus, setImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
        exam.description.toLowerCase().includes(q)
      );
    });
  }, [exams, modeFilter, subjectFilter, searchQuery]);

  const attemptStatsByExam = useMemo(() => {
    const map = new Map<string, { count: number; bestScore: number }>();
    for (const attempt of attempts) {
      const current = map.get(attempt.examId);
      if (!current) {
        map.set(attempt.examId, { count: 1, bestScore: attempt.scorePercentage });
      } else {
        map.set(attempt.examId, {
          count: current.count + 1,
          bestScore: Math.max(current.bestScore, attempt.scorePercentage),
        });
      }
    }
    return map;
  }, [attempts]);

  const averageScore = useMemo(() => {
    if (attempts.length === 0) return null;
    const total = attempts.reduce((sum, item) => sum + item.scorePercentage, 0);
    return Math.round(total / attempts.length);
  }, [attempts]);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const imported = parseImportedExamsJson(text);
      onImportExams(imported);
      setImportStatus({
        type: 'success',
        message: `Imported ${imported.length} assessment${imported.length === 1 ? '' : 's'} from ${file.name}.`,
      });
    } catch (err) {
      setImportStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to parse assessment JSON file.',
      });
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-10 space-y-8">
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
          <div className="text-xs font-medium text-slate-500">
            Computer-Based Examination & Quiz Workspace
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
            Focused assessments with instant grading
          </h1>
          <p className="text-base text-slate-600 leading-relaxed">
            Select a timed examination or practice quiz below, review questions with keyboard
            navigation, and inspect topic mastery upon completion.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-6 sm:gap-8 shrink-0 pt-2 lg:pt-0">
          <div>
            <div className="text-xs text-slate-500">Available</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {exams.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Completed</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {attempts.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Avg. Score</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {averageScore !== null ? `${averageScore}%` : '—'}
            </div>
          </div>
        </div>
      </section>

      <section aria-label="Workspace controls and filters" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            {(
              [
                { id: 'candidate', label: 'Candidate View' },
                { id: 'instructor', label: 'Instructor View' },
              ] as const
            ).map((roleTab) => (
              <button
                key={roleTab.id}
                type="button"
                onClick={() => onChangeWorkspaceRole(roleTab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  workspaceRole === roleTab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {roleTab.label}
              </button>
            ))}
          </div>

          {workspaceRole === 'instructor' && (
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
                <span>Author Assessment</span>
              </button>
            </div>
          )}
        </div>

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
              <option value="all">All Subjects</option>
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
              placeholder="Search exams or topics..."
              aria-label="Search exams or topics"
              className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-brand-600"
            />
          </div>
        </div>
      </section>

      {filteredExams.length === 0 ? (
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
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Create Exam
            </button>
          </div>
        </div>
      ) : (
        <section aria-label="Assessment list" className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredExams.map((exam) => {
            const totalPoints = getTotalExamPoints(exam);
            const stats = attemptStatsByExam.get(exam.id);
            return (
              <article
                key={exam.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-500 truncate">
                      <span>{exam.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span>{exam.mode === 'exam' ? 'Timed Exam' : 'Practice Quiz'}</span>
                      {exam.isCustom && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-brand-700">Custom</span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {workspaceRole === 'instructor' && (
                        <button
                          type="button"
                          onClick={() => exportExamAsJson(exam)}
                          aria-label={`Export ${exam.title}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {exam.isCustom && (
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
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                    <span>{exam.questions.length} Qs</span>
                    <span aria-hidden="true">·</span>
                    <span>{exam.durationMinutes} min</span>
                    <span aria-hidden="true">·</span>
                    <span>{totalPoints} pts</span>
                    <span aria-hidden="true">·</span>
                    <span>{exam.passingScore}% pass</span>
                    {stats && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-700 font-medium">
                          Best {stats.bestScore}%
                        </span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectExam(exam)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-brand-600 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Start</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
