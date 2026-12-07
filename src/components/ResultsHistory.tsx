import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Eye, FileText, Sliders, Trash2, XCircle } from 'lucide-react';
import type { ExamAttempt, UserAccount } from '../types/exam';
import {
  evaluateWithGradingSystem,
  formatGradingScaleSummary,
  getDefaultGradingSystem,
  getInstitutionProfile,
} from '../utils/institutionProfile';
import { exportAttemptsAsCsv, formatDurationCompact } from '../utils/storage';
import { GradingSystemEditor } from './GradingSystemEditor';
import { ResultCompilationPanel } from './ResultCompilationPanel';
import { ReportCardEntry, StudentReportCardModal } from './StudentReportCardModal';

interface ResultsHistoryProps {
  attempts: ExamAttempt[];
  currentUser: UserAccount | null;
  onUserUpdated?: (user: UserAccount) => void;
  onViewAttempt: (attempt: ExamAttempt) => void;
  onDeleteAttempt: (attemptId: string) => void;
  onBrowseExams: () => void;
}

export function ResultsHistory({
  attempts,
  currentUser,
  onUserUpdated,
  onViewAttempt,
  onDeleteAttempt,
  onBrowseExams,
}: ResultsHistoryProps) {
  const canCompileInstitution = Boolean(
    currentUser &&
      currentUser.institutionId &&
      (currentUser.role === 'institution' || currentUser.role === 'teacher')
  );
  const canCustomizeGrading = Boolean(
    currentUser && (currentUser.role === 'institution' || currentUser.role === 'teacher')
  );
  const isStaffViewer = Boolean(
    currentUser && (currentUser.role === 'institution' || currentUser.role === 'teacher')
  );
  const tierProfile = getInstitutionProfile(currentUser?.institutionLevel);
  const hasInstitutionContext = Boolean(currentUser?.institutionId && currentUser?.institutionLevel);

  const [activeTab, setActiveTab] = useState<'compilation' | 'submissions'>(
    currentUser?.role === 'institution' && currentUser.institutionId ? 'compilation' : 'submissions'
  );
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'passed' | 'failed' | 'pending'>('all');
  const [showGradingEditor, setShowGradingEditor] = useState(false);
  const [showStudentReportCard, setShowStudentReportCard] = useState(false);

  const filteredAttempts = useMemo(() => {
    return attempts.filter((item) => {
      if (outcomeFilter === 'pending') return Boolean(item.resultsHidden);
      if (outcomeFilter === 'passed') return !item.resultsHidden && item.passed;
      if (outcomeFilter === 'failed') return !item.resultsHidden && !item.passed;
      return true;
    });
  }, [attempts, outcomeFilter]);

  const effectiveLevel = currentUser?.institutionLevel ?? 'tertiary';
  const effectiveGrading =
    currentUser?.gradingSystem ?? getDefaultGradingSystem(effectiveLevel);

  const studentReportRows = useMemo<ReportCardEntry[]>(() => {
    if (!currentUser || currentUser.role !== 'student' || attempts.length === 0) return [];
    const byExam = new Map<string, ExamAttempt>();
    for (const att of attempts) {
      if (att.resultsHidden) continue;
      const existing = byExam.get(att.examId);
      if (
        !existing ||
        att.scorePercentage > existing.scorePercentage ||
        (att.scorePercentage === existing.scorePercentage &&
          att.completedAt > existing.completedAt)
      ) {
        byExam.set(att.examId, att);
      }
    }
    return Array.from(byExam.values()).map((att) => {
      const gradeEval = evaluateWithGradingSystem(
        att.scorePercentage,
        effectiveGrading,
        effectiveLevel
      );
      return {
        id: att.examId,
        title: att.examTitle,
        subject: att.subject,
        lecturerName: att.lecturerName,
        creditUnits: 3,
        scorePercentage: att.scorePercentage,
        pointsEarned: att.pointsEarned,
        maxPoints: att.maxPoints,
        grade: gradeEval.grade,
        gradePoint: gradeEval.gradePoint,
        remark: gradeEval.remark,
        passed: att.passed,
        completedAt: att.completedAt,
      };
    });
  }, [attempts, currentUser, effectiveGrading, effectiveLevel]);

  const handleInspectAttemptId = (attemptId: string) => {
    const match = attempts.find((a) => a.id === attemptId);
    if (match) {
      onViewAttempt(match);
    }
  };

  return (
    <>
    <div className={`max-w-6xl mx-auto px-6 py-10 space-y-8 ${showStudentReportCard ? 'print:hidden' : ''}`}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 print:hidden">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Examination Results
          </h1>
          <p className="text-sm text-slate-600">
            {canCompileInstitution
              ? `Compile multi-${tierProfile.educatorSingular.toLowerCase()} ${tierProfile.shortLabel.toLowerCase()} broadsheets or inspect individual submission logs.`
              : 'Review past attempts, topic mastery diagnostics, or export records as CSV.'}
          </p>
          {currentUser?.gradingSystem && (
            <p className="text-xs font-medium text-brand-700">
              Active Scale: {formatGradingScaleSummary(currentUser.gradingSystem)}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start">
          {canCompileInstitution && (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setActiveTab('compilation')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'compilation'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {currentUser?.role === 'institution'
                  ? tierProfile.broadsheetTitle
                  : `${tierProfile.educatorSingular} Compilation`}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('submissions')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'submissions'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Submissions ({attempts.length})
              </button>
            </div>
          )}

          {(!canCompileInstitution || activeTab === 'submissions') && (
            <>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
                {(
                  [
                    { id: 'all', label: 'All Attempts' },
                    { id: 'passed', label: 'Passed' },
                    { id: 'failed', label: 'Did Not Pass' },
                    ...(attempts.some((a) => a.resultsHidden)
                      ? [{ id: 'pending' as const, label: 'Pending Review' }]
                      : []),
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

              {canCustomizeGrading && (
                <button
                  type="button"
                  onClick={() => setShowGradingEditor((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    showGradingEditor
                      ? 'bg-brand-50 border-brand-300 text-brand-800'
                      : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Customize Grading</span>
                </button>
              )}

              {currentUser?.role === 'student' && studentReportRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowStudentReportCard(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors whitespace-nowrap shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {effectiveLevel === 'tertiary' ? 'My Transcript' : 'My Report Card'}
                  </span>
                </button>
              )}

              {filteredAttempts.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    exportAttemptsAsCsv(filteredAttempts, { includeProctoring: isStaffViewer })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Export CSV</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {showGradingEditor &&
        currentUser &&
        (!canCompileInstitution || activeTab === 'submissions') && (
          <div className="print:hidden">
            <GradingSystemEditor
              user={currentUser}
              initialSystem={currentUser.gradingSystem}
              isCustomOverride={currentUser.hasCustomTeacherGrading}
              onSaved={(updatedUser) => onUserUpdated?.(updatedUser)}
              onClose={() => setShowGradingEditor(false)}
            />
          </div>
        )}

      {canCompileInstitution && activeTab === 'compilation' && currentUser ? (
        <ResultCompilationPanel
          currentUser={currentUser}
          onUserUpdated={onUserUpdated}
          onInspectAttemptId={handleInspectAttemptId}
        />
      ) : attempts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">
            {isStaffViewer ? 'No submissions recorded yet' : 'No completed assessments yet'}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {isStaffViewer
              ? `Candidate submissions and topic diagnostics will appear here once ${tierProfile.learnerPlural.toLowerCase()} complete your assessments.`
              : 'Complete a timed examination or practice quiz to view your score breakdown and answer key diagnostics here.'}
          </p>
          {currentUser?.role !== 'institution' && (
            <div className="pt-2">
              <button
                type="button"
                onClick={onBrowseExams}
                className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
              >
                Browse Assessments
              </button>
            </div>
          )}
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
                  <th className="py-3 px-4">
                    {hasInstitutionContext ? tierProfile.learnerSingular : 'Candidate'}
                  </th>
                  <th className="py-3 px-4">Completed</th>
                  <th className="py-3 px-4 text-right">Score</th>
                  {currentUser?.gradingSystem && (
                    <th className="py-3 px-4 text-center">Grade</th>
                  )}
                  <th className="py-3 px-4 text-right">Duration</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredAttempts.map((attempt) => {
                  const isHidden = Boolean(attempt.resultsHidden);
                  const gradeEval =
                    !isHidden && currentUser?.gradingSystem
                      ? evaluateWithGradingSystem(
                          attempt.scorePercentage,
                          currentUser.gradingSystem,
                          currentUser.institutionLevel
                        )
                      : null;

                  const canDeleteAttempt = Boolean(
                    currentUser?.role === 'institution' ||
                      (attempt.mode === 'practice' &&
                        (!currentUser || attempt.candidateId === currentUser.id))
                  );
                  const isDraftForStudent = Boolean(
                    isStaffViewer &&
                      attempt.resultReleaseMode === 'after_review' &&
                      attempt.resultsPublished === false
                  );

                  return (
                    <tr key={attempt.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="font-semibold text-slate-900">{attempt.examTitle}</div>
                        <div className="text-xs text-slate-500">
                          {attempt.subject} · {attempt.mode === 'exam' ? 'Timed Exam' : 'Practice'}
                          {attempt.lecturerName
                            ? ` · ${tierProfile.educatorSingular}: ${attempt.lecturerName}`
                            : ''}
                          {isStaffViewer &&
                            typeof attempt.tabSwitchCount === 'number' &&
                            attempt.tabSwitchCount > 0 &&
                            ` · ${attempt.tabSwitchCount} tab switch${
                              attempt.tabSwitchCount === 1 ? '' : 'es'
                            }`}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-slate-900 font-medium">{attempt.candidateName}</div>
                        {attempt.candidateEmail && (
                          <div className="text-xs text-slate-500">{attempt.candidateEmail}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {new Date(attempt.completedAt).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {isHidden ? (
                          <span className="text-xs font-sans font-medium text-amber-800">
                            Pending
                          </span>
                        ) : (
                          <>
                            {attempt.scorePercentage}%
                            <span className="block text-xs font-normal text-slate-500">
                              {attempt.pointsEarned}/{attempt.maxPoints} pts
                            </span>
                          </>
                        )}
                      </td>
                      {currentUser?.gradingSystem && (
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          {gradeEval ? (
                            <>
                              <span className="font-mono font-bold text-slate-900">
                                {gradeEval.grade}
                              </span>
                              <span className="block text-[11px] text-slate-500">
                                {gradeEval.remark}
                              </span>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      )}
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDurationCompact(attempt.durationSecondsUsed)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {isHidden ? (
                          <span className="text-xs font-semibold text-amber-800">
                            Pending Review
                          </span>
                        ) : (
                          <div className="space-y-0.5">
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
                            {isDraftForStudent && (
                              <div className="text-[11px] font-medium text-amber-800">
                                Held (Draft)
                              </div>
                            )}
                          </div>
                        )}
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
                          {canDeleteAttempt && (
                            <button
                              type="button"
                              onClick={() => onDeleteAttempt(attempt.id)}
                              aria-label={`Delete attempt for ${attempt.examTitle}`}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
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

    {showStudentReportCard && currentUser && (
      <StudentReportCardModal
        institutionName={currentUser.institutionName || 'Acadex Independent Record'}
        institutionLevel={effectiveLevel}
        gradingSystem={effectiveGrading}
        studentName={currentUser.name}
        studentEmail={currentUser.email}
        studentRegNo={currentUser.studentRegNo}
        studentClass={currentUser.departmentOrClass}
        rows={studentReportRows}
        onClose={() => setShowStudentReportCard(false)}
      />
    )}
    </>
  );
}
