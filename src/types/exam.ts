export type ExamMode = 'exam' | 'practice';

export type QuestionType = 'single' | 'multiple' | 'boolean' | 'short_answer' | 'theory';

export type WorkspaceRole = 'candidate' | 'instructor';

export type AccountCategory = 'individual' | 'institution';

export type UserRole = 'student' | 'teacher' | 'institution';

export type ExamVisibility = 'public' | 'institution';

export type InstitutionLevel = 'primary' | 'secondary' | 'tertiary';

export type AssessmentCategory = 'exam' | 'ca' | 'practice';

export type MembershipStatus = 'approved' | 'pending';

export type InstitutionJoinPolicy = 'open' | 'approval_required' | 'roster_only';

export type ResultReleaseMode = 'immediate' | 'after_review';

export interface GradingBand {
  minScore: number;
  grade: string;
  gradePoint: number;
  remark: string;
  isPassing: boolean;
}

export interface CustomGradingSystem {
  name: string;
  useGpa: boolean;
  gpaScaleMax: number;
  showClassPosition: boolean;
  standingPassLabel: string;
  standingFlagLabel: string;
  caWeightPercent?: number;
  examWeightPercent?: number;
  combineCaAndExamBySubject?: boolean;
  bands: GradingBand[];
  updatedAt?: string;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  accountCategory: AccountCategory;
  institutionId?: string;
  institutionName?: string;
  institutionCode?: string;
  institutionLevel?: InstitutionLevel;
  membershipStatus?: MembershipStatus;
  studentRegNo?: string;
  departmentOrClass?: string;
  emailVerified?: boolean;
  gradingSystem?: CustomGradingSystem;
  hasCustomTeacherGrading?: boolean;
  hasRecoveryKey?: boolean;
  createdAt: string;
}

export interface InstitutionMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  membershipStatus: MembershipStatus;
  studentRegNo?: string;
  departmentOrClass?: string;
  emailVerified?: boolean;
  joinedAt: string;
}

export interface InstitutionWhitelistEntry {
  id: string;
  email: string;
  name?: string;
  role: 'student' | 'teacher';
  studentRegNo?: string;
  departmentOrClass?: string;
  addedAt: string;
}

export interface InstitutionSummary {
  id: string;
  name: string;
  code: string;
  domain?: string;
  level: InstitutionLevel;
  joinPolicy: InstitutionJoinPolicy;
  gradingSystem: CustomGradingSystem;
  isCustomGrading: boolean;
  ownerId: string;
  createdAt: string;
  members: InstitutionMember[];
  whitelist: InstitutionWhitelistEntry[];
}

export interface AuditLogEntry {
  id: string;
  institutionId?: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId?: string;
  details: string;
  createdAt: string;
}

export interface QuestionOption {
  id: string;
  text: string;
}

export interface Question {
  id: string;
  type: QuestionType;
  prompt: string;
  codeSnippet?: string;
  options: QuestionOption[];
  correctOptionIds: string[];
  acceptedAnswers?: string[];
  modelAnswer?: string;
  expectedKeywords?: string[];
  caseSensitive?: boolean;
  allowPartialCredit?: boolean;
  points: number;
  explanation: string;
  topic: string;
}

export interface Exam {
  id: string;
  title: string;
  subject: string;
  courseCode?: string;
  creditUnits?: number;
  classLevel?: string;
  examTerm?: string;
  assessmentCategory?: AssessmentCategory;
  description: string;
  mode: ExamMode;
  durationMinutes: number;
  passingScore: number;
  questions: Question[];
  isCustom?: boolean;
  tabSwitchDetection?: boolean;
  requireFullscreenPrompt?: boolean;
  requiresEntryCode?: boolean;
  entryCodeReleased?: boolean;
  entryCodeWindowMinutes?: number;
  entryCodeExpiresAt?: string;
  entryCode?: string;
  canViewEntryCode?: boolean;
  resultReleaseMode?: ResultReleaseMode;
  resultsPublished?: boolean;
  availableFrom?: string;
  availableUntil?: string;
  maxAttempts?: number;
  userAttemptsUsed?: number;
  createdAt: string;
  createdById?: string;
  createdByName?: string;
  institutionId?: string;
  institutionName?: string;
  visibility?: ExamVisibility;
  hasAnswerKey?: boolean;
}

export interface ExamSessionConfig {
  candidateName: string;
  entryCode?: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  enableInstantCheck: boolean;
  tabSwitchDetection: boolean;
  enterFullscreen: boolean;
}

export interface ActiveExamSession {
  sessionId?: string;
  examId: string;
  examSnapshot: Exam;
  questions: Question[];
  candidateName: string;
  config: ExamSessionConfig;
  answers: Record<string, string[]>;
  textAnswers: Record<string, string>;
  flaggedIds: string[];
  checkedIds: string[];
  checkedResults?: Record<string, QuestionCheckFeedback>;
  currentIndex: number;
  startedAt: string;
  expiresAt?: string;
  serverNow?: string;
  secondsLeft: number;
  lastSavedAt: number;
  tabSwitchCount: number;
}

export interface ServerActiveSessionPayload {
  sessionId: string;
  examId: string;
  startedAt: string;
  expiresAt: string;
  serverNow: string;
  secondsRemaining: number;
  currentIndex: number;
  tabSwitchCount: number;
  answers: Record<string, string[]>;
  textAnswers: Record<string, string>;
  flaggedIds: string[];
  exam: Exam;
  questions: Question[];
}

