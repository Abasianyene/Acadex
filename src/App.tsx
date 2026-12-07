import { useCallback, useEffect, useState } from 'react';
import { AccountSecurityModal } from './components/AccountSecurityModal';
import { AuthView } from './components/AuthView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExamBriefing } from './components/ExamBriefing';
import { ExamBuilder } from './components/ExamBuilder';
import { ExamCatalog } from './components/ExamCatalog';
import { ExamReview } from './components/ExamReview';
import { ExamRunner } from './components/ExamRunner';
import { InstitutionPanel } from './components/InstitutionPanel';
import { ResultsHistory } from './components/ResultsHistory';
import { AppRoute, TopBar } from './components/TopBar';
import type {
  ActiveExamSession,
  Exam,
  ExamAttempt,
  ExamSessionConfig,
  Question,
  ServerActiveSessionPayload,
  UserAccount,
} from './types/exam';
import {
  ApiError,
  createServerExam,
  deleteServerAttempt,
  deleteServerExam,
  discardServerSessionApi,
  fetchActiveServerSessionsApi,
  fetchExams,
  fetchServerAttempts,
  importServerExams,
  logoutAccount,
  publishExamResultsApi,
  restoreSessionApi,
  rotateExamEntryCodeApi,
  setExamEntryReleaseApi,
  startServerExamSession,
  updateServerExam,
} from './utils/api';
import {
  clearActiveSession,
  loadActiveSession,
  loadCandidateName,
  saveActiveSession,
  saveCandidateName,
} from './utils/storage';

function serverPayloadToActiveSession(
  s: ServerActiveSessionPayload,
  candidateName: string
): ActiveExamSession {
  const active: ActiveExamSession = {
    sessionId: s.sessionId,
    examId: s.examId,
    examSnapshot: s.exam,
    questions: s.questions,
    candidateName,
    config: {
      candidateName,
      shuffleQuestions: false,
      shuffleOptions: false,
      enableInstantCheck: s.exam.mode === 'practice',
      tabSwitchDetection: s.exam.mode === 'exam',
      enterFullscreen: Boolean(s.exam.requireFullscreenPrompt),
    },
    answers: s.answers ?? {},
    textAnswers: s.textAnswers ?? {},
    flaggedIds: s.flaggedIds ?? [],
    checkedIds: [],
    currentIndex: s.currentIndex ?? 0,
    startedAt: s.startedAt,
    expiresAt: s.expiresAt,
    serverNow: s.serverNow,
    secondsLeft: s.secondsRemaining,
    lastSavedAt: Date.now(),
    tabSwitchCount: s.tabSwitchCount ?? 0,
  };
  return active;
}

