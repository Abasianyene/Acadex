import type {
  CompilationScorePolicy,
  CustomGradingSystem,
  Exam,
  ExamAnalyticsReport,
  ExamAttempt,
  InstitutionCompilationReport,
  InstitutionLevel,
  InstitutionSummary,
  Question,
  QuestionCheckFeedback,
  UserAccount,
} from '../types/exam';

let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  timeoutMs = 15000
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'Acadex-SPA');
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json() : null;

    if (!response.ok) {
      const message =
        (data && typeof data.error === 'string' && data.error) ||
        `Request failed with status ${response.status}.`;
      const retryAfter =
        data && typeof data.retryAfterSeconds === 'number'
          ? data.retryAfterSeconds
          : undefined;
      throw new ApiError(message, response.status, retryAfter);
    }

    return data as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('The request timed out. Please check your connection and try again.', 408);
    }
    throw new ApiError(
      'Unable to reach the Acadex server. Please check your connection and try again.',
      0
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export interface AuthResponse {
  token: string;
  user: UserAccount;
  recoveryKey?: string;
}

export async function restoreSessionApi(): Promise<AuthResponse | null> {
  try {
    const data = await requestJson<AuthResponse>('/api/auth/me', {}, 8000);
    if (data.token) {
      setAuthToken(data.token);
    }
    return data;
  } catch {
    return null;
  }
}

export async function signupIndividual(payload: {
  name: string;
  email: string;
  password: string;
  role: 'student' | 'teacher';
  institutionCode?: string;
}): Promise<AuthResponse> {
  const data = await requestJson<AuthResponse>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ ...payload, accountCategory: 'individual' }),
  });
  setAuthToken(data.token);
  return data;
}

export async function signupInstitution(payload: {
  institutionName: string;
  name: string;
  email: string;
  password: string;
  domain?: string;
  institutionLevel: InstitutionLevel;
}): Promise<AuthResponse> {
  const data = await requestJson<AuthResponse>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ ...payload, accountCategory: 'institution' }),
  });
  setAuthToken(data.token);
  return data;
}

export async function loginAccount(payload: {
  email: string;
  password: string;
  accountCategory: 'individual' | 'institution';
}): Promise<AuthResponse> {
  const data = await requestJson<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(data.token);
  return data;
}

export async function logoutAccount(): Promise<void> {
  try {
    await requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignore logout transport errors
  } finally {
    setAuthToken(null);
  }
}

