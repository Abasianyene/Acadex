import { useState } from 'react';
import { ArrowLeft, Check, Download, Plus, Trash2 } from 'lucide-react';
import type {
  AssessmentCategory,
  Exam,
  ExamMode,
  ExamVisibility,
  InstitutionLevel,
  Question,
  QuestionType,
  ResultReleaseMode,
} from '../types/exam';
import { getInstitutionProfile } from '../utils/institutionProfile';
import { exportExamAsJson } from '../utils/storage';

interface ExamBuilderProps {
  initialExam?: Exam | null;
  hasInstitution: boolean;
  institutionName?: string;
  institutionLevel?: InstitutionLevel;
  isSaving?: boolean;
  serverError?: string | null;
  onSave: (exam: Exam) => Promise<void> | void;
  onCancel: () => void;
}

function toDateTimeLocalInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function fromDateTimeLocalInput(val: string): string | undefined {
  if (!val.trim()) return undefined;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString();
}

function createEmptyQuestion(index: number): Question {
  return {
    id: `q-${Date.now()}-${index}`,
    type: 'single',
    topic: 'General',
    prompt: '',
    codeSnippet: '',
    options: [
      { id: 'a', text: '' },
      { id: 'b', text: '' },
      { id: 'c', text: '' },
      { id: 'd', text: '' },
    ],
    correctOptionIds: ['a'],
    acceptedAnswers: [''],
    modelAnswer: '',
    expectedKeywords: [],
    caseSensitive: false,
    allowPartialCredit: false,
    points: 2,
    explanation: '',
  };
}

