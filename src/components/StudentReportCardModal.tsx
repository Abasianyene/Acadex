import { Printer, X } from 'lucide-react';
import type { CustomGradingSystem, InstitutionLevel } from '../types/exam';
import {
  evaluateWithGradingSystem,
  formatGradingScaleSummary,
  formatOrdinalRank,
  getInstitutionProfile,
  getTertiaryDegreeClass,
} from '../utils/institutionProfile';

export interface ReportCardEntry {
  id: string;
  code?: string;
  title: string;
  subject: string;
  lecturerName?: string;
  creditUnits: number;
  scorePercentage: number;
  pointsEarned: number;
  maxPoints: number;
  grade: string;
  gradePoint: number;
  remark: string;
  passed: boolean;
  completedAt: string;
}

interface StudentReportCardModalProps {
  institutionName: string;
  institutionLevel: InstitutionLevel;
  gradingSystem: CustomGradingSystem;
  studentName: string;
  studentEmail?: string;
  studentRegNo?: string;
  studentClass?: string;
  termLabel?: string;
  rank?: number;
  showRank?: boolean;
  rows: ReportCardEntry[];
  onClose: () => void;
}

export function StudentReportCardModal({
  institutionName,
  institutionLevel,
  gradingSystem,
  studentName,
  studentEmail,
  studentRegNo,
  studentClass,
  termLabel,
  rank,
  showRank = false,
  rows,
  onClose,
}: StudentReportCardModalProps) {
  const tierProfile = getInstitutionProfile(institutionLevel);
  const totalTaken = rows.length;
  const totalPassed = rows.filter((r) => r.passed).length;
  const totalPointsEarned = Math.round(rows.reduce((s, r) => s + r.pointsEarned, 0) * 10) / 10;
  const totalMaxPoints = rows.reduce((s, r) => s + r.maxPoints, 0);
  const overallAverage =
    totalTaken > 0
      ? Math.round(rows.reduce((s, r) => s + r.scorePercentage, 0) / totalTaken)
      : 0;

  let totalCreditUnits = 0;
  let totalGradePoints = 0;
  for (const r of rows) {
    const u = r.creditUnits || 3;
    totalCreditUnits += u;
    totalGradePoints += r.gradePoint * u;
  }
  const gpa =
    totalCreditUnits > 0 ? Math.round((totalGradePoints / totalCreditUnits) * 100) / 100 : 0;

  const overallGrade = evaluateWithGradingSystem(
    overallAverage,
    gradingSystem,
    institutionLevel
  );
  const clearedAll = totalTaken > 0 && totalPassed === totalTaken;
  const standingText = gradingSystem.useGpa
    ? clearedAll
      ? getTertiaryDegreeClass(gpa, gradingSystem.gpaScaleMax)
      : `${gradingSystem.standingFlagLabel} (${totalTaken - totalPassed})`
    : clearedAll
      ? gradingSystem.standingPassLabel
      : `${gradingSystem.standingFlagLabel} (${totalTaken - totalPassed})`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-card-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-start justify-center p-4 overflow-y-auto print:static print:bg-transparent print:p-0 print:block"
    >
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden my-6 print:my-0 print:border-0 print:shadow-none print:max-w-none">
        <div className="px-6 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4 print:hidden">
          <div className="text-xs font-semibold text-slate-700">
            Official {tierProfile.learnerSingular} {institutionLevel === 'tertiary' ? 'Transcript' : 'Report Card'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print {institutionLevel === 'tertiary' ? 'Transcript' : 'Report Card'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close report card"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-200/70 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b-2 border-slate-900">
            <div className="flex items-start gap-4">
              <img
                src="/assets/aistudio/acadex_logo_d852abec.jpeg"
                alt="Acadex"
                className="h-10 w-auto object-contain mix-blend-multiply"
              />
              <div className="space-y-0.5">
                <h1 id="report-card-title" className="text-xl font-bold text-slate-900">
                  {institutionName}
                </h1>
                <div className="text-xs font-medium text-slate-600">
                  {tierProfile.label} · Official{' '}
                  {institutionLevel === 'tertiary' ? 'Academic Transcript' : 'Terminal Report Card'}
                  {termLabel ? ` · ${termLabel}` : ''}
                </div>
              </div>
            </div>

            <div className="text-left sm:text-right text-xs text-slate-600 space-y-0.5">
              <div>Issued: {new Date().toLocaleDateString()}</div>
              <div className="font-mono">Assessments Recorded: {totalTaken}</div>
            </div>
          </header>

          <section className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                {tierProfile.learnerSingular} Name
              </div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">{studentName}</div>
              {studentEmail && <div className="text-xs text-slate-600">{studentEmail}</div>}
              {(studentRegNo || studentClass) && (
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono text-slate-600">
                  {studentRegNo && <span>ID: {studentRegNo}</span>}
                  {studentClass && <span>{studentClass}</span>}
                </div>
              )}
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">Overall Performance</div>
              <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                {gradingSystem.useGpa
                  ? `GPA ${gpa.toFixed(2)} / ${gradingSystem.gpaScaleMax.toFixed(2)}`
                  : `${overallAverage}% Average`}
                {' · '}Grade {overallGrade.grade}
              </div>
              <div className="text-xs text-slate-600">{overallGrade.remark}</div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">Academic Standing</div>
              <div
                className={`text-sm font-bold mt-0.5 ${
                  clearedAll ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {standingText}
              </div>
              {gradingSystem.showClassPosition && showRank && typeof rank === 'number' && (
                <div className="text-xs font-mono text-slate-700">
                  Class Position: {formatOrdinalRank(rank)}
                </div>
              )}
            </div>
          </section>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                  <th className="py-2.5 px-4">
                    {institutionLevel === 'tertiary' ? 'Course' : 'Subject / Assessment'}
                  </th>
                  <th className="py-2.5 px-3">{tierProfile.educatorSingular}</th>
                  {gradingSystem.useGpa && <th className="py-2.5 px-3 text-right">Units</th>}
                  <th className="py-2.5 px-3 text-right">Points</th>
                  <th className="py-2.5 px-3 text-right">Score</th>
                  <th className="py-2.5 px-3 text-center">Grade</th>
                  {gradingSystem.useGpa && <th className="py-2.5 px-3 text-right">GP</th>}
                  <th className="py-2.5 px-4">Remark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">
                        {row.code ? `${row.code} · ` : ''}
                        {row.title}
                      </div>
                      <div className="text-[11px] text-slate-500">{row.subject}</div>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">
                      {row.lecturerName || '—'}
                    </td>
                    {gradingSystem.useGpa && (
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {row.creditUnits}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {row.pointsEarned}/{row.maxPoints}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums ${
                        row.passed ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {row.scorePercentage}%
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900">
                      {row.grade}
                    </td>
                    {gradingSystem.useGpa && (
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {row.gradePoint}
                      </td>
                    )}
                    <td className="py-2.5 px-4 text-xs text-slate-700">{row.remark}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 font-semibold text-xs text-slate-800">
                  <td className="py-2.5 px-4" colSpan={2}>
                    Compiled Summary ({totalPassed}/{totalTaken} passed)
                  </td>
                  {gradingSystem.useGpa && (
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {totalCreditUnits}
                    </td>
                  )}
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {totalPointsEarned}/{totalMaxPoints}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {overallAverage}%
                  </td>
                  <td className="py-2.5 px-3 text-center font-mono">{overallGrade.grade}</td>
                  {gradingSystem.useGpa && (
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {gpa.toFixed(2)}
                    </td>
                  )}
                  <td className="py-2.5 px-4">{standingText}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="pt-2 space-y-5 text-xs text-slate-600">
            <div>
              <span className="font-semibold text-slate-800">Grading Scale: </span>
              {formatGradingScaleSummary(gradingSystem)}
            </div>

            <div className="grid grid-cols-2 gap-8 pt-6">
              <div className="border-t border-slate-300 pt-2">
                {institutionLevel === 'tertiary'
                  ? 'Registrar / Head of Department'
                  : 'Head Teacher / Principal Signature'}
              </div>
              <div className="border-t border-slate-300 pt-2 text-right">
                Date &amp; Official Stamp
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