export async function changePasswordApi(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<AuthResponse> {
  const data = await requestJson<AuthResponse>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(data.token);
  return data;
}

export async function regenerateRecoveryKeyApi(): Promise<{
  recoveryKey: string;
  user: UserAccount;
}> {
  return requestJson<{ recoveryKey: string; user: UserAccount }>(
    '/api/auth/recovery-key/regenerate',
    { method: 'POST' }
  );
}

export async function resetPasswordWithRecoveryApi(payload: {
  email: string;
  recoveryCode: string;
  newPassword: string;
}): Promise<void> {
  await requestJson<{ ok: boolean }>('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createMemberResetCodeApi(
  memberId: string
): Promise<{ code: string; expiresAt: string; memberName: string }> {
  return requestJson<{ code: string; expiresAt: string; memberName: string }>(
    `/api/institution/members/${encodeURIComponent(memberId)}/reset-code`,
    { method: 'POST' }
  );
}

export async function fetchInstitutionSummary(): Promise<InstitutionSummary> {
  const data = await requestJson<{ institution: InstitutionSummary }>('/api/institution');
  return data.institution;
}

export async function joinInstitutionByCode(code: string): Promise<UserAccount> {
  const data = await requestJson<{ user: UserAccount }>('/api/institution/join', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
  return data.user;
}

export async function leaveInstitution(): Promise<UserAccount> {
  const data = await requestJson<{ user: UserAccount }>('/api/institution/leave', {
    method: 'POST',
  });
  return data.user;
}

export async function regenerateJoinCode(): Promise<{ code: string; user: UserAccount }> {
  return requestJson<{ code: string; user: UserAccount }>('/api/institution/regenerate-code', {
    method: 'POST',
  });
}

export async function removeInstitutionMember(memberId: string): Promise<InstitutionSummary> {
  const data = await requestJson<{ institution: InstitutionSummary }>(
    `/api/institution/members/${encodeURIComponent(memberId)}`,
    { method: 'DELETE' }
  );
  return data.institution;
}

export async function updateInstitutionLevelApi(
  level: InstitutionLevel
): Promise<{ institution: InstitutionSummary; user: UserAccount }> {
  return requestJson<{ institution: InstitutionSummary; user: UserAccount }>(
    '/api/institution/settings',
    {
      method: 'PUT',
      body: JSON.stringify({ level }),
    }
  );
}

export async function updateInstitutionGradingApi(payload: {
  gradingSystem?: CustomGradingSystem;
  resetToDefault?: boolean;
}): Promise<{
  institution: InstitutionSummary;
  gradingSystem: CustomGradingSystem;
  user: UserAccount;
}> {
  return requestJson<{
    institution: InstitutionSummary;
    gradingSystem: CustomGradingSystem;
    user: UserAccount;
  }>('/api/institution/grading', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function updateTeacherGradingApi(payload: {
  gradingSystem?: CustomGradingSystem;
  resetToSchoolDefault?: boolean;
}): Promise<{
  gradingSystem: CustomGradingSystem;
  user: UserAccount;
}> {
  return requestJson<{
    gradingSystem: CustomGradingSystem;
    user: UserAccount;
  }>('/api/teacher/grading', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function fetchExams(): Promise<Exam[]> {
  const data = await requestJson<{ exams: Exam[] }>('/api/exams');
  return data.exams;
}

export async function createServerExam(exam: Exam): Promise<Exam> {
  const data = await requestJson<{ exam: Exam }>('/api/exams', {
    method: 'POST',
    body: JSON.stringify(exam),
  });
  return data.exam;
}

export async function updateServerExam(exam: Exam): Promise<Exam> {
  const data = await requestJson<{ exam: Exam }>(`/api/exams/${encodeURIComponent(exam.id)}`, {
    method: 'PUT',
    body: JSON.stringify(exam),
  });
  return data.exam;
}

export async function deleteServerExam(examId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/exams/${encodeURIComponent(examId)}`, {
    method: 'DELETE',
  });
}

export async function importServerExams(exams: Exam[]): Promise<Exam[]> {
  const data = await requestJson<{ exams: Exam[] }>('/api/exams/import', {
    method: 'POST',
    body: JSON.stringify({ exams }),
  });
  return data.exams;
}

export async function fetchFullExamForAuthor(examId: string): Promise<Exam> {
  const data = await requestJson<{ exam: Exam }>(
    `/api/exams/${encodeURIComponent(examId)}/export`
  );
  return data.exam;
}

export async function lookupInstitutionDomainHint(email: string): Promise<string | null> {
  const trimmed = email.trim().toLowerCase();
  if (!trimmed.includes('@')) return null;
  try {
    const data = await requestJson<{ institutionName: string | null }>(
      `/api/institutions/domain-hint?email=${encodeURIComponent(trimmed)}`
    );
    return data.institutionName;
  } catch {
    return null;
  }
}

export async function rotateExamEntryCodeApi(
  examId: string
): Promise<{ entryCode: string; exam: Exam }> {
  return requestJson<{ entryCode: string; exam: Exam }>(
    `/api/exams/${encodeURIComponent(examId)}/rotate-code`,
    { method: 'POST' }
  );
}

export async function startServerExamSession(params: {
  examId: string;
  entryCode?: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
}): Promise<{ sessionId: string; startedAt: string; exam: Exam; questions: Question[] }> {
  return requestJson<{ sessionId: string; startedAt: string; exam: Exam; questions: Question[] }>(
    `/api/exams/${encodeURIComponent(params.examId)}/start`,
    {
      method: 'POST',
      body: JSON.stringify({
        entryCode: params.entryCode,
        shuffleQuestions: params.shuffleQuestions,
        shuffleOptions: params.shuffleOptions,
      }),
    }
  );
}

export async function checkPracticeQuestionOnServer(params: {
  sessionId: string;
  questionId: string;
  selectedOptionIds: string[];
  textAnswer: string;
}): Promise<QuestionCheckFeedback> {
  const data = await requestJson<{ feedback: QuestionCheckFeedback }>(
    `/api/sessions/${encodeURIComponent(params.sessionId)}/check`,
    {
      method: 'POST',
      body: JSON.stringify({
        questionId: params.questionId,
        selectedOptionIds: params.selectedOptionIds,
        textAnswer: params.textAnswer,
      }),
    },
    45000
  );
  return data.feedback;
}

export async function submitExamToServer(params: {
  examId: string;
  sessionId?: string;
  candidateName: string;
  answers: Record<string, string[]>;
  textAnswers: Record<string, string>;
  flaggedIds: string[];
  questionOrder: string[];
  durationSecondsUsed: number;
  tabSwitchCount?: number;
}): Promise<ExamAttempt> {
  const data = await requestJson<{ attempt: ExamAttempt }>(
    `/api/exams/${encodeURIComponent(params.examId)}/submit`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
    45000
  );
  return data.attempt;
}

export async function fetchServerAttempts(): Promise<ExamAttempt[]> {
  const data = await requestJson<{ attempts: ExamAttempt[] }>('/api/attempts');
  return data.attempts;
}

export async function deleteServerAttempt(attemptId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/attempts/${encodeURIComponent(attemptId)}`, {
    method: 'DELETE',
  });
}

export async function fetchInstitutionCompilation(
  policy: CompilationScorePolicy = 'best'
): Promise<InstitutionCompilationReport> {
  const data = await requestJson<{ report: InstitutionCompilationReport }>(
    `/api/institution/compilation?policy=${encodeURIComponent(policy)}`
  );
  return data.report;
}

export async function overrideAttemptGradeApi(params: {
  attemptId: string;
  questionId: string;
  pointsEarned: number;
  overrideNote?: string;
}): Promise<ExamAttempt> {
  const data = await requestJson<{ attempt: ExamAttempt }>(
    `/api/attempts/${encodeURIComponent(params.attemptId)}/override`,
    {
      method: 'POST',
      body: JSON.stringify({
        questionId: params.questionId,
        pointsEarned: params.pointsEarned,
        overrideNote: params.overrideNote,
      }),
    }
  );
  return data.attempt;
}

export async function fetchExamAnalyticsApi(examId: string): Promise<ExamAnalyticsReport> {
  const data = await requestJson<{ report: ExamAnalyticsReport }>(
    `/api/exams/${encodeURIComponent(examId)}/analytics`
  );
  return data.report;
}
