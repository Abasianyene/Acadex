export type ExamMode = 'exam' | 'practice';

export type QuestionType = 'single' | 'multiple' | 'boolean' | 'short_answer';

export type WorkspaceRole = 'candidate' | 'instructor';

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
  description: string;
  mode: ExamMode;
  durationMinutes: number;
  passingScore: number;
  questions: Question[];
  isCustom?: boolean;
  tabSwitchDetection?: boolean;
  requireFullscreenPrompt?: boolean;
  createdAt: string;
}

export interface ExamSessionConfig {
  candidateName: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  enableInstantCheck: boolean;
  tabSwitchDetection: boolean;
  enterFullscreen: boolean;
}

export interface ActiveExamSession {
  examId: string;
  examSnapshot: Exam;
  questions: Question[];
  candidateName: string;
  config: ExamSessionConfig;
  answers: Record<string, string[]>;
  textAnswers: Record<string, string>;
  flaggedIds: string[];
  checkedIds: string[];
  currentIndex: number;
  startedAt: string;
  secondsLeft: number;
  lastSavedAt: number;
  tabSwitchCount: number;
}

export interface QuestionResult {
  questionId: string;
  selectedOptionIds: string[];
  textAnswer?: string;
  correctOptionIds: string[];
  acceptedAnswers?: string[];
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
  candidateName: string;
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
