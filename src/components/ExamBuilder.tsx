import { useState } from 'react';
import { ArrowLeft, Check, Download, Plus, Trash2 } from 'lucide-react';
import { Exam, ExamMode, Question, QuestionType } from '../types/exam';
import { exportExamAsJson } from '../utils/storage';

interface ExamBuilderProps {
  initialExam?: Exam | null;
  onSave: (exam: Exam) => void;
  onCancel: () => void;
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
    caseSensitive: false,
    allowPartialCredit: false,
    points: 2,
    explanation: '',
  };
}

export function ExamBuilder({ initialExam, onSave, onCancel }: ExamBuilderProps) {
  const [title, setTitle] = useState(initialExam?.title ?? '');
  const [subject, setSubject] = useState(initialExam?.subject ?? '');
  const [description, setDescription] = useState(initialExam?.description ?? '');
  const [mode, setMode] = useState<ExamMode>(initialExam?.mode ?? 'exam');
  const [durationMinutes, setDurationMinutes] = useState(initialExam?.durationMinutes ?? 15);
  const [passingScore, setPassingScore] = useState(initialExam?.passingScore ?? 70);
  const [tabSwitchDetection, setTabSwitchDetection] = useState(
    initialExam?.tabSwitchDetection ?? true
  );
  const [requireFullscreenPrompt, setRequireFullscreenPrompt] = useState(
    initialExam?.requireFullscreenPrompt ?? false
  );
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
        const options =
          q.type === 'boolean' || q.type === 'short_answer'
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

      if (q.type === 'short_answer') {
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
        });
      }
    }

    setErrorMessage(null);
    return {
      id: initialExam?.id ?? `custom-${Date.now()}`,
      title: title.trim(),
      subject: subject.trim(),
      description:
        description.trim() || `${subject.trim()} assessment authored in Acadex.`,
      mode,
      durationMinutes: Math.max(1, Number(durationMinutes) || 10),
      passingScore: Math.min(100, Math.max(1, Number(passingScore) || 70)),
      tabSwitchDetection: mode === 'exam' ? tabSwitchDetection : false,
      requireFullscreenPrompt: mode === 'exam' ? requireFullscreenPrompt : false,
      questions: cleanedQuestions,
      isCustom: true,
      createdAt: initialExam?.createdAt ?? new Date().toISOString(),
    };
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const built = buildValidatedExam();
    if (built) onSave(built);
  };

  const handleExportJson = () => {
    const built = buildValidatedExam();
    if (built) exportExamAsJson(built);
  };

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
              {initialExam ? 'Edit Assessment' : 'Create Assessment'}
            </h1>
            <p className="text-sm text-slate-600">
              Configure timing, grading thresholds, code snippets, and question formats.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label htmlFor="exam-title" className="block text-xs font-semibold text-slate-700">
                Assessment Title
              </label>
              <input
                id="exam-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Operating Systems Midterm"
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exam-subject" className="block text-xs font-semibold text-slate-700">
                Subject
              </label>
              <input
                id="exam-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g., Computer Science"
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="exam-desc" className="block text-xs font-semibold text-slate-700">
              Description
            </label>
            <textarea
              id="exam-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief overview of topics covered..."
              className="w-full p-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <div className="space-y-1.5">
              <label htmlFor="exam-mode" className="block text-xs font-semibold text-slate-700">
                Mode
              </label>
              <select
                id="exam-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as ExamMode)}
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

          {mode === 'exam' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tabSwitchDetection}
                  onChange={(e) => setTabSwitchDetection(e.target.checked)}
                  className="rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                />
                <span>Enable tab-switch detection by default</span>
              </label>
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
                    <option value="short_answer">Short Answer</option>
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
                      max={20}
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
                  value={question.codeSnippet ?? ''}
                  onChange={(e) => updateQuestion(qIndex, { codeSnippet: e.target.value })}
                  placeholder="e.g., T(n) = 2T(n / 2) + O(n)"
                  className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                />
              </div>

              {question.type === 'short_answer' ? (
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
                  value={question.explanation}
                  onChange={(e) => updateQuestion(qIndex, { explanation: e.target.value })}
                  placeholder="Optional rationale for the correct answer..."
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
                />
              </div>
            </article>
          ))}
        </section>

        {errorMessage && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800"
          >
            {errorMessage}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-5 py-2.5 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
          >
            {initialExam ? 'Save Changes' : 'Save Assessment'}
          </button>
        </div>
      </form>
    </div>
  );
}
