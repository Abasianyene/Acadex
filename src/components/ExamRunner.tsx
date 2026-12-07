import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Maximize2,
  Minimize2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type {
  ActiveExamSession,
  Exam,
  ExamAttempt,
  ExamSessionConfig,
  Question,
  QuestionCheckFeedback,
} from '../types/exam';
import {
  ApiError,
  autosaveServerSessionProgressApi,
  checkPracticeQuestionOnServer,
  discardServerSessionApi,
  submitExamToServer,
} from '../utils/api';
import {
  clearActiveSession,
  formatTimeRemaining,
  saveActiveSession,
} from '../utils/storage';

interface ExamRunnerProps {
  exam: Exam;
  sessionId: string;
  startedAt: string;
  expiresAt?: string;
  serverNow?: string;
  questions: Question[];
  candidateName: string;
  config: ExamSessionConfig;
  resumedSession?: ActiveExamSession | null;
  onComplete: (attempt: ExamAttempt) => void;
  onExit: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function computeServerRemainingSeconds(expiresAtMs: number, clockOffsetMs: number): number {
  const adjustedNow = Date.now() + clockOffsetMs;
  return Math.max(0, Math.ceil((expiresAtMs - adjustedNow) / 1000));
}

export function ExamRunner({
  exam,
  sessionId,
  startedAt,
  expiresAt,
  serverNow,
  questions,
  candidateName,
  config,
  resumedSession,
  onComplete,
  onExit,
}: ExamRunnerProps) {
  const totalDurationSeconds = exam.durationMinutes * 60;
  const resolvedStartedAt = resumedSession?.startedAt ?? startedAt;
  const resolvedExpiresAt =
    expiresAt ||
    resumedSession?.expiresAt ||
    new Date(
      (Date.parse(resolvedStartedAt) || Date.now()) + totalDurationSeconds * 1000
    ).toISOString();
  const initialServerNow = serverNow || resumedSession?.serverNow;

  const expiresAtMsRef = useRef<number>(
    Number.isFinite(Date.parse(resolvedExpiresAt))
      ? Date.parse(resolvedExpiresAt)
      : Date.now() + totalDurationSeconds * 1000
  );
  const clockOffsetMsRef = useRef<number>(
    initialServerNow && Number.isFinite(Date.parse(initialServerNow))
      ? Date.parse(initialServerNow) - Date.now()
      : 0
  );

  const [currentIndex, setCurrentIndex] = useState(resumedSession?.currentIndex ?? 0);
  const [answers, setAnswers] = useState<Record<string, string[]>>(
    resumedSession?.answers ?? {}
  );
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>(
    resumedSession?.textAnswers ?? {}
  );
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(
    () => new Set(resumedSession?.flaggedIds ?? [])
  );
  const [checkedIds, setCheckedIds] = useState<Set<string>>(
    () => new Set(resumedSession?.checkedIds ?? [])
  );
  const [checkedResults, setCheckedResults] = useState<Record<string, QuestionCheckFeedback>>(
    resumedSession?.checkedResults ?? {}
  );
  const [checkingQuestion, setCheckingQuestion] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [runnerError, setRunnerError] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<'saved' | 'saving' | 'local'>(
    sessionId ? 'saved' : 'local'
  );

  const [secondsLeft, setSecondsLeft] = useState(() =>
    computeServerRemainingSeconds(expiresAtMsRef.current, clockOffsetMsRef.current)
  );
  const [tabSwitchCount, setTabSwitchCount] = useState(resumedSession?.tabSwitchCount ?? 0);
  const [showTabWarning, setShowTabWarning] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [showExitModal, setShowExitModal] = useState(false);

  const startedAtRef = useRef<string>(resolvedStartedAt);
  const hasSubmittedRef = useRef(false);
  const progressPayloadRef = useRef({
    answers,
    textAnswers,
    flaggedIds: Array.from(flaggedIds),
    currentIndex,
    tabSwitchCount,
  });

  progressPayloadRef.current = {
    answers,
    textAnswers,
    flaggedIds: Array.from(flaggedIds),
    currentIndex,
    tabSwitchCount,
  };

  const currentQuestion = questions[currentIndex];
  const isTabDetectionActive = exam.mode === 'exam';

  useEffect(() => {
    if (config.enterFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {
        // Browser may block automatic fullscreen if gesture expired
      });
    }

    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [config.enterFullscreen]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const syncProgressToServer = useCallback(async () => {
    if (!sessionId || hasSubmittedRef.current) return;
    setSyncState('saving');
    try {
      const res = await autosaveServerSessionProgressApi(sessionId, progressPayloadRef.current);
      if (res.expiresAt && Number.isFinite(Date.parse(res.expiresAt))) {
        expiresAtMsRef.current = Date.parse(res.expiresAt);
      }
      if (res.serverNow && Number.isFinite(Date.parse(res.serverNow))) {
        clockOffsetMsRef.current = Date.parse(res.serverNow) - Date.now();
      }
      setSecondsLeft(
        computeServerRemainingSeconds(expiresAtMsRef.current, clockOffsetMsRef.current)
      );
      setSyncState('saved');
    } catch {
      setSyncState('local');
    }
  }, [sessionId]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && !hasSubmittedRef.current) {
        if (isTabDetectionActive) {
          setTabSwitchCount((c) => c + 1);
          setShowTabWarning(true);
        }
        syncProgressToServer();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isTabDetectionActive, syncProgressToServer]);

  useEffect(() => {
    if (hasSubmittedRef.current) return;
    saveActiveSession({
      sessionId,
      examId: exam.id,
      examSnapshot: exam,
      questions,
      candidateName,
      config: {
        ...config,
        tabSwitchDetection: isTabDetectionActive,
      },
      answers,
      textAnswers,
      flaggedIds: Array.from(flaggedIds),
      checkedIds: Array.from(checkedIds),
      checkedResults,
      currentIndex,
      startedAt: startedAtRef.current,
      expiresAt: new Date(expiresAtMsRef.current).toISOString(),
      serverNow: new Date(Date.now() + clockOffsetMsRef.current).toISOString(),
      secondsLeft,
      lastSavedAt: Date.now(),
      tabSwitchCount,
    });
  }, [
    answers,
    candidateName,
    checkedIds,
    checkedResults,
    config,
    currentIndex,
    exam,
    flaggedIds,
    isTabDetectionActive,
    questions,
    secondsLeft,
    sessionId,
    tabSwitchCount,
    textAnswers,
  ]);

  useEffect(() => {
    if (!sessionId || hasSubmittedRef.current) return;
    setSyncState('saving');
    const timer = window.setTimeout(() => {
      syncProgressToServer();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [sessionId, answers, textAnswers, flaggedIds, currentIndex, tabSwitchCount, syncProgressToServer]);

  const finalizeSubmission = useCallback(
    async () => {
      if (hasSubmittedRef.current || isSubmitting) return;
      setIsSubmitting(true);
      setRunnerError(null);
      const startedMs = Date.parse(startedAtRef.current);
      const elapsed = Number.isFinite(startedMs)
        ? Math.min(
            totalDurationSeconds,
            Math.max(1, Math.round((Date.now() + clockOffsetMsRef.current - startedMs) / 1000))
          )
        : totalDurationSeconds;

      try {
        const attempt = await submitExamToServer({
          examId: exam.id,
          sessionId,
          candidateName,
          answers,
          textAnswers,
          flaggedIds: Array.from(flaggedIds),
          questionOrder: questions.map((q) => q.id),
          durationSecondsUsed: elapsed,
          tabSwitchCount: isTabDetectionActive ? tabSwitchCount : undefined,
        });

        hasSubmittedRef.current = true;
        clearActiveSession();
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
        onComplete(attempt);
      } catch (err) {
        setRunnerError(
          err instanceof ApiError
            ? err.message
            : 'Unable to submit your exam right now. Your answers remain saved locally.'
        );
        setShowSubmitModal(true);
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      answers,
      candidateName,
      exam.id,
      flaggedIds,
      isSubmitting,
      isTabDetectionActive,
      onComplete,
      questions,
      sessionId,
      tabSwitchCount,
      textAnswers,
      totalDurationSeconds,
    ]
  );

  useEffect(() => {
    const syncCountdown = () => {
      const next = computeServerRemainingSeconds(
        expiresAtMsRef.current,
        clockOffsetMsRef.current
      );
      setSecondsLeft(next);
    };
    syncCountdown();
    const interval = window.setInterval(syncCountdown, 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (secondsLeft === 0 && !hasSubmittedRef.current && !isSubmitting) {
      finalizeSubmission();
    }
  }, [secondsLeft, finalizeSubmission, isSubmitting]);

  const selectOption = useCallback(
    (optionId: string) => {
      if (!currentQuestion) return;
      if (checkedIds.has(currentQuestion.id)) return;
      setAnswers((prev) => {
        const current = prev[currentQuestion.id] ?? [];
        if (currentQuestion.type === 'multiple') {
          const exists = current.includes(optionId);
          const updated = exists
            ? current.filter((id) => id !== optionId)
            : [...current, optionId];
          return { ...prev, [currentQuestion.id]: updated };
        }
        return { ...prev, [currentQuestion.id]: [optionId] };
      });
    },
    [checkedIds, currentQuestion]
  );

  const updateTextAnswer = (value: string) => {
    if (!currentQuestion || checkedIds.has(currentQuestion.id)) return;
    setTextAnswers((prev) => ({ ...prev, [currentQuestion.id]: value }));
  };

  const toggleFlag = useCallback(() => {
    if (!currentQuestion) return;
    setFlaggedIds((prev) => {
      const next = new Set(prev);
      if (next.has(currentQuestion.id)) {
        next.delete(currentQuestion.id);
      } else {
        next.add(currentQuestion.id);
      }
      return next;
    });
  }, [currentQuestion]);

  const clearSelection = () => {
    if (!currentQuestion || checkedIds.has(currentQuestion.id)) return;
    if (currentQuestion.type === 'short_answer' || currentQuestion.type === 'theory') {
      setTextAnswers((prev) => {
        const copy = { ...prev };
        delete copy[currentQuestion.id];
        return copy;
      });
    } else {
      setAnswers((prev) => {
        const copy = { ...prev };
        delete copy[currentQuestion.id];
        return copy;
      });
    }
  };

  const checkCurrentQuestion = async () => {
    if (!currentQuestion || !config.enableInstantCheck || checkingQuestion) return;
    setCheckingQuestion(true);
    setRunnerError(null);

    try {
      const feedback = await checkPracticeQuestionOnServer({
        sessionId,
        questionId: currentQuestion.id,
        selectedOptionIds: answers[currentQuestion.id] ?? [],
        textAnswer: textAnswers[currentQuestion.id] ?? '',
      });
      setCheckedIds((prev) => new Set(prev).add(currentQuestion.id));
      setCheckedResults((prev) => ({ ...prev, [currentQuestion.id]: feedback }));
    } catch (err) {
      setRunnerError(
        err instanceof ApiError
          ? err.message
          : 'Unable to check answer right now. Please try again.'
      );
    } finally {
      setCheckingQuestion(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (showSubmitModal || showExitModal) {
        if (event.key === 'Escape') {
          setShowSubmitModal(false);
          setShowExitModal(false);
        }
        return;
      }

      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setCurrentIndex((idx) => Math.min(questions.length - 1, idx + 1));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setCurrentIndex((idx) => Math.max(0, idx - 1));
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        toggleFlag();
      } else if (
        currentQuestion?.type !== 'short_answer' &&
        currentQuestion?.type !== 'theory'
      ) {
        const num = Number(event.key);
        if (num >= 1 && num <= (currentQuestion?.options.length ?? 0)) {
          event.preventDefault();
          const opt = currentQuestion?.options[num - 1];
          if (opt) selectOption(opt.id);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentQuestion, questions.length, selectOption, showExitModal, showSubmitModal, toggleFlag]);

  const isQuestionAnswered = useCallback(
    (q: Question) => {
      if (q.type === 'short_answer' || q.type === 'theory') {
        return (textAnswers[q.id]?.trim().length ?? 0) > 0;
      }
      return (answers[q.id]?.length ?? 0) > 0;
    },
    [answers, textAnswers]
  );

  const answeredCount = useMemo(
    () => questions.filter((q) => isQuestionAnswered(q)).length,
    [isQuestionAnswered, questions]
  );

  const unansweredCount = questions.length - answeredCount;
  const isLowTime = secondsLeft <= 60;
  const selectedIds = answers[currentQuestion?.id ?? ''] ?? [];
  const currentTextAnswer = textAnswers[currentQuestion?.id ?? ''] ?? '';
  const isFlagged = currentQuestion ? flaggedIds.has(currentQuestion.id) : false;
  const isCurrentAnswered = currentQuestion ? isQuestionAnswered(currentQuestion) : false;
  const isCurrentChecked = currentQuestion ? checkedIds.has(currentQuestion.id) : false;
  const instantCheckResult = currentQuestion ? checkedResults[currentQuestion.id] ?? null : null;

  const handleDiscardExit = async () => {
    if (sessionId) {
      await discardServerSessionApi(sessionId).catch(() => {});
    }
    clearActiveSession();
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
    onExit();
  };

  if (!currentQuestion) {
    return null;
  }

  return (
    <div className="min-h-screen bg-[#F7F9F7] flex flex-col">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-6">
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
            <button
              type="button"
              onClick={() => setShowExitModal(true)}
              className="py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Exit
            </button>
            <span className="h-4 w-px bg-slate-200 shrink-0" aria-hidden="true" />
            <div className="truncate">
              <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                {exam.title}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
              className="hidden sm:inline-flex p-2 text-slate-500 hover:text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <div
              className={`inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg border font-mono text-xs sm:text-sm font-semibold tabular-nums ${
                isLowTime
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
              aria-live="polite"
            >
              <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
              <span>{formatTimeRemaining(secondsLeft)}</span>
              {isLowTime && (
                <span className="hidden md:inline text-xs font-sans font-medium">Low time</span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowSubmitModal(true)}
              className="px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Submit</span>
              <span className="hidden sm:inline">Submit Exam</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {runnerError && !showSubmitModal && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-4 text-xs text-red-900"
          >
            <span>{runnerError}</span>
            <button
              type="button"
              onClick={() => setRunnerError(null)}
              className="font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {isTabDetectionActive && showTabWarning && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-4 text-xs text-amber-900"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>
                Window focus change detected. Tab switches recorded:{' '}
                <span className="font-mono font-semibold">{tabSwitchCount}</span>. Please stay on
                the examination window.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowTabWarning(false)}
              className="font-semibold text-amber-800 hover:text-amber-950 whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <section
            aria-label="Current question"
            className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6"
          >
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                <span className="font-mono text-slate-900 font-semibold tabular-nums">
                  Question {String(currentIndex + 1).padStart(2, '0')} /{' '}
                  {String(questions.length).padStart(2, '0')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{currentQuestion.topic}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {currentQuestion.type === 'multiple'
                    ? 'Select all that apply'
                    : currentQuestion.type === 'boolean'
                      ? 'True / False'
                      : currentQuestion.type === 'short_answer'
                        ? 'Short Answer'
                        : currentQuestion.type === 'theory'
                          ? 'Theory · AI Graded'
                          : 'Single choice'}
                </span>
                {currentQuestion.type === 'multiple' && currentQuestion.allowPartialCredit && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-brand-700">Partial credit</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{currentQuestion.points} pts</span>
              </div>

              <button
                type="button"
                onClick={toggleFlag}
                aria-pressed={isFlagged}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isFlagged
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isFlagged ? 'Flagged' : 'Flag'}</span>
              </button>
            </div>

            <div className="space-y-4">
              <h1 className="text-lg sm:text-xl font-semibold text-slate-900 leading-relaxed">
                {currentQuestion.prompt}
              </h1>

              {currentQuestion.codeSnippet && (
                <pre className="p-4 rounded-lg bg-slate-900 text-slate-100 font-mono text-sm overflow-x-auto">
                  <code>{currentQuestion.codeSnippet}</code>
                </pre>
              )}
            </div>

            {currentQuestion.type === 'theory' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="theory-answer-input"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Your Theory Response (marked by AI for key concepts & conceptual alignment)
                  </label>
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                    {currentTextAnswer.length} / 3000
                  </span>
                </div>
                <textarea
                  id="theory-answer-input"
                  rows={6}
                  maxLength={3000}
                  value={currentTextAnswer}
                  disabled={isCurrentChecked}
                  onChange={(e) => updateTextAnswer(e.target.value)}
                  placeholder="Write a clear explanation covering key concepts, definitions, and reasoning..."
                  className="w-full p-4 text-sm leading-relaxed bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 disabled:bg-slate-50 focus:outline-none focus:border-brand-600"
                />
              </div>
            ) : currentQuestion.type === 'short_answer' ? (
              <div className="space-y-2">
                <label
                  htmlFor="short-answer-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Your Answer (
                  {currentQuestion.caseSensitive ? 'case-sensitive' : 'case-insensitive'})
                </label>
                <input
                  id="short-answer-input"
                  type="text"
                  maxLength={500}
                  value={currentTextAnswer}
                  disabled={isCurrentChecked}
                  onChange={(e) => updateTextAnswer(e.target.value)}
                  placeholder="Type your response..."
                  className="w-full h-11 px-4 text-sm bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 disabled:bg-slate-50 focus:outline-none focus:border-brand-600"
                />
              </div>
            ) : (
              <div className="space-y-3" role="group" aria-label="Answer options">
                {currentQuestion.options.map((option, optionIdx) => {
                  const isSelected = selectedIds.includes(option.id);
                  const letter = OPTION_LETTERS[optionIdx] ?? String(optionIdx + 1);
                  const isCorrectOpt =
                    isCurrentChecked &&
                    Boolean(instantCheckResult?.correctOptionIds.includes(option.id));
                  const isWrongSelected =
                    isCurrentChecked &&
                    isSelected &&
                    !instantCheckResult?.correctOptionIds.includes(option.id);

                  let containerStyle =
                    'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 text-slate-800';
                  let badgeStyle = 'bg-slate-50 border-slate-200 text-slate-600';

                  if (isCurrentChecked) {
                    if (isCorrectOpt) {
                      containerStyle = 'border-emerald-300 bg-emerald-50/70 text-emerald-950';
                      badgeStyle = 'bg-emerald-600 border-emerald-600 text-white';
                    } else if (isWrongSelected) {
                      containerStyle = 'border-red-300 bg-red-50/70 text-red-950';
                      badgeStyle = 'bg-red-600 border-red-600 text-white';
                    } else {
                      containerStyle = 'border-slate-200 bg-white text-slate-500';
                    }
                  } else if (isSelected) {
                    containerStyle = 'border-brand-600 bg-brand-50/70 text-slate-900';
                    badgeStyle = 'bg-brand-600 border-brand-600 text-white';
                  }

                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={isCurrentChecked}
                      onClick={() => selectOption(option.id)}
                      aria-pressed={isSelected}
                      className={`w-full text-left p-4 rounded-xl border transition-colors flex items-start gap-4 disabled:cursor-default ${containerStyle}`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg border font-mono text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 transition-colors ${badgeStyle}`}
                      >
                        {isSelected && currentQuestion.type === 'multiple' ? (
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          letter
                        )}
                      </span>
                      <span className="text-sm sm:text-base leading-relaxed pt-0.5 flex-1">
                        {option.text}
                      </span>
                      {isCurrentChecked && isCorrectOpt && (
                        <span className="text-xs font-semibold text-emerald-700 pt-1 shrink-0">
                          Correct
                        </span>
                      )}
                      {isCurrentChecked && isWrongSelected && (
                        <span className="text-xs font-semibold text-red-700 pt-1 shrink-0">
                          Your pick
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {instantCheckResult && (
              <div
                className={`p-4 rounded-xl border space-y-2 ${
                  instantCheckResult.isCorrect
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : instantCheckResult.partialCredit
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-red-50 border-red-200 text-red-950'
                }`}
              >
                <div className="flex items-center justify-between gap-3 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {instantCheckResult.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <XCircle
                        className={`w-4 h-4 ${
                          instantCheckResult.partialCredit ? 'text-amber-600' : 'text-red-600'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {instantCheckResult.isCorrect
                        ? 'Correct'
                        : instantCheckResult.partialCredit
                          ? 'Partially Correct'
                          : 'Incorrect'}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums">
                    {instantCheckResult.pointsEarned} / {instantCheckResult.maxPoints} pts
                  </span>
                </div>

                {currentQuestion.type === 'short_answer' &&
                  !instantCheckResult.isCorrect &&
                  instantCheckResult.acceptedAnswers && (
                    <div className="text-xs">
                      Accepted answer:{' '}
                      <span className="font-mono font-semibold">
                        {instantCheckResult.acceptedAnswers.join(' / ')}
                      </span>
                    </div>
                  )}

                {currentQuestion.type === 'theory' && instantCheckResult.gradedByAi && (
                  <div className="space-y-2 pt-1 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-semibold">
                        Conceptual Relatability:{' '}
                        <span className="font-mono">{instantCheckResult.relatabilityScore ?? 0}%</span>
                      </span>
                      {instantCheckResult.matchedKeywords &&
                        instantCheckResult.matchedKeywords.length > 0 && (
                          <span>
                            Matched keywords:{' '}
                            <span className="font-mono font-semibold">
                              {instantCheckResult.matchedKeywords.join(', ')}
                            </span>
                          </span>
                        )}
                    </div>
                    {instantCheckResult.missingKeywords &&
                      instantCheckResult.missingKeywords.length > 0 && (
                        <div>
                          Missing concepts:{' '}
                          <span className="font-mono font-semibold">
                            {instantCheckResult.missingKeywords.join(', ')}
                          </span>
                        </div>
                      )}
                    {instantCheckResult.aiFeedback && (
                      <p className="leading-relaxed">
                        <span className="font-semibold">AI Marker Feedback: </span>
                        {instantCheckResult.aiFeedback}
                      </p>
                    )}
                    {instantCheckResult.modelAnswer && (
                      <div className="p-2.5 rounded-lg bg-white/70 border border-current/15">
                        <span className="font-semibold">Reference Answer: </span>
                        {instantCheckResult.modelAnswer}
                      </div>
                    )}
                  </div>
                )}

                {instantCheckResult.explanation && (
                  <p className="text-xs sm:text-sm leading-relaxed opacity-90">
                    {instantCheckResult.explanation}
                  </p>
                )}
              </div>
            )}

            <div className="pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentIndex((idx) => Math.max(0, idx - 1))}
                  disabled={currentIndex === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  <span>Previous</span>
                </button>

                <button
                  type="button"
                  onClick={clearSelection}
                  disabled={!isCurrentAnswered || isCurrentChecked}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clear</span>
                </button>

                {config.enableInstantCheck && !isCurrentChecked && (
                  <button
                    type="button"
                    onClick={checkCurrentQuestion}
                    disabled={!isCurrentAnswered || checkingQuestion}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-brand-700 bg-brand-50 border border-brand-200 rounded-lg hover:bg-brand-100 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{checkingQuestion ? 'Checking...' : 'Check Answer'}</span>
                  </button>
                )}
              </div>

              {currentIndex < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((idx) => Math.min(questions.length - 1, idx + 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
                >
                  <span>Next Question</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSubmitModal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
                >
                  <span>Review & Submit</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </section>

          <aside
            aria-label="Question navigator"
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-6"
          >
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900">Question Navigator</h2>
              <p className="text-xs text-slate-500">
                Candidate: {candidateName} ·{' '}
                {syncState === 'saving'
                  ? 'Saving...'
                  : syncState === 'saved'
                    ? 'Saved to server'
                    : 'Auto-saved'}
              </p>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const isCurrent = idx === currentIndex;
                const isAnswered = isQuestionAnswered(q);
                const qFlagged = flaggedIds.has(q.id);
                const qChecked = checkedIds.has(q.id);

                let tileStyle =
                  'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50';
                if (isCurrent) {
                  tileStyle = 'bg-slate-900 border-slate-900 text-white';
                } else if (qFlagged) {
                  tileStyle = 'bg-amber-50 border-amber-300 text-amber-900';
                } else if (qChecked) {
                  tileStyle = 'bg-emerald-50 border-emerald-300 text-emerald-900';
                } else if (isAnswered) {
                  tileStyle = 'bg-brand-50 border-brand-300 text-brand-900';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    aria-label={`Question ${idx + 1}${isAnswered ? ', answered' : ', unanswered'}${
                      qFlagged ? ', flagged' : ''
                    }`}
                    className={`relative h-10 rounded-lg border font-mono text-xs font-semibold tabular-nums transition-colors flex items-center justify-center ${tileStyle}`}
                  >
                    {String(idx + 1).padStart(2, '0')}
                    {qFlagged && (
                      <Flag
                        className={`w-2.5 h-2.5 absolute top-1 right-1 ${
                          isCurrent ? 'text-amber-300' : 'text-amber-600'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="pt-4 border-t border-slate-100 grid grid-cols-3 gap-3 text-center">
              <div className="p-2.5 rounded-lg bg-slate-50">
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {answeredCount}
                </div>
                <div className="text-xs text-slate-500">Answered</div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50">
                <div className="text-lg font-bold font-mono tabular-nums text-amber-700">
                  {flaggedIds.size}
                </div>
                <div className="text-xs text-slate-500">Flagged</div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50">
                <div className="text-lg font-bold font-mono tabular-nums text-slate-600">
                  {unansweredCount}
                </div>
                <div className="text-xs text-slate-500">Remaining</div>
              </div>
            </div>

            <div className="pt-2 space-y-2 text-xs text-slate-500">
              <div className="flex items-center justify-between">
                <span>Answered</span>
                <span className="font-mono text-brand-700">Sage border</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Flagged for review</span>
                <span className="font-mono text-amber-700">Amber + flag</span>
              </div>
              {config.enableInstantCheck && (
                <div className="flex items-center justify-between">
                  <span>Checked</span>
                  <span className="font-mono text-emerald-700">Emerald border</span>
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>

      {showSubmitModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5 shadow-lg">
            <div className="space-y-2">
              <h2 id="submit-modal-title" className="text-lg font-bold text-slate-900">
                Submit Assessment?
              </h2>
              <p className="text-sm text-slate-600">
                Your answers are verified and graded securely on the server upon submission.
              </p>
            </div>

            {runnerError && (
              <div
                role="alert"
                className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800"
              >
                {runnerError}
              </div>
            )}

            {(unansweredCount > 0 || flaggedIds.size > 0) && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  {unansweredCount > 0 && (
                    <div>
                      You have <span className="font-mono font-semibold">{unansweredCount}</span>{' '}
                      unanswered {unansweredCount === 1 ? 'question' : 'questions'}.
                    </div>
                  )}
                  {flaggedIds.size > 0 && (
                    <div>
                      You have <span className="font-mono font-semibold">{flaggedIds.size}</span>{' '}
                      flagged {flaggedIds.size === 1 ? 'question' : 'questions'} for review.
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowSubmitModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
              >
                Return to Exam
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => finalizeSubmission()}
                className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-60 transition-colors"
              >
                {isSubmitting
                  ? questions.some((q) => q.type === 'theory')
                    ? 'Submitting & AI-grading...'
                    : 'Submitting...'
                  : 'Confirm & Submit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showExitModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5 shadow-lg">
            <div className="space-y-2">
              <h2 id="exit-modal-title" className="text-lg font-bold text-slate-900">
                Exit Examination?
              </h2>
              <p className="text-sm text-slate-600">
                Your current progress will be discarded and no result will be recorded.
              </p>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowExitModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
              >
                Continue Exam
              </button>
              <button
                type="button"
                onClick={handleDiscardExit}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors"
              >
                Discard & Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