function AcadexApp() {
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [exams, setExams] = useState<Exam[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [isLoadingExams, setIsLoadingExams] = useState(true);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [briefingError, setBriefingError] = useState<string | null>(null);
  const [conflictingSession, setConflictingSession] =
    useState<ServerActiveSessionPayload | null>(null);
  const [isStartingExam, setIsStartingExam] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);
  const [isSavingExam, setIsSavingExam] = useState(false);

  const [candidateName, setCandidateName] = useState<string>(() => loadCandidateName());
  const [activeSession, setActiveSession] = useState<ActiveExamSession | null>(() =>
    loadActiveSession()
  );

  const [route, setRoute] = useState<AppRoute>('auth');
  const [selectedExam, setSelectedExam] = useState<Exam | null>(null);
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [activeStartedAt, setActiveStartedAt] = useState<string>('');
  const [activeExpiresAt, setActiveExpiresAt] = useState<string>('');
  const [activeServerNow, setActiveServerNow] = useState<string>('');
  const [activeQuestions, setActiveQuestions] = useState<Question[]>([]);
  const [activeConfig, setActiveConfig] = useState<ExamSessionConfig | null>(null);
  const [resumingSession, setResumingSession] = useState<ActiveExamSession | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<ExamAttempt | null>(null);
  const [showSecurityModal, setShowSecurityModal] = useState(false);

  const refreshExams = useCallback(async () => {
    setIsLoadingExams(true);
    try {
      const list = await fetchExams();
      setExams(list);
      setGlobalError(null);
    } catch (err) {
      setGlobalError(
        err instanceof ApiError
          ? err.message
          : 'Unable to load assessments right now. Please refresh or try again.'
      );
    } finally {
      setIsLoadingExams(false);
    }
  }, []);

  const refreshAttempts = useCallback(async (user: UserAccount | null) => {
    if (!user) return;
    try {
      const list = await fetchServerAttempts();
      setAttempts(list);
    } catch {
      // Attempts load silently or surface on Results view
    }
  }, []);

  const refreshActiveServerSessions = useCallback(
    async (user: UserAccount | null, fallbackName?: string) => {
      if (!user) {
        setActiveSession(loadActiveSession());
        return;
      }
      try {
        const res = await fetchActiveServerSessionsApi();
        if (res.sessions.length > 0) {
          const mapped = serverPayloadToActiveSession(
            res.sessions[0],
            fallbackName || user.name || 'Candidate'
          );
          const local = loadActiveSession();
          if (local && local.sessionId === mapped.sessionId) {
            mapped.checkedIds = local.checkedIds ?? [];
            mapped.checkedResults = local.checkedResults;
            mapped.config = {
              ...local.config,
              tabSwitchDetection: mapped.examSnapshot.mode === 'exam',
            };
          }
          saveActiveSession(mapped);
          setActiveSession(mapped);
        } else {
          const local = loadActiveSession();
          if (local?.sessionId) {
            clearActiveSession();
            setActiveSession(null);
          } else {
            setActiveSession(local);
          }
        }
      } catch {
        setActiveSession(loadActiveSession());
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const restored = await restoreSessionApi();
      if (cancelled) return;
      if (restored?.user) {
        setCurrentUser(restored.user);
        setCandidateName(restored.user.name);
        saveCandidateName(restored.user.name);
        setRoute((prev) => (prev === 'auth' ? 'catalog' : prev));
        await Promise.all([
          refreshExams(),
          refreshAttempts(restored.user),
          refreshActiveServerSessions(restored.user, restored.user.name),
        ]);
      } else {
        await refreshExams();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshExams, refreshAttempts, refreshActiveServerSessions]);

  const handleAuthenticated = async (user: UserAccount) => {
    setCurrentUser(user);
    setCandidateName(user.name);
    saveCandidateName(user.name);
    setGlobalError(null);
    setRoute('catalog');
    await Promise.all([
      refreshExams(),
      refreshAttempts(user),
      refreshActiveServerSessions(user, user.name),
    ]);
  };

  const handleSignOut = async () => {
    await logoutAccount();
    setCurrentUser(null);
    setAttempts([]);
    setSelectedExam(null);
    setEditingExam(null);
    setConflictingSession(null);
    setShowSecurityModal(false);
    setRoute('auth');
    await refreshExams();
  };

  const handleSelectExam = (exam: Exam) => {
    setGlobalError(null);
    setBriefingError(null);
    setConflictingSession(null);
    setSelectedExam(exam);
    setRoute('briefing');
  };

  const handleResumeServerSession = (serverSess: ServerActiveSessionPayload) => {
    const resolvedName = candidateName || currentUser?.name || 'Candidate';
    const mapped = serverPayloadToActiveSession(serverSess, resolvedName);
    const local = loadActiveSession();
    if (local && local.sessionId === mapped.sessionId) {
      mapped.checkedIds = local.checkedIds ?? [];
      mapped.checkedResults = local.checkedResults;
      mapped.config = {
        ...local.config,
        tabSwitchDetection: mapped.examSnapshot.mode === 'exam',
      };
    }
    saveActiveSession(mapped);
    setActiveSession(mapped);
    setConflictingSession(null);
    setBriefingError(null);
    setSelectedExam(mapped.examSnapshot);
    setActiveQuestions(mapped.questions);
    setActiveConfig(mapped.config);
    setActiveSessionId(mapped.sessionId || '');
    setActiveStartedAt(mapped.startedAt);
    setActiveExpiresAt(mapped.expiresAt || '');
    setActiveServerNow(mapped.serverNow || '');
    setCandidateName(mapped.candidateName);
    setResumingSession(mapped);
    setRoute('runner');
  };

  const handleStartExam = async (config: ExamSessionConfig) => {
    if (!selectedExam) return;
    setGlobalError(null);
    setBriefingError(null);
    setConflictingSession(null);
    setIsStartingExam(true);
    setCandidateName(config.candidateName);
    saveCandidateName(config.candidateName);

    try {
      const started = await startServerExamSession({
        examId: selectedExam.id,
        entryCode: config.entryCode,
        shuffleQuestions: config.shuffleQuestions,
        shuffleOptions: config.shuffleOptions,
      });
      setResumingSession(null);
      setActiveSessionId(started.sessionId);
      setActiveStartedAt(started.startedAt);
      setActiveExpiresAt(started.expiresAt);
      setActiveServerNow(started.serverNow);
      setSelectedExam(started.exam);
      setActiveConfig({
        ...config,
        tabSwitchDetection: started.exam.mode === 'exam',
      });
      setActiveQuestions(started.questions);
      setRoute('runner');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACTIVE_SESSION_EXISTS' && err.activeSession) {
        setConflictingSession(err.activeSession);
      }
      setBriefingError(
        err instanceof ApiError
          ? err.message
          : 'Unable to start this assessment right now. Please try again.'
      );
    } finally {
      setIsStartingExam(false);
    }
  };

  const handleRotateEntryCode = async (examId: string) => {
    setGlobalError(null);
    try {
      const updated = await rotateExamEntryCodeApi(examId);
      setExams((prev) => prev.map((ex) => (ex.id === examId ? updated.exam : ex)));
      if (selectedExam?.id === examId) {
        setSelectedExam(updated.exam);
      }
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : 'Unable to rotate exam entry code.'
      );
    }
  };

  const handleToggleEntryRelease = async (
    examId: string,
    released: boolean,
    windowMinutes?: number
  ) => {
    setGlobalError(null);
    try {
      const updated = await setExamEntryReleaseApi(examId, released, windowMinutes);
      setExams((prev) => prev.map((ex) => (ex.id === examId ? updated.exam : ex)));
      if (selectedExam?.id === examId) {
        setSelectedExam(updated.exam);
      }
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : 'Unable to update entry code release state.'
      );
    }
  };

  const handlePublishResults = async (examId: string, published: boolean) => {
    setGlobalError(null);
    try {
      const updated = await publishExamResultsApi(examId, published);
      setExams((prev) => prev.map((ex) => (ex.id === examId ? updated.exam : ex)));
      if (selectedExam?.id === examId) {
        setSelectedExam(updated.exam);
      }
      if (currentUser) {
        await refreshAttempts(currentUser);
      }
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : 'Unable to update result publish status.'
      );
    }
  };

  const handleResumeSession = async () => {
    if (!activeSession) return;
    setGlobalError(null);
    if (activeSession.sessionId && currentUser) {
      try {
        const res = await fetchActiveServerSessionsApi();
        const match = res.sessions.find((s) => s.sessionId === activeSession.sessionId);
        if (match) {
          handleResumeServerSession(match);
          return;
        }
      } catch {
        // Fall through to local snapshot resume
      }
    }

    let sessionIdToUse = activeSession.sessionId || '';
    let resolvedStartedAt = activeSession.startedAt;
    let resolvedExpiresAt = activeSession.expiresAt || '';
    let resolvedServerNow = activeSession.serverNow || '';
    if (!sessionIdToUse) {
      if (activeSession.examSnapshot.requiresEntryCode) {
        setSelectedExam(activeSession.examSnapshot);
        setBriefingError('Please re-enter the exam entry code to resume this assessment.');
        setRoute('briefing');
        return;
      }
      try {
        const started = await startServerExamSession({
          examId: activeSession.examId,
          shuffleQuestions: false,
          shuffleOptions: false,
        });
        sessionIdToUse = started.sessionId;
        resolvedStartedAt = started.startedAt;
        resolvedExpiresAt = started.expiresAt;
        resolvedServerNow = started.serverNow;
      } catch {
        sessionIdToUse = '';
      }
    }
    setSelectedExam(activeSession.examSnapshot);
    setActiveQuestions(activeSession.questions);
    setActiveConfig({
      ...activeSession.config,
      tabSwitchDetection: activeSession.examSnapshot.mode === 'exam',
    });
    setActiveSessionId(sessionIdToUse);
    setActiveStartedAt(resolvedStartedAt);
    setActiveExpiresAt(resolvedExpiresAt);
    setActiveServerNow(resolvedServerNow);
    setCandidateName(activeSession.candidateName);
    setResumingSession(activeSession);
    setRoute('runner');
  };

  const handleDiscardSession = async () => {
    if (activeSession?.sessionId) {
      await discardServerSessionApi(activeSession.sessionId).catch(() => {});
    }
    clearActiveSession();
    setActiveSession(null);
  };

  const handleCompleteExam = async (attempt: ExamAttempt) => {
    setAttempts((prev) => [attempt, ...prev]);
    setActiveSession(null);
    setResumingSession(null);
    setActiveAttempt(attempt);
    setRoute('review');
    if (currentUser) {
      await refreshAttempts(currentUser);
    }
  };

  const handleSaveCustomExam = async (exam: Exam) => {
    setIsSavingExam(true);
    setBuilderError(null);
    try {
      const exists = Boolean(editingExam);
      if (exists) {
        await updateServerExam(exam);
      } else {
        await createServerExam(exam);
      }
      await refreshExams();
      setEditingExam(null);
      setRoute('catalog');
    } catch (err) {
      setBuilderError(
        err instanceof ApiError ? err.message : 'Unable to save assessment. Please try again.'
      );
    } finally {
      setIsSavingExam(false);
    }
  };

  const handleImportExams = async (imported: Exam[]) => {
    await importServerExams(imported);
    await refreshExams();
  };

  const handleDeleteCustomExam = async (examId: string) => {
    setGlobalError(null);
    try {
      await deleteServerExam(examId);
      await refreshExams();
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : 'Unable to delete assessment.'
      );
    }
  };

  const handleDeleteAttempt = async (attemptId: string) => {
    if (currentUser) {
      try {
        await deleteServerAttempt(attemptId);
      } catch (err) {
        setGlobalError(
          err instanceof ApiError ? err.message : 'Unable to delete attempt record.'
        );
        return;
      }
    }
    setAttempts((prev) => prev.filter((item) => item.id !== attemptId));
  };

  const handleRetake = (examId: string) => {
    const target = exams.find((e) => e.id === examId);
    if (target) {
      setSelectedExam(target);
      setRoute('briefing');
    } else {
      setRoute('catalog');
    }
  };

  if (route === 'runner' && selectedExam && activeConfig) {
    return (
      <ExamRunner
        exam={selectedExam}
        sessionId={activeSessionId}
        startedAt={activeStartedAt}
        expiresAt={activeExpiresAt}
        serverNow={activeServerNow}
        questions={activeQuestions}
        candidateName={candidateName || currentUser?.name || 'Candidate'}
        config={activeConfig}
        resumedSession={resumingSession}
        onComplete={handleCompleteExam}
        onExit={() => {
          setActiveSession(null);
          setResumingSession(null);
          setRoute('catalog');
          refreshActiveServerSessions(currentUser);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F9F7] text-slate-900 font-sans">
      <TopBar
        activeRoute={route}
        attemptCount={attempts.length}
        currentUser={currentUser}
        onNavigate={(target) => {
          setGlobalError(null);
          if (target === 'create') {
            setBuilderError(null);
            setEditingExam(null);
          }
          if (target === 'catalog') {
            refreshActiveServerSessions(currentUser);
            refreshExams();
          }
          if ((target === 'results' || target === 'account') && currentUser) {
            refreshAttempts(currentUser);
          }
          setRoute(target);
        }}
        onOpenSecurity={() => setShowSecurityModal(true)}
        onSignOut={handleSignOut}
      />

      {globalError && (
        <div className="max-w-6xl w-full mx-auto px-6 pt-6 print:hidden">
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-center justify-between gap-4 text-xs font-medium text-red-800"
          >
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {route === 'auth' && (
          <AuthView
            onAuthenticated={handleAuthenticated}
            onContinueAsGuest={() => {
              setGlobalError(null);
              setRoute('catalog');
            }}
          />
        )}

        {route === 'catalog' && (
          <ExamCatalog
            exams={exams}
            attempts={attempts}
            activeSession={activeSession}
            currentUser={currentUser}
            isLoading={isLoadingExams}
            onResumeSession={handleResumeSession}
            onDiscardSession={handleDiscardSession}
            onSelectExam={handleSelectExam}
            onEditExam={(exam) => {
              setBuilderError(null);
              setEditingExam(exam);
              setRoute('create');
            }}
            onDeleteExam={handleDeleteCustomExam}
            onImportExams={handleImportExams}
            onRotateEntryCode={handleRotateEntryCode}
            onToggleEntryRelease={handleToggleEntryRelease}
            onPublishResults={handlePublishResults}
            onCreateNew={() => {
              setBuilderError(null);
              setEditingExam(null);
              setRoute('create');
            }}
            onOpenAuth={() => setRoute('auth')}
          />
        )}

        {route === 'briefing' && selectedExam && (
          <ExamBriefing
            exam={selectedExam}
            currentUser={currentUser}
            initialCandidateName={candidateName || currentUser?.name || ''}
            institutionLevel={currentUser?.institutionLevel}
            errorMessage={briefingError}
            conflictingSession={conflictingSession}
            isStarting={isStartingExam}
            onBack={() => {
              setBriefingError(null);
              setConflictingSession(null);
              setRoute('catalog');
            }}
            onStart={handleStartExam}
            onResumeConflictingSession={handleResumeServerSession}
          />
        )}

        {route === 'review' && activeAttempt && (() => {
          const targetExam = exams.find((e) => e.id === activeAttempt.examId);
          const attemptsOnExam = attempts.filter((a) => a.examId === activeAttempt.examId).length;
          const isAuthorOrAdmin = Boolean(targetExam?.hasAnswerKey || currentUser?.role === 'institution');
          const limitReached = Boolean(
            targetExam &&
              !isAuthorOrAdmin &&
              typeof targetExam.maxAttempts === 'number' &&
              targetExam.maxAttempts >= 1 &&
              (targetExam.userAttemptsUsed ?? attemptsOnExam) >= targetExam.maxAttempts
          );
          const examClosed = Boolean(
            targetExam &&
              !isAuthorOrAdmin &&
              targetExam.availableUntil &&
              Date.now() > Date.parse(targetExam.availableUntil)
          );
          return (
            <ExamReview
              attempt={activeAttempt}
              currentUser={currentUser}
              canRetake={Boolean(targetExam && !limitReached && !examClosed)}
              gradingSystem={currentUser?.gradingSystem}
              institutionLevel={currentUser?.institutionLevel}
              onAttemptUpdated={(updated) => {
                setActiveAttempt(updated);
                setAttempts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
              }}
              onBackToCatalog={() => setRoute('catalog')}
              onRetake={handleRetake}
            />
          );
        })()}

        {route === 'results' && (
          <ResultsHistory
            attempts={attempts}
            currentUser={currentUser}
            onUserUpdated={(updatedUser) => setCurrentUser(updatedUser)}
            onViewAttempt={(attempt) => {
              setActiveAttempt(attempt);
              setRoute('review');
            }}
            onDeleteAttempt={handleDeleteAttempt}
            onBrowseExams={() => setRoute('catalog')}
          />
        )}

        {route === 'create' && (
          <ExamBuilder
            initialExam={editingExam}
            hasInstitution={Boolean(currentUser?.institutionId)}
            institutionName={currentUser?.institutionName}
            institutionLevel={currentUser?.institutionLevel}
            isSaving={isSavingExam}
            serverError={builderError}
            onSave={handleSaveCustomExam}
            onCancel={() => {
              setBuilderError(null);
              setEditingExam(null);
              setRoute('catalog');
            }}
          />
        )}

        {route === 'account' && currentUser && (
          <InstitutionPanel
            user={currentUser}
            onUserUpdated={async (updatedUser) => {
              setCurrentUser(updatedUser);
              await Promise.all([refreshExams(), refreshAttempts(updatedUser)]);
            }}
            onInspectAttemptId={(attemptId) => {
              const found = attempts.find((a) => a.id === attemptId);
              if (found) {
                setActiveAttempt(found);
                setRoute('review');
              }
            }}
            onOpenSecurity={() => setShowSecurityModal(true)}
            onSignOut={handleSignOut}
          />
        )}
      </main>

      {showSecurityModal && currentUser && (
        <AccountSecurityModal
          user={currentUser}
          onUserUpdated={(updatedUser) => setCurrentUser(updatedUser)}
          onClose={() => setShowSecurityModal(false)}
        />
      )}

      <footer className="border-t border-slate-200 bg-white print:hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-6 flex flex-col items-center text-center gap-3 sm:flex-row sm:items-center sm:justify-between sm:text-left text-xs text-slate-500">
          <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5">
            <span className="font-semibold text-slate-800">Acadex</span>
            <span className="hidden sm:inline text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>Computer-Based Examination System</span>
          </div>

          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center justify-center sm:justify-end gap-x-5 gap-y-2 font-medium text-slate-600"
          >
            <button
              type="button"
              onClick={() => {
                setGlobalError(null);
                refreshActiveServerSessions(currentUser);
                refreshExams();
                setRoute('catalog');
              }}
              className="py-1 sm:py-0 hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Exams
            </button>
            <button
              type="button"
              onClick={() => {
                setGlobalError(null);
                if (currentUser) refreshAttempts(currentUser);
                setRoute('results');
              }}
              className="py-1 sm:py-0 hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Results
            </button>
            {currentUser ? (
              <button
                type="button"
                onClick={() => {
                  setGlobalError(null);
                  refreshAttempts(currentUser);
                  setRoute('account');
                }}
                className="py-1 sm:py-0 hover:text-slate-900 transition-colors whitespace-nowrap"
              >
                {currentUser.role === 'institution' ? 'Institution' : 'Account'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setGlobalError(null);
                  setRoute('auth');
                }}
                className="py-1 sm:py-0 hover:text-slate-900 transition-colors whitespace-nowrap"
              >
                Sign In
              </button>
            )}
          </nav>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AcadexApp />
    </ErrorBoundary>
  );
}
