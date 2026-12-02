import { SEED_EXAMS } from '../data/seedExams';
import {
  ActiveExamSession,
  Exam,
  ExamAttempt,
  ExamSessionConfig,
  Question,
  QuestionResult,
  TopicMastery,
  WorkspaceRole,
} from '../types/exam';

const CUSTOM_EXAMS_KEY = 'acadex_custom_exams_v1';
const ATTEMPTS_KEY = 'acadex_exam_attempts_v1';
const CANDIDATE_NAME_KEY = 'acadex_candidate_name_v1';
const ACTIVE_SESSION_KEY = 'acadex_active_session_v1';
const WORKSPACE_ROLE_KEY = 'acadex_workspace_role_v1';

export function loadCustomExams(): Exam[] {
  try {
    const raw = localStorage.getItem(CUSTOM_EXAMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomExams(exams: Exam[]): void {
  try {
    localStorage.setItem(CUSTOM_EXAMS_KEY, JSON.stringify(exams));
  } catch {
    // Ignore storage quota errors
  }
}

export function getAllExams(): Exam[] {
  const custom = loadCustomExams();
  return [...custom, ...SEED_EXAMS];
}

export function loadAttempts(): ExamAttempt[] {
  try {
    const raw = localStorage.getItem(ATTEMPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveAttempt(attempt: ExamAttempt): ExamAttempt[] {
  const existing = loadAttempts();
  const next = [attempt, ...existing];
  try {
    localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function deleteAttempt(attemptId: string): ExamAttempt[] {
  const next = loadAttempts().filter((item) => item.id !== attemptId);
  try {
    localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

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

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function prepareExamQuestions(exam: Exam, config: ExamSessionConfig): Question[] {
  let questions = exam.questions.map((q) => ({
    ...q,
    options:
      config.shuffleOptions && q.type !== 'boolean' && q.type !== 'short_answer'
        ? shuffleArray(q.options)
        : [...q.options],
  }));

  if (config.shuffleQuestions) {
    questions = shuffleArray(questions);
  }

  return questions;
}

export function evaluateSingleQuestion(
  question: Question,
  selectedOptionIds: string[],
  textAnswer: string,
  flagged: boolean
): QuestionResult {
  if (question.type === 'short_answer') {
    const normalizedInput = textAnswer.trim();
    const accepted = question.acceptedAnswers ?? [];
    const isCorrect =
      normalizedInput.length > 0 &&
      accepted.some((ans) => {
        const cleanAccepted = ans.trim();
        return question.caseSensitive
          ? normalizedInput === cleanAccepted
          : normalizedInput.toLowerCase() === cleanAccepted.toLowerCase();
      });

    return {
      questionId: question.id,
      selectedOptionIds: [],
      textAnswer: textAnswer,
      correctOptionIds: [],
      acceptedAnswers: accepted,
      isCorrect,
      partialCredit: false,
      pointsEarned: isCorrect ? question.points : 0,
      maxPoints: question.points,
      flagged,
    };
  }

  const selected = [...selectedOptionIds].sort();
  const expected = [...question.correctOptionIds].sort();
  const exactMatch =
    selected.length === expected.length && selected.every((val, idx) => val === expected[idx]);

  let earned = 0;
  let partialCredit = false;

  if (exactMatch) {
    earned = question.points;
  } else if (question.type === 'multiple' && question.allowPartialCredit && expected.length > 0) {
    const correctHits = selected.filter((id) => expected.includes(id)).length;
    const wrongHits = selected.filter((id) => !expected.includes(id)).length;
    const ratio = Math.max(0, (correctHits - wrongHits) / expected.length);
    earned = Math.round(ratio * question.points * 10) / 10;
    partialCredit = earned > 0 && earned < question.points;
  }

  return {
    questionId: question.id,
    selectedOptionIds,
    correctOptionIds: question.correctOptionIds,
    isCorrect: exactMatch,
    partialCredit,
    pointsEarned: earned,
    maxPoints: question.points,
    flagged,
  };
}

export function gradeExamSubmission(params: {
  exam: Exam;
  questions: Question[];
  answers: Record<string, string[]>;
  textAnswers: Record<string, string>;
  flaggedIds: Set<string>;
  candidateName: string;
  startedAt: string;
  durationSecondsUsed: number;
  tabSwitchCount?: number;
}): ExamAttempt {
  const {
    exam,
    questions,
    answers,
    textAnswers,
    flaggedIds,
    candidateName,
    startedAt,
    durationSecondsUsed,
    tabSwitchCount,
  } = params;

  let pointsEarned = 0;
  let maxPoints = 0;
  let correctCount = 0;

  const results: QuestionResult[] = questions.map((question) => {
    const result = evaluateSingleQuestion(
      question,
      answers[question.id] ?? [],
      textAnswers[question.id] ?? '',
      flaggedIds.has(question.id)
    );

    pointsEarned += result.pointsEarned;
    maxPoints += result.maxPoints;
    if (result.isCorrect) correctCount += 1;

    return result;
  });

  const roundedEarned = Math.round(pointsEarned * 10) / 10;
  const scorePercentage = maxPoints > 0 ? Math.round((roundedEarned / maxPoints) * 100) : 0;

  return {
    id: `attempt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    examId: exam.id,
    examTitle: exam.title,
    subject: exam.subject,
    mode: exam.mode,
    candidateName: candidateName.trim() || 'Candidate',
    startedAt,
    completedAt: new Date().toISOString(),
    durationSecondsUsed,
    totalQuestions: questions.length,
    correctCount,
    scorePercentage,
    pointsEarned: roundedEarned,
    maxPoints,
    passingScore: exam.passingScore,
    passed: scorePercentage >= exam.passingScore,
    tabSwitchCount,
    questionSnapshot: questions,
    results,
  };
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
  const parsed = JSON.parse(rawText);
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
      throw new Error('Invalid assessment JSON format: missing title or questions.');
    }

    const sanitizedQuestions: Question[] = item.questions.map((q: Partial<Question>, idx: number) => {
      if (!q.prompt || typeof q.prompt !== 'string') {
        throw new Error(`Question ${idx + 1} is missing a prompt.`);
      }
      const qType =
        q.type === 'multiple' ||
        q.type === 'boolean' ||
        q.type === 'short_answer' ||
        q.type === 'single'
          ? q.type
          : 'single';

      return {
        id: `q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        type: qType,
        prompt: q.prompt.trim(),
        codeSnippet: typeof q.codeSnippet === 'string' ? q.codeSnippet : undefined,
        options: Array.isArray(q.options) ? q.options : [],
        correctOptionIds: Array.isArray(q.correctOptionIds) ? q.correctOptionIds : [],
        acceptedAnswers: Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : undefined,
        caseSensitive: Boolean(q.caseSensitive),
        allowPartialCredit: Boolean(q.allowPartialCredit),
        points: typeof q.points === 'number' && q.points > 0 ? q.points : 1,
        explanation: typeof q.explanation === 'string' ? q.explanation : '',
        topic: typeof q.topic === 'string' && q.topic.trim() ? q.topic.trim() : 'General',
      };
    });

    validExams.push({
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: item.title.trim(),
      subject:
        typeof item.subject === 'string' && item.subject.trim()
          ? item.subject.trim()
          : 'General',
      description:
        typeof item.description === 'string' && item.description.trim()
          ? item.description.trim()
          : 'Imported Acadex assessment.',
      mode: item.mode === 'practice' ? 'practice' : 'exam',
      durationMinutes:
        typeof item.durationMinutes === 'number' && item.durationMinutes > 0
          ? item.durationMinutes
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
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportAttemptsAsCsv(attempts: ExamAttempt[]): void {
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
    'Tab Switches',
  ];

  const rows = attempts.map((a) => [
    a.examTitle,
    a.subject,
    a.mode === 'exam' ? 'Timed Exam' : 'Practice Quiz',
    a.candidateName,
    a.completedAt,
    a.scorePercentage,
    a.pointsEarned,
    a.maxPoints,
    a.correctCount,
    a.totalQuestions,
    a.durationSecondsUsed,
    a.passed ? 'Passed' : 'Did Not Pass',
    a.tabSwitchCount ?? 0,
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
