import type {
  ActiveExamSession,
  CompiledExamColumn,
  CompiledStudentRow,
  CustomGradingSystem,
  Exam,
  ExamAttempt,
  InstitutionLevel,
  Question,
  TopicMastery,
  WorkspaceRole,
} from '../types/exam';
import { formatOrdinalRank, getTertiaryDegreeClass } from './institutionProfile';

const CANDIDATE_NAME_KEY = 'acadex_candidate_name_v1';
const ACTIVE_SESSION_KEY = 'acadex_active_session_v1';
const WORKSPACE_ROLE_KEY = 'acadex_workspace_role_v1';

export function loadCandidateName(): string {
  try {
    return localStorage.getItem(CANDIDATE_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function saveCandidateName(name: string): void {
  try {
    localStorage.setItem(CANDIDATE_NAME_KEY, name);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadWorkspaceRole(): WorkspaceRole {
  try {
    const saved = localStorage.getItem(WORKSPACE_ROLE_KEY);
    return saved === 'instructor' ? 'instructor' : 'candidate';
  } catch {
    return 'candidate';
  }
}

export function saveWorkspaceRole(role: WorkspaceRole): void {
  try {
    localStorage.setItem(WORKSPACE_ROLE_KEY, role);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadActiveSession(): ActiveExamSession | null {
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveExamSession;
    if (!parsed || !parsed.examId || !Array.isArray(parsed.questions)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveActiveSession(session: ActiveExamSession): void {
  try {
    localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearActiveSession(): void {
  try {
    localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

export function computeTopicMastery(attempt: ExamAttempt): TopicMastery[] {
  const resultMap = new Map(attempt.results.map((r) => [r.questionId, r]));
  const topicMap = new Map<
    string,
    { totalQuestions: number; correctCount: number; pointsEarned: number; maxPoints: number }
  >();

  for (const question of attempt.questionSnapshot) {
    const topic = question.topic?.trim() || 'General';
    const result = resultMap.get(question.id);
    if (!result) continue;

    const current = topicMap.get(topic) ?? {
      totalQuestions: 0,
      correctCount: 0,
      pointsEarned: 0,
      maxPoints: 0,
    };

    current.totalQuestions += 1;
    if (result.isCorrect) current.correctCount += 1;
    current.pointsEarned += result.pointsEarned;
    current.maxPoints += result.maxPoints;
    topicMap.set(topic, current);
  }

  return Array.from(topicMap.entries())
    .map(([topic, stats]) => ({
      topic,
      totalQuestions: stats.totalQuestions,
      correctCount: stats.correctCount,
      pointsEarned: Math.round(stats.pointsEarned * 10) / 10,
      maxPoints: stats.maxPoints,
      accuracy:
        stats.maxPoints > 0 ? Math.round((stats.pointsEarned / stats.maxPoints) * 100) : 0,
    }))
    .sort((a, b) => a.accuracy - b.accuracy);
}

export function exportExamAsJson(exam: Exam): void {
  const payload = JSON.stringify(exam, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const slug = exam.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${slug || 'acadex-assessment'}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function parseImportedExamsJson(rawText: string): Exam[] {
  if (rawText.length > 262144) {
    throw new Error('This file is too large to import. Please choose a smaller file.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('We could not read this file. Please choose a valid exported assessment file.');
  }
  const candidates = Array.isArray(parsed) ? parsed : [parsed];

  const validExams: Exam[] = [];
  for (const item of candidates) {
    if (
      !item ||
      typeof item !== 'object' ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      !Array.isArray(item.questions) ||
      item.questions.length === 0
    ) {
      throw new Error(
        'This file does not appear to be a valid assessment export. Make sure it includes a title and questions.'
      );
    }

    const sanitizedQuestions: Question[] = item.questions.map((q: Partial<Question>, idx: number) => {
      if (!q.prompt || typeof q.prompt !== 'string') {
        throw new Error(`Question ${idx + 1} is missing a prompt.`);
      }
      const qType =
        q.type === 'multiple' ||
        q.type === 'boolean' ||
        q.type === 'short_answer' ||
        q.type === 'theory' ||
        q.type === 'single'
          ? q.type
          : 'single';

      return {
        id: `q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        type: qType,
        prompt: q.prompt.trim().slice(0, 1200),
        codeSnippet:
          typeof q.codeSnippet === 'string' ? q.codeSnippet.slice(0, 2000) : undefined,
        options: Array.isArray(q.options) ? q.options.slice(0, 6) : [],
        correctOptionIds: Array.isArray(q.correctOptionIds) ? q.correctOptionIds : [],
        acceptedAnswers: Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : undefined,
        modelAnswer:
          typeof q.modelAnswer === 'string' ? q.modelAnswer.slice(0, 3000) : undefined,
        expectedKeywords: Array.isArray(q.expectedKeywords)
          ? q.expectedKeywords
              .filter((kw): kw is string => typeof kw === 'string')
              .map((kw) => kw.trim().slice(0, 80))
              .filter(Boolean)
              .slice(0, 20)
          : undefined,
        caseSensitive: Boolean(q.caseSensitive),
        allowPartialCredit: Boolean(q.allowPartialCredit),
        points: typeof q.points === 'number' && q.points > 0 ? Math.min(50, q.points) : 1,
        explanation:
          typeof q.explanation === 'string' ? q.explanation.slice(0, 1000) : '',
        topic:
          typeof q.topic === 'string' && q.topic.trim()
            ? q.topic.trim().slice(0, 80)
            : 'General',
      };
    });

    validExams.push({
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: item.title.trim().slice(0, 160),
      subject:
        typeof item.subject === 'string' && item.subject.trim()
          ? item.subject.trim().slice(0, 80)
          : 'General',
      description:
        typeof item.description === 'string' && item.description.trim()
          ? item.description.trim().slice(0, 600)
          : 'Imported Acadex assessment.',
      mode: item.mode === 'practice' ? 'practice' : 'exam',
      durationMinutes:
        typeof item.durationMinutes === 'number' && item.durationMinutes > 0
          ? Math.min(180, item.durationMinutes)
          : 15,
      passingScore:
        typeof item.passingScore === 'number' &&
        item.passingScore >= 1 &&
        item.passingScore <= 100
          ? item.passingScore
          : 70,
      questions: sanitizedQuestions,
      isCustom: true,
      tabSwitchDetection: Boolean(item.tabSwitchDetection),
      requireFullscreenPrompt: Boolean(item.requireFullscreenPrompt),
      createdAt: new Date().toISOString(),
    });
  }

  return validExams;
}

function escapeCsvCell(value: string | number): string {
  let str = String(value);
  // Neutralize CSV formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportAttemptsAsCsv(
  attempts: ExamAttempt[],
  options?: { includeProctoring?: boolean }
): void {
  const includeProctoring = Boolean(options?.includeProctoring);
  const headers = [
    'Assessment',
    'Subject',
    'Mode',
    'Candidate',
    'Completed At',
    'Score (%)',
    'Points Earned',
    'Max Points',
    'Correct',
    'Total Questions',
    'Duration (s)',
    'Outcome',
    ...(includeProctoring ? ['Tab Switches'] : []),
  ];

  const rows = attempts.map((a) => [
    a.examTitle,
    a.subject,
    a.mode === 'exam' ? 'Timed Exam' : 'Practice Quiz',
    a.candidateName,
    a.completedAt,
    a.resultsHidden ? 'Pending Review' : a.scorePercentage,
    a.resultsHidden ? '—' : a.pointsEarned,
    a.resultsHidden ? '—' : a.maxPoints,
    a.resultsHidden ? '—' : a.correctCount,
    a.totalQuestions,
    a.durationSecondsUsed,
    a.resultsHidden ? 'Pending Review' : a.passed ? 'Passed' : 'Did Not Pass',
    ...(includeProctoring ? [a.tabSwitchCount ?? 0] : []),
  ]);

  const csv = [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `acadex-results-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function exportCompiledBroadsheetAsCsv(params: {
  institutionName: string;
  institutionLevel: InstitutionLevel;
  gradingSystem?: CustomGradingSystem;
  exams: CompiledExamColumn[];
  students: CompiledStudentRow[];
  policy: 'best' | 'latest';
  selectedTerm?: string;
  selectedClass?: string;
}): void {
  const {
    institutionName,
    institutionLevel,
    gradingSystem,
    exams,
    students,
    policy,
    selectedTerm,
    selectedClass,
  } = params;
  const isTertiary = institutionLevel === 'tertiary';
  const useGpa = gradingSystem ? gradingSystem.useGpa : isTertiary;
  const gpaScaleMax = gradingSystem?.gpaScaleMax ?? 5;
  const showPosition = gradingSystem ? gradingSystem.showClassPosition : !isTertiary;
  const flagLabel = gradingSystem?.standingFlagLabel || (isTertiary ? 'Carryover' : 'Needs Review');
  const learnerLabel = institutionLevel === 'primary' ? 'Pupil' : 'Student';
  const courseOrSubjectSuffix = (ex: CompiledExamColumn) =>
    isTertiary && ex.courseCode ? `${ex.courseCode} ${ex.examTitle}` : ex.examTitle;

  const headers = [
    `${learnerLabel} Name`,
    `${learnerLabel} Reg / Matric No.`,
    `${learnerLabel} Class / Dept`,
    `${learnerLabel} Email`,
    ...(showPosition ? ['Position'] : []),
    ...exams.map((ex) => `${courseOrSubjectSuffix(ex)} (${ex.lecturerName}) %`),
    ...(useGpa
      ? [
          isTertiary ? 'Courses Passed' : 'Subjects Passed',
          'Credit Units',
          'Total Grade Points',
          `GPA (${gpaScaleMax.toFixed(2)})`,
        ]
      : [
          isTertiary ? 'Courses Passed' : 'Subjects Passed',
          'Total Points Earned',
          'Total Max Points',
        ]),
    `Compiled Average (${policy === 'best' ? 'Best Score' : 'Latest Attempt'}) %`,
    'Grade',
    'Remark',
    useGpa ? 'Academic Standing' : 'Standing',
  ];

  const rows = students.map((student) => {
    const failedCount = student.examsTaken - student.examsPassed;
    const standingText = useGpa
      ? failedCount > 0
        ? `${flagLabel} (${failedCount})`
        : getTertiaryDegreeClass(student.gpa, gpaScaleMax)
      : failedCount > 0
        ? `${flagLabel} (${failedCount})`
        : gradingSystem?.standingPassLabel || 'Passed';

    return [
      student.candidateName,
      student.candidateRegNo || '',
      student.candidateClass || '',
      student.candidateEmail || '',
      ...(showPosition ? [formatOrdinalRank(student.rank)] : []),
      ...exams.map((ex) => {
        const cell = student.scoresByExam[ex.examId];
        return cell ? `${cell.scorePercentage}% (${cell.letterGrade})` : '—';
      }),
      ...(useGpa
        ? [
            `${student.examsPassed}/${student.examsTaken}`,
            student.totalCreditUnits,
            student.totalGradePoints,
            student.gpa.toFixed(2),
          ]
        : [
            `${student.examsPassed}/${student.examsTaken}`,
            student.totalPointsEarned,
            student.totalMaxPoints,
          ]),
      student.compiledAverage,
      student.letterGrade,
      student.remark,
      standingText,
    ];
  });

  const csv = [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\n');

  const slug = institutionName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const scopeSlug = [selectedClass, selectedTerm]
    .filter(Boolean)
    .map((part) =>
      String(part)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
    )
    .filter(Boolean)
    .join('-');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${slug || 'institution'}-${institutionLevel}${
    scopeSlug ? `-${scopeSlug}` : ''
  }-broadsheet-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function formatTimeRemaining(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;

  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
      seconds
    ).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatDurationCompact(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function getTotalExamPoints(exam: Exam): number {
  return exam.questions.reduce((sum, q) => sum + q.points, 0);
}
