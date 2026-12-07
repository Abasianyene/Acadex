import type { CustomGradingSystem, GradingBand, InstitutionLevel } from '../types/exam';

export interface InstitutionTierProfile {
  level: InstitutionLevel;
  label: string;
  shortLabel: string;
  description: string;
  learnerSingular: string;
  learnerPlural: string;
  educatorSingular: string;
  educatorPlural: string;
  assessmentSingular: string;
  assessmentPlural: string;
  subjectLabel: string;
  codeFieldLabel: string;
  codeFieldPlaceholder: string;
  classFieldLabel: string;
  classFieldPlaceholder: string;
  termFieldLabel: string;
  termFieldPlaceholder: string;
  broadsheetTitle: string;
  gradingScaleSummary: string;
  standingPassLabel: string;
  standingFlagLabel: string;
  entryCodeHint: string;
}

export const INSTITUTION_TIER_PROFILES: Record<InstitutionLevel, InstitutionTierProfile> = {
  primary: {
    level: 'primary',
    label: 'Primary School',
    shortLabel: 'Primary',
    description: 'Pupils, Class Teachers, Term Assessments & Proficiency Broadsheets',
    learnerSingular: 'Pupil',
    learnerPlural: 'Pupils',
    educatorSingular: 'Class Teacher',
    educatorPlural: 'Class Teachers',
    assessmentSingular: 'Class Assessment',
    assessmentPlural: 'Class Assessments',
    subjectLabel: 'Subject',
    codeFieldLabel: 'Subject Code (optional)',
    codeFieldPlaceholder: 'e.g., MTH-P4',
    classFieldLabel: 'Class',
    classFieldPlaceholder: 'e.g., Primary 5',
    termFieldLabel: 'Term',
    termFieldPlaceholder: 'e.g., First Term',
    broadsheetTitle: 'Pupil Term Report Broadsheet',
    gradingScaleSummary:
      'Primary Proficiency Scale (A Distinction · B Merit · C Credit · D Pass · E Needs Support)',
    standingPassLabel: 'Proficient',
    standingFlagLabel: 'Needs Support',
    entryCodeHint: 'Issued by your Class Teacher or school when the test starts',
  },
  secondary: {
    level: 'secondary',
    label: 'Secondary School',
    shortLabel: 'Secondary',
    description: 'Students, Subject Teachers, CA / Term Exams & A1–F9 Class Broadsheets',
    learnerSingular: 'Student',
    learnerPlural: 'Students',
    educatorSingular: 'Subject Teacher',
    educatorPlural: 'Subject Teachers',
    assessmentSingular: 'Subject Examination',
    assessmentPlural: 'Subject Examinations',
    subjectLabel: 'Subject',
    codeFieldLabel: 'Subject Code (optional)',
    codeFieldPlaceholder: 'e.g., MTH 202',
    classFieldLabel: 'Class / Arm',
    classFieldPlaceholder: 'e.g., SSS 2',
    termFieldLabel: 'Term',
    termFieldPlaceholder: 'e.g., Second Term',
    broadsheetTitle: 'Terminal Master Broadsheet',
    gradingScaleSummary:
      'Secondary Grading Scale (A1–C6 Credit · D7–E8 Pass · F9 Fail) with Class Position',
    standingPassLabel: 'Promoted',
    standingFlagLabel: 'Resit Required',
    entryCodeHint: 'Issued by your Subject Teacher or school before the exam begins',
  },
  tertiary: {
    level: 'tertiary',
    label: 'Tertiary Institution',
    shortLabel: 'Tertiary',
    description: 'Students, Lecturers, Credit-Weighted Courses & 5.00 GPA Broadsheets',
    learnerSingular: 'Student',
    learnerPlural: 'Students',
    educatorSingular: 'Lecturer',
    educatorPlural: 'Lecturers',
    assessmentSingular: 'Course Examination',
    assessmentPlural: 'Course Examinations',
    subjectLabel: 'Department / Subject',
    codeFieldLabel: 'Course Code',
    codeFieldPlaceholder: 'e.g., CSC 201',
    classFieldLabel: 'Academic Level',
    classFieldPlaceholder: 'e.g., 200 Level',
    termFieldLabel: 'Semester',
    termFieldPlaceholder: 'e.g., First Semester',
    broadsheetTitle: 'Senate & Departmental Result Broadsheet',
    gradingScaleSummary:
      'Tertiary 5.00 GPA Scale (A=5 · B=4 · C=3 · D=2 · E=1 · F=0) weighted by Credit Units',
    standingPassLabel: 'Good Standing',
    standingFlagLabel: 'Carryover',
    entryCodeHint: 'Issued by your Lecturer or department right before exam start',
  },
};

export interface GradingSystemPreset {
  id: string;
  label: string;
  description: string;
  system: CustomGradingSystem;
}

