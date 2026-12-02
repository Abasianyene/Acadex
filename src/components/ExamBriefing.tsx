import { useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, Eye, Maximize2, ShieldCheck } from 'lucide-react';
import { Exam, ExamSessionConfig } from '../types/exam';
import { getTotalExamPoints } from '../utils/storage';

interface ExamBriefingProps {
  exam: Exam;
  initialCandidateName: string;
  onBack: () => void;
  onStart: (config: ExamSessionConfig) => void;
}

export function ExamBriefing({
  exam,
  initialCandidateName,
  onBack,
  onStart,
}: ExamBriefingProps) {
  const [candidateName, setCandidateName] = useState(initialCandidateName);
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [enableInstantCheck, setEnableInstantCheck] = useState(exam.mode === 'practice');
  const [tabSwitchDetection, setTabSwitchDetection] = useState(
    exam.mode === 'exam' ? (exam.tabSwitchDetection ?? true) : false
  );
  const [enterFullscreen, setEnterFullscreen] = useState(
    Boolean(exam.requireFullscreenPrompt)
  );

  const totalPoints = getTotalExamPoints(exam);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart({
      candidateName: candidateName.trim() || 'Candidate',
      shuffleQuestions,
      shuffleOptions,
      enableInstantCheck: exam.mode === 'practice' ? enableInstantCheck : false,
      tabSwitchDetection,
      enterFullscreen,
    });
  };

  return (
    <div className="max-w-3xl mx-auto px-6 py-10 space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Back to Assessments</span>
      </button>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-8 space-y-8"
      >
        <div className="space-y-3 pb-6 border-b border-slate-200">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <span>{exam.subject}</span>
            <span aria-hidden="true">·</span>
            <span>{exam.mode === 'exam' ? 'Timed Examination' : 'Practice Quiz'}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            {exam.title}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">{exam.description}</p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 py-2">
          <div>
            <div className="text-xs text-slate-500">Questions</div>
            <div className="mt-1 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {exam.questions.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Time Limit</div>
            <div className="mt-1 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {exam.durationMinutes} min
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Total Points</div>
            <div className="mt-1 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {totalPoints}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Passing Score</div>
            <div className="mt-1 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {exam.passingScore}%
            </div>
          </div>
        </div>

        <div className="space-y-5 pt-4 border-t border-slate-200">
          <div className="space-y-1.5">
            <label
              htmlFor="candidate-name"
              className="block text-xs font-semibold text-slate-700"
            >
              Candidate Name
            </label>
            <input
              id="candidate-name"
              type="text"
              value={candidateName}
              onChange={(e) => setCandidateName(e.target.value)}
              placeholder="Enter your full name (optional)"
              className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-brand-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
              />
              <span className="space-y-0.5">
                <span className="block text-xs font-semibold text-slate-900">
                  Shuffle Question Order
                </span>
                <span className="block text-xs text-slate-500">
                  Present items in a randomized sequence
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={shuffleOptions}
                onChange={(e) => setShuffleOptions(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
              />
              <span className="space-y-0.5">
                <span className="block text-xs font-semibold text-slate-900">
                  Shuffle Answer Choices
                </span>
                <span className="block text-xs text-slate-500">
                  Randomize option labels for multiple choice
                </span>
              </span>
            </label>

            {exam.mode === 'practice' && (
              <label className="sm:col-span-2 flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={enableInstantCheck}
                  onChange={(e) => setEnableInstantCheck(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                />
                <span className="space-y-0.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <CheckCircle2 className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                    Enable Instant &ldquo;Check Answer&rdquo; Feedback
                  </span>
                  <span className="block text-xs text-slate-500">
                    Verify your answer and read the explanation immediately on each question
                  </span>
                </span>
              </label>
            )}

            {exam.mode === 'exam' && (
              <>
                <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={tabSwitchDetection}
                    onChange={(e) => setTabSwitchDetection(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                  />
                  <span className="space-y-0.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <Eye className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      Tab-Switch Detection
                    </span>
                    <span className="block text-xs text-slate-500">
                      Warn and log when focus leaves the exam window
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={enterFullscreen}
                    onChange={(e) => setEnterFullscreen(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                  />
                  <span className="space-y-0.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <Maximize2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      Launch in Full-Screen
                    </span>
                    <span className="block text-xs text-slate-500">
                      Request distraction-free full-screen view on start
                    </span>
                  </span>
                </label>
              </>
            )}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 space-y-3 text-xs text-slate-600">
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Progress, flagged items, and remaining time auto-save continuously so accidental
              refreshes do not erase your work.
            </span>
          </div>
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Keyboard shortcuts: press <span className="font-mono text-slate-800">1–4</span> to
              select options, <span className="font-mono text-slate-800">← / →</span> to navigate,
              and <span className="font-mono text-slate-800">F</span> to flag for review.
            </span>
          </div>
        </div>

        <div className="pt-4 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors"
          >
            <span>Begin Assessment</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </div>
  );
}