export interface QuestionCheckFeedback {
  isCorrect: boolean;
  partialCredit?: boolean;
  pointsEarned: number;
  maxPoints: number;
  correctOptionIds: string[];
  acceptedAnswers?: string[];
  modelAnswer?: string;
  aiFeedback?: string;
  matchedKeywords?: string[];
  missingKeywords?: string[];
  relatabilityScore?: number;
  gradedByAi?: boolean;
  explanation: string;
}

export interface QuestionResult {
  questionId: string;
  selectedOptionIds: string[];
  textAnswer?: string;
  correctOptionIds: string[];
  acceptedAnswers?: string[];
  modelAnswer?: string;
  aiFeedback?: string;
  matchedKeywords?: string[];
  missingKeywords?: string[];
  relatabilityScore?: number;
  gradedByAi?: boolean;
  pendingManualGrade?: boolean;
  manuallyOverridden?: boolean;
  overrideNote?: string;
  overriddenByName?: string;
  overriddenAt?: string;
  isCorrect: boolean;
  partialCredit?: boolean;
  pointsEarned: number;
  maxPoints: number;
  flagged: boolean;
}

export interface ExamAttempt {
  id: string;
  examId: string;
  examTitle: string;
  subject: string;
  mode: ExamMode;
  candidateId?: string;
  candidateName: string;
  candidateEmail?: string;
  candidateRegNo?: string;
  candidateClass?: string;
  lecturerId?: string;
  lecturerName?: string;
  lecturerEmail?: string;
  institutionId?: string;
  resultReleaseMode?: ResultReleaseMode;
  resultsPublished?: boolean;
  resultsHidden?: boolean;
  startedAt: string;
  completedAt: string;
  durationSecondsUsed: number;
  totalQuestions: number;
  correctCount: number;
  scorePercentage: number;
  pointsEarned: number;
  maxPoints: number;
  passingScore: number;
  passed: boolean;
  tabSwitchCount?: number;
  questionSnapshot: Question[];
  results: QuestionResult[];
}

export interface TopicMastery {
  topic: string;
  totalQuestions: number;
  correctCount: number;
  pointsEarned: number;
  maxPoints: number;
  accuracy: number;
}

export type CompilationScorePolicy = 'best' | 'latest';

export interface CompiledLecturerSummary {
  lecturerId: string;
  lecturerName: string;
  lecturerEmail: string;
  examCount: number;
  submissionCount: number;
  uniqueStudents: number;
  averageScore: number | null;
  passRate: number | null;
}

export interface CompiledExamColumn {
  examId: string;
  examTitle: string;
  subject: string;
  courseCode?: string;
  creditUnits: number;
  classLevel?: string;
  examTerm?: string;
  assessmentCategory?: AssessmentCategory;
  resultReleaseMode?: ResultReleaseMode;
  resultsPublished?: boolean;
  lecturerId: string;
  lecturerName: string;
  passingScore: number;
  maxPoints: number;
  submissionCount: number;
  averageScore: number | null;
  passRate: number | null;
}

export interface CompiledStudentCell {
  examId: string;
  attemptId: string;
  scorePercentage: number;
  pointsEarned: number;
  maxPoints: number;
  passed: boolean;
  letterGrade: string;
  gradePoint: number;
  attemptCount: number;
  completedAt: string;
}

export interface CompiledStudentRow {
  studentKey: string;
  candidateId?: string;
  candidateName: string;
  candidateEmail?: string;
  candidateRegNo?: string;
  candidateClass?: string;
  scoresByExam: Record<string, CompiledStudentCell>;
  examsTaken: number;
  examsPassed: number;
  totalPointsEarned: number;
  totalMaxPoints: number;
  totalCreditUnits: number;
  totalGradePoints: number;
  gpa: number;
  rank: number;
  compiledAverage: number;
  letterGrade: string;
  remark: string;
}

export interface InstitutionCompilationReport {
  institutionId: string;
  institutionName: string;
  institutionLevel: InstitutionLevel;
  gradingSystem: CustomGradingSystem;
  isCustomGrading: boolean;
  policy: CompilationScorePolicy;
  scope: 'institution' | 'lecturer';
  selectedTerm?: string;
  selectedClass?: string;
  availableTerms: string[];
  availableClasses: string[];
  caWeightPercent: number;
  examWeightPercent: number;
  combineCaAndExamBySubject: boolean;
  generatedAt: string;
  totalLecturers: number;
  totalExams: number;
  totalStudents: number;
  totalSubmissions: number;
  overallAverage: number | null;
  overallPassRate: number | null;
  lecturers: CompiledLecturerSummary[];
  exams: CompiledExamColumn[];
  students: CompiledStudentRow[];
}

export interface QuestionAnalytic {
  questionId: string;
  prompt: string;
  topic: string;
  type: QuestionType;
  maxPoints: number;
  totalResponses: number;
  correctCount: number;
  partialCount: number;
  incorrectCount: number;
  averagePoints: number;
  accuracyPercent: number;
}

export interface ExamAnalyticsReport {
  examId: string;
  examTitle: string;
  subject: string;
  courseCode?: string;
  passingScore: number;
  totalAttempts: number;
  averageScore: number | null;
  highestScore: number | null;
  lowestScore: number | null;
  passRate: number | null;
  questions: QuestionAnalytic[];
}