export function ExamBuilder({
  initialExam,
  hasInstitution,
  institutionName,
  institutionLevel,
  isSaving = false,
  serverError = null,
  onSave,
  onCancel,
}: ExamBuilderProps) {
  const tierProfile = getInstitutionProfile(institutionLevel);
  const isTertiary = (institutionLevel ?? 'tertiary') === 'tertiary';

  const [title, setTitle] = useState(initialExam?.title ?? '');
  const [subject, setSubject] = useState(initialExam?.subject ?? '');
  const [courseCode, setCourseCode] = useState(initialExam?.courseCode ?? '');
  const [creditUnits, setCreditUnits] = useState(initialExam?.creditUnits ?? 3);
  const [classLevel, setClassLevel] = useState(initialExam?.classLevel ?? '');
  const [examTerm, setExamTerm] = useState(initialExam?.examTerm ?? '');
  const [assessmentCategory, setAssessmentCategory] = useState<AssessmentCategory>(
    initialExam?.assessmentCategory ?? 'exam'
  );
  const [description, setDescription] = useState(initialExam?.description ?? '');
  const [mode, setMode] = useState<ExamMode>(initialExam?.mode ?? 'exam');
  const [visibility, setVisibility] = useState<ExamVisibility>(
    initialExam?.visibility ?? (hasInstitution ? 'institution' : 'public')
  );
  const [durationMinutes, setDurationMinutes] = useState(initialExam?.durationMinutes ?? 15);
  const [passingScore, setPassingScore] = useState(
    initialExam?.passingScore ?? (institutionLevel === 'primary' || institutionLevel === 'secondary' ? 50 : 70)
  );
  const [requireFullscreenPrompt, setRequireFullscreenPrompt] = useState(
    initialExam?.requireFullscreenPrompt ?? false
  );
  const [requiresEntryCode, setRequiresEntryCode] = useState<boolean>(
    initialExam?.requiresEntryCode ?? (initialExam?.mode ? initialExam.mode === 'exam' : true)
  );
  const [entryCodeReleased, setEntryCodeReleased] = useState<boolean>(
    initialExam?.entryCodeReleased ?? true
  );
  const [entryCodeWindowMinutes, setEntryCodeWindowMinutes] = useState<number>(
    initialExam?.entryCodeWindowMinutes ?? 0
  );
  const [resultReleaseMode, setResultReleaseMode] = useState<ResultReleaseMode>(
    initialExam?.resultReleaseMode ?? 'immediate'
  );
  const [entryCodeTouched, setEntryCodeTouched] = useState(false);
  const [customEntryCode, setCustomEntryCode] = useState(initialExam?.entryCode ?? '');
  const [availableFrom, setAvailableFrom] = useState(
    toDateTimeLocalInput(initialExam?.availableFrom)
  );
  const [availableUntil, setAvailableUntil] = useState(
    toDateTimeLocalInput(initialExam?.availableUntil)
  );
  const [maxAttempts, setMaxAttempts] = useState<number>(initialExam?.maxAttempts ?? 0);
  const [questions, setQuestions] = useState<Question[]>(
    initialExam?.questions.length ? initialExam.questions : [createEmptyQuestion(1)]
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const updateQuestion = (index: number, patch: Partial<Question>) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  };

  const changeQuestionType = (index: number, nextType: QuestionType) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== index) return q;
        if (nextType === 'boolean') {
          return {
            ...q,
            type: 'boolean',
            options: [
              { id: 'true', text: 'True' },
              { id: 'false', text: 'False' },
            ],
            correctOptionIds: ['true'],
          };
        }
        if (nextType === 'short_answer') {
          return {
            ...q,
            type: 'short_answer',
            options: [],
            correctOptionIds: [],
            acceptedAnswers: q.acceptedAnswers?.length ? q.acceptedAnswers : [''],
          };
        }
        if (nextType === 'theory') {
          return {
            ...q,
            type: 'theory',
            options: [],
            correctOptionIds: [],
            modelAnswer: q.modelAnswer ?? '',
            expectedKeywords: q.expectedKeywords ?? [],
            points: q.points < 5 ? 5 : q.points,
          };
        }
        const options =
          q.type === 'boolean' || q.type === 'short_answer' || q.type === 'theory'
            ? [
                { id: 'a', text: '' },
                { id: 'b', text: '' },
                { id: 'c', text: '' },
                { id: 'd', text: '' },
              ]
            : q.options;
        const firstId = options[0]?.id ?? 'a';
        const validCorrect = q.correctOptionIds.filter((id) =>
          options.some((opt) => opt.id === id)
        );
        return {
          ...q,
          type: nextType,
          options,
          correctOptionIds:
            nextType === 'single'
              ? [validCorrect[0] ?? firstId]
              : validCorrect.length > 0
                ? validCorrect
                : [firstId],
        };
      })
    );
  };

  const toggleCorrectOption = (qIndex: number, optionId: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        if (q.type === 'multiple') {
          const exists = q.correctOptionIds.includes(optionId);
          const next = exists
            ? q.correctOptionIds.filter((id) => id !== optionId)
            : [...q.correctOptionIds, optionId];
          return { ...q, correctOptionIds: next.length > 0 ? next : [optionId] };
        }
        return { ...q, correctOptionIds: [optionId] };
      })
    );
  };

  const updateOptionText = (qIndex: number, optionId: string, text: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        return {
          ...q,
          options: q.options.map((opt) => (opt.id === optionId ? { ...opt, text } : opt)),
        };
      })
    );
  };

  const addOption = (qIndex: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex || q.options.length >= 6) return q;
        const nextId = String.fromCharCode(97 + q.options.length);
        return { ...q, options: [...q.options, { id: nextId, text: '' }] };
      })
    );
  };

  const removeOption = (qIndex: number, optionId: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex || q.options.length <= 2) return q;
        const remaining = q.options.filter((opt) => opt.id !== optionId);
        const remainingCorrect = q.correctOptionIds.filter((id) => id !== optionId);
        return {
          ...q,
          options: remaining,
          correctOptionIds:
            remainingCorrect.length > 0 ? remainingCorrect : [remaining[0].id],
        };
      })
    );
  };

  const buildValidatedExam = (): Exam | null => {
    if (!title.trim()) {
      setErrorMessage('Please enter an assessment title.');
      return null;
    }
    if (!subject.trim()) {
      setErrorMessage('Please specify a subject or course name.');
      return null;
    }

    const cleanedQuestions: Question[] = [];
    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i];
      if (!q.prompt.trim()) {
        setErrorMessage(`Question ${i + 1} requires a prompt.`);
        return null;
      }

      if (q.type === 'theory') {
        const cleanedModel = (q.modelAnswer ?? '').trim();
        if (!cleanedModel) {
          setErrorMessage(
            `Question ${i + 1} (Theory) requires a reference answer from the ${tierProfile.educatorSingular.toLowerCase()} for AI marking.`
          );
          return null;
        }
        const cleanedKeywords = (q.expectedKeywords ?? [])
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 20);
        cleanedQuestions.push({
          ...q,
          codeSnippet: q.codeSnippet?.trim() ? q.codeSnippet : undefined,
          options: [],
          correctOptionIds: [],
          acceptedAnswers: undefined,
          modelAnswer: cleanedModel,
          expectedKeywords: cleanedKeywords,
        });
      } else if (q.type === 'short_answer') {
        const cleanedAccepted = (q.acceptedAnswers ?? [])
          .map((item) => item.trim())
          .filter(Boolean);
        if (cleanedAccepted.length === 0) {
          setErrorMessage(
            `Question ${i + 1} requires at least one accepted short answer.`
          );
          return null;
        }
        cleanedQuestions.push({
          ...q,
          codeSnippet: q.codeSnippet?.trim() ? q.codeSnippet : undefined,
          options: [],
          correctOptionIds: [],
          acceptedAnswers: cleanedAccepted,
          modelAnswer: undefined,
          expectedKeywords: undefined,
        });
      } else {
        if (q.options.some((opt) => !opt.text.trim())) {
          setErrorMessage(`All answer options in Question ${i + 1} must have text.`);
          return null;
        }
        if (q.correctOptionIds.length === 0) {
          setErrorMessage(`Question ${i + 1} needs at least one correct answer.`);
          return null;
        }
        cleanedQuestions.push({
          ...q,
          codeSnippet: q.codeSnippet?.trim() ? q.codeSnippet : undefined,
          acceptedAnswers: undefined,
          modelAnswer: undefined,
          expectedKeywords: undefined,
        });
      }
    }

    const fromIso = fromDateTimeLocalInput(availableFrom);
    const untilIso = fromDateTimeLocalInput(availableUntil);
    if (fromIso && untilIso && Date.parse(untilIso) <= Date.parse(fromIso)) {
      setErrorMessage('Closing date and time must be later than the opening date and time.');
      return null;
    }

    setErrorMessage(null);
    return {
      id: initialExam?.id ?? `custom-${Date.now()}`,
      title: title.trim(),
      subject: subject.trim(),
      courseCode: courseCode.trim().toUpperCase() || undefined,
      creditUnits: Math.min(6, Math.max(1, Number(creditUnits) || 3)),
      classLevel: classLevel.trim() || undefined,
      examTerm: examTerm.trim() || undefined,
      assessmentCategory: mode === 'practice' ? 'practice' : assessmentCategory,
      description:
        description.trim() || `${subject.trim()} assessment authored in Acadex.`,
      mode,
      visibility: hasInstitution ? visibility : 'public',
      durationMinutes: Math.max(1, Number(durationMinutes) || 10),
      passingScore: Math.min(100, Math.max(1, Number(passingScore) || 70)),
      tabSwitchDetection: mode === 'exam',
      requireFullscreenPrompt: mode === 'exam' ? requireFullscreenPrompt : false,
      requiresEntryCode,
      entryCodeReleased: requiresEntryCode ? entryCodeReleased : true,
      entryCodeWindowMinutes:
        requiresEntryCode && entryCodeWindowMinutes >= 5 ? entryCodeWindowMinutes : undefined,
      resultReleaseMode,
      resultsPublished:
        resultReleaseMode === 'immediate'
          ? true
          : initialExam?.resultsPublished ?? false,
      entryCode:
        requiresEntryCode && customEntryCode.trim().length > 0
          ? customEntryCode.trim().toUpperCase()
          : undefined,
      availableFrom: fromIso,
      availableUntil: untilIso,
      maxAttempts: maxAttempts >= 1 ? Math.min(10, Math.floor(maxAttempts)) : undefined,
      questions: cleanedQuestions,
      isCustom: true,
      createdAt: initialExam?.createdAt ?? new Date().toISOString(),
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const built = buildValidatedExam();
    if (built) await onSave(built);
  };

  const handleExportJson = () => {
    const built = buildValidatedExam();
    if (built) exportExamAsJson(built);
  };

  const combinedError = errorMessage || serverError;

  return (
    <div className="max-w-4xl mx-auto px-6 py-10 space-y-8">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Assessments</span>
        </button>

        <button
          type="button"
          onClick={handleExportJson}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Export Exam</span>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-8">
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-1 pb-4 border-b border-slate-200">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {initialExam
                ? `Edit ${tierProfile.assessmentSingular}`
                : `Create ${tierProfile.assessmentSingular}`}
            </h1>
            <p className="text-sm text-slate-600">
              {hasInstitution
                ? `Configured for ${tierProfile.label} (${tierProfile.educatorSingular} · ${tierProfile.learnerPlural}).`
                : 'Configure timing, grading thresholds, code snippets, and question formats.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label htmlFor="exam-title" className="block text-xs font-semibold text-slate-700">
                {tierProfile.assessmentSingular} Title
              </label>
              <input
                id="exam-title"
                type="text"
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  institutionLevel === 'primary'
                    ? 'e.g., First Term Mathematics Assessment'
                    : institutionLevel === 'secondary'
                      ? 'e.g., SSS 2 Chemistry Terminal Examination'
                      : 'e.g., Operating Systems Midterm'
                }
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exam-subject" className="block text-xs font-semibold text-slate-700">
                {tierProfile.subjectLabel}
              </label>
              <input
                id="exam-subject"
                type="text"
                maxLength={80}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={
                  institutionLevel === 'primary'
                    ? 'e.g., Numeracy & Mathematics'
                    : institutionLevel === 'secondary'
                      ? 'e.g., Chemistry'
                      : 'e.g., Computer Science'
                }
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <div className="space-y-1.5">
              <label htmlFor="exam-course-code" className="block text-xs font-semibold text-slate-700">
                {tierProfile.codeFieldLabel}
              </label>
              <input
                id="exam-course-code"
                type="text"
                maxLength={24}
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value.toUpperCase())}
                placeholder={tierProfile.codeFieldPlaceholder}
                className="w-full h-10 px-3.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:normal-case placeholder:font-sans focus:outline-none focus:border-brand-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exam-class-level" className="block text-xs font-semibold text-slate-700">
                {tierProfile.classFieldLabel} (optional)
              </label>
              <input
                id="exam-class-level"
                type="text"
                maxLength={40}
                value={classLevel}
                onChange={(e) => setClassLevel(e.target.value)}
                placeholder={tierProfile.classFieldPlaceholder}
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exam-term" className="block text-xs font-semibold text-slate-700">
                {tierProfile.termFieldLabel} (optional)
              </label>
              <input
                id="exam-term"
                type="text"
                maxLength={40}
                value={examTerm}
                onChange={(e) => setExamTerm(e.target.value)}
                placeholder={tierProfile.termFieldPlaceholder}
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>
          </div>

          <div className={`grid grid-cols-1 ${isTertiary ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-5`}>
            <div className="space-y-1.5">
              <label htmlFor="exam-category" className="block text-xs font-semibold text-slate-700">
                Assessment Component
              </label>
              <select
                id="exam-category"
                value={assessmentCategory}
                onChange={(e) => setAssessmentCategory(e.target.value as AssessmentCategory)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              >
                <option value="exam">
                  {isTertiary ? 'Semester / Final Exam' : 'Terminal Examination'}
                </option>
                <option value="ca">Continuous Assessment (CA / Quiz)</option>
              </select>
            </div>

            {isTertiary && (
              <div className="space-y-1.5">
                <label htmlFor="exam-credit-units" className="block text-xs font-semibold text-slate-700">
                  Course Credit Units (for GPA compilation)
                </label>
                <select
                  id="exam-credit-units"
                  value={creditUnits}
                  onChange={(e) => setCreditUnits(Number(e.target.value))}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                >
                  {[1, 2, 3, 4, 5, 6].map((unit) => (
                    <option key={unit} value={unit}>
                      {unit} Credit Unit{unit === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="exam-desc" className="block text-xs font-semibold text-slate-700">
                Description
              </label>
              <input
                id="exam-desc"
                type="text"
                maxLength={600}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief overview of topics covered..."
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <div className="space-y-1.5">
              <label htmlFor="exam-mode" className="block text-xs font-semibold text-slate-700">
                Mode
              </label>
              <select
                id="exam-mode"
                value={mode}
                onChange={(e) => {
                  const nextMode = e.target.value as ExamMode;
                  setMode(nextMode);
                  if (!initialExam && !entryCodeTouched) {
                    setRequiresEntryCode(nextMode === 'exam');
                  }
                }}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              >
                <option value="exam">Timed Exam</option>
                <option value="practice">Practice Quiz</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="exam-duration"
                className="block text-xs font-semibold text-slate-700"
              >
                Duration (minutes)
              </label>
              <input
                id="exam-duration"
                type="number"
                min={1}
                max={180}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full h-10 px-3.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exam-pass" className="block text-xs font-semibold text-slate-700">
                Passing Score (%)
              </label>
              <input
                id="exam-pass"
                type="number"
                min={1}
                max={100}
                value={passingScore}
                onChange={(e) => setPassingScore(Number(e.target.value))}
                className="w-full h-10 px-3.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {hasInstitution && (
              <div className="space-y-1.5">
                <label
                  htmlFor="exam-visibility"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Access Scope
                </label>
                <select
                  id="exam-visibility"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as ExamVisibility)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                >
                  <option value="institution">
                    Private to {institutionName || 'Institution'} members
                  </option>
                  <option value="public">Public (visible to all Acadex users)</option>
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="exam-result-release"
                className="block text-xs font-semibold text-slate-700"
              >
                Result Release Policy
              </label>
              <select
                id="exam-result-release"
                value={resultReleaseMode}
                onChange={(e) => setResultReleaseMode(e.target.value as ResultReleaseMode)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              >
                <option value="immediate">
                  Immediate — Students see scores &amp; review right after submitting
                </option>
                <option value="after_review">
                  After Review (Draft) — Hold scores until {tierProfile.educatorSingular.toLowerCase()} or school publishes
                </option>
              </select>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
            <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={requiresEntryCode}
                onChange={(e) => {
                  setRequiresEntryCode(e.target.checked);
                  setEntryCodeTouched(true);
                }}
                className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
              />
              <span className="space-y-0.5">
                <span className="block font-semibold text-slate-900">
                  Require unique exam entry code before starting
                </span>
                <span className="block text-slate-600">
                  Only the {tierProfile.educatorSingular.toLowerCase()} and school administrator can view
                  the entry code until you release it right before the exam begins.
                </span>
              </span>
            </label>

            {requiresEntryCode && (
              <div className="space-y-3 pl-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="exam-custom-entry-code"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Entry Code (leave blank to auto-generate)
                    </label>
                    <input
                      id="exam-custom-entry-code"
                      type="text"
                      maxLength={24}
                      value={customEntryCode}
                      onChange={(e) => setCustomEntryCode(e.target.value.toUpperCase())}
                      placeholder="Auto-generated (e.g., EXM-4F8A-2C)"
                      className="w-full h-9 px-3 text-xs font-mono uppercase bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:normal-case placeholder:font-sans focus:outline-none focus:border-brand-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="exam-entry-window"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Auto-Expire After Release (optional)
                    </label>
                    <select
                      id="exam-entry-window"
                      value={entryCodeWindowMinutes}
                      onChange={(e) => setEntryCodeWindowMinutes(Number(e.target.value))}
                      className="w-full h-9 px-3 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                    >
                      <option value={0}>No expiry once released</option>
                      <option value={15}>15 minutes after release</option>
                      <option value={30}>30 minutes after release</option>
                      <option value={60}>60 minutes after release</option>
                      <option value={120}>2 hours after release</option>
                    </select>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!entryCodeReleased}
                    onChange={(e) => setEntryCodeReleased(!e.target.checked)}
                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                  />
                  <span>
                    Hold entry locked until I click Release right before exam start
                  </span>
                </label>
              </div>
            )}
          </div>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-slate-900">
                Schedule Window &amp; Attempt Limits
              </div>
              <p className="text-xs text-slate-600">
                Optionally restrict when {tierProfile.learnerPlural.toLowerCase()} can launch this{' '}
                {tierProfile.assessmentSingular.toLowerCase()} and cap total attempts per account.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="exam-available-from"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Opens At (optional)
                </label>
                <input
                  id="exam-available-from"
                  type="datetime-local"
                  value={availableFrom}
                  onChange={(e) => setAvailableFrom(e.target.value)}
                  className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="exam-available-until"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Closes At (optional)
                </label>
                <input
                  id="exam-available-until"
                  type="datetime-local"
                  value={availableUntil}
                  onChange={(e) => setAvailableUntil(e.target.value)}
                  className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="exam-max-attempts"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Attempt Limit
                </label>
                <select
                  id="exam-max-attempts"
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(Number(e.target.value))}
                  className="w-full h-9 px-3 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                >
                  <option value={0}>Unlimited attempts</option>
                  <option value={1}>1 attempt only (Single sitting)</option>
                  <option value={2}>2 attempts max</option>
                  <option value={3}>3 attempts max</option>
                  <option value={5}>5 attempts max</option>
                  <option value={10}>10 attempts max</option>
                </select>
              </div>
            </div>
          </div>

          {mode === 'exam' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 items-center">
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-800">Tab-switch detection:</span>{' '}
                Automatically enabled for all timed exams.
              </div>
              <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireFullscreenPrompt}
                  onChange={(e) => setRequireFullscreenPrompt(e.target.checked)}
                  className="rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                />
                <span>Default to full-screen exam launch</span>
              </label>
            </div>
          )}
        </section>

        <section className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-slate-900">
              Questions ({questions.length})
            </h2>
            <button
              type="button"
              onClick={() =>
                setQuestions((prev) => [...prev, createEmptyQuestion(prev.length + 1)])
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Question</span>
            </button>
          </div>

          {questions.map((question, qIndex) => (
            <article
              key={question.id}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  Question {String(qIndex + 1).padStart(2, '0')}
                </span>

                <div className="flex flex-wrap items-center gap-3">
                  <select
                    aria-label={`Question ${qIndex + 1} type`}
                    value={question.type}
                    onChange={(e) =>
                      changeQuestionType(qIndex, e.target.value as QuestionType)
                    }
                    className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-brand-600"
                  >
                    <option value="single">Single Choice</option>
                    <option value="multiple">Multiple Select</option>
                    <option value="boolean">True / False</option>
                    <option value="short_answer">Short Answer (Exact)</option>
                    <option value="theory">Theory / Essay (AI Graded)</option>
                  </select>

                  <input
                    type="text"
                    aria-label={`Question ${qIndex + 1} topic`}
                    value={question.topic}
                    onChange={(e) => updateQuestion(qIndex, { topic: e.target.value })}
                    placeholder="Topic"
                    className="h-8 w-32 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-brand-600"
                  />

                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor={`points-${question.id}`}
                      className="text-xs text-slate-500"
                    >
                      Pts
                    </label>
                    <input
                      id={`points-${question.id}`}
                      type="number"
                      min={1}
                      max={50}
                      value={question.points}
                      onChange={(e) =>
                        updateQuestion(qIndex, {
                          points: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                      className="h-8 w-14 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-brand-600"
                    />
                  </div>

                  {questions.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setQuestions((prev) => prev.filter((_, i) => i !== qIndex))
                      }
                      aria-label={`Remove Question ${qIndex + 1}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={`prompt-${question.id}`}
                  className="block text-xs font-semibold text-slate-700"
                >
                  Prompt
                </label>
                <textarea
                  id={`prompt-${question.id}`}
                  rows={2}
                  maxLength={1200}
                  value={question.prompt}
                  onChange={(e) => updateQuestion(qIndex, { prompt: e.target.value })}
                  placeholder="Write the question prompt..."
                  className="w-full p-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={`snippet-${question.id}`}
                  className="block text-xs font-semibold text-slate-700"
                >
                  Code or Formula Snippet (optional)
                </label>
                <textarea
                  id={`snippet-${question.id}`}
                  rows={2}
                  maxLength={2000}
                  value={question.codeSnippet ?? ''}
                  onChange={(e) => updateQuestion(qIndex, { codeSnippet: e.target.value })}
                  placeholder="e.g., T(n) = 2T(n / 2) + O(n)"
                  className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                />
              </div>

              {question.type === 'theory' ? (
                <div className="space-y-3.5 p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="space-y-1.5">
                    <label
                      htmlFor={`model-answer-${question.id}`}
                      className="block text-xs font-semibold text-slate-800"
                    >
                      {tierProfile.educatorSingular} Reference Answer (required for AI marking)
                    </label>
                    <textarea
                      id={`model-answer-${question.id}`}
                      rows={3}
                      maxLength={3000}
                      value={question.modelAnswer ?? ''}
                      onChange={(e) =>
                        updateQuestion(qIndex, { modelAnswer: e.target.value })
                      }
                      placeholder="Write the expected comprehensive answer that student theory responses will be compared against..."
                      className="w-full p-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor={`keywords-${question.id}`}
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Expected Keywords / Key Concepts (comma-separated, optional)
                    </label>
                    <input
                      id={`keywords-${question.id}`}
                      type="text"
                      value={(question.expectedKeywords ?? []).join(', ')}
                      onChange={(e) =>
                        updateQuestion(qIndex, {
                          expectedKeywords: e.target.value.split(','),
                        })
                      }
                      placeholder="e.g., context switch, PCB, ready queue, CPU scheduling"
                      className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                    />
                  </div>
                  <p className="text-xs text-slate-600">
                    AI checks student responses for keyword coverage and conceptual alignment with
                    your reference answer, awarding partial or full marks automatically.
                  </p>
                </div>
              ) : question.type === 'short_answer' ? (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor={`accepted-${question.id}`}
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Accepted Answers (comma-separated for multiple valid spellings)
                    </label>
                    <input
                      id={`accepted-${question.id}`}
                      type="text"
                      value={(question.acceptedAnswers ?? []).join(', ')}
                      onChange={(e) =>
                        updateQuestion(qIndex, {
                          acceptedAnswers: e.target.value.split(','),
                        })
                      }
                      placeholder="e.g., Floyd-Warshall, Floyd Warshall"
                      className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(question.caseSensitive)}
                      onChange={(e) =>
                        updateQuestion(qIndex, { caseSensitive: e.target.checked })
                      }
                      className="rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                    />
                    <span>Case-sensitive matching</span>
                  </label>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Options (click check to mark correct answer)
                    </span>
                    <div className="flex items-center gap-4">
                      {question.type === 'multiple' && (
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(question.allowPartialCredit)}
                            onChange={(e) =>
                              updateQuestion(qIndex, {
                                allowPartialCredit: e.target.checked,
                              })
                            }
                            className="rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                          />
                          <span>Partial credit</span>
                        </label>
                      )}
                      {question.type !== 'boolean' && question.options.length < 6 && (
                        <button
                          type="button"
                          onClick={() => addOption(qIndex)}
                          className="text-xs font-medium text-brand-700 hover:text-brand-800"
                        >
                          + Add option
                        </button>
                      )}
                    </div>
                  </div>

                  {question.options.map((opt, optIdx) => {
                    const isCorrect = question.correctOptionIds.includes(opt.id);
                    return (
                      <div key={opt.id} className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => toggleCorrectOption(qIndex, opt.id)}
                          aria-label={`Mark option ${optIdx + 1} as correct`}
                          aria-pressed={isCorrect}
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                            isCorrect
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-300 text-slate-400 hover:border-slate-400'
                          }`}
                        >
                          <Check className="w-4 h-4" aria-hidden="true" />
                        </button>

                        <input
                          type="text"
                          maxLength={400}
                          value={opt.text}
                          disabled={question.type === 'boolean'}
                          onChange={(e) => updateOptionText(qIndex, opt.id, e.target.value)}
                          placeholder={`Option ${optIdx + 1}`}
                          className="flex-1 h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 disabled:bg-slate-50 focus:outline-none focus:border-brand-600"
                        />

                        {question.type !== 'boolean' && question.options.length > 2 && (
                          <button
                            type="button"
                            onClick={() => removeOption(qIndex, opt.id)}
                            aria-label={`Remove option ${optIdx + 1}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor={`exp-${question.id}`}
                  className="block text-xs font-semibold text-slate-700"
                >
                  Explanation (shown in check-answer and post-exam review)
                </label>
                <input
                  id={`exp-${question.id}`}
                  type="text"
                  maxLength={1000}
                  value={question.explanation}
                  onChange={(e) => updateQuestion(qIndex, { explanation: e.target.value })}
                  placeholder="Optional rationale for the correct answer..."
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                />
              </div>
            </article>
          ))}
        </section>

        {combinedError && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800"
          >
            {combinedError}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="px-5 py-2.5 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-60 transition-colors"
          >
            {isSaving
              ? 'Saving...'
              : initialExam
                ? 'Save Changes'
                : 'Save Assessment'}
          </button>
        </div>
      </form>
    </div>
  );
}
