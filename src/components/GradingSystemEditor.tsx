import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Plus, RotateCcw, Sliders, Trash2, X } from 'lucide-react';
import type { CustomGradingSystem, GradingBand, UserAccount } from '../types/exam';
import {
  ApiError,
  updateInstitutionGradingApi,
  updateTeacherGradingApi,
} from '../utils/api';
import {
  cloneGradingSystem,
  evaluateWithGradingSystem,
  getDefaultGradingSystem,
  getInstitutionProfile,
  GRADING_SYSTEM_PRESETS,
} from '../utils/institutionProfile';

interface GradingSystemEditorProps {
  user: UserAccount;
  initialSystem?: CustomGradingSystem;
  isCustomOverride?: boolean;
  onSaved: (updatedUser: UserAccount, savedSystem: CustomGradingSystem) => void;
  onClose?: () => void;
}

export function GradingSystemEditor({
  user,
  initialSystem,
  isCustomOverride = false,
  onSaved,
  onClose,
}: GradingSystemEditorProps) {
  const isInstitutionAdmin = user.role === 'institution';
  const tierProfile = getInstitutionProfile(user.institutionLevel);

  const startingSystem = useMemo(() => {
    if (initialSystem) return cloneGradingSystem(initialSystem);
    if (user.gradingSystem) return cloneGradingSystem(user.gradingSystem);
    return getDefaultGradingSystem(user.institutionLevel ?? 'tertiary');
  }, [initialSystem, user.gradingSystem, user.institutionLevel]);

  const [draft, setDraft] = useState<CustomGradingSystem>(startingSystem);
  const [selectedPreset, setSelectedPreset] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    setDraft(startingSystem);
  }, [startingSystem]);

  const sortedBands = useMemo(() => {
    return [...draft.bands].sort((a, b) => b.minScore - a.minScore);
  }, [draft.bands]);

  const updateBand = (index: number, patch: Partial<GradingBand>) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setDraft((prev) => ({
      ...prev,
      bands: prev.bands.map((band, i) => (i === index ? { ...band, ...patch } : band)),
    }));
  };

  const addBand = () => {
    if (draft.bands.length >= 15) {
      setErrorMessage('Maximum of 15 grade bands allowed.');
      return;
    }
    setErrorMessage(null);
    const existingMins = new Set(draft.bands.map((b) => Math.round(b.minScore)));
    let candidateMin = 50;
    while (existingMins.has(candidateMin) && candidateMin > 1) {
      candidateMin -= 5;
    }
    while (existingMins.has(candidateMin) && candidateMin < 99) {
      candidateMin += 1;
    }
    setDraft((prev) => ({
      ...prev,
      bands: [
        ...prev.bands,
        {
          minScore: candidateMin,
          grade: 'B+',
          gradePoint: prev.useGpa ? 3.5 : 3,
          remark: 'Merit',
          isPassing: true,
        },
      ],
    }));
  };

  const removeBand = (index: number) => {
    if (draft.bands.length <= 2) {
      setErrorMessage('At least 2 grade bands are required.');
      return;
    }
    setErrorMessage(null);
    setDraft((prev) => ({
      ...prev,
      bands: prev.bands.filter((_, i) => i !== index),
    }));
  };

  const handleApplyPreset = (presetId: string) => {
    setSelectedPreset(presetId);
    const preset = GRADING_SYSTEM_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setDraft(cloneGradingSystem(preset.system));
  };

  const validateClientDraft = (system: CustomGradingSystem): string | null => {
    if (!system.name.trim() || system.name.trim().length < 2) {
      return 'Grading system name must be at least 2 characters.';
    }
    if (system.bands.length < 2) {
      return 'At least 2 grade bands are required.';
    }
    const mins = new Set<number>();
    let hasZeroFloor = false;
    for (let i = 0; i < system.bands.length; i += 1) {
      const b = system.bands[i];
      if (!Number.isFinite(b.minScore) || b.minScore < 0 || b.minScore > 100) {
        return `Band ${i + 1}: minimum score must be between 0 and 100.`;
      }
      const rounded = Math.round(b.minScore);
      if (mins.has(rounded)) {
        return `Duplicate threshold (${rounded}%). Each grade band needs a unique minimum score.`;
      }
      mins.add(rounded);
      if (rounded === 0) hasZeroFloor = true;
      if (!b.grade.trim()) {
        return `Band ${i + 1}: grade label cannot be empty.`;
      }
      if (!Number.isFinite(b.gradePoint) || b.gradePoint < 0 || b.gradePoint > 100) {
        return `Band ${i + 1}: grade point must be between 0 and 100.`;
      }
    }
    if (!hasZeroFloor) {
      return 'Your lowest grade band must start at 0% so every score receives a grade.';
    }
    return null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const caWeight = Math.max(
      0,
      Math.min(90, Math.round(Number(draft.caWeightPercent ?? 30)))
    );
    const normalized: CustomGradingSystem = {
      ...draft,
      name: draft.name.trim(),
      standingPassLabel: draft.standingPassLabel.trim() || 'Passed',
      standingFlagLabel: draft.standingFlagLabel.trim() || 'Review Required',
      gpaScaleMax: Math.max(1, Math.min(100, Number(draft.gpaScaleMax) || 5)),
      caWeightPercent: caWeight,
      examWeightPercent: 100 - caWeight,
      combineCaAndExamBySubject: draft.combineCaAndExamBySubject ?? true,
      bands: [...draft.bands]
        .map((b) => ({
          minScore: Math.round(Number(b.minScore) || 0),
          grade: b.grade.trim(),
          gradePoint: Math.round((Number(b.gradePoint) || 0) * 100) / 100,
          remark: b.remark.trim() || b.grade.trim(),
          isPassing: Boolean(b.isPassing),
        }))
        .sort((a, b) => b.minScore - a.minScore),
    };

    const validationError = validateClientDraft(normalized);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSaving(true);
    try {
      if (isInstitutionAdmin) {
        const res = await updateInstitutionGradingApi({ gradingSystem: normalized });
        setDraft(cloneGradingSystem(res.gradingSystem));
        setStatusMessage('Saved school-wide grading standard.');
        onSaved(res.user, res.gradingSystem);
      } else {
        const res = await updateTeacherGradingApi({ gradingSystem: normalized });
        setDraft(cloneGradingSystem(res.gradingSystem));
        setStatusMessage(
          user.institutionId
            ? 'Saved custom grading scale for your classes and result compilation.'
            : 'Saved custom grading scale for your assessments.'
        );
        onSaved(res.user, res.gradingSystem);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to save grading system.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSaving(true);
    try {
      if (isInstitutionAdmin) {
        const res = await updateInstitutionGradingApi({ resetToDefault: true });
        setDraft(cloneGradingSystem(res.gradingSystem));
        setStatusMessage(`Reset to ${tierProfile.label} default grading scale.`);
        onSaved(res.user, res.gradingSystem);
      } else {
        const res = await updateTeacherGradingApi({ resetToSchoolDefault: true });
        setDraft(cloneGradingSystem(res.gradingSystem));
        setStatusMessage(
          user.institutionId
            ? 'Reverted to your institution’s grading standard.'
            : 'Reset to default 5.00 GPA grading scale.'
        );
        onSaved(res.user, res.gradingSystem);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to reset grading system.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const sampleScores = [85, 72, 63, 54, 46, 32];

  return (
    <form
      onSubmit={handleSave}
      className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-brand-700">
            <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {isInstitutionAdmin
                ? 'School-Wide Grading Standard'
                : user.institutionId
                  ? `${tierProfile.educatorSingular} Grading Configuration`
                  : 'Teacher Grading Configuration'}
            </span>
            {isCustomOverride && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-600">Customized</span>
              </>
            )}
          </div>
          <h3 className="text-lg font-bold text-slate-900">Customize Grading System</h3>
          <p className="text-xs text-slate-600">
            {isInstitutionAdmin
              ? `Define exact score boundaries, letter grades, grade points, and remarks used across ${
                  user.institutionName || 'your school'
                } broadsheets and CSV exports.`
              : user.institutionId
                ? `Tailor your course grading thresholds or keep the default standard set by ${
                    user.institutionName || 'your school'
                  }.`
                : 'Define score thresholds, letter grades, GPA weights, and remarks for your examination reports.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isSaving}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {isInstitutionAdmin
                ? `Reset (${tierProfile.shortLabel} Default)`
                : user.institutionId
                  ? 'Use School Standard'
                  : 'Reset Default'}
            </span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close grading customizer"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-center gap-2.5 text-xs font-medium text-red-800"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs font-medium text-emerald-900"
        >
          <Check className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label htmlFor="grading-preset" className="block text-xs font-semibold text-slate-700">
            Load Standard Template (optional)
          </label>
          <select
            id="grading-preset"
            value={selectedPreset}
            onChange={(e) => handleApplyPreset(e.target.value)}
            className="w-full h-10 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600"
          >
            <option value="">Choose a school preset to start from...</option>
            {GRADING_SYSTEM_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label} — {preset.description}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="grading-name" className="block text-xs font-semibold text-slate-700">
            Grading Standard Name
          </label>
          <input
            id="grading-name"
            type="text"
            required
            maxLength={80}
            value={draft.name}
            onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="e.g., School 4.00 GPA Standard"
            className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.useGpa}
            onChange={(e) => setDraft((prev) => ({ ...prev, useGpa: e.target.checked }))}
            className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
          />
          <span className="text-xs">
            <span className="block font-semibold text-slate-900">Credit-Weighted GPA</span>
            <span className="text-slate-500">Calculate TCU, TGP &amp; GPA columns</span>
          </span>
        </label>

        {draft.useGpa && (
          <div className="space-y-1">
            <label htmlFor="gpa-scale-max" className="block text-xs font-semibold text-slate-700">
              Max GPA Scale
            </label>
            <input
              id="gpa-scale-max"
              type="number"
              min={1}
              max={100}
              step={0.1}
              value={draft.gpaScaleMax}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  gpaScaleMax: Math.max(1, Math.min(100, Number(e.target.value) || 5)),
                }))
              }
              className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
            />
          </div>
        )}

        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.showClassPosition}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, showClassPosition: e.target.checked }))
            }
            className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
          />
          <span className="text-xs">
            <span className="block font-semibold text-slate-900">Show Class Position</span>
            <span className="text-slate-500">Display 1st, 2nd, 3rd ranking</span>
          </span>
        </label>

        <div className="space-y-1">
          <label htmlFor="standing-pass" className="block text-xs font-semibold text-slate-700">
            Pass Standing Label
          </label>
          <input
            id="standing-pass"
            type="text"
            maxLength={40}
            value={draft.standingPassLabel}
            onChange={(e) => setDraft((prev) => ({ ...prev, standingPassLabel: e.target.value }))}
            placeholder="e.g., Promoted"
            className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="standing-flag" className="block text-xs font-semibold text-slate-700">
            Carryover / Fail Standing Label
          </label>
          <input
            id="standing-flag"
            type="text"
            maxLength={40}
            value={draft.standingFlagLabel}
            onChange={(e) => setDraft((prev) => ({ ...prev, standingFlagLabel: e.target.value }))}
            placeholder="e.g., Carryover"
            className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
          />
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer sm:col-span-2">
          <input
            type="checkbox"
            checked={draft.combineCaAndExamBySubject ?? true}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, combineCaAndExamBySubject: e.target.checked }))
            }
            className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
          />
          <span className="text-xs">
            <span className="block font-semibold text-slate-900">
              Weight CA &amp; Exam by Subject / Course
            </span>
            <span className="text-slate-500">
              Combine Continuous Assessment and Exam scores under the same course code or subject
              using the weights below.
            </span>
          </span>
        </label>

        {(draft.combineCaAndExamBySubject ?? true) && (
          <>
            <div className="space-y-1">
              <label htmlFor="ca-weight-pct" className="block text-xs font-semibold text-slate-700">
                CA Weight (%)
              </label>
              <input
                id="ca-weight-pct"
                type="number"
                min={0}
                max={90}
                step={5}
                value={draft.caWeightPercent ?? 30}
                onChange={(e) => {
                  const ca = Math.max(0, Math.min(90, Math.round(Number(e.target.value) || 0)));
                  setDraft((prev) => ({
                    ...prev,
                    caWeightPercent: ca,
                    examWeightPercent: 100 - ca,
                  }));
                }}
                className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-brand-600"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="exam-weight-pct"
                className="block text-xs font-semibold text-slate-700"
              >
                Exam Weight (%)
              </label>
              <input
                id="exam-weight-pct"
                type="number"
                readOnly
                value={100 - Math.max(0, Math.min(90, Math.round(Number(draft.caWeightPercent ?? 30))))}
                className="w-full h-9 px-3 text-xs font-mono bg-slate-100 border border-slate-200 rounded-lg text-slate-700"
              />
            </div>
          </>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              Grade Boundaries ({draft.bands.length})
            </h4>
            <p className="text-xs text-slate-500">
              Ordered from highest score threshold down to 0%. Every score maps to the highest
              matching band.
            </p>
          </div>
          <button
            type="button"
            onClick={addBand}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Grade Band</span>
          </button>
        </div>

        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Min Score (%)</th>
                  <th className="py-2.5 px-3">Grade Label</th>
                  <th className="py-2.5 px-3">Grade Point</th>
                  <th className="py-2.5 px-3">Remark</th>
                  <th className="py-2.5 px-3 text-center">Counts as Pass</th>
                  <th className="py-2.5 px-3 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {draft.bands.map((band, index) => (
                  <tr key={index} className="hover:bg-slate-50/50">
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={band.minScore}
                        aria-label={`Band ${index + 1} minimum score`}
                        onChange={(e) =>
                          updateBand(index, {
                            minScore: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-20 h-8 px-2 font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-brand-600"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        maxLength={12}
                        value={band.grade}
                        aria-label={`Band ${index + 1} grade label`}
                        onChange={(e) => updateBand(index, { grade: e.target.value })}
                        placeholder="e.g., A1"
                        className="w-24 h-8 px-2 font-mono font-semibold bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-brand-600"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.1}
                        value={band.gradePoint}
                        aria-label={`Band ${index + 1} grade point`}
                        onChange={(e) =>
                          updateBand(index, {
                            gradePoint: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-20 h-8 px-2 font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-brand-600"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        maxLength={40}
                        value={band.remark}
                        aria-label={`Band ${index + 1} remark`}
                        onChange={(e) => updateBand(index, { remark: e.target.value })}
                        placeholder="e.g., Distinction"
                        className="w-40 h-8 px-2 bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-brand-600"
                      />
                    </td>
                    <td className="py-2 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={band.isPassing}
                        aria-label={`Band ${index + 1} counts as pass`}
                        onChange={(e) => updateBand(index, { isPassing: e.target.checked })}
                        className="rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                      />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        disabled={draft.bands.length <= 2}
                        onClick={() => removeBand(index)}
                        aria-label={`Remove band ${band.grade}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-40 rounded-md hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
        <div className="text-[11px] font-semibold text-slate-600">
          Live Grade Mapping Preview (sorted: {sortedBands.map((b) => `${b.minScore}%→${b.grade}`).join(' · ')})
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-slate-700">
          {sampleScores.map((score) => {
            const evalRes = evaluateWithGradingSystem(score, draft, user.institutionLevel);
            return (
              <span key={score}>
                {score}% ={' '}
                <strong className={evalRes.isPassing ? 'text-emerald-700' : 'text-red-700'}>
                  {evalRes.grade}
                </strong>{' '}
                ({evalRes.remark})
              </span>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-end gap-3 pt-2">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={isSaving}
          className="px-5 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-60 transition-colors"
        >
          {isSaving ? 'Saving Grading Scale...' : 'Save Grading System'}
        </button>
      </div>
    </form>
  );
}
