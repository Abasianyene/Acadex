import { useCallback, useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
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
  UserAccount,
} from './types/exam';
import {
  ApiError,
  createServerExam,
  deleteServerAttempt,
  deleteServerExam,
  fetchExams,
  fetchServerAttempts,
  importServerExams,
  logoutAccount,
  restoreSessionApi,
  rotateExamEntryCodeApi,
  startServerExamSession,
  updateServerExam,
} from './utils/api';
import {
  clearActiveSession,
  loadActiveSession,
  loadCandidateName,
  saveCandidateName,
} from './utils/storage';

function AcadexApp() {
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [exams, setExams] = useState<Exam[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [isLoadingExams, setIsLoadingExams] = useState(true);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [briefingError, setBriefingError] = useState<string | null>(null);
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
  const [activeQuestions, setActiveQuestions] = useState<Question[]>([]);
  const [activeConfig, setActiveConfig] = useState<ExamSessionConfig | null>(null);
  const [resumingSession, setResumingSession] = useState<ActiveExamSession | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<ExamAttempt | null>(null);
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [freshRecoveryKey, setFreshRecoveryKey] = useState<string | null>(null);
  const [copiedRecoveryKey, setCopiedRecoveryKey] = useState(false);

  const refreshExams = useCallback(async () => {
    setIsLoadingExams(true);
    try {
      const list = await fetchExams();
      setExams(list);
      setGlobalError(null);
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : 'Unable to load assessments from server.'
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
        await Promise.all([refreshExams(), refreshAttempts(restored.user)]);
      } else {
        await refreshExams();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshExams, refreshAttempts]);

  const handleAuthenticated = async (user: UserAccount, recoveryKey?: string) => {
    setCurrentUser(user);
    setCandidateName(user.name);
    saveCandidateName(user.name);
    setGlobalError(null);
    if (recoveryKey) {
      setFreshRecoveryKey(recoveryKey);
      setCopiedRecoveryKey(false);
    }
    setRoute('catalog');
    await Promise.all([refreshExams(), refreshAttempts(user)]);
  };

  const handleSignOut = async () => {
    await logoutAccount();
    setCurrentUser(null);
    setAttempts([]);
    setSelectedExam(null);
    setEditingExam(null);
    setFreshRecoveryKey(null);
    setShowSecurityModal(false);
    setRoute('auth');
    await refreshExams();
  };

  const handleSelectExam = (exam: Exam) => {
    setGlobalError(null);
    setBriefingError(null);
    setSelectedExam(exam);
    setRoute('briefing');
  };

  const handleStartExam = async (config: ExamSessionConfig) => {
    if (!selectedExam) return;
    setGlobalError(null);
    setBriefingError(null);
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
      setSelectedExam(started.exam);
      setActiveConfig(config);
      setActiveQuestions(started.questions);
      setRoute('runner');
    } catch (err) {
      setBriefingError(
        err instanceof ApiError ? err.message : 'Unable to start exam session.'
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

  const handleResumeSession = async () => {
    if (!activeSession) return;
    setGlobalError(null);
    let sessionIdToUse = activeSession.sessionId || '';
    if (!sessionIdToUse) {
      if (activeSession.examSnapshot.requiresEntryCode) {
        setSelectedExam(activeSession.examSnapshot);
        setBriefingError('Please re-enter the exam entry code to resume this protected session.');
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
      } catch {
        sessionIdToUse = '';
      }
    }
    setSelectedExam(activeSession.examSnapshot);
    setActiveQuestions(activeSession.questions);
    setActiveConfig(activeSession.config);
    setActiveSessionId(sessionIdToUse);
    setActiveStartedAt(activeSession.startedAt);
    setCandidateName(activeSession.candidateName);
    setResumingSession(activeSession);
    setRoute('runner');
  };

  const handleDiscardSession = () => {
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
        questions={activeQuestions}
        candidateName={candidateName || currentUser?.name || 'Candidate'}
        config={activeConfig}
        resumedSession={resumingSession}
        onComplete={handleCompleteExam}
        onExit={() => {
          setActiveSession(null);
          setResumingSession(null);
          setRoute('catalog');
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
            setActiveSession(loadActiveSession());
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

      {freshRecoveryKey && currentUser && (
        <div className="max-w-6xl w-full mx-auto px-6 pt-6 print:hidden">
          <div
            role="status"
            className="p-4 rounded-xl bg-brand-50 border border-brand-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-brand-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold text-slate-900">
                  Save your Personal Recovery Key:{' '}
                  <span className="font-mono tracking-wider text-brand-900 select-all">
                    {freshRecoveryKey}
                  </span>
                </div>
                <p className="text-slate-600">
                  This key is shown once. Keep it safe to reset your password if you forget it.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(freshRecoveryKey);
                    setCopiedRecoveryKey(true);
                  } catch {
                    // Clipboard unavailable
                  }
                }}
                className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                {copiedRecoveryKey ? 'Copied' : 'Copy Key'}
              </button>
              <button
                type="button"
                onClick={() => setFreshRecoveryKey(null)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-4"
              >
                I saved it
              </button>
            </div>
          </div>
        </div>
      )}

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
            initialCandidateName={candidateName || currentUser?.name || ''}
            institutionLevel={currentUser?.institutionLevel}
            errorMessage={briefingError}
            isStarting={isStartingExam}
            onBack={() => {
              setBriefingError(null);
              setRoute('catalog');
            }}
            onStart={handleStartExam}
          />
        )}

        {route === 'review' && activeAttempt && (
          <ExamReview
            attempt={activeAttempt}
            currentUser={currentUser}
            gradingSystem={currentUser?.gradingSystem}
            institutionLevel={currentUser?.institutionLevel}
            onAttemptUpdated={(updated) => {
              setActiveAttempt(updated);
              setAttempts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
            }}
            onBackToCatalog={() => setRoute('catalog')}
            onRetake={handleRetake}
          />
        )}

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
          initialRecoveryKey={freshRecoveryKey}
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
                setActiveSession(loadActiveSession());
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
