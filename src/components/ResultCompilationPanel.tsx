import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Download,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Sliders,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  CompilationScorePolicy,
  CompiledStudentRow,
  InstitutionCompilationReport,
  UserAccount,
} from '../types/exam';
import { ApiError, fetchInstitutionCompilation, publishExamResultsApi } from '../utils/api';
import {
  evaluateWithGradingSystem,
  formatGradingScaleSummary,
  formatOrdinalRank,
  getDefaultGradingSystem,
  getInstitutionProfile,
  getTertiaryDegreeClass,
} from '../utils/institutionProfile';
import { exportCompiledBroadsheetAsCsv } from '../utils/storage';
import { ExamAnalyticsModal } from './ExamAnalyticsModal';
import { GradingSystemEditor } from './GradingSystemEditor';
import { ReportCardEntry, StudentReportCardModal } from './StudentReportCardModal';

interface ResultCompilationPanelProps {
  currentUser: UserAccount;
  onUserUpdated?: (user: UserAccount) => void;
  onInspectAttemptId?: (attemptId: string) => void;
}

export function ResultCompilationPanel({
  currentUser,
  onUserUpdated,
  onInspectAttemptId,
}: ResultCompilationPanelProps) {
  const [policy, setPolicy] = useState<CompilationScorePolicy>('best');
  const [report, setReport] = useState<InstitutionCompilationReport | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lecturerFilter, setLecturerFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'exam' | 'ca'>('all');
  const [selectedTerm, setSelectedTerm] = useState<string>('all');
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [standingFilter, setStandingFilter] = useState<'all' | 'passed_all' | 'has_fail'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [publishingExamId, setPublishingExamId] = useState<string | null>(null);
  const [showGradingEditor, setShowGradingEditor] = useState(false);
  const [analyticsExam, setAnalyticsExam] = useState<{ id: string; title: string } | null>(null);
  const [reportCardStudent, setReportCardStudent] = useState<CompiledStudentRow | null>(null);

  const level = report?.institutionLevel ?? currentUser.institutionLevel ?? 'tertiary';
  const tierProfile = getInstitutionProfile(level);
  const activeGradingSystem =
    report?.gradingSystem ?? currentUser.gradingSystem ?? getDefaultGradingSystem(level);
  const scaleSummary = formatGradingScaleSummary(activeGradingSystem);

  const loadCompilation = useCallback(
    async (
      activePolicy: CompilationScorePolicy,
      termFilter = selectedTerm,
      classFilter = selectedClass
    ) => {
      if (!currentUser.institutionId) {
        setReport(null);
        return;
      }
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const data = await fetchInstitutionCompilation(activePolicy, {
          term: termFilter,
          classLevel: classFilter,
        });
        setReport(data);
      } catch (err) {
        setErrorMessage(
          err instanceof ApiError ? err.message : 'Unable to compile institution results.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [currentUser.institutionId, selectedTerm, selectedClass]
  );

  useEffect(() => {
    loadCompilation(policy, selectedTerm, selectedClass);
  }, [loadCompilation, policy, selectedTerm, selectedClass]);

  const handleTogglePublishResults = async (examId: string, nextPublished: boolean) => {
    setErrorMessage(null);
    setPublishingExamId(examId);
    try {
      await publishExamResultsApi(examId, nextPublished);
      await loadCompilation(policy, selectedTerm, selectedClass);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to update result publish status.'
      );
    } finally {
      setPublishingExamId(null);
    }
  };

  const hasCaExams = useMemo(() => {
    return Boolean(report?.exams.some((ex) => ex.assessmentCategory === 'ca'));
  }, [report]);

  const visibleExams = useMemo(() => {
    if (!report) return [];
    return report.exams.filter((ex) => {
      if (lecturerFilter !== 'all' && ex.lecturerId !== lecturerFilter) return false;
      if (categoryFilter === 'ca' && ex.assessmentCategory !== 'ca') return false;
      if (categoryFilter === 'exam' && ex.assessmentCategory === 'ca') return false;
      return true;
    });
  }, [report, lecturerFilter, categoryFilter]);

  const visibleStudents = useMemo<CompiledStudentRow[]>(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    const isSubFiltered = lecturerFilter !== 'all' || categoryFilter !== 'all';

    const visibleExamById = new Map(visibleExams.map((ex) => [ex.examId, ex]));
    const combineBySubject = report.combineCaAndExamBySubject;
    const caWeight = report.caWeightPercent ?? 30;
    const examWeight = report.examWeightPercent ?? 70;

    const computedRows = report.students
      .map((student) => {
        if (!isSubFiltered) {
          return student;
        }
        const filteredCells: CompiledStudentRow['scoresByExam'] = {};
        for (const ex of visibleExams) {
          if (student.scoresByExam[ex.examId]) {
            filteredCells[ex.examId] = student.scoresByExam[ex.examId];
          }
        }
        const cells = Object.values(filteredCells);
        if (cells.length === 0) return null;

        const examsTaken = cells.length;
        const examsPassed = cells.filter((c) => c.passed).length;
        const totalPointsEarned =
          Math.round(cells.reduce((sum, c) => sum + c.pointsEarned, 0) * 10) / 10;
        const totalMaxPoints = cells.reduce((sum, c) => sum + c.maxPoints, 0);

        let compiledAverage = 0;
        let totalCreditUnits = 0;
        let totalGradePoints = 0;

        if (combineBySubject) {
          const subjectBuckets = new Map<
            string,
            { caScores: number[]; examScores: number[]; maxUnits: number }
          >();
          for (const cell of cells) {
            const meta = visibleExamById.get(cell.examId);
            const key = (meta?.courseCode || meta?.subject || cell.examId).trim().toLowerCase();
            const bucket = subjectBuckets.get(key) ?? {
              caScores: [],
              examScores: [],
              maxUnits: meta?.creditUnits ?? 3,
            };
            bucket.maxUnits = Math.max(bucket.maxUnits, meta?.creditUnits ?? 3);
            if (meta?.assessmentCategory === 'ca') {
              bucket.caScores.push(cell.scorePercentage);
            } else {
              bucket.examScores.push(cell.scorePercentage);
            }
            subjectBuckets.set(key, bucket);
          }

          const subjectFinals: number[] = [];
          for (const bucket of subjectBuckets.values()) {
            const caAvg =
              bucket.caScores.length > 0
                ? bucket.caScores.reduce((s, v) => s + v, 0) / bucket.caScores.length
                : null;
            const examAvg =
              bucket.examScores.length > 0
                ? bucket.examScores.reduce((s, v) => s + v, 0) / bucket.examScores.length
                : null;

            let subjectScore = 0;
            if (caAvg !== null && examAvg !== null) {
              subjectScore = Math.round((caAvg * caWeight + examAvg * examWeight) / 100);
            } else if (examAvg !== null) {
              subjectScore = Math.round(examAvg);
            } else if (caAvg !== null) {
              subjectScore = Math.round(caAvg);
            }

            subjectFinals.push(subjectScore);
            const subjGrade = evaluateWithGradingSystem(subjectScore, activeGradingSystem, level);
            totalCreditUnits += bucket.maxUnits;
            totalGradePoints += subjGrade.gradePoint * bucket.maxUnits;
          }

          compiledAverage =
            subjectFinals.length > 0
              ? Math.round(subjectFinals.reduce((s, v) => s + v, 0) / subjectFinals.length)
              : 0;
        } else {
          compiledAverage = Math.round(
            cells.reduce((sum, c) => sum + c.scorePercentage, 0) / examsTaken
          );
          for (const cell of cells) {
            const units = visibleExamById.get(cell.examId)?.creditUnits ?? 3;
            totalCreditUnits += units;
            totalGradePoints += cell.gradePoint * units;
          }
        }

        const gpa =
          totalCreditUnits > 0
            ? Math.round((totalGradePoints / totalCreditUnits) * 100) / 100
            : 0;
        const gradeEval = evaluateWithGradingSystem(
          compiledAverage,
          activeGradingSystem,
          level
        );

        return {
          ...student,
          scoresByExam: filteredCells,
          examsTaken,
          examsPassed,
          totalPointsEarned,
          totalMaxPoints,
          totalCreditUnits,
          totalGradePoints,
          gpa,
          compiledAverage,
          letterGrade: gradeEval.grade,
          remark: gradeEval.remark,
        };
      })
      .filter((row): row is CompiledStudentRow => {
        if (!row) return false;
        if (standingFilter === 'passed_all' && row.examsPassed < row.examsTaken) return false;
        if (standingFilter === 'has_fail' && row.examsPassed === row.examsTaken) return false;
        if (!q) return true;
        return (
          row.candidateName.toLowerCase().includes(q) ||
          (row.candidateEmail?.toLowerCase().includes(q) ?? false) ||
          (row.candidateRegNo?.toLowerCase().includes(q) ?? false) ||
          (row.candidateClass?.toLowerCase().includes(q) ?? false)
        );
      });

    if (!isSubFiltered) {
      return computedRows;
    }

    const sorted = [...computedRows].sort((a, b) => {
      if (activeGradingSystem.useGpa && b.gpa !== a.gpa) return b.gpa - a.gpa;
      if (b.compiledAverage !== a.compiledAverage) return b.compiledAverage - a.compiledAverage;
      return a.candidateName.localeCompare(b.candidateName);
    });

    let currentRank = 1;
    let prevMetric: number | null = null;
    return sorted.map((row, index) => {
      const metric = activeGradingSystem.useGpa ? row.gpa : row.compiledAverage;
      if (prevMetric !== null && metric < prevMetric) {
        currentRank = index + 1;
      }
      prevMetric = metric;
      return { ...row, rank: currentRank };
    });
  }, [
    report,
    lecturerFilter,
    categoryFilter,
    visibleExams,
    standingFilter,
    searchQuery,
    level,
    activeGradingSystem,
  ]);

  if (!currentUser.institutionId) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
        <Users className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
        <h2 className="text-lg font-semibold text-slate-900">No Linked Institution</h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Link your {tierProfile.educatorSingular.toLowerCase()} account to an institution using its
          join code or school email domain to compile results into a broadsheet.
        </p>
      </div>
    );
  }

  return (
    <>
    <div className={`space-y-8 ${reportCardStudent ? 'print:hidden' : ''}`}>
      <div className="hidden print:flex items-center justify-between border-b border-slate-300 pb-4 mb-4">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/acadex_logo_d852abec.jpeg"
            alt="Acadex"
            className="h-9 w-auto object-contain"
          />
          <div>
            <div className="text-sm font-bold text-slate-900">
              {report?.institutionName || currentUser.institutionName}
            </div>
            <div className="text-xs text-slate-600">
              {tierProfile.broadsheetTitle} · {scaleSummary} ·{' '}
              {policy === 'best' ? 'Highest Score Policy' : 'Latest Attempt Policy'}
            </div>
          </div>
        </div>
        <div className="text-right text-xs text-slate-600">
          Generated {new Date().toLocaleDateString()}
        </div>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:hidden">
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-slate-900">
            {currentUser.role === 'institution'
              ? tierProfile.broadsheetTitle
              : `${tierProfile.educatorSingular} Result Compilation`}
          </h2>
          <p className="text-xs text-slate-600">
            {currentUser.role === 'institution'
              ? `${tierProfile.label} broadsheet compiling scores across all ${tierProfile.educatorPlural.toLowerCase()} linked to ${
                  report?.institutionName || currentUser.institutionName
                }.`
              : `Compiled ${tierProfile.learnerSingular.toLowerCase()} scores for ${tierProfile.assessmentPlural.toLowerCase()} you authored under ${
                  report?.institutionName || currentUser.institutionName
                }.`}
          </p>
          <p className="text-[11px] font-medium text-brand-700">
            {scaleSummary}
            {report?.combineCaAndExamBySubject
              ? ` · Subject Weighting: ${report.caWeightPercent}% CA + ${report.examWeightPercent}% Exam`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Compilation scoring policy"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200"
          >
            {(
              [
                { id: 'best', label: 'Best Score' },
                { id: 'latest', label: 'Latest Attempt' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPolicy(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  policy === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowGradingEditor((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border rounded-lg transition-colors ${
              showGradingEditor
                ? 'bg-brand-50 border-brand-300 text-brand-800'
                : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Customize Grading</span>
          </button>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => loadCompilation(policy)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>

          {report && visibleStudents.length > 0 && (
            <>
              <button
                type="button"
                onClick={() =>
                  exportCompiledBroadsheetAsCsv({
                    institutionName: report.institutionName,
                    institutionLevel: level,
                    gradingSystem: activeGradingSystem,
                    exams: visibleExams,
                    students: visibleStudents,
                    policy,
                    selectedTerm: selectedTerm !== 'all' ? selectedTerm : undefined,
                    selectedClass: selectedClass !== 'all' ? selectedClass : undefined,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export Broadsheet CSV</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Print Broadsheet</span>
              </button>
            </>
          )}
        </div>
      </div>

      {showGradingEditor && (
        <div className="print:hidden">
          <GradingSystemEditor
            user={currentUser}
            initialSystem={activeGradingSystem}
            isCustomOverride={report?.isCustomGrading}
            onSaved={async (updatedUser) => {
              onUserUpdated?.(updatedUser);
              await loadCompilation(policy);
            }}
            onClose={() => setShowGradingEditor(false)}
          />
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-center gap-2.5 text-xs font-medium text-red-800 print:hidden"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isLoading && !report ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Compiling {tierProfile.educatorSingular.toLowerCase()} results...
        </div>
      ) : report ? (
        <>
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-6 bg-white border border-slate-200 rounded-xl p-6">
            <div>
              <div className="text-xs text-slate-500">
                {report.scope === 'institution'
                  ? `Linked ${tierProfile.educatorPlural}`
                  : tierProfile.educatorSingular}
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {report.totalLecturers}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">
                Compiled {level === 'tertiary' ? 'Courses' : 'Subjects'}
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {report.totalExams}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{tierProfile.learnerPlural} Assessed</div>
              <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {report.totalStudents}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Mean Score · Pass Rate</div>
              <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {report.overallAverage !== null ? `${report.overallAverage}%` : '—'}
                {report.overallPassRate !== null && (
                  <span className="ml-2 text-sm font-semibold text-brand-700">
                    ({report.overallPassRate}% pass)
                  </span>
                )}
              </div>
            </div>
          </section>

          {report.scope === 'institution' && report.lecturers.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {tierProfile.educatorSingular} Contributions ({report.lecturers.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Select any {tierProfile.educatorSingular.toLowerCase()} to filter the compiled{' '}
                    {tierProfile.learnerSingular.toLowerCase()} broadsheet below.
                  </p>
                </div>
                {lecturerFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setLecturerFilter('all')}
                    className="text-xs font-semibold text-brand-700 hover:text-brand-800 underline underline-offset-4 print:hidden"
                  >
                    Show All {tierProfile.educatorPlural}
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-5">{tierProfile.educatorSingular}</th>
                      <th className="py-2.5 px-4 text-right">
                        {level === 'tertiary' ? 'Courses' : 'Assessments'}
                      </th>
                      <th className="py-2.5 px-4 text-right">{tierProfile.learnerPlural}</th>
                      <th className="py-2.5 px-4 text-right">Submissions</th>
                      <th className="py-2.5 px-4 text-right">Mean Score</th>
                      <th className="py-2.5 px-5 text-right">Pass Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.lecturers.map((lec) => {
                      const isSelected = lecturerFilter === lec.lecturerId;
                      return (
                        <tr
                          key={lec.lecturerId}
                          onClick={() =>
                            setLecturerFilter((prev) =>
                              prev === lec.lecturerId ? 'all' : lec.lecturerId
                            )
                          }
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-brand-50/80' : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="py-3 px-5">
                            <div className="font-semibold text-slate-900">{lec.lecturerName}</div>
                            {lec.lecturerEmail && (
                              <div className="text-xs text-slate-500">{lec.lecturerEmail}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {lec.examCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {lec.uniqueStudents}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {lec.submissionCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {lec.averageScore !== null ? `${lec.averageScore}%` : '—'}
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-700">
                            {lec.passRate !== null ? `${lec.passRate}%` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 print:hidden">
              <div className="flex flex-wrap items-center gap-3">
                {report.scope === 'institution' && (
                  <select
                    aria-label={`Filter by ${tierProfile.educatorSingular.toLowerCase()}`}
                    value={lecturerFilter}
                    onChange={(e) => setLecturerFilter(e.target.value)}
                    className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-brand-600"
                  >
                    <option value="all">All Linked {tierProfile.educatorPlural}</option>
                    {report.lecturers.map((lec) => (
                      <option key={lec.lecturerId} value={lec.lecturerId}>
                        {lec.lecturerName}
                      </option>
                    ))}
                  </select>
                )}

                {(level !== 'tertiary' || hasCaExams) && (
                  <select
                    aria-label="Filter by assessment component"
                    value={categoryFilter}
                    onChange={(e) =>
                      setCategoryFilter(e.target.value as 'all' | 'exam' | 'ca')
                    }
                    className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-brand-600"
                  >
                    <option value="all">All Components (CA + Exam)</option>
                    <option value="exam">Terminal / Main Exams Only</option>
                    <option value="ca">Continuous Assessment (CA) Only</option>
                  </select>
                )}

                {report.availableTerms.length > 0 && (
                  <select
                    aria-label={`Filter by ${tierProfile.termFieldLabel.toLowerCase()}`}
                    value={selectedTerm}
                    onChange={(e) => setSelectedTerm(e.target.value)}
                    className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-brand-600"
                  >
                    <option value="all">All {tierProfile.termFieldLabel}s</option>
                    {report.availableTerms.map((termOpt) => (
                      <option key={termOpt} value={termOpt}>
                        {termOpt}
                      </option>
                    ))}
                  </select>
                )}

                {report.availableClasses.length > 0 && (
                  <select
                    aria-label={`Filter by ${tierProfile.classFieldLabel.toLowerCase()}`}
                    value={selectedClass}
                    onChange={(e) => setSelectedClass(e.target.value)}
                    className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-brand-600"
                  >
                    <option value="all">All {tierProfile.classFieldLabel}es</option>
                    {report.availableClasses.map((classOpt) => (
                      <option key={classOpt} value={classOpt}>
                        {classOpt}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  aria-label="Filter by standing"
                  value={standingFilter}
                  onChange={(e) =>
                    setStandingFilter(e.target.value as 'all' | 'passed_all' | 'has_fail')
                  }
                  className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-brand-600"
                >
                  <option value="all">All {tierProfile.learnerSingular} Standings</option>
                  <option value="passed_all">{activeGradingSystem.standingPassLabel} Only</option>
                  <option value="has_fail">{activeGradingSystem.standingFlagLabel} Flagged</option>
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
                  placeholder={`Search name, reg no, or class...`}
                  aria-label={`Search ${tierProfile.learnerSingular.toLowerCase()} name, reg no, or class`}
                  className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-brand-600"
                />
              </div>
            </div>

            {visibleStudents.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
                <div className="text-sm font-semibold text-slate-900">
                  No compiled {tierProfile.learnerSingular.toLowerCase()} submissions match these
                  filters
                </div>
                <p className="text-xs text-slate-600">
                  Once {tierProfile.learnerPlural.toLowerCase()} submit assessments created by{' '}
                  {tierProfile.educatorPlural.toLowerCase()} linked to this institution, their
                  compiled scores and standing will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-5 sticky left-0 bg-slate-50 z-10 min-w-[200px] border-r border-slate-200">
                          {tierProfile.learnerSingular}
                        </th>
                        {activeGradingSystem.showClassPosition && (
                          <th className="py-3 px-4 text-center whitespace-nowrap">Pos.</th>
                        )}
                        {visibleExams.map((ex) => {
                          const canTogglePublish =
                            currentUser.role === 'institution' || ex.lecturerId === currentUser.id;
                          const isPublished = ex.resultsPublished ?? true;
                          return (
                            <th key={ex.examId} className="py-3 px-4 min-w-[190px]">
                              <div className="flex items-start justify-between gap-1.5">
                                <div className="min-w-0">
                                  <div className="text-slate-900 font-semibold truncate max-w-[175px]">
                                    {ex.courseCode ? `${ex.courseCode} · ` : ''}
                                    {ex.examTitle}
                                  </div>
                                  <div className="text-[11px] font-normal text-slate-500 truncate max-w-[175px]">
                                    {ex.lecturerName}
                                    {activeGradingSystem.useGpa
                                      ? ` · ${ex.creditUnits}u`
                                      : ex.assessmentCategory === 'ca'
                                        ? ' · CA'
                                        : ''}
                                    {ex.classLevel ? ` · ${ex.classLevel}` : ''}
                                    {ex.averageScore !== null ? ` · Avg ${ex.averageScore}%` : ''}
                                  </div>
                                  {(ex.resultReleaseMode === 'after_review' || !isPublished) && (
                                    <div className="mt-1 flex items-center gap-1.5 print:hidden">
                                      <span
                                        className={`text-[10px] font-semibold ${
                                          isPublished ? 'text-emerald-700' : 'text-amber-700'
                                        }`}
                                      >
                                        {isPublished ? 'Published' : 'Draft (Hidden)'}
                                      </span>
                                      {canTogglePublish && (
                                        <button
                                          type="button"
                                          disabled={publishingExamId === ex.examId}
                                          onClick={() =>
                                            handleTogglePublishResults(ex.examId, !isPublished)
                                          }
                                          className="text-[10px] font-semibold text-brand-700 hover:text-brand-900 underline underline-offset-2 disabled:opacity-60"
                                        >
                                          {publishingExamId === ex.examId
                                            ? 'Updating...'
                                            : isPublished
                                              ? 'Hold'
                                              : 'Publish'}
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAnalyticsExam({ id: ex.examId, title: ex.examTitle })
                                  }
                                  title={`Item analytics for ${ex.examTitle}`}
                                  aria-label={`Item analytics for ${ex.examTitle}`}
                                  className="p-1 text-slate-400 hover:text-brand-700 hover:bg-brand-50 rounded transition-colors shrink-0 print:hidden"
                                >
                                  <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </th>
                          );
                        })}
                        <th className="py-3 px-4 text-right whitespace-nowrap">
                          {level === 'tertiary' ? 'Courses' : 'Subjects'}
                        </th>
                        {activeGradingSystem.useGpa ? (
                          <>
                            <th className="py-3 px-4 text-right whitespace-nowrap">Units</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap">TGP</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap">
                              GPA ({activeGradingSystem.gpaScaleMax.toFixed(2)})
                            </th>
                          </>
                        ) : (
                          <>
                            <th className="py-3 px-4 text-right whitespace-nowrap">Points</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap">Avg %</th>
                          </>
                        )}
                        <th className="py-3 px-4 text-center whitespace-nowrap">Grade</th>
                        <th className="py-3 px-4 whitespace-nowrap">Remark</th>
                        <th className="py-3 px-5 text-right whitespace-nowrap">Standing</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap print:hidden">
                          {level === 'tertiary' ? 'Transcript' : 'Report'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleStudents.map((student) => {
                        const clearedAll =
                          student.examsTaken > 0 && student.examsPassed === student.examsTaken;
                        const standingText = activeGradingSystem.useGpa
                          ? clearedAll
                            ? getTertiaryDegreeClass(student.gpa, activeGradingSystem.gpaScaleMax)
                            : `${activeGradingSystem.standingFlagLabel} (${
                                student.examsTaken - student.examsPassed
                              })`
                          : clearedAll
                            ? activeGradingSystem.standingPassLabel
                            : `${activeGradingSystem.standingFlagLabel} (${
                                student.examsTaken - student.examsPassed
                              })`;

                        return (
                          <tr key={student.studentKey} className="hover:bg-slate-50/70">
                            <td className="py-3.5 px-5 sticky left-0 bg-white z-10 border-r border-slate-100">
                              <div className="font-semibold text-slate-900">
                                {student.candidateName}
                              </div>
                              {(student.candidateRegNo || student.candidateClass) && (
                                <div className="text-[11px] font-mono text-slate-500">
                                  {[student.candidateRegNo, student.candidateClass]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              )}
                              {student.candidateEmail && (
                                <div className="text-xs text-slate-500">
                                  {student.candidateEmail}
                                </div>
                              )}
                            </td>
                            {activeGradingSystem.showClassPosition && (
                              <td className="py-3.5 px-4 text-center font-mono text-xs font-bold text-slate-700 whitespace-nowrap">
                                {formatOrdinalRank(student.rank)}
                              </td>
                            )}

                            {visibleExams.map((ex) => {
                              const cell = student.scoresByExam[ex.examId];
                              if (!cell) {
                                return (
                                  <td
                                    key={ex.examId}
                                    className="py-3.5 px-4 text-xs text-slate-400 font-mono"
                                  >
                                    —
                                  </td>
                                );
                              }

                              return (
                                <td key={ex.examId} className="py-3.5 px-4">
                                  {onInspectAttemptId ? (
                                    <button
                                      type="button"
                                      onClick={() => onInspectAttemptId(cell.attemptId)}
                                      className="text-left group"
                                      title="Review submission details"
                                    >
                                      <div
                                        className={`font-mono font-semibold tabular-nums group-hover:underline ${
                                          cell.passed ? 'text-emerald-700' : 'text-red-700'
                                        }`}
                                      >
                                        {cell.scorePercentage}% · {cell.letterGrade}
                                      </div>
                                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                                        {cell.pointsEarned}/{cell.maxPoints} pts
                                        {cell.attemptCount > 1 ? ` · ${cell.attemptCount}x` : ''}
                                      </div>
                                    </button>
                                  ) : (
                                    <div>
                                      <div
                                        className={`font-mono font-semibold tabular-nums ${
                                          cell.passed ? 'text-emerald-700' : 'text-red-700'
                                        }`}
                                      >
                                        {cell.scorePercentage}% · {cell.letterGrade}
                                      </div>
                                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                                        {cell.pointsEarned}/{cell.maxPoints} pts
                                      </div>
                                    </div>
                                  )}
                                </td>
                              );
                            })}

                            <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                              {student.examsPassed}/{student.examsTaken} passed
                            </td>

                            {activeGradingSystem.useGpa ? (
                              <>
                                <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                                  {student.totalCreditUnits}
                                </td>
                                <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                                  {student.totalGradePoints}
                                </td>
                                <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                                  {student.gpa.toFixed(2)}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                                  {student.totalPointsEarned}/{student.totalMaxPoints}
                                </td>
                                <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                                  {student.compiledAverage}%
                                </td>
                              </>
                            )}

                            <td className="py-3.5 px-4 text-center font-mono font-bold text-slate-900 whitespace-nowrap">
                              {student.letterGrade}
                            </td>

                            <td className="py-3.5 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                              {student.remark}
                            </td>

                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                                  clearedAll ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {clearedAll ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>{standingText}</span>
                              </span>
                            </td>

                            <td className="py-3.5 px-4 text-right whitespace-nowrap print:hidden">
                              <button
                                type="button"
                                onClick={() => setReportCardStudent(student)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-50 rounded-md transition-colors"
                              >
                                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{level === 'tertiary' ? 'Transcript' : 'Report Card'}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>

    {analyticsExam && (
      <ExamAnalyticsModal
        examId={analyticsExam.id}
        examTitle={analyticsExam.title}
        onClose={() => setAnalyticsExam(null)}
      />
    )}

    {reportCardStudent && report && (
      <StudentReportCardModal
        institutionName={report.institutionName}
        institutionLevel={level}
        gradingSystem={activeGradingSystem}
        studentName={reportCardStudent.candidateName}
        studentEmail={reportCardStudent.candidateEmail}
        studentRegNo={reportCardStudent.candidateRegNo}
        studentClass={reportCardStudent.candidateClass}
        termLabel={selectedTerm !== 'all' ? selectedTerm : undefined}
        rank={reportCardStudent.rank}
        showRank={activeGradingSystem.showClassPosition}
        rows={visibleExams
          .filter((ex) => Boolean(reportCardStudent.scoresByExam[ex.examId]))
          .map((ex): ReportCardEntry => {
            const cell = reportCardStudent.scoresByExam[ex.examId];
            const evalBand = evaluateWithGradingSystem(
              cell.scorePercentage,
              activeGradingSystem,
              level
            );
            return {
              id: ex.examId,
              code: ex.courseCode,
              title: ex.examTitle,
              subject: ex.subject,
              lecturerName: ex.lecturerName,
              creditUnits: ex.creditUnits || 3,
              scorePercentage: cell.scorePercentage,
              pointsEarned: cell.pointsEarned,
              maxPoints: cell.maxPoints,
              grade: cell.letterGrade,
              gradePoint: cell.gradePoint,
              remark: evalBand.remark,
              passed: cell.passed,
              completedAt: cell.completedAt,
            };
          })}
        onClose={() => setReportCardStudent(null)}
      />
    )}
    </>
  );
}
