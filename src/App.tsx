import { useState } from 'react';
import { ExamBriefing } from './components/ExamBriefing';
import { ExamBuilder } from './components/ExamBuilder';
import { ExamCatalog } from './components/ExamCatalog';
import { ExamReview } from './components/ExamReview';
import { ExamRunner } from './components/ExamRunner';
import { ResultsHistory } from './components/ResultsHistory';
import { AppRoute, TopBar } from './components/TopBar';
import { SEED_EXAMS } from './data/seedExams';
import {
  ActiveExamSession,
  Exam,
  ExamAttempt,
  ExamSessionConfig,
  Question,
  WorkspaceRole,
} from './types/exam';
import {
  clearActiveSession,
  deleteAttempt,
  loadActiveSession,
  loadAttempts,
  loadCandidateName,
  loadCustomExams,
  loadWorkspaceRole,
  prepareExamQuestions,
  saveAttempt,
  saveCandidateName,
  saveCustomExams,
  saveWorkspaceRole,
} from './utils/storage';

export default function App() {
  const [customExams, setCustomExams] = useState<Exam[]>(() => loadCustomExams());
  const [attempts, setAttempts] = useState<ExamAttempt[]>(() => loadAttempts());
  const [candidateName, setCandidateName] = useState<string>(() => loadCandidateName());
  const [workspaceRole, setWorkspaceRole] = useState<WorkspaceRole>(() => loadWorkspaceRole());
  const [activeSession, setActiveSession] = useState<ActiveExamSession | null>(() =>
    loadActiveSession()
  );

  const [route, setRoute] = useState<AppRoute>('catalog');
  const [selectedExam, setSelectedExam] = useState<Exam | null>(null);
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<Question[]>([]);
  const [activeConfig, setActiveConfig] = useState<ExamSessionConfig | null>(null);
  const [resumingSession, setResumingSession] = useState<ActiveExamSession | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<ExamAttempt | null>(null);

  const allExams = [...customExams, ...SEED_EXAMS];

  const handleSelectExam = (exam: Exam) => {
    setSelectedExam(exam);
    setRoute('briefing');
  };

  const handleStartExam = (config: ExamSessionConfig) => {
    if (!selectedExam) return;
    setCandidateName(config.candidateName);
    saveCandidateName(config.candidateName);
    setResumingSession(null);
    setActiveConfig(config);
    setActiveQuestions(prepareExamQuestions(selectedExam, config));
    setRoute('runner');
  };

  const handleResumeSession = () => {
    if (!activeSession) return;
    setSelectedExam(activeSession.examSnapshot);
    setActiveQuestions(activeSession.questions);
    setActiveConfig(activeSession.config);
    setCandidateName(activeSession.candidateName);
    setResumingSession(activeSession);
    setRoute('runner');
  };

  const handleDiscardSession = () => {
    clearActiveSession();
    setActiveSession(null);
  };

  const handleCompleteExam = (attempt: ExamAttempt) => {
    const updated = saveAttempt(attempt);
    setAttempts(updated);
    setActiveSession(null);
    setResumingSession(null);
    setActiveAttempt(attempt);
    setRoute('review');
  };

  const handleSaveCustomExam = (exam: Exam) => {
    const exists = customExams.some((item) => item.id === exam.id);
    const next = exists
      ? customExams.map((item) => (item.id === exam.id ? exam : item))
      : [exam, ...customExams];
    setCustomExams(next);
    saveCustomExams(next);
    setEditingExam(null);
    setRoute('catalog');
  };

  const handleImportExams = (imported: Exam[]) => {
    const next = [...imported, ...customExams];
    setCustomExams(next);
    saveCustomExams(next);
  };

  const handleDeleteCustomExam = (examId: string) => {
    const next = customExams.filter((item) => item.id !== examId);
    setCustomExams(next);
    saveCustomExams(next);
  };

  const handleRetake = (examId: string) => {
    const target = allExams.find((e) => e.id === examId);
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
        questions={activeQuestions}
        candidateName={candidateName || 'Candidate'}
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
        onNavigate={(target) => {
          if (target === 'create') setEditingExam(null);
          if (target === 'catalog') setActiveSession(loadActiveSession());
          setRoute(target);
        }}
      />

      <main className="flex-1">
        {route === 'catalog' && (
          <ExamCatalog
            exams={allExams}
            attempts={attempts}
            activeSession={activeSession}
            workspaceRole={workspaceRole}
            onChangeWorkspaceRole={(role) => {
              setWorkspaceRole(role);
              saveWorkspaceRole(role);
            }}
            onResumeSession={handleResumeSession}
            onDiscardSession={handleDiscardSession}
            onSelectExam={handleSelectExam}
            onEditExam={(exam) => {
              setEditingExam(exam);
              setRoute('create');
            }}
            onDeleteExam={handleDeleteCustomExam}
            onImportExams={handleImportExams}
            onCreateNew={() => {
              setEditingExam(null);
              setRoute('create');
            }}
          />
        )}

        {route === 'briefing' && selectedExam && (
          <ExamBriefing
            exam={selectedExam}
            initialCandidateName={candidateName}
            onBack={() => setRoute('catalog')}
            onStart={handleStartExam}
          />
        )}

        {route === 'review' && activeAttempt && (
          <ExamReview
            attempt={activeAttempt}
            onBackToCatalog={() => setRoute('catalog')}
            onRetake={handleRetake}
          />
        )}

        {route === 'results' && (
          <ResultsHistory
            attempts={attempts}
            onViewAttempt={(attempt) => {
              setActiveAttempt(attempt);
              setRoute('review');
            }}
            onDeleteAttempt={(attemptId) => {
              setAttempts(deleteAttempt(attemptId));
            }}
            onBrowseExams={() => setRoute('catalog')}
          />
        )}

        {route === 'create' && (
          <ExamBuilder
            initialExam={editingExam}
            onSave={handleSaveCustomExam}
            onCancel={() => {
              setEditingExam(null);
              setRoute('catalog');
            }}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white print:hidden">
        <div className="max-w-6xl mx-auto px-6 py-5 flex items-center justify-between text-xs text-slate-500">
          <span>Acadex</span>
          <span>Computer-Based Examination System</span>
        </div>
      </footer>
    </div>
  );
}