export const DEFAULT_GRADING_BY_LEVEL: Record<InstitutionLevel, CustomGradingSystem> = {
  primary: {
    name: 'Primary Proficiency Scale (A–E)',
    useGpa: false,
    gpaScaleMax: 4,
    showClassPosition: true,
    standingPassLabel: 'Proficient',
    standingFlagLabel: 'Needs Support',
    caWeightPercent: 40,
    examWeightPercent: 60,
    combineCaAndExamBySubject: true,
    bands: [
      { minScore: 75, grade: 'A', gradePoint: 4, remark: 'Distinction', isPassing: true },
      { minScore: 60, grade: 'B', gradePoint: 3, remark: 'Merit', isPassing: true },
      { minScore: 50, grade: 'C', gradePoint: 2, remark: 'Credit', isPassing: true },
      { minScore: 40, grade: 'D', gradePoint: 1, remark: 'Pass', isPassing: true },
      { minScore: 0, grade: 'E', gradePoint: 0, remark: 'Needs Support', isPassing: false },
    ],
  },
  secondary: {
    name: 'Secondary WAEC Scale (A1–F9)',
    useGpa: false,
    gpaScaleMax: 6,
    showClassPosition: true,
    standingPassLabel: 'Promoted',
    standingFlagLabel: 'Resit Required',
    caWeightPercent: 30,
    examWeightPercent: 70,
    combineCaAndExamBySubject: true,
    bands: [
      { minScore: 75, grade: 'A1', gradePoint: 6, remark: 'Excellent', isPassing: true },
      { minScore: 70, grade: 'B2', gradePoint: 5, remark: 'Very Good', isPassing: true },
      { minScore: 65, grade: 'B3', gradePoint: 4, remark: 'Good', isPassing: true },
      { minScore: 60, grade: 'C4', gradePoint: 3, remark: 'Credit', isPassing: true },
      { minScore: 55, grade: 'C5', gradePoint: 3, remark: 'Credit', isPassing: true },
      { minScore: 50, grade: 'C6', gradePoint: 3, remark: 'Credit', isPassing: true },
      { minScore: 45, grade: 'D7', gradePoint: 2, remark: 'Pass', isPassing: true },
      { minScore: 40, grade: 'E8', gradePoint: 1, remark: 'Pass', isPassing: true },
      { minScore: 0, grade: 'F9', gradePoint: 0, remark: 'Fail', isPassing: false },
    ],
  },
  tertiary: {
    name: 'University 5.00 GPA Scale (A–F)',
    useGpa: true,
    gpaScaleMax: 5,
    showClassPosition: false,
    standingPassLabel: 'Good Standing',
    standingFlagLabel: 'Carryover',
    caWeightPercent: 30,
    examWeightPercent: 70,
    combineCaAndExamBySubject: true,
    bands: [
      { minScore: 70, grade: 'A', gradePoint: 5, remark: 'Excellent', isPassing: true },
      { minScore: 60, grade: 'B', gradePoint: 4, remark: 'Very Good', isPassing: true },
      { minScore: 50, grade: 'C', gradePoint: 3, remark: 'Good', isPassing: true },
      { minScore: 45, grade: 'D', gradePoint: 2, remark: 'Fair', isPassing: true },
      { minScore: 40, grade: 'E', gradePoint: 1, remark: 'Pass', isPassing: true },
      { minScore: 0, grade: 'F', gradePoint: 0, remark: 'Fail', isPassing: false },
    ],
  },
};

export const GRADING_SYSTEM_PRESETS: GradingSystemPreset[] = [
  {
    id: 'tertiary-5',
    label: 'University 5.00 GPA (A–F)',
    description: '70+ A (5), 60+ B (4), 50+ C (3), 45+ D (2), 40+ E (1), <40 F (0)',
    system: DEFAULT_GRADING_BY_LEVEL.tertiary,
  },
  {
    id: 'tertiary-4',
    label: 'University 4.00 GPA (A–F)',
    description: '90+ A (4.0), 80+ B (3.0), 70+ C (2.0), 60+ D (1.0), <60 F (0)',
    system: {
      name: 'University 4.00 GPA Scale',
      useGpa: true,
      gpaScaleMax: 4,
      showClassPosition: false,
      standingPassLabel: 'Good Standing',
      standingFlagLabel: 'Academic Probation',
      caWeightPercent: 30,
      examWeightPercent: 70,
      combineCaAndExamBySubject: true,
      bands: [
        { minScore: 90, grade: 'A', gradePoint: 4, remark: 'Excellent', isPassing: true },
        { minScore: 80, grade: 'B', gradePoint: 3, remark: 'Good', isPassing: true },
        { minScore: 70, grade: 'C', gradePoint: 2, remark: 'Satisfactory', isPassing: true },
        { minScore: 60, grade: 'D', gradePoint: 1, remark: 'Pass', isPassing: true },
        { minScore: 0, grade: 'F', gradePoint: 0, remark: 'Fail', isPassing: false },
      ],
    },
  },
  {
    id: 'secondary-waec',
    label: 'Secondary WAEC (A1–F9)',
    description: '75+ A1 down to 40+ E8, <40 F9 with Class Position',
    system: DEFAULT_GRADING_BY_LEVEL.secondary,
  },
  {
    id: 'secondary-alpha',
    label: 'Secondary / High School (A+ to F)',
    description: '90+ A+, 80+ A, 70+ B, 60+ C, 50+ D, <50 F with Class Position',
    system: {
      name: 'High School Letter Scale (A+ to F)',
      useGpa: false,
      gpaScaleMax: 4,
      showClassPosition: true,
      standingPassLabel: 'Promoted',
      standingFlagLabel: 'Resit Required',
      caWeightPercent: 30,
      examWeightPercent: 70,
      combineCaAndExamBySubject: true,
      bands: [
        { minScore: 90, grade: 'A+', gradePoint: 4, remark: 'Distinction', isPassing: true },
        { minScore: 80, grade: 'A', gradePoint: 4, remark: 'Excellent', isPassing: true },
        { minScore: 70, grade: 'B', gradePoint: 3, remark: 'Very Good', isPassing: true },
        { minScore: 60, grade: 'C', gradePoint: 2, remark: 'Credit', isPassing: true },
        { minScore: 50, grade: 'D', gradePoint: 1, remark: 'Pass', isPassing: true },
        { minScore: 0, grade: 'F', gradePoint: 0, remark: 'Fail', isPassing: false },
      ],
    },
  },
  {
    id: 'primary-proficiency',
    label: 'Primary Proficiency (A–E)',
    description: '75+ Distinction, 60+ Merit, 50+ Credit, 40+ Pass, <40 Needs Support',
    system: DEFAULT_GRADING_BY_LEVEL.primary,
  },
];

export function cloneGradingSystem(system: CustomGradingSystem): CustomGradingSystem {
  return {
    ...system,
    bands: system.bands.map((b) => ({ ...b })),
  };
}

export function getDefaultGradingSystem(level: InstitutionLevel = 'tertiary'): CustomGradingSystem {
  return cloneGradingSystem(DEFAULT_GRADING_BY_LEVEL[level] ?? DEFAULT_GRADING_BY_LEVEL.tertiary);
}

export function getInstitutionProfile(level?: InstitutionLevel): InstitutionTierProfile {
  return INSTITUTION_TIER_PROFILES[level ?? 'tertiary'];
}

export function evaluateWithGradingSystem(
  scorePercentage: number,
  gradingSystem?: CustomGradingSystem | null,
  fallbackLevel: InstitutionLevel = 'tertiary'
): { grade: string; gradePoint: number; remark: string; isPassing: boolean } {
  const system = gradingSystem ?? DEFAULT_GRADING_BY_LEVEL[fallbackLevel];
  const sortedBands: GradingBand[] = [...system.bands].sort((a, b) => b.minScore - a.minScore);
  for (const band of sortedBands) {
    if (scorePercentage >= band.minScore) {
      return {
        grade: band.grade,
        gradePoint: band.gradePoint,
        remark: band.remark,
        isPassing: band.isPassing,
      };
    }
  }
  const lowest = sortedBands[sortedBands.length - 1];
  return lowest
    ? {
        grade: lowest.grade,
        gradePoint: lowest.gradePoint,
        remark: lowest.remark,
        isPassing: lowest.isPassing,
      }
    : { grade: 'F', gradePoint: 0, remark: 'Fail', isPassing: false };
}

export function evaluateTierGrade(
  scorePercentage: number,
  level: InstitutionLevel = 'tertiary'
): { grade: string; gradePoint: number; remark: string } {
  const res = evaluateWithGradingSystem(scorePercentage, DEFAULT_GRADING_BY_LEVEL[level], level);
  return { grade: res.grade, gradePoint: res.gradePoint, remark: res.remark };
}

export function formatGradingScaleSummary(system: CustomGradingSystem): string {
  const bandsSummary = [...system.bands]
    .sort((a, b) => b.minScore - a.minScore)
    .slice(0, 6)
    .map((b) =>
      system.useGpa ? `${b.minScore}%+ ${b.grade} (${b.gradePoint})` : `${b.minScore}%+ ${b.grade}`
    )
    .join(' · ');
  return `${system.name} (${bandsSummary}${system.bands.length > 6 ? ' · ...' : ''})`;
}

export function getTertiaryDegreeClass(gpa: number, gpaScaleMax = 5): string {
  if (gpaScaleMax === 5) {
    if (gpa >= 4.5) return 'First Class';
    if (gpa >= 3.5) return '2nd Class Upper';
    if (gpa >= 2.4) return '2nd Class Lower';
    if (gpa >= 1.5) return 'Third Class';
    if (gpa >= 1.0) return 'Pass';
    return 'Probation';
  }
  const ratio = gpaScaleMax > 0 ? gpa / gpaScaleMax : 0;
  if (ratio >= 0.875) return 'First Class';
  if (ratio >= 0.7) return '2nd Class Upper';
  if (ratio >= 0.5) return '2nd Class Lower';
  if (ratio >= 0.35) return 'Third Class';
  if (ratio >= 0.25) return 'Pass';
  return 'Probation';
}

export function formatOrdinalRank(rank: number): string {
  const mod100 = rank % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${rank}th`;
  const mod10 = rank % 10;
  if (mod10 === 1) return `${rank}st`;
  if (mod10 === 2) return `${rank}nd`;
  if (mod10 === 3) return `${rank}rd`;
  return `${rank}th`;
}
