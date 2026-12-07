import crypto from 'node:crypto';
import { SEED_EXAMS } from '../src/data/seedExams.ts';
import type {
  AssessmentCategory,
  AuditLogEntry,
  CompilationScorePolicy,
  CompiledExamColumn,
  CompiledLecturerSummary,
  CompiledStudentCell,
  CompiledStudentRow,
  CustomGradingSystem,
  Exam,
  ExamAnalyticsReport,
  ExamAttempt,
  GradingBand,
  InstitutionCompilationReport,
  InstitutionJoinPolicy,
  InstitutionLevel,
  InstitutionMember,
  InstitutionSummary,
  InstitutionWhitelistEntry,
  MembershipStatus,
  Question,
  QuestionAnalytic,
  QuestionCheckFeedback,
  QuestionResult,
  ResultReleaseMode,
  ServerActiveSessionPayload,
  UserAccount,
  UserRole,
} from '../src/types/exam.ts';
import {
  extractEmailDomain,
  generateExamEntryCode,
  generateInstitutionCode,
  generateRecoveryKey,
  generateResetTokenCode,
  hashPassword,
  hashSecretToken,
  revokeAllUserSessions,
  sanitizeString,
  verifyEntryCodeMatch,
  verifyPassword,
} from './security.ts';
import {
  deletePasswordResetTokensByUserDb,
  getPasswordResetTokenDb,
  insertAuditLogDb,
  listAuditLogsByInstitutionDb,
  loadActiveExamSessionsDb,
  loadAllAttemptsDb,
  loadAllCustomExamsDb,
  loadAllInstitutionsDb,
  loadAllSeedCodesDb,
  loadAllUsersDb,
  loadAllWhitelistDb,
  markPasswordResetTokenUsedDb,
  removeAttemptDb,
  removeCustomExamDb,
  removeWhitelistEntryDb,
  saveAttemptDb,
  saveCustomExamDb,
  saveExamSessionDb,
  saveInstitutionDb,
  savePasswordResetTokenDb,
  saveSeedCodeDb,
  saveUserDb,
  saveWhitelistEntryDb,
} from './db.ts';
import { evaluateTheoryQuestionWithAi } from './aiGrading.ts';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  accountCategory: 'individual' | 'institution';
  institutionId?: string;
  membershipStatus: MembershipStatus;
  studentRegNo?: string;
  departmentOrClass?: string;
  emailVerified: boolean;
  verificationCodeHash?: string;
  verificationExpiresAt?: number;
  customGradingSystem?: CustomGradingSystem;
  recoveryKeyHash?: string;
  createdAt: string;
}

export interface StoredInstitution {
  id: string;
  name: string;
  code: string;
  domain?: string;
  level: InstitutionLevel;
  joinPolicy: InstitutionJoinPolicy;
  customGradingSystem?: CustomGradingSystem;
  ownerId: string;
  createdAt: string;
}

export interface StoredWhitelistEntry {
  id: string;
  institutionId: string;
  email: string;
  name?: string;
  role: 'student' | 'teacher';
  studentRegNo?: string;
  departmentOrClass?: string;
  addedAt: string;
}

export interface ServerExamSession {
  sessionId: string;
  examId: string;
  userId: string | null;
  startedAtMs: number;
  startedAtIso: string;
  expiresAtMs: number;
  durationMinutes: number;
  questionIds: string[];
  answers: Record<string, string[]>;
  textAnswers: Record<string, string>;
  flaggedIds: string[];
  currentIndex: number;
  tabSwitchCount: number;
  status: 'active' | 'submitted' | 'expired';
  updatedAtMs: number;
}

const usersById = new Map<string, StoredUser>();
const usersByEmail = new Map<string, StoredUser>();
const institutionsById = new Map<string, StoredInstitution>();
const institutionsByCode = new Map<string, StoredInstitution>();
const institutionsByDomain = new Map<string, StoredInstitution>();
const whitelistByInstId = new Map<string, Map<string, StoredWhitelistEntry>>();
const customExams = new Map<string, Exam>();
const examEntryCodes = new Map<string, string>();
const attemptsStore: ExamAttempt[] = [];
const serverSessions = new Map<string, ServerExamSession>();

function normalizeJoinPolicy(raw: unknown): InstitutionJoinPolicy {
  if (raw === 'open' || raw === 'roster_only' || raw === 'approval_required') return raw;
  return 'approval_required';
}

function normalizeMembershipStatus(raw: unknown): MembershipStatus {
  return raw === 'pending' ? 'pending' : 'approved';
}

function persistInstitution(inst: StoredInstitution): void {
  saveInstitutionDb({
    id: inst.id,
    name: inst.name,
    code: inst.code,
    domain: inst.domain ?? null,
    level: inst.level,
    join_policy: inst.joinPolicy,
    custom_grading_json: inst.customGradingSystem ? JSON.stringify(inst.customGradingSystem) : null,
    owner_id: inst.ownerId,
    created_at: inst.createdAt,
  });
}

function persistUser(user: StoredUser): void {
  saveUserDb({
    id: user.id,
    name: user.name,
    email: user.email,
    password_hash: user.passwordHash,
    role: user.role,
    account_category: user.accountCategory,
    institution_id: user.institutionId ?? null,
    membership_status: user.membershipStatus,
    student_reg_no: user.studentRegNo ?? null,
    department_or_class: user.departmentOrClass ?? null,
    email_verified: user.emailVerified ? 1 : 0,
    verification_code_hash: user.verificationCodeHash ?? null,
    verification_expires_at: user.verificationExpiresAt ?? null,
    custom_grading_json: user.customGradingSystem ? JSON.stringify(user.customGradingSystem) : null,
    recovery_key_hash: user.recoveryKeyHash ?? null,
    created_at: user.createdAt,
  });
}

function persistAttempt(attempt: ExamAttempt): void {
  saveAttemptDb({
    id: attempt.id,
    examId: attempt.examId,
    candidateId: attempt.candidateId ?? null,
    institutionId: attempt.institutionId ?? null,
    completedAt: attempt.completedAt,
    attemptJson: JSON.stringify(attempt),
  });
}

function persistExamSession(session: ServerExamSession): void {
  saveExamSessionDb({
    session_id: session.sessionId,
    exam_id: session.examId,
    user_id: session.userId,
    started_at_ms: session.startedAtMs,
    started_at_iso: session.startedAtIso,
    expires_at_ms: session.expiresAtMs,
    duration_minutes: session.durationMinutes,
    question_ids_json: JSON.stringify(session.questionIds),
    answers_json: JSON.stringify(session.answers),
    text_answers_json: JSON.stringify(session.textAnswers),
    flagged_ids_json: JSON.stringify(session.flaggedIds),
    current_index: session.currentIndex,
    tab_switch_count: session.tabSwitchCount,
    status: session.status,
    updated_at_ms: session.updatedAtMs,
  });
}

export function recordAuditLog(params: {
  institutionId?: string;
  actor: StoredUser;
  action: string;
  targetType: string;
  targetId?: string;
  details: string;
}): AuditLogEntry {
  const entry: AuditLogEntry = {
    id: `aud-${crypto.randomBytes(6).toString('hex')}`,
    institutionId: params.institutionId ?? params.actor.institutionId,
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.role,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    details: params.details.slice(0, 400),
    createdAt: new Date().toISOString(),
  };

  insertAuditLogDb({
    id: entry.id,
    institution_id: entry.institutionId ?? null,
    actor_id: entry.actorId,
    actor_name: entry.actorName,
    actor_role: entry.actorRole,
    action: entry.action,
    target_type: entry.targetType,
    target_id: entry.targetId ?? null,
    details: entry.details,
    created_at: entry.createdAt,
  });

  return entry;
}

export function listAuditLogsForInstitution(institutionId: string): AuditLogEntry[] {
  return listAuditLogsByInstitutionDb(institutionId).map((row) => ({
    id: row.id,
    institutionId: row.institution_id ?? undefined,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorRole:
      row.actor_role === 'teacher' || row.actor_role === 'institution'
        ? row.actor_role
        : 'student',
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id ?? undefined,
    details: row.details,
    createdAt: row.created_at,
  }));
}

function hydrateStoreFromDatabase(): void {
  for (const row of loadAllInstitutionsDb()) {
    const inst: StoredInstitution = {
      id: row.id,
      name: row.name,
      code: row.code,
      domain: row.domain ?? undefined,
      level: normalizeInstitutionLevel(row.level),
      joinPolicy: normalizeJoinPolicy(row.join_policy),
      customGradingSystem: row.custom_grading_json
        ? (JSON.parse(row.custom_grading_json) as CustomGradingSystem)
        : undefined,
      ownerId: row.owner_id,
      createdAt: row.created_at,
    };
    institutionsById.set(inst.id, inst);
    institutionsByCode.set(inst.code, inst);
    if (inst.domain) {
      institutionsByDomain.set(inst.domain, inst);
    }
  }

  for (const row of loadAllWhitelistDb()) {
    let instMap = whitelistByInstId.get(row.institution_id);
    if (!instMap) {
      instMap = new Map<string, StoredWhitelistEntry>();
      whitelistByInstId.set(row.institution_id, instMap);
    }
    instMap.set(row.email, {
      id: row.id,
      institutionId: row.institution_id,
      email: row.email,
      name: row.name ?? undefined,
      role: row.role === 'teacher' ? 'teacher' : 'student',
      studentRegNo: row.student_reg_no ?? undefined,
      departmentOrClass: row.department_or_class ?? undefined,
      addedAt: row.added_at,
    });
  }

  for (const row of loadAllUsersDb()) {
    const user: StoredUser = {
      id: row.id,
      name: row.name,
      email: row.email,
      passwordHash: row.password_hash,
      role: row.role === 'teacher' || row.role === 'institution' ? row.role : 'student',
      accountCategory: row.account_category === 'institution' ? 'institution' : 'individual',
      institutionId: row.institution_id ?? undefined,
      membershipStatus: normalizeMembershipStatus(row.membership_status),
      studentRegNo: row.student_reg_no ?? undefined,
      departmentOrClass: row.department_or_class ?? undefined,
      emailVerified: Boolean(row.email_verified),
      verificationCodeHash: row.verification_code_hash ?? undefined,
      verificationExpiresAt: row.verification_expires_at ?? undefined,
      customGradingSystem: row.custom_grading_json
        ? (JSON.parse(row.custom_grading_json) as CustomGradingSystem)
        : undefined,
      recoveryKeyHash: row.recovery_key_hash ?? undefined,
      createdAt: row.created_at,
    };
    usersById.set(user.id, user);
    usersByEmail.set(user.email, user);
  }

  for (const row of loadAllCustomExamsDb()) {
    try {
      const exam = JSON.parse(row.exam_json) as Exam;
      customExams.set(exam.id, exam);
      if (exam.requiresEntryCode && row.entry_code) {
        examEntryCodes.set(exam.id, row.entry_code);
      }
    } catch {
      // Ignore malformed stored row
    }
  }

  const storedSeedCodes = new Map<string, string>();
  for (const row of loadAllSeedCodesDb()) {
    storedSeedCodes.set(row.exam_id, row.entry_code);
  }

  for (const seedExam of SEED_EXAMS) {
    if (seedExam.requiresEntryCode) {
      const existingCode = storedSeedCodes.get(seedExam.id);
      if (existingCode) {
        examEntryCodes.set(seedExam.id, existingCode);
      } else {
        const nextCode = generateExamEntryCode();
        examEntryCodes.set(seedExam.id, nextCode);
        saveSeedCodeDb(seedExam.id, nextCode);
      }
    }
  }

  for (const row of loadAllAttemptsDb()) {
    try {
      const attempt = JSON.parse(row.attempt_json) as ExamAttempt;
      attemptsStore.push(attempt);
    } catch {
      // Ignore malformed attempt row
    }
  }

  for (const row of loadActiveExamSessionsDb()) {
    try {
      const session: ServerExamSession = {
        sessionId: row.session_id,
        examId: row.exam_id,
        userId: row.user_id ?? null,
        startedAtMs: row.started_at_ms,
        startedAtIso: row.started_at_iso,
        expiresAtMs: row.expires_at_ms,
        durationMinutes: row.duration_minutes,
        questionIds: JSON.parse(row.question_ids_json) as string[],
        answers: JSON.parse(row.answers_json) as Record<string, string[]>,
        textAnswers: JSON.parse(row.text_answers_json) as Record<string, string>,
        flaggedIds: JSON.parse(row.flagged_ids_json) as string[],
        currentIndex: row.current_index ?? 0,
        tabSwitchCount: row.tab_switch_count ?? 0,
        status: row.status === 'submitted' || row.status === 'expired' ? row.status : 'active',
        updatedAtMs: row.updated_at_ms,
      };
      serverSessions.set(session.sessionId, session);
    } catch {
      // Ignore malformed exam session row
    }
  }
}

hydrateStoreFromDatabase();

export function toPublicUser(user: StoredUser): UserAccount {
  const inst = user.institutionId ? institutionsById.get(user.institutionId) : undefined;
  const gradingSystem = getEffectiveGradingSystemForUser(user);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    accountCategory: user.accountCategory,
    institutionId: inst?.id,
    institutionName: inst?.name,
    institutionCode: user.role === 'institution' ? inst?.code : undefined,
    institutionLevel: inst?.level,
    membershipStatus: user.institutionId ? user.membershipStatus : 'approved',
    studentRegNo: user.studentRegNo,
    departmentOrClass: user.departmentOrClass,
    emailVerified: user.emailVerified,
    gradingSystem,
    hasCustomTeacherGrading: Boolean(user.role === 'teacher' && user.customGradingSystem),
    hasRecoveryKey: Boolean(user.recoveryKeyHash),
    createdAt: user.createdAt,
  };
}

export function findUserByEmail(email: string): StoredUser | undefined {
  return usersByEmail.get(email);
}

export function findUserById(id: string): StoredUser | undefined {
  return usersById.get(id);
}

export function findInstitutionByCode(code: string): StoredInstitution | undefined {
  return institutionsByCode.get(code.trim().toUpperCase());
}

export function findInstitutionById(id: string): StoredInstitution | undefined {
  return institutionsById.get(id);
}

export function findInstitutionByEmailDomain(email: string): StoredInstitution | undefined {
  const domain = extractEmailDomain(email);
  if (!domain) return undefined;
  return institutionsByDomain.get(domain);
}

export function findWhitelistMatch(
  institutionId: string,
  email: string
): StoredWhitelistEntry | undefined {
  return whitelistByInstId.get(institutionId)?.get(email.trim().toLowerCase());
}

export function resolveMembershipOnLink(
  inst: StoredInstitution,
  email: string,
  requestedRole: 'student' | 'teacher'
): {
  allowed: boolean;
  status: MembershipStatus;
  resolvedRole: 'student' | 'teacher';
  whitelistEntry?: StoredWhitelistEntry;
  error?: string;
} {
  const match = findWhitelistMatch(inst.id, email);
  if (match) {
    return {
      allowed: true,
      status: 'approved',
      resolvedRole: match.role,
      whitelistEntry: match,
    };
  }
  if (inst.joinPolicy === 'roster_only') {
    return {
      allowed: false,
      status: 'pending',
      resolvedRole: requestedRole,
      error: `${inst.name} only permits emails pre-approved on its official roster. Contact your administrator.`,
    };
  }
  if (inst.joinPolicy === 'open') {
    return {
      allowed: true,
      status: 'approved',
      resolvedRole: requestedRole,
    };
  }
  return {
    allowed: true,
    status: 'pending',
    resolvedRole: requestedRole,
  };
}

export function createIndividualUser(params: {
  name: string;
  email: string;
  passwordHash: string;
  role: 'student' | 'teacher';
  institutionId?: string;
  membershipStatus?: MembershipStatus;
  studentRegNo?: string;
  departmentOrClass?: string;
}): { user: StoredUser; recoveryKey: string } {
  const id = `usr-${crypto.randomBytes(8).toString('hex')}`;
  const recoveryKey = generateRecoveryKey();
  const user: StoredUser = {
    id,
    name: params.name,
    email: params.email,
    passwordHash: params.passwordHash,
    role: params.role,
    accountCategory: 'individual',
    institutionId: params.institutionId,
    membershipStatus: params.institutionId ? (params.membershipStatus ?? 'pending') : 'approved',
    studentRegNo: params.studentRegNo || undefined,
    departmentOrClass: params.departmentOrClass || undefined,
    emailVerified: false,
    recoveryKeyHash: hashPassword(recoveryKey),
    createdAt: new Date().toISOString(),
  };
  usersById.set(id, user);
  usersByEmail.set(user.email, user);
  persistUser(user);
  return { user, recoveryKey };
}

export function normalizeInstitutionLevel(raw: unknown): InstitutionLevel {
  if (raw === 'primary' || raw === 'secondary' || raw === 'tertiary') return raw;
  return 'tertiary';
}

export function createInstitutionAccount(params: {
  institutionName: string;
  adminName: string;
  email: string;
  passwordHash: string;
  domain?: string;
  level?: InstitutionLevel;
  joinPolicy?: InstitutionJoinPolicy;
}): { user: StoredUser; institution: StoredInstitution; recoveryKey?: string; error?: string } {
  const normalizedDomain = params.domain?.trim().toLowerCase() || undefined;
  const userId = `usr-${crypto.randomBytes(8).toString('hex')}`;

  if (normalizedDomain && institutionsByDomain.has(normalizedDomain)) {
    const existingByDomain = institutionsByDomain.get(normalizedDomain)!;
    return {
      user: null as unknown as StoredUser,
      institution: existingByDomain,
      error: `An institution administrator is already registered for ${normalizedDomain}.`,
    };
  }

  const instId = `inst-${crypto.randomBytes(8).toString('hex')}`;
  let code = generateInstitutionCode();
  while (institutionsByCode.has(code)) {
    code = generateInstitutionCode();
  }

  const recoveryKey = generateRecoveryKey();

  const institution: StoredInstitution = {
    id: instId,
    name: params.institutionName,
    code,
    domain: normalizedDomain,
    level: normalizeInstitutionLevel(params.level),
    joinPolicy: normalizeJoinPolicy(params.joinPolicy ?? 'approval_required'),
    ownerId: userId,
    createdAt: new Date().toISOString(),
  };

  const user: StoredUser = {
    id: userId,
    name: params.adminName,
    email: params.email,
    passwordHash: params.passwordHash,
    role: 'institution',
    accountCategory: 'institution',
    institutionId: instId,
    membershipStatus: 'approved',
    emailVerified: false,
    recoveryKeyHash: hashPassword(recoveryKey),
    createdAt: new Date().toISOString(),
  };

  institutionsById.set(instId, institution);
  institutionsByCode.set(code, institution);
  if (normalizedDomain) {
    institutionsByDomain.set(normalizedDomain, institution);
  }
  usersById.set(userId, user);
  usersByEmail.set(user.email, user);
  persistInstitution(institution);
  persistUser(user);

  return { user, institution, recoveryKey };
}

export function linkUserToInstitution(
  user: StoredUser,
  code: string
): { institution?: StoredInstitution; error?: string } {
  const inst = findInstitutionByCode(code);
  if (!inst) {
    return { error: 'No institution found matching that join code.' };
  }
  const resolution = resolveMembershipOnLink(
    inst,
    user.email,
    user.role === 'teacher' ? 'teacher' : 'student'
  );
  if (!resolution.allowed) {
    return { error: resolution.error };
  }
  user.institutionId = inst.id;
  user.membershipStatus = resolution.status;
  if (resolution.whitelistEntry) {
    if (!user.studentRegNo && resolution.whitelistEntry.studentRegNo) {
      user.studentRegNo = resolution.whitelistEntry.studentRegNo;
    }
    if (!user.departmentOrClass && resolution.whitelistEntry.departmentOrClass) {
      user.departmentOrClass = resolution.whitelistEntry.departmentOrClass;
    }
  }
  persistUser(user);
  return { institution: inst };
}

export function unlinkUserFromInstitution(user: StoredUser): void {
  if (user.role === 'institution') return;
  user.institutionId = undefined;
  user.membershipStatus = 'approved';
  persistUser(user);
}

export function updateUserAcademicProfile(
  user: StoredUser,
  patch: { name?: string; studentRegNo?: string; departmentOrClass?: string }
): StoredUser {
  if (typeof patch.name === 'string' && patch.name.trim().length >= 2) {
    user.name = sanitizeString(patch.name, 80);
  }
  if (patch.studentRegNo !== undefined) {
    user.studentRegNo = sanitizeString(patch.studentRegNo, 40) || undefined;
  }
  if (patch.departmentOrClass !== undefined) {
    user.departmentOrClass = sanitizeString(patch.departmentOrClass, 60) || undefined;
  }
  persistUser(user);
  return user;
}

export function issueEmailVerificationCode(user: StoredUser): { code: string; expiresAt: string } {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  const expiresAtMs = Date.now() + 15 * 60 * 1000;
  user.verificationCodeHash = hashSecretToken(code);
  user.verificationExpiresAt = expiresAtMs;
  persistUser(user);
  return {
    code,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

export function verifyUserEmailWithCode(
  user: StoredUser,
  code: string
): { ok: boolean; error?: string } {
  const clean = code.trim().toUpperCase();
  if (!clean) {
    return { ok: false, error: 'Verification code is required.' };
  }
  if (!user.verificationCodeHash || !user.verificationExpiresAt) {
    return { ok: false, error: 'No active verification code found. Request a new code first.' };
  }
  if (Date.now() > user.verificationExpiresAt) {
    return { ok: false, error: 'Verification code has expired. Request a new code.' };
  }
  if (hashSecretToken(clean) !== user.verificationCodeHash) {
    return { ok: false, error: 'Invalid verification code.' };
  }
  user.emailVerified = true;
  user.verificationCodeHash = undefined;
  user.verificationExpiresAt = undefined;
  persistUser(user);
  return { ok: true };
}

export function approveOrUpdateInstitutionMember(params: {
  institutionId: string;
  memberId: string;
  membershipStatus?: MembershipStatus;
  studentRegNo?: string;
  departmentOrClass?: string;
  role?: 'student' | 'teacher';
}): StoredUser | null {
  const member = usersById.get(params.memberId);
  if (!member || member.institutionId !== params.institutionId || member.role === 'institution') {
    return null;
  }
  if (params.membershipStatus) {
    member.membershipStatus = params.membershipStatus;
  }
  if (params.studentRegNo !== undefined) {
    member.studentRegNo = sanitizeString(params.studentRegNo, 40) || undefined;
  }
  if (params.departmentOrClass !== undefined) {
    member.departmentOrClass = sanitizeString(params.departmentOrClass, 60) || undefined;
  }
  if (params.role === 'student' || params.role === 'teacher') {
    member.role = params.role;
  }
  persistUser(member);
  return member;
}

export function addWhitelistEntries(
  institutionId: string,
  entries: Array<{
    email: string;
    name?: string;
    role: 'student' | 'teacher';
    studentRegNo?: string;
    departmentOrClass?: string;
  }>
): { addedCount: number; autoApprovedCount: number } {
  let instMap = whitelistByInstId.get(institutionId);
  if (!instMap) {
    instMap = new Map<string, StoredWhitelistEntry>();
    whitelistByInstId.set(institutionId, instMap);
  }

  let addedCount = 0;
  let autoApprovedCount = 0;
  const nowIso = new Date().toISOString();

  for (const item of entries) {
    const cleanEmail = item.email.trim().toLowerCase();
    if (!cleanEmail) continue;
    const existing = instMap.get(cleanEmail);
    const entry: StoredWhitelistEntry = {
      id: existing?.id ?? `wl-${crypto.randomBytes(6).toString('hex')}`,
      institutionId,
      email: cleanEmail,
      name: item.name ? sanitizeString(item.name, 80) : undefined,
      role: item.role === 'teacher' ? 'teacher' : 'student',
      studentRegNo: item.studentRegNo ? sanitizeString(item.studentRegNo, 40) : undefined,
      departmentOrClass: item.departmentOrClass
        ? sanitizeString(item.departmentOrClass, 60)
        : undefined,
      addedAt: existing?.addedAt ?? nowIso,
    };
    instMap.set(cleanEmail, entry);
    saveWhitelistEntryDb({
      id: entry.id,
      institution_id: institutionId,
      email: entry.email,
      name: entry.name ?? null,
      role: entry.role,
      student_reg_no: entry.studentRegNo ?? null,
      department_or_class: entry.departmentOrClass ?? null,
      added_at: entry.addedAt,
    });
    addedCount += 1;

    // Auto-approve existing pending members matching this allowlisted email
    const existingUser = usersByEmail.get(cleanEmail);
    if (
      existingUser &&
      existingUser.institutionId === institutionId &&
      existingUser.role !== 'institution'
    ) {
      let changed = false;
      if (existingUser.membershipStatus !== 'approved') {
        existingUser.membershipStatus = 'approved';
        autoApprovedCount += 1;
        changed = true;
      }
      if (!existingUser.studentRegNo && entry.studentRegNo) {
        existingUser.studentRegNo = entry.studentRegNo;
        changed = true;
      }
      if (!existingUser.departmentOrClass && entry.departmentOrClass) {
        existingUser.departmentOrClass = entry.departmentOrClass;
        changed = true;
      }
      if (changed) persistUser(existingUser);
    }
  }

  return { addedCount, autoApprovedCount };
}

export function removeWhitelistEntry(institutionId: string, entryId: string): boolean {
  const instMap = whitelistByInstId.get(institutionId);
  if (!instMap) return false;
  for (const [emailKey, entry] of instMap.entries()) {
    if (entry.id === entryId) {
      instMap.delete(emailKey);
      removeWhitelistEntryDb(entryId, institutionId);
      return true;
    }
  }
  return false;
}

export function regenerateInstitutionCode(institution: StoredInstitution): string {
  institutionsByCode.delete(institution.code);
  let nextCode = generateInstitutionCode();
  while (institutionsByCode.has(nextCode)) {
    nextCode = generateInstitutionCode();
  }
  institution.code = nextCode;
  institutionsByCode.set(nextCode, institution);
  persistInstitution(institution);
  return nextCode;
}

export function getInstitutionSummary(institutionId: string): InstitutionSummary | null {
  const inst = institutionsById.get(institutionId);
  if (!inst) return null;

  const members: InstitutionMember[] = [];
  for (const user of usersById.values()) {
    if (user.institutionId === inst.id) {
      members.push({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        membershipStatus: user.role === 'institution' ? 'approved' : user.membershipStatus,
        studentRegNo: user.studentRegNo,
        departmentOrClass: user.departmentOrClass,
        emailVerified: user.emailVerified,
        joinedAt: user.createdAt,
      });
    }
  }

  members.sort((a, b) => {
    if (a.membershipStatus !== b.membershipStatus) {
      return a.membershipStatus === 'pending' ? -1 : 1;
    }
    return b.joinedAt.localeCompare(a.joinedAt);
  });

  const wlMap = whitelistByInstId.get(inst.id);
  const whitelist: InstitutionWhitelistEntry[] = wlMap
    ? Array.from(wlMap.values()).sort((a, b) => b.addedAt.localeCompare(a.addedAt))
    : [];

  return {
    id: inst.id,
    name: inst.name,
    code: inst.code,
    domain: inst.domain,
    level: inst.level,
    joinPolicy: inst.joinPolicy,
    gradingSystem: getEffectiveGradingSystemForInstitution(inst),
    isCustomGrading: Boolean(inst.customGradingSystem),
    ownerId: inst.ownerId,
    createdAt: inst.createdAt,
    members,
    whitelist,
  };
}

export function updateInstitutionSettings(
  institution: StoredInstitution,
  patch: { level?: InstitutionLevel; joinPolicy?: InstitutionJoinPolicy }
): StoredInstitution {
  if (patch.level) {
    institution.level = patch.level;
  }
  if (patch.joinPolicy) {
    institution.joinPolicy = patch.joinPolicy;
  }
  persistInstitution(institution);
  return institution;
}

export function updateInstitutionGradingSystem(
  institution: StoredInstitution,
  gradingSystem: CustomGradingSystem | null
): StoredInstitution {
  institution.customGradingSystem = gradingSystem ?? undefined;
  persistInstitution(institution);
  return institution;
}

export function updateTeacherGradingSystem(
  user: StoredUser,
  gradingSystem: CustomGradingSystem | null
): StoredUser {
  user.customGradingSystem = gradingSystem ?? undefined;
  persistUser(user);
  return user;
}

export function removeMemberFromInstitution(institutionId: string, memberId: string): boolean {
  const inst = institutionsById.get(institutionId);
  const member = usersById.get(memberId);
  if (!inst || !member || member.institutionId !== inst.id) return false;
  if (member.id === inst.ownerId) return false;
  member.institutionId = undefined;
  member.membershipStatus = 'approved';
  persistUser(member);
  return true;
}

export function regenerateUserRecoveryKey(user: StoredUser): string {
  const nextKey = generateRecoveryKey();
  user.recoveryKeyHash = hashPassword(nextKey);
  persistUser(user);
  return nextKey;
}

export function changeUserPassword(
  user: StoredUser,
  currentPassword: string,
  newPasswordHash: string
): boolean {
  if (!verifyPassword(currentPassword, user.passwordHash)) {
    return false;
  }
  user.passwordHash = newPasswordHash;
  persistUser(user);
  return true;
}

export function createMemberResetCode(
  institutionId: string,
  memberId: string
): { code: string; expiresAt: string; memberName: string } | null {
  const member = usersById.get(memberId);
  if (!member || member.institutionId !== institutionId || member.role === 'institution') {
    return null;
  }
  const code = generateResetTokenCode();
  const expiresAtMs = Date.now() + 15 * 60 * 1000;
  savePasswordResetTokenDb(hashSecretToken(code), member.id, expiresAtMs);
  return {
    code,
    expiresAt: new Date(expiresAtMs).toISOString(),
    memberName: member.name,
  };
}

export function createEmailPasswordResetCode(
  email: string
): { user: StoredUser; code: string; expiresAt: string } | null {
  const user = usersByEmail.get(email.trim().toLowerCase());
  if (!user) return null;
  deletePasswordResetTokensByUserDb(user.id);
  const code = String(crypto.randomInt(100000, 1000000));
  const expiresAtMs = Date.now() + 15 * 60 * 1000;
  savePasswordResetTokenDb(hashSecretToken(code), user.id, expiresAtMs);
  return {
    user,
    code,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

export function resetPasswordWithRecovery(params: {
  email: string;
  recoveryOrResetCode: string;
  newPasswordHash: string;
}): { user?: StoredUser; error?: string } {
  const user = usersByEmail.get(params.email);
  const rawCode = params.recoveryOrResetCode.trim().toUpperCase();
  if (!user || !rawCode) {
    return { error: 'Invalid email address or verification code.' };
  }

  let authorized = false;
  let tokenHashToConsume: string | null = null;

  if (user.recoveryKeyHash && verifyPassword(rawCode, user.recoveryKeyHash)) {
    authorized = true;
  } else {
    const tokenHash = hashSecretToken(rawCode);
    const resetRow = getPasswordResetTokenDb(tokenHash);
    if (
      resetRow &&
      resetRow.user_id === user.id &&
      resetRow.used === 0 &&
      Date.now() <= resetRow.expires_at
    ) {
      authorized = true;
      tokenHashToConsume = tokenHash;
    }
  }

  if (!authorized) {
    return { error: 'Invalid or expired verification code.' };
  }

  if (tokenHashToConsume) {
    markPasswordResetTokenUsedDb(tokenHashToConsume);
  }
  user.passwordHash = params.newPasswordHash;
  persistUser(user);
  revokeAllUserSessions(user.id);
  return { user };
}

export function canUserAccessExam(exam: Exam, user: StoredUser | null): boolean {
  if (!exam.institutionId || exam.visibility === 'public') return true;
  if (!user) return false;
  if (exam.createdById === user.id) return true;
  if (user.institutionId !== exam.institutionId) return false;
  if (user.role === 'institution') return true;
  // Peer teachers should not take or browse another lecturer's private institution assessments
  if (user.role === 'teacher') return false;
  return user.membershipStatus === 'approved';
}

export function canUserManageExam(exam: Exam, user: StoredUser | null): boolean {
  if (!user) return false;
  if (!exam.isCustom) return false;
  if (exam.createdById === user.id) return true;
  if (
    user.role === 'institution' &&
    exam.institutionId &&
    exam.institutionId === user.institutionId
  ) {
    return true;
  }
  return false;
}

// Strict entry code authorization: ONLY the exam author or the school administrator may view/rotate/release it.
export function canViewExamEntryCode(exam: Exam, user: StoredUser | null): boolean {
  if (!user) return false;
  if (exam.createdById === user.id) return true;
  if (
    user.role === 'institution' &&
    exam.institutionId &&
    exam.institutionId === user.institutionId
  ) {
    return true;
  }
  return false;
}

export function getExamEntryCode(examId: string): string | undefined {
  return examEntryCodes.get(examId);
}

export function rotateExamEntryCode(examId: string): string {
  const nextCode = generateExamEntryCode();
  examEntryCodes.set(examId, nextCode);
  const customExam = customExams.get(examId);
  if (customExam) {
    saveCustomExamDb(customExam.id, JSON.stringify(customExam), nextCode, customExam.createdAt);
  } else {
    saveSeedCodeDb(examId, nextCode);
  }
  return nextCode;
}

export function setExamEntryReleaseState(
  exam: Exam,
  released: boolean,
  windowMinutes?: number
): Exam | null {
  if (!exam.isCustom) return null;
  exam.entryCodeReleased = released;
  if (released && typeof windowMinutes === 'number' && Number.isFinite(windowMinutes) && windowMinutes > 0) {
    const cleanMinutes = Math.min(480, Math.max(1, Math.round(windowMinutes)));
    exam.entryCodeWindowMinutes = cleanMinutes;
    exam.entryCodeExpiresAt = new Date(Date.now() + cleanMinutes * 60 * 1000).toISOString();
  } else if (!released) {
    exam.entryCodeExpiresAt = undefined;
  } else if (windowMinutes === 0) {
    exam.entryCodeWindowMinutes = undefined;
    exam.entryCodeExpiresAt = undefined;
  }
  customExams.set(exam.id, exam);
  const code = examEntryCodes.get(exam.id) ?? null;
  saveCustomExamDb(exam.id, JSON.stringify(exam), code, exam.createdAt);
  return exam;
}

export function publishExamResults(
  exam: Exam,
  published: boolean
): { exam: Exam; updatedAttemptCount: number } {
  exam.resultsPublished = published;
  if (exam.isCustom) {
    customExams.set(exam.id, exam);
    const code = examEntryCodes.get(exam.id) ?? null;
    saveCustomExamDb(exam.id, JSON.stringify(exam), code, exam.createdAt);
  }

  let updatedAttemptCount = 0;
  for (const attempt of attemptsStore) {
    if (attempt.examId === exam.id) {
      attempt.resultsPublished = published;
      persistAttempt(attempt);
      updatedAttemptCount += 1;
    }
  }
  return { exam, updatedAttemptCount };
}

export function verifyExamEntryCode(exam: Exam, providedCode: string): boolean {
  if (!exam.requiresEntryCode) return true;
  const expected = examEntryCodes.get(exam.id);
  if (!expected) return false;
  return verifyEntryCodeMatch(providedCode, expected);
}

export function countUserAttemptsForExam(examId: string, userId: string): number {
  let count = 0;
  for (const attempt of attemptsStore) {
    if (attempt.examId === examId && attempt.candidateId === userId) {
      count += 1;
    }
  }
  return count;
}

export function checkExamLaunchEligibility(
  exam: Exam,
  user: StoredUser | null
): { allowed: true } | { allowed: false; status: number; error: string } {
  const now = Date.now();
  const canBypass = canUserManageExam(exam, user);

  if (!canBypass) {
    if (exam.requiresEntryCode && exam.entryCodeReleased === false) {
      return {
        allowed: false,
        status: 403,
        error:
          'Entry for this assessment is currently locked by the lecturer or school. Please wait until it is released right before exam start.',
      };
    }
    if (exam.requiresEntryCode && exam.entryCodeExpiresAt) {
      const expMs = Date.parse(exam.entryCodeExpiresAt);
      if (Number.isFinite(expMs) && now > expMs) {
        return {
          allowed: false,
          status: 403,
          error: `The entry code release window closed at ${new Date(expMs).toLocaleTimeString()}. Ask your lecturer or school administrator to re-release entry.`,
        };
      }
    }
    if (exam.availableFrom) {
      const openMs = Date.parse(exam.availableFrom);
      if (Number.isFinite(openMs) && now < openMs) {
        return {
          allowed: false,
          status: 403,
          error: `This assessment is scheduled to open on ${new Date(openMs).toLocaleString()}.`,
        };
      }
    }
    if (exam.availableUntil) {
      const closeMs = Date.parse(exam.availableUntil);
      if (Number.isFinite(closeMs) && now > closeMs) {
        return {
          allowed: false,
          status: 403,
          error: `This assessment closed on ${new Date(closeMs).toLocaleString()}.`,
        };
      }
    }
    if (typeof exam.maxAttempts === 'number' && exam.maxAttempts >= 1) {
      if (!user) {
        return {
          allowed: false,
          status: 401,
          error: 'Please sign in to attempt this limited-attempt assessment.',
        };
      }
      const used = countUserAttemptsForExam(exam.id, user.id);
      if (used >= exam.maxAttempts) {
        return {
          allowed: false,
          status: 403,
          error: `Attempt limit reached (${used} of ${exam.maxAttempts} allowed).`,
        };
      }
    }
  }

  return { allowed: true };
}

export function checkExamSubmissionEligibility(
  exam: Exam,
  user: StoredUser | null,
  session?: ServerExamSession
): { allowed: true } | { allowed: false; status: number; error: string } {
  const now = Date.now();
  const canBypass = canUserManageExam(exam, user);

  if (!canBypass) {
    if (session && now > session.expiresAtMs + 120 * 1000) {
      return {
        allowed: false,
        status: 403,
        error: `Your timed exam window expired at ${new Date(
          session.expiresAtMs
        ).toLocaleTimeString()}.`,
      };
    }
    if (exam.availableUntil) {
      const closeMs = Date.parse(exam.availableUntil);
      const graceMs = session ? 120 * 1000 : 0;
      if (Number.isFinite(closeMs) && now > closeMs + graceMs) {
        return {
          allowed: false,
          status: 403,
          error: `The submission window for this assessment closed on ${new Date(
            closeMs
          ).toLocaleString()}.`,
        };
      }
    }
    if (typeof exam.maxAttempts === 'number' && exam.maxAttempts >= 1) {
      if (!user) {
        return {
          allowed: false,
          status: 401,
          error: 'Please sign in to submit this limited-attempt assessment.',
        };
      }
      const used = countUserAttemptsForExam(exam.id, user.id);
      if (used >= exam.maxAttempts) {
        return {
          allowed: false,
          status: 403,
          error: `Attempt limit reached (${used} of ${exam.maxAttempts} allowed).`,
        };
      }
    }
  }

  return { allowed: true };
}

export function sanitizeExamForUser(exam: Exam, user: StoredUser | null): Exam {
  const isPrivilegedAuthor = canUserManageExam(exam, user);
  const showEntryCode = Boolean(exam.requiresEntryCode && canViewExamEntryCode(exam, user));
  const entryCode = showEntryCode ? examEntryCodes.get(exam.id) : undefined;
  const instName =
    exam.institutionName ||
    (exam.institutionId ? institutionsById.get(exam.institutionId)?.name : undefined);
  const userAttemptsUsed = user ? countUserAttemptsForExam(exam.id, user.id) : 0;
  const resultReleaseMode: ResultReleaseMode = exam.resultReleaseMode ?? 'immediate';
  const resultsPublished =
    typeof exam.resultsPublished === 'boolean'
      ? exam.resultsPublished
      : resultReleaseMode === 'immediate';
  const entryCodeReleased =
    typeof exam.entryCodeReleased === 'boolean' ? exam.entryCodeReleased : true;

  if (isPrivilegedAuthor) {
    return {
      ...exam,
      institutionName: instName,
      entryCodeReleased,
      entryCodeWindowMinutes: exam.entryCodeWindowMinutes,
      entryCodeExpiresAt: exam.entryCodeExpiresAt,
      resultReleaseMode,
      resultsPublished,
      hasAnswerKey: true,
      canViewEntryCode: showEntryCode,
      entryCode,
      userAttemptsUsed,
    };
  }

  return {
    ...exam,
    institutionName: instName,
    entryCodeReleased,
    entryCodeWindowMinutes: exam.entryCodeWindowMinutes,
    entryCodeExpiresAt: exam.entryCodeExpiresAt,
    resultReleaseMode,
    resultsPublished,
    hasAnswerKey: false,
    canViewEntryCode: showEntryCode,
    entryCode,
    userAttemptsUsed,
    questions: exam.questions.map((q) => ({
      ...q,
      correctOptionIds: [],
      acceptedAnswers: undefined,
      modelAnswer: undefined,
      expectedKeywords: undefined,
      explanation: '',
    })),
  };
}

export function listExamsForUser(user: StoredUser | null): Exam[] {
  const customList = Array.from(customExams.values()).filter((exam) =>
    canUserAccessExam(exam, user)
  );
  const combined = [...customList, ...SEED_EXAMS.filter((exam) => canUserAccessExam(exam, user))];
  return combined.map((exam) => sanitizeExamForUser(exam, user));
}

export function getRawExamById(examId: string): Exam | undefined {
  return customExams.get(examId) ?? SEED_EXAMS.find((e) => e.id === examId);
}

export function saveCustomExam(exam: Exam, entryCode?: string): Exam {
  customExams.set(exam.id, exam);
  let resolvedCode: string | null = null;
  if (exam.requiresEntryCode) {
    const cleanCode = entryCode ? sanitizeString(entryCode, 24).toUpperCase() : '';
    resolvedCode = cleanCode || examEntryCodes.get(exam.id) || generateExamEntryCode();
    examEntryCodes.set(exam.id, resolvedCode);
  } else {
    examEntryCodes.delete(exam.id);
  }
  saveCustomExamDb(exam.id, JSON.stringify(exam), resolvedCode, exam.createdAt);
  return exam;
}

export function deleteCustomExam(examId: string): boolean {
  examEntryCodes.delete(examId);
  removeCustomExamDb(examId);
  return customExams.delete(examId);
}

export function validateAndBuildExam(
  input: unknown,
  author: StoredUser,
  existingExam?: Exam
): { exam?: Exam; entryCode?: string; error?: string } {
  if (!input || typeof input !== 'object') {
    return { error: 'Please check the assessment details and try again.' };
  }
  const raw = input as Record<string, unknown>;
  const title = sanitizeString(raw.title, 160);
  const subject = sanitizeString(raw.subject, 80);
  const description = sanitizeString(raw.description, 600);

  if (!title) return { error: 'Assessment title is required.' };
  if (!subject) return { error: 'Subject is required.' };

  const mode = raw.mode === 'practice' ? 'practice' : 'exam';
  const durationMinutes = Number(raw.durationMinutes);
  if (!Number.isFinite(durationMinutes) || durationMinutes < 1 || durationMinutes > 180) {
    return { error: 'Duration must be between 1 and 180 minutes.' };
  }

  const passingScore = Number(raw.passingScore);
  if (!Number.isFinite(passingScore) || passingScore < 1 || passingScore > 100) {
    return { error: 'Passing score must be between 1% and 100%.' };
  }

  if (!Array.isArray(raw.questions) || raw.questions.length === 0 || raw.questions.length > 100) {
    return { error: 'Assessment must include between 1 and 100 questions.' };
  }

  const sanitizedQuestions: Question[] = [];
  for (let i = 0; i < raw.questions.length; i += 1) {
    const qRaw = raw.questions[i];
    if (!qRaw || typeof qRaw !== 'object') {
      return { error: `Question ${i + 1} is invalid.` };
    }
    const qObj = qRaw as Record<string, unknown>;
    const qType =
      qObj.type === 'multiple' ||
      qObj.type === 'boolean' ||
      qObj.type === 'short_answer' ||
      qObj.type === 'theory' ||
      qObj.type === 'single'
        ? qObj.type
        : 'single';

    const prompt = sanitizeString(qObj.prompt, 1200);
    if (!prompt) return { error: `Question ${i + 1} needs a question prompt.` };

    const topic = sanitizeString(qObj.topic, 80) || 'General';
    const explanation = sanitizeString(qObj.explanation, 1000);
    const codeSnippet = sanitizeString(qObj.codeSnippet, 2000) || undefined;
    const points = Number(qObj.points);
    const cleanPoints = Number.isFinite(points) && points >= 1 && points <= 50 ? points : 1;

    const qId = sanitizeString(qObj.id, 64) || `q-${Date.now()}-${i}`;

    if (qType === 'theory') {
      const modelAnswer = sanitizeString(qObj.modelAnswer, 3000);
      if (!modelAnswer) {
        return {
          error: `Question ${i + 1} (Theory) needs a reference answer for marking.`,
        };
      }
      const keywordsRaw = Array.isArray(qObj.expectedKeywords) ? qObj.expectedKeywords : [];
      const expectedKeywords = keywordsRaw
        .map((val) => sanitizeString(val, 80))
        .filter(Boolean)
        .slice(0, 20);

      sanitizedQuestions.push({
        id: qId,
        type: 'theory',
        topic,
        prompt,
        codeSnippet,
        options: [],
        correctOptionIds: [],
        modelAnswer,
        expectedKeywords,
        points: cleanPoints,
        explanation,
      });
    } else if (qType === 'short_answer') {
      const acceptedRaw = Array.isArray(qObj.acceptedAnswers) ? qObj.acceptedAnswers : [];
      const acceptedAnswers = acceptedRaw
        .map((val) => sanitizeString(val, 200))
        .filter(Boolean)
        .slice(0, 10);
      if (acceptedAnswers.length === 0) {
        return { error: `Question ${i + 1} requires at least one accepted answer.` };
      }

      sanitizedQuestions.push({
        id: qId,
        type: 'short_answer',
        topic,
        prompt,
        codeSnippet,
        options: [],
        correctOptionIds: [],
        acceptedAnswers,
        caseSensitive: Boolean(qObj.caseSensitive),
        points: cleanPoints,
        explanation,
      });
    } else {
      const optionsRaw = Array.isArray(qObj.options) ? qObj.options : [];
      if (optionsRaw.length < 2 || optionsRaw.length > 6) {
        return { error: `Question ${i + 1} must have between 2 and 6 options.` };
      }
      const options = optionsRaw.map((opt, optIdx) => {
        const optObj = (opt && typeof opt === 'object' ? opt : {}) as Record<string, unknown>;
        return {
          id: sanitizeString(optObj.id, 24) || String.fromCharCode(97 + optIdx),
          text: sanitizeString(optObj.text, 400),
        };
      });
      if (options.some((opt) => !opt.text)) {
        return { error: `All options in Question ${i + 1} must contain text.` };
      }
      const optionIds = new Set(options.map((opt) => opt.id));
      const correctRaw = Array.isArray(qObj.correctOptionIds) ? qObj.correctOptionIds : [];
      const correctOptionIds = correctRaw
        .map((id) => sanitizeString(id, 24))
        .filter((id) => optionIds.has(id));

      if (correctOptionIds.length === 0) {
        return { error: `Question ${i + 1} needs at least one valid correct answer.` };
      }

      sanitizedQuestions.push({
        id: qId,
        type: qType,
        topic,
        prompt,
        codeSnippet,
        options,
        correctOptionIds: qType === 'multiple' ? correctOptionIds : [correctOptionIds[0]],
        allowPartialCredit: qType === 'multiple' ? Boolean(qObj.allowPartialCredit) : false,
        points: cleanPoints,
        explanation,
      });
    }
  }

  const visibility =
    raw.visibility === 'institution' && author.institutionId ? 'institution' : 'public';
  const requiresEntryCode =
    typeof raw.requiresEntryCode === 'boolean' ? raw.requiresEntryCode : mode === 'exam';
  const entryCodeReleased =
    typeof raw.entryCodeReleased === 'boolean'
      ? raw.entryCodeReleased
      : existingExam?.entryCodeReleased ?? true;
  const rawWindowMins = Number(raw.entryCodeWindowMinutes);
  const entryCodeWindowMinutes =
    requiresEntryCode && Number.isFinite(rawWindowMins) && rawWindowMins > 0
      ? Math.min(480, Math.max(1, Math.round(rawWindowMins)))
      : undefined;
  let entryCodeExpiresAt: string | undefined;
  if (requiresEntryCode && entryCodeReleased && entryCodeWindowMinutes) {
    if (
      existingExam?.entryCodeReleased &&
      existingExam.entryCodeWindowMinutes === entryCodeWindowMinutes &&
      existingExam.entryCodeExpiresAt
    ) {
      entryCodeExpiresAt = existingExam.entryCodeExpiresAt;
    } else {
      entryCodeExpiresAt = new Date(Date.now() + entryCodeWindowMinutes * 60 * 1000).toISOString();
    }
  }
  const requestedEntryCode = sanitizeString(raw.entryCode, 24)
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');

  if (requiresEntryCode && requestedEntryCode && requestedEntryCode.length < 4) {
    return { error: 'Custom exam entry code must be at least 4 characters.' };
  }

  const resultReleaseMode: ResultReleaseMode =
    raw.resultReleaseMode === 'after_review' ? 'after_review' : 'immediate';
  const resultsPublished =
    resultReleaseMode === 'immediate'
      ? true
      : typeof raw.resultsPublished === 'boolean'
        ? raw.resultsPublished
        : existingExam?.resultReleaseMode === 'after_review'
          ? Boolean(existingExam.resultsPublished)
          : false;

  const inst = author.institutionId ? institutionsById.get(author.institutionId) : undefined;
  const courseCode = sanitizeString(raw.courseCode, 24).toUpperCase() || undefined;
  const rawUnits = Number(raw.creditUnits);
  const creditUnits =
    Number.isFinite(rawUnits) && rawUnits >= 1 && rawUnits <= 6 ? Math.round(rawUnits) : 3;
  const classLevel = sanitizeString(raw.classLevel, 40) || undefined;
  const examTerm = sanitizeString(raw.examTerm, 40) || undefined;
  const assessmentCategory: AssessmentCategory =
    raw.assessmentCategory === 'ca' || raw.assessmentCategory === 'practice'
      ? raw.assessmentCategory
      : mode === 'practice'
        ? 'practice'
        : 'exam';

  let availableFrom: string | undefined;
  if (typeof raw.availableFrom === 'string' && raw.availableFrom.trim()) {
    const parsedFrom = Date.parse(raw.availableFrom.trim());
    if (!Number.isFinite(parsedFrom)) {
      return { error: 'Opening date/time is invalid.' };
    }
    availableFrom = new Date(parsedFrom).toISOString();
  }

  let availableUntil: string | undefined;
  if (typeof raw.availableUntil === 'string' && raw.availableUntil.trim()) {
    const parsedUntil = Date.parse(raw.availableUntil.trim());
    if (!Number.isFinite(parsedUntil)) {
      return { error: 'Closing date/time is invalid.' };
    }
    availableUntil = new Date(parsedUntil).toISOString();
  }

  if (availableFrom && availableUntil && Date.parse(availableUntil) <= Date.parse(availableFrom)) {
    return { error: 'Closing date/time must be after the opening date/time.' };
  }

  const rawMaxAttempts = Number(raw.maxAttempts);
  const maxAttempts =
    Number.isFinite(rawMaxAttempts) && rawMaxAttempts >= 1 && rawMaxAttempts <= 10
      ? Math.round(rawMaxAttempts)
      : undefined;

  const exam: Exam = {
    id: existingExam?.id ?? `custom-${crypto.randomBytes(6).toString('hex')}`,
    title,
    subject,
    courseCode,
    creditUnits,
    classLevel,
    examTerm,
    assessmentCategory,
    description: description || `${subject} assessment authored in Acadex.`,
    mode,
    durationMinutes: Math.round(durationMinutes),
    passingScore: Math.round(passingScore),
    questions: sanitizedQuestions,
    isCustom: true,
    tabSwitchDetection: mode === 'exam',
    requireFullscreenPrompt: mode === 'exam' ? Boolean(raw.requireFullscreenPrompt) : false,
    requiresEntryCode,
    entryCodeReleased,
    entryCodeWindowMinutes,
    entryCodeExpiresAt,
    resultReleaseMode,
    resultsPublished,
    availableFrom,
    availableUntil,
    maxAttempts,
    createdAt: existingExam?.createdAt ?? new Date().toISOString(),
    createdById: existingExam?.createdById ?? author.id,
    createdByName: existingExam?.createdByName ?? author.name,
    institutionId: existingExam?.institutionId ?? author.institutionId,
    institutionName: inst?.name ?? existingExam?.institutionName,
    visibility,
  };

  return {
    exam,
    entryCode: requiresEntryCode ? requestedEntryCode || generateExamEntryCode() : undefined,
  };
}

export function findActiveUserExamSession(
  examId: string,
  userId: string
): ServerExamSession | undefined {
  const now = Date.now();
  for (const sess of serverSessions.values()) {
    if (sess.examId === examId && sess.userId === userId && sess.status === 'active') {
      if (now > sess.expiresAtMs + 120 * 1000) {
        sess.status = 'expired';
        sess.updatedAtMs = now;
        persistExamSession(sess);
        serverSessions.delete(sess.sessionId);
        continue;
      }
      return sess;
    }
  }
  return undefined;
}

export function listActiveSessionsForUser(userId: string): ServerExamSession[] {
  const now = Date.now();
  const list: ServerExamSession[] = [];
  for (const sess of serverSessions.values()) {
    if (sess.userId === userId && sess.status === 'active') {
      if (now > sess.expiresAtMs + 120 * 1000) {
        sess.status = 'expired';
        sess.updatedAtMs = now;
        persistExamSession(sess);
        serverSessions.delete(sess.sessionId);
        continue;
      }
      list.push(sess);
    }
  }
  return list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export function createServerExamSession(
  exam: Exam,
  user: StoredUser | null,
  questionOrder: string[]
): ServerExamSession {
  const sessionId = `sess-${crypto.randomBytes(12).toString('hex')}`;
  const now = Date.now();
  const expiresAtMs = now + exam.durationMinutes * 60 * 1000;
  const session: ServerExamSession = {
    sessionId,
    examId: exam.id,
    userId: user?.id ?? null,
    startedAtMs: now,
    startedAtIso: new Date(now).toISOString(),
    expiresAtMs,
    durationMinutes: exam.durationMinutes,
    questionIds: questionOrder,
    answers: {},
    textAnswers: {},
    flaggedIds: [],
    currentIndex: 0,
    tabSwitchCount: 0,
    status: 'active',
    updatedAtMs: now,
  };
  serverSessions.set(sessionId, session);
  persistExamSession(session);
  return session;
}

export function getServerSession(sessionId: string): ServerExamSession | undefined {
  return serverSessions.get(sessionId);
}

export function updateServerSessionProgress(params: {
  session: ServerExamSession;
  answers?: Record<string, string[]>;
  textAnswers?: Record<string, string>;
  flaggedIds?: string[];
  currentIndex?: number;
  tabSwitchCount?: number;
}): { ok: true; session: ServerExamSession } | { ok: false; status: number; error: string } {
  const { session } = params;
  if (session.status !== 'active') {
    return { ok: false, status: 400, error: 'This assessment sitting has ended.' };
  }
  const now = Date.now();
  if (now > session.expiresAtMs + 90 * 1000) {
    return { ok: false, status: 403, error: 'Timed exam window has expired.' };
  }
  if (params.answers) session.answers = params.answers;
  if (params.textAnswers) session.textAnswers = params.textAnswers;
  if (params.flaggedIds) session.flaggedIds = params.flaggedIds;
  if (typeof params.currentIndex === 'number' && Number.isFinite(params.currentIndex)) {
    session.currentIndex = Math.max(0, Math.floor(params.currentIndex));
  }
  if (typeof params.tabSwitchCount === 'number' && Number.isFinite(params.tabSwitchCount)) {
    session.tabSwitchCount = Math.max(session.tabSwitchCount, Math.floor(params.tabSwitchCount));
  }
  session.updatedAtMs = now;
  persistExamSession(session);
  return { ok: true, session };
}

export function discardServerSession(sessionId: string): void {
  const sess = serverSessions.get(sessionId);
  if (!sess) return;
  sess.status = 'expired';
  sess.updatedAtMs = Date.now();
  persistExamSession(sess);
  serverSessions.delete(sessionId);
}

export function buildHydratedActiveSessionPayload(
  session: ServerExamSession,
  user: StoredUser | null
): ServerActiveSessionPayload | null {
  const rawExam = getRawExamById(session.examId);
  if (!rawExam || !canUserAccessExam(rawExam, user)) return null;
  const sanitized = sanitizeExamForUser(rawExam, user);
  const questionMap = new Map(sanitized.questions.map((q) => [q.id, q]));
  const orderedQuestions: Question[] = [];
  for (const qId of session.questionIds) {
    const q = questionMap.get(qId);
    if (q) orderedQuestions.push(q);
  }
  for (const q of sanitized.questions) {
    if (!orderedQuestions.some((item) => item.id === q.id)) {
      orderedQuestions.push(q);
    }
  }
  const now = Date.now();
  return {
    sessionId: session.sessionId,
    examId: session.examId,
    startedAt: session.startedAtIso,
    expiresAt: new Date(session.expiresAtMs).toISOString(),
    serverNow: new Date(now).toISOString(),
    secondsRemaining: Math.max(0, Math.ceil((session.expiresAtMs - now) / 1000)),
    currentIndex: session.currentIndex,
    tabSwitchCount: session.tabSwitchCount,
    answers: session.answers,
    textAnswers: session.textAnswers,
    flaggedIds: session.flaggedIds,
    exam: sanitized,
    questions: orderedQuestions,
  };
}

export function evaluateQuestionServer(
  question: Question,
  selectedOptionIds: string[],
  textAnswer: string,
  flagged: boolean
): QuestionResult {
  if (question.type === 'short_answer') {
    const normalizedInput = textAnswer.trim();
    const accepted = question.acceptedAnswers ?? [];
    const isCorrect =
      normalizedInput.length > 0 &&
      accepted.some((ans) => {
        const cleanAccepted = ans.trim();
        return question.caseSensitive
          ? normalizedInput === cleanAccepted
          : normalizedInput.toLowerCase() === cleanAccepted.toLowerCase();
      });

    return {
      questionId: question.id,
      selectedOptionIds: [],
      textAnswer,
      correctOptionIds: [],
      acceptedAnswers: accepted,
      isCorrect,
      partialCredit: false,
      pointsEarned: isCorrect ? question.points : 0,
      maxPoints: question.points,
      flagged,
    };
  }

  const selected = [...selectedOptionIds].sort();
  const expected = [...question.correctOptionIds].sort();
  const exactMatch =
    selected.length === expected.length && selected.every((val, idx) => val === expected[idx]);

  let earned = 0;
  let partialCredit = false;

  if (exactMatch) {
    earned = question.points;
  } else if (question.type === 'multiple' && question.allowPartialCredit && expected.length > 0) {
    const correctHits = selected.filter((id) => expected.includes(id)).length;
    const wrongHits = selected.filter((id) => !expected.includes(id)).length;
    const ratio = Math.max(0, (correctHits - wrongHits) / expected.length);
    earned = Math.round(ratio * question.points * 10) / 10;
    partialCredit = earned > 0 && earned < question.points;
  }

  return {
    questionId: question.id,
    selectedOptionIds,
    correctOptionIds: question.correctOptionIds,
    isCorrect: exactMatch,
    partialCredit,
    pointsEarned: earned,
    maxPoints: question.points,
    flagged,
  };
}

export async function checkSinglePracticeQuestion(params: {
  session: ServerExamSession;
  questionId: string;
  selectedOptionIds: string[];
  textAnswer: string;
}): Promise<QuestionCheckFeedback | null> {
  const exam = getRawExamById(params.session.examId);
  if (!exam || exam.mode !== 'practice') return null;

  const question = exam.questions.find((q) => q.id === params.questionId);
  if (!question) return null;

  const result =
    question.type === 'theory'
      ? await evaluateTheoryQuestionWithAi({
          question,
          studentAnswer: params.textAnswer,
          flagged: false,
        })
      : evaluateQuestionServer(
          question,
          params.selectedOptionIds,
          params.textAnswer,
          false
        );

  return {
    isCorrect: result.isCorrect,
    partialCredit: result.partialCredit,
    pointsEarned: result.pointsEarned,
    maxPoints: result.maxPoints,
    correctOptionIds: result.correctOptionIds,
    acceptedAnswers: result.acceptedAnswers,
    modelAnswer: result.modelAnswer,
    aiFeedback: result.aiFeedback,
    matchedKeywords: result.matchedKeywords,
    missingKeywords: result.missingKeywords,
    relatabilityScore: result.relatabilityScore,
    gradedByAi: result.gradedByAi,
    explanation: question.explanation,
  };
}

export function isAttemptPublishedForStudent(attempt: ExamAttempt): boolean {
  const exam = getRawExamById(attempt.examId);
  const mode = attempt.resultReleaseMode ?? exam?.resultReleaseMode ?? 'immediate';
  if (mode === 'immediate') return true;
  if (typeof attempt.resultsPublished === 'boolean') return attempt.resultsPublished;
  return Boolean(exam?.resultsPublished);
}

export function sanitizeAttemptForViewer(
  attempt: ExamAttempt,
  viewer: StoredUser | null
): ExamAttempt {
  const exam = getRawExamById(attempt.examId);
  const isStaff =
    viewer &&
    ((exam && canUserManageExam(exam, viewer)) ||
      attempt.lecturerId === viewer.id ||
      (viewer.role === 'institution' &&
        Boolean(viewer.institutionId) &&
        attempt.institutionId === viewer.institutionId));

  if (isStaff) {
    return {
      ...attempt,
      resultReleaseMode: attempt.resultReleaseMode ?? exam?.resultReleaseMode ?? 'immediate',
      resultsPublished: isAttemptPublishedForStudent(attempt),
      resultsHidden: false,
    };
  }

  const published = isAttemptPublishedForStudent(attempt);
  if (published) {
    return {
      ...attempt,
      tabSwitchCount: undefined,
      resultReleaseMode: attempt.resultReleaseMode ?? exam?.resultReleaseMode ?? 'immediate',
      resultsPublished: true,
      resultsHidden: false,
    };
  }

  return {
    ...attempt,
    tabSwitchCount: undefined,
    resultReleaseMode: 'after_review',
    resultsPublished: false,
    resultsHidden: true,
    correctCount: 0,
    scorePercentage: 0,
    pointsEarned: 0,
    passed: false,
    questionSnapshot: [],
    results: [],
  };
}

export async function gradeAndStoreSubmission(params: {
  exam: Exam;
  user: StoredUser | null;
  candidateName: string;
  answers: Record<string, string[]>;
  textAnswers: Record<string, string>;
  flaggedIds: string[];
  questionOrder?: string[];
  durationSecondsUsed: number;
  tabSwitchCount?: number;
  sessionId?: string;
}): Promise<ExamAttempt> {
  const { exam, user, answers, textAnswers, flaggedIds, questionOrder, tabSwitchCount, sessionId } =
    params;

  const flaggedSet = new Set(flaggedIds);
  const questionMap = new Map(exam.questions.map((q) => [q.id, q]));
  const orderedQuestions: Question[] = [];

  if (Array.isArray(questionOrder) && questionOrder.length > 0) {
    for (const qId of questionOrder) {
      const q = questionMap.get(qId);
      if (q && !orderedQuestions.some((item) => item.id === q.id)) {
        orderedQuestions.push(q);
      }
    }
  }
  for (const q of exam.questions) {
    if (!orderedQuestions.some((item) => item.id === q.id)) {
      orderedQuestions.push(q);
    }
  }

  const results: QuestionResult[] = await Promise.all(
    orderedQuestions.map(async (question) => {
      const selected = Array.isArray(answers[question.id]) ? answers[question.id] : [];
      const textAns = typeof textAnswers[question.id] === 'string' ? textAnswers[question.id] : '';
      const isFlagged = flaggedSet.has(question.id);

      if (question.type === 'theory') {
        try {
          return await evaluateTheoryQuestionWithAi({
            question,
            studentAnswer: textAns,
            flagged: isFlagged,
          });
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'AI grading service unavailable.';
          console.warn('Theory AI grading skipped at submission; queued for manual grading:', reason);
          const trimmedStudent = textAns.trim().slice(0, 3000);
          const modelAnswer =
            (question.modelAnswer ?? '').trim() || (question.acceptedAnswers ?? []).join('; ');
          const expectedKeywords = (question.expectedKeywords ?? [])
            .map((kw) => kw.trim())
            .filter(Boolean);

          return {
            questionId: question.id,
            selectedOptionIds: [],
            textAnswer: trimmedStudent,
            correctOptionIds: [],
            modelAnswer,
            aiFeedback: trimmedStudent
              ? 'Your written answer has been saved and is awaiting grading by your lecturer.'
              : 'No written response was submitted for this theory question.',
            matchedKeywords: [],
            missingKeywords: expectedKeywords,
            gradedByAi: false,
            pendingManualGrade: Boolean(trimmedStudent),
            isCorrect: false,
            partialCredit: false,
            pointsEarned: 0,
            maxPoints: question.points,
            flagged: isFlagged,
          };
        }
      }

      return evaluateQuestionServer(question, selected, textAns, isFlagged);
    })
  );

  let pointsEarned = 0;
  let maxPoints = 0;
  let correctCount = 0;
  for (const result of results) {
    pointsEarned += result.pointsEarned;
    maxPoints += result.maxPoints;
    if (result.isCorrect) correctCount += 1;
  }

  const roundedEarned = Math.round(pointsEarned * 10) / 10;
  const scorePercentage = maxPoints > 0 ? Math.round((roundedEarned / maxPoints) * 100) : 0;

  let startedAt = new Date().toISOString();
  let verifiedDuration = Math.max(1, Math.min(exam.durationMinutes * 60, params.durationSecondsUsed));
  let serverTabSwitches = 0;

  if (sessionId) {
    const serverSess = serverSessions.get(sessionId);
    if (
      serverSess &&
      serverSess.examId === exam.id &&
      (!serverSess.userId || serverSess.userId === user?.id)
    ) {
      startedAt = serverSess.startedAtIso;
      serverTabSwitches = serverSess.tabSwitchCount ?? 0;
      const elapsedServer = Math.max(1, Math.round((Date.now() - serverSess.startedAtMs) / 1000));
      verifiedDuration = Math.min(exam.durationMinutes * 60, elapsedServer);
      serverSess.status = 'submitted';
      serverSess.updatedAtMs = Date.now();
      persistExamSession(serverSess);
      serverSessions.delete(sessionId);
    }
  }

  const clientTabSwitches =
    typeof tabSwitchCount === 'number' && Number.isFinite(tabSwitchCount)
      ? Math.max(0, Math.floor(tabSwitchCount))
      : 0;
  const verifiedTabSwitchCount =
    exam.mode === 'exam' ? Math.max(clientTabSwitches, serverTabSwitches) : undefined;

  const examAuthor = exam.createdById ? usersById.get(exam.createdById) : undefined;
  const resultReleaseMode: ResultReleaseMode = exam.resultReleaseMode ?? 'immediate';
  const resultsPublished =
    resultReleaseMode === 'immediate' ? true : Boolean(exam.resultsPublished);

  const attempt: ExamAttempt = {
    id: `attempt-${crypto.randomBytes(6).toString('hex')}`,
    examId: exam.id,
    examTitle: exam.title,
    subject: exam.subject,
    mode: exam.mode,
    candidateId: user?.id,
    candidateName: user?.name || sanitizeString(params.candidateName, 80) || 'Candidate',
    candidateEmail: user?.email,
    candidateRegNo: user?.studentRegNo,
    candidateClass: user?.departmentOrClass,
    lecturerId: exam.createdById,
    lecturerName: exam.createdByName || examAuthor?.name,
    lecturerEmail: examAuthor?.email,
    institutionId: exam.institutionId || user?.institutionId,
    resultReleaseMode,
    resultsPublished,
    startedAt,
    completedAt: new Date().toISOString(),
    durationSecondsUsed: verifiedDuration,
    totalQuestions: orderedQuestions.length,
    correctCount,
    scorePercentage,
    pointsEarned: roundedEarned,
    maxPoints,
    passingScore: exam.passingScore,
    passed: scorePercentage >= exam.passingScore,
    tabSwitchCount: verifiedTabSwitchCount,
    questionSnapshot: orderedQuestions,
    results,
  };

  if (user) {
    attemptsStore.unshift(attempt);
    persistAttempt(attempt);
  }

  return attempt;
}

export function listAttemptsForUser(user: StoredUser): ExamAttempt[] {
  const matched = attemptsStore.filter((attempt) => {
    if (attempt.candidateId === user.id) return true;
    if (user.role === 'institution' && user.institutionId && attempt.institutionId === user.institutionId) {
      return true;
    }
    if (user.role === 'teacher') {
      const exam = getRawExamById(attempt.examId);
      if (exam && exam.createdById === user.id) {
        return true;
      }
    }
    return false;
  });

  return matched.map((attempt) => sanitizeAttemptForViewer(attempt, user));
}

export function deleteAttemptForUser(
  attemptId: string,
  user: StoredUser
): { ok: boolean; status?: number; error?: string } {
  const index = attemptsStore.findIndex((item) => item.id === attemptId);
  if (index === -1) {
    return { ok: false, status: 404, error: 'Result record not found or access denied.' };
  }
  const attempt = attemptsStore[index];
  const isOwner = attempt.candidateId === user.id;
  const isInstitutionAdmin =
    user.role === 'institution' &&
    Boolean(user.institutionId) &&
    attempt.institutionId === user.institutionId;

  if (!isOwner && !isInstitutionAdmin) {
    return { ok: false, status: 404, error: 'Result record not found or access denied.' };
  }

  if (!isInstitutionAdmin && attempt.mode === 'exam') {
    return {
      ok: false,
      status: 403,
      error: 'Official timed examination records cannot be deleted by candidates.',
    };
  }

  attemptsStore.splice(index, 1);
  removeAttemptDb(attemptId);
  if (isInstitutionAdmin && attempt.institutionId) {
    recordAuditLog({
      institutionId: attempt.institutionId,
      actor: user,
      action: 'ATTEMPT_DELETED',
      targetType: 'attempt',
      targetId: attempt.id,
      details: `Removed submission record for ${attempt.candidateName} on "${attempt.examTitle}".`,
    });
  }
  return { ok: true };
}

export function overrideAttemptQuestionGrade(params: {
  attemptId: string;
  user: StoredUser;
  questionId: string;
  pointsEarned: number;
  overrideNote?: string;
}): { attempt?: ExamAttempt; status?: number; error?: string } {
  const { attemptId, user, questionId, pointsEarned, overrideNote } = params;
  const attempt = attemptsStore.find((item) => item.id === attemptId);
  if (!attempt) {
    return { status: 404, error: 'Submission record not found.' };
  }

  const exam = getRawExamById(attempt.examId);
  const isAuthor = exam?.createdById === user.id || attempt.lecturerId === user.id;
  const isInstAdmin =
    user.role === 'institution' &&
    Boolean(user.institutionId) &&
    attempt.institutionId === user.institutionId;

  if (!isAuthor && !isInstAdmin) {
    return {
      status: 403,
      error: 'Only the exam lecturer or institution administrator can moderate marks.',
    };
  }

  const qResult = attempt.results.find((r) => r.questionId === questionId);
  if (!qResult) {
    return { status: 404, error: 'We could not find that question in this submission.' };
  }

  if (!Number.isFinite(pointsEarned) || pointsEarned < 0 || pointsEarned > qResult.maxPoints) {
    return {
      status: 400,
      error: `Adjusted points must be between 0 and ${qResult.maxPoints}.`,
    };
  }

  const cleanPoints = Math.round(pointsEarned * 10) / 10;
  qResult.pointsEarned = cleanPoints;
  qResult.isCorrect = cleanPoints >= qResult.maxPoints * 0.9;
  qResult.partialCredit = !qResult.isCorrect && cleanPoints > 0;
  qResult.pendingManualGrade = false;
  qResult.manuallyOverridden = true;
  qResult.overrideNote = sanitizeString(overrideNote, 400) || undefined;
  qResult.overriddenByName = user.name;
  qResult.overriddenAt = new Date().toISOString();

  let totalEarned = 0;
  let totalMax = 0;
  let correctCount = 0;
  for (const r of attempt.results) {
    totalEarned += r.pointsEarned;
    totalMax += r.maxPoints;
    if (r.isCorrect) correctCount += 1;
  }

  attempt.pointsEarned = Math.round(totalEarned * 10) / 10;
  attempt.maxPoints = totalMax;
  attempt.correctCount = correctCount;
  attempt.scorePercentage = totalMax > 0 ? Math.round((attempt.pointsEarned / totalMax) * 100) : 0;
  attempt.passed = attempt.scorePercentage >= attempt.passingScore;

  const qIdx = attempt.questionSnapshot.findIndex((q) => q.id === questionId);
  const questionNumberLabel = qIdx >= 0 ? `Question ${qIdx + 1}` : 'Question';

  persistAttempt(attempt);
  recordAuditLog({
    institutionId: attempt.institutionId,
    actor: user,
    action: 'GRADE_OVERRIDE',
    targetType: 'attempt',
    targetId: attempt.id,
    details: `Adjusted ${questionNumberLabel} on "${attempt.examTitle}" for ${attempt.candidateName} to ${cleanPoints}/${qResult.maxPoints} pts (new total ${attempt.scorePercentage}%).`,
  });

  return { attempt: sanitizeAttemptForViewer(attempt, user) };
}

export function getExamAnalyticsReport(
  examId: string,
  user: StoredUser
): { report?: ExamAnalyticsReport; status?: number; error?: string } {
  const exam = getRawExamById(examId);
  if (!exam) {
    return { status: 404, error: 'Assessment not found.' };
  }

  const isAuthor = exam.createdById === user.id;
  const isInstAdmin =
    user.role === 'institution' &&
    Boolean(user.institutionId) &&
    exam.institutionId === user.institutionId;

  if (user.role !== 'teacher' && user.role !== 'institution') {
    return { status: 403, error: 'Only teachers and institutions can inspect item analytics.' };
  }

  if (exam.isCustom && !isAuthor && !isInstAdmin) {
    return { status: 403, error: 'You do not have permission to view analytics for this exam.' };
  }

  const relevantAttempts = attemptsStore.filter((attempt) => {
    if (attempt.examId !== exam.id) return false;
    if (isInstAdmin) {
      return attempt.institutionId === user.institutionId;
    }
    return isAuthor ? true : attempt.lecturerId === user.id || attempt.candidateId === user.id;
  });

  const totalAttempts = relevantAttempts.length;
  const scores = relevantAttempts.map((a) => a.scorePercentage);
  const averageScore =
    totalAttempts > 0 ? Math.round(scores.reduce((s, v) => s + v, 0) / totalAttempts) : null;
  const highestScore = totalAttempts > 0 ? Math.max(...scores) : null;
  const lowestScore = totalAttempts > 0 ? Math.min(...scores) : null;
  const passRate =
    totalAttempts > 0
      ? Math.round((relevantAttempts.filter((a) => a.passed).length / totalAttempts) * 100)
      : null;

  const questions: QuestionAnalytic[] = exam.questions
    .map((q) => {
      let totalResponses = 0;
      let correctCount = 0;
      let partialCount = 0;
      let incorrectCount = 0;
      let sumPoints = 0;

      for (const att of relevantAttempts) {
        const res = att.results.find((r) => r.questionId === q.id);
        if (!res) continue;
        totalResponses += 1;
        sumPoints += res.pointsEarned;
        if (res.isCorrect) {
          correctCount += 1;
        } else if (res.partialCredit) {
          partialCount += 1;
        } else {
          incorrectCount += 1;
        }
      }

      const averagePoints =
        totalResponses > 0 ? Math.round((sumPoints / totalResponses) * 10) / 10 : 0;
      const accuracyPercent =
        totalResponses > 0 && q.points > 0
          ? Math.round((averagePoints / q.points) * 100)
          : 0;

      return {
        questionId: q.id,
        prompt: q.prompt,
        topic: q.topic,
        type: q.type,
        maxPoints: q.points,
        totalResponses,
        correctCount,
        partialCount,
        incorrectCount,
        averagePoints,
        accuracyPercent,
      };
    })
    .sort((a, b) => a.accuracyPercent - b.accuracyPercent);

  return {
    report: {
      examId: exam.id,
      examTitle: exam.title,
      subject: exam.subject,
      courseCode: exam.courseCode,
      passingScore: exam.passingScore,
      totalAttempts,
      averageScore,
      highestScore,
      lowestScore,
      passRate,
      questions,
    },
  };
}

export function getDefaultGradingSystemServer(level: InstitutionLevel): CustomGradingSystem {
  if (level === 'primary') {
    return {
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
    };
  }
  if (level === 'secondary') {
    return {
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
    };
  }
  return {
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
  };
}

export function getEffectiveGradingSystemForInstitution(
  inst: StoredInstitution
): CustomGradingSystem {
  return inst.customGradingSystem ?? getDefaultGradingSystemServer(inst.level);
}

export function getEffectiveGradingSystemForUser(
  user: StoredUser
): CustomGradingSystem | undefined {
  if (user.role === 'teacher' && user.customGradingSystem) {
    return user.customGradingSystem;
  }
  if (user.institutionId) {
    const inst = institutionsById.get(user.institutionId);
    if (inst) return getEffectiveGradingSystemForInstitution(inst);
  }
  if (user.role === 'teacher') {
    return getDefaultGradingSystemServer('tertiary');
  }
  return undefined;
}

export function validateAndBuildGradingSystem(input: unknown): {
  gradingSystem?: CustomGradingSystem;
  error?: string;
} {
  if (!input || typeof input !== 'object') {
    return { error: 'Please check the grading system details and try again.' };
  }
  const raw = input as Record<string, unknown>;
  const name = sanitizeString(raw.name, 80);
  if (!name || name.length < 2) {
    return { error: 'Grading system name must be at least 2 characters.' };
  }

  const useGpa = Boolean(raw.useGpa);
  const rawMaxGpa = Number(raw.gpaScaleMax);
  const gpaScaleMax =
    Number.isFinite(rawMaxGpa) && rawMaxGpa >= 1 && rawMaxGpa <= 100
      ? Math.round(rawMaxGpa * 100) / 100
      : 5;
  const showClassPosition = Boolean(raw.showClassPosition);
  const standingPassLabel = sanitizeString(raw.standingPassLabel, 40) || 'Passed';
  const standingFlagLabel = sanitizeString(raw.standingFlagLabel, 40) || 'Review Required';

  const rawCaWeight = Number(raw.caWeightPercent);
  const caWeightPercent =
    Number.isFinite(rawCaWeight) && rawCaWeight >= 0 && rawCaWeight <= 90
      ? Math.round(rawCaWeight)
      : 30;
  const examWeightPercent = 100 - caWeightPercent;
  const combineCaAndExamBySubject =
    typeof raw.combineCaAndExamBySubject === 'boolean' ? raw.combineCaAndExamBySubject : true;

  if (!Array.isArray(raw.bands) || raw.bands.length < 2 || raw.bands.length > 15) {
    return { error: 'Grading system must include between 2 and 15 grade bands.' };
  }

  const parsedBands: GradingBand[] = [];
  const seenThresholds = new Set<number>();

  for (let i = 0; i < raw.bands.length; i += 1) {
    const item = raw.bands[i];
    if (!item || typeof item !== 'object') {
      return { error: `Grade band ${i + 1} is invalid.` };
    }
    const b = item as Record<string, unknown>;
    const minScore = Number(b.minScore);
    if (!Number.isFinite(minScore) || minScore < 0 || minScore > 100) {
      return { error: `Band ${i + 1} minimum score must be between 0 and 100.` };
    }
    const cleanMin = Math.round(minScore);
    if (seenThresholds.has(cleanMin)) {
      return { error: `Duplicate minimum score (${cleanMin}%) across grade bands.` };
    }
    seenThresholds.add(cleanMin);

    const grade = sanitizeString(b.grade, 12);
    if (!grade) {
      return { error: `Band ${i + 1} requires a grade label (e.g., A, B2, Distinction).` };
    }

    const gradePointRaw = Number(b.gradePoint);
    if (!Number.isFinite(gradePointRaw) || gradePointRaw < 0 || gradePointRaw > 100) {
      return { error: `Band ${i + 1} grade point must be between 0 and 100.` };
    }
    const gradePoint = Math.round(gradePointRaw * 100) / 100;
    const remark = sanitizeString(b.remark, 40) || grade;
    const isPassing = Boolean(b.isPassing);

    parsedBands.push({
      minScore: cleanMin,
      grade,
      gradePoint,
      remark,
      isPassing,
    });
  }

  parsedBands.sort((a, b) => b.minScore - a.minScore);
  if (parsedBands[parsedBands.length - 1].minScore !== 0) {
    return { error: 'Your lowest grade band must start at 0% so every score receives a grade.' };
  }

  return {
    gradingSystem: {
      name,
      useGpa,
      gpaScaleMax,
      showClassPosition,
      standingPassLabel,
      standingFlagLabel,
      caWeightPercent,
      examWeightPercent,
      combineCaAndExamBySubject,
      bands: parsedBands,
      updatedAt: new Date().toISOString(),
    },
  };
}

function evaluateWithGradingSystemServer(
  scorePercentage: number,
  system: CustomGradingSystem
): { grade: string; gradePoint: number; remark: string; isPassing: boolean } {
  const sorted = [...system.bands].sort((a, b) => b.minScore - a.minScore);
  for (const band of sorted) {
    if (scorePercentage >= band.minScore) {
      return {
        grade: band.grade,
        gradePoint: band.gradePoint,
        remark: band.remark,
        isPassing: band.isPassing,
      };
    }
  }
  const fallback = sorted[sorted.length - 1];
  return fallback
    ? {
        grade: fallback.grade,
        gradePoint: fallback.gradePoint,
        remark: fallback.remark,
        isPassing: fallback.isPassing,
      }
    : { grade: 'F', gradePoint: 0, remark: 'Fail', isPassing: false };
}

export function compileInstitutionResults(
  user: StoredUser,
  policy: CompilationScorePolicy = 'best',
  filters?: { term?: string; classLevel?: string }
): InstitutionCompilationReport | null {
  if (!user.institutionId) return null;
  const inst = institutionsById.get(user.institutionId);
  if (!inst) return null;

  const instLevel = inst.level;
  const isInstitutionAdmin = user.role === 'institution';
  const scope: 'institution' | 'lecturer' = isInstitutionAdmin ? 'institution' : 'lecturer';
  const useTeacherOverride = Boolean(user.role === 'teacher' && user.customGradingSystem);
  const activeGradingSystem = useTeacherOverride
    ? user.customGradingSystem!
    : getEffectiveGradingSystemForInstitution(inst);
  const isCustomGrading = useTeacherOverride || Boolean(inst.customGradingSystem);

  const caWeightPercent = activeGradingSystem.caWeightPercent ?? 30;
  const examWeightPercent = activeGradingSystem.examWeightPercent ?? 100 - caWeightPercent;
  const combineCaAndExamBySubject = activeGradingSystem.combineCaAndExamBySubject ?? true;

  const allScopedExams = new Map<string, Exam>();
  for (const exam of customExams.values()) {
    if (exam.institutionId !== inst.id) continue;
    if (!isInstitutionAdmin && exam.createdById !== user.id) continue;
    allScopedExams.set(exam.id, exam);
  }

  const allScopedAttempts = attemptsStore.filter((attempt) => {
    if (attempt.institutionId !== inst.id) return false;
    const rawExam = getRawExamById(attempt.examId);
    const belongsToInstitutionExam = rawExam
      ? rawExam.institutionId === inst.id
      : Boolean(attempt.lecturerId);
    if (!belongsToInstitutionExam) return false;
    if (!isInstitutionAdmin) {
      return rawExam?.createdById === user.id || attempt.lecturerId === user.id;
    }
    return true;
  });

  for (const attempt of allScopedAttempts) {
    if (!allScopedExams.has(attempt.examId)) {
      const rawExam = getRawExamById(attempt.examId);
      if (rawExam) {
        allScopedExams.set(rawExam.id, rawExam);
      }
    }
  }

  const termSet = new Set<string>();
  const classSet = new Set<string>();
  for (const exam of allScopedExams.values()) {
    if (exam.examTerm?.trim()) termSet.add(exam.examTerm.trim());
    if (exam.classLevel?.trim()) classSet.add(exam.classLevel.trim());
  }
  const availableTerms = Array.from(termSet).sort();
  const availableClasses = Array.from(classSet).sort();

  const selectedTerm = filters?.term && filters.term !== 'all' ? filters.term.trim() : undefined;
  const selectedClass =
    filters?.classLevel && filters.classLevel !== 'all' ? filters.classLevel.trim() : undefined;

  const scopedExams = new Map<string, Exam>();
  for (const [id, exam] of allScopedExams.entries()) {
    if (selectedTerm && (exam.examTerm?.trim() ?? '') !== selectedTerm) continue;
    if (selectedClass && (exam.classLevel?.trim() ?? '') !== selectedClass) continue;
    scopedExams.set(id, exam);
  }

  const scopedAttempts = allScopedAttempts.filter((attempt) => scopedExams.has(attempt.examId));

  const lecturerMap = new Map<
    string,
    {
      lecturerId: string;
      lecturerName: string;
      lecturerEmail: string;
      examIds: Set<string>;
      submissions: ExamAttempt[];
      studentKeys: Set<string>;
    }
  >();

  for (const member of usersById.values()) {
    if (member.institutionId !== inst.id) continue;
    if (member.role !== 'teacher' || member.membershipStatus !== 'approved') continue;
    if (!isInstitutionAdmin && member.id !== user.id) continue;
    lecturerMap.set(member.id, {
      lecturerId: member.id,
      lecturerName: member.name,
      lecturerEmail: member.email,
      examIds: new Set<string>(),
      submissions: [],
      studentKeys: new Set<string>(),
    });
  }

  const ensureLecturerEntry = (lecturerId: string, fallbackName: string, fallbackEmail = '') => {
    let entry = lecturerMap.get(lecturerId);
    if (!entry) {
      const account = usersById.get(lecturerId);
      entry = {
        lecturerId,
        lecturerName: account?.name || fallbackName || 'Institution Educator',
        lecturerEmail: account?.email || fallbackEmail,
        examIds: new Set<string>(),
        submissions: [],
        studentKeys: new Set<string>(),
      };
      lecturerMap.set(lecturerId, entry);
    }
    return entry;
  };

  for (const exam of scopedExams.values()) {
    const lecId = exam.createdById || inst.ownerId;
    const lecEntry = ensureLecturerEntry(lecId, exam.createdByName || inst.name);
    lecEntry.examIds.add(exam.id);
  }

  const attemptsByExam = new Map<string, ExamAttempt[]>();
  for (const attempt of scopedAttempts) {
    const list = attemptsByExam.get(attempt.examId) ?? [];
    list.push(attempt);
    attemptsByExam.set(attempt.examId, list);

    const exam = scopedExams.get(attempt.examId);
    const lecId = attempt.lecturerId || exam?.createdById || inst.ownerId;
    const lecEntry = ensureLecturerEntry(
      lecId,
      attempt.lecturerName || exam?.createdByName || inst.name,
      attempt.lecturerEmail || ''
    );
    lecEntry.examIds.add(attempt.examId);
    lecEntry.submissions.push(attempt);
    const sKey = attempt.candidateId || attempt.candidateEmail || attempt.candidateName;
    lecEntry.studentKeys.add(sKey);
  }

  const studentRowsMap = new Map<
    string,
    {
      studentKey: string;
      candidateId?: string;
      candidateName: string;
      candidateEmail?: string;
      candidateRegNo?: string;
      candidateClass?: string;
      cells: Record<string, CompiledStudentCell>;
    }
  >();

  for (const attempt of scopedAttempts) {
    const sKey = attempt.candidateId || attempt.candidateEmail || `name:${attempt.candidateName}`;
    let row = studentRowsMap.get(sKey);
    const studentUser = attempt.candidateId ? usersById.get(attempt.candidateId) : undefined;
    if (!row) {
      row = {
        studentKey: sKey,
        candidateId: attempt.candidateId,
        candidateName: studentUser?.name || attempt.candidateName,
        candidateEmail: studentUser?.email || attempt.candidateEmail,
        candidateRegNo: studentUser?.studentRegNo || attempt.candidateRegNo,
        candidateClass: studentUser?.departmentOrClass || attempt.candidateClass,
        cells: {},
      };
      studentRowsMap.set(sKey, row);
    }

    const tierEval = evaluateWithGradingSystemServer(attempt.scorePercentage, activeGradingSystem);
    const existing = row.cells[attempt.examId];
    if (!existing) {
      row.cells[attempt.examId] = {
        examId: attempt.examId,
        attemptId: attempt.id,
        scorePercentage: attempt.scorePercentage,
        pointsEarned: attempt.pointsEarned,
        maxPoints: attempt.maxPoints,
        passed: attempt.passed,
        letterGrade: tierEval.grade,
        gradePoint: tierEval.gradePoint,
        attemptCount: 1,
        completedAt: attempt.completedAt,
      };
    } else {
      const shouldReplace =
        policy === 'best'
          ? attempt.scorePercentage > existing.scorePercentage ||
            (attempt.scorePercentage === existing.scorePercentage &&
              attempt.completedAt > existing.completedAt)
          : attempt.completedAt > existing.completedAt;

      if (shouldReplace) {
        row.cells[attempt.examId] = {
          examId: attempt.examId,
          attemptId: attempt.id,
          scorePercentage: attempt.scorePercentage,
          pointsEarned: attempt.pointsEarned,
          maxPoints: attempt.maxPoints,
          passed: attempt.passed,
          letterGrade: tierEval.grade,
          gradePoint: tierEval.gradePoint,
          attemptCount: existing.attemptCount + 1,
          completedAt: attempt.completedAt,
        };
      } else {
        existing.attemptCount += 1;
      }
    }
  }

  const exams: CompiledExamColumn[] = Array.from(scopedExams.values())
    .map((exam) => {
      const lecId = exam.createdById || inst.ownerId;
      const lec = lecturerMap.get(lecId);
      const examAttempts = attemptsByExam.get(exam.id) ?? [];
      const compiledCells: CompiledStudentCell[] = [];
      for (const sRow of studentRowsMap.values()) {
        if (sRow.cells[exam.id]) compiledCells.push(sRow.cells[exam.id]);
      }
      const maxPts = exam.questions.reduce((sum, q) => sum + q.points, 0);
      const avg =
        compiledCells.length > 0
          ? Math.round(
              compiledCells.reduce((sum, c) => sum + c.scorePercentage, 0) / compiledCells.length
            )
          : null;
      const passRate =
        compiledCells.length > 0
          ? Math.round(
              (compiledCells.filter((c) => c.passed).length / compiledCells.length) * 100
            )
          : null;

      return {
        examId: exam.id,
        examTitle: exam.title,
        subject: exam.subject,
        courseCode: exam.courseCode,
        creditUnits: exam.creditUnits ?? 3,
        classLevel: exam.classLevel,
        examTerm: exam.examTerm,
        assessmentCategory: exam.assessmentCategory,
        resultReleaseMode: exam.resultReleaseMode ?? 'immediate',
        resultsPublished:
          typeof exam.resultsPublished === 'boolean'
            ? exam.resultsPublished
            : (exam.resultReleaseMode ?? 'immediate') === 'immediate',
        lecturerId: lecId,
        lecturerName: lec?.lecturerName || exam.createdByName || inst.name,
        passingScore: exam.passingScore,
        maxPoints: maxPts,
        submissionCount: examAttempts.length,
        averageScore: avg,
        passRate,
      };
    })
    .sort((a, b) => a.examTitle.localeCompare(b.examTitle));

  const examById = new Map(exams.map((ex) => [ex.examId, ex]));

  const unsortedStudents: CompiledStudentRow[] = Array.from(studentRowsMap.values()).map((row) => {
    const cells = Object.values(row.cells);
    const examsTaken = cells.length;
    const examsPassed = cells.filter((c) => c.passed).length;
    const totalPointsEarned =
      Math.round(cells.reduce((sum, c) => sum + c.pointsEarned, 0) * 10) / 10;
    const totalMaxPoints = cells.reduce((sum, c) => sum + c.maxPoints, 0);

    let compiledAverage = 0;
    let totalCreditUnits = 0;
    let totalGradePoints = 0;

    if (combineCaAndExamBySubject && examsTaken > 0) {
      const subjectBuckets = new Map<
        string,
        { caScores: number[]; examScores: number[]; maxUnits: number }
      >();
      for (const cell of cells) {
        const meta = examById.get(cell.examId);
        const key = (meta?.courseCode || meta?.subject || cell.examId).trim().toLowerCase();
        const bucket = subjectBuckets.get(key) ?? {
          caScores: [],
          examScores: [],
          maxUnits: meta?.creditUnits ?? 3,
        };
        bucket.maxUnits = Math.max(bucket.maxUnits, meta?.creditUnits ?? 3);
        if (meta?.assessmentCategory === 'ca') {
          bucket.caScores.push(cell.scorePercentage);
        } else {
          bucket.examScores.push(cell.scorePercentage);
        }
        subjectBuckets.set(key, bucket);
      }

      const subjectFinals: number[] = [];
      for (const bucket of subjectBuckets.values()) {
        const caAvg =
          bucket.caScores.length > 0
            ? bucket.caScores.reduce((s, v) => s + v, 0) / bucket.caScores.length
            : null;
        const examAvg =
          bucket.examScores.length > 0
            ? bucket.examScores.reduce((s, v) => s + v, 0) / bucket.examScores.length
            : null;

        let subjectScore = 0;
        if (caAvg !== null && examAvg !== null) {
          subjectScore = Math.round(
            (caAvg * caWeightPercent + examAvg * examWeightPercent) / 100
          );
        } else if (examAvg !== null) {
          subjectScore = Math.round(examAvg);
        } else if (caAvg !== null) {
          subjectScore = Math.round(caAvg);
        }

        subjectFinals.push(subjectScore);
        const subjGrade = evaluateWithGradingSystemServer(subjectScore, activeGradingSystem);
        totalCreditUnits += bucket.maxUnits;
        totalGradePoints += subjGrade.gradePoint * bucket.maxUnits;
      }

      compiledAverage =
        subjectFinals.length > 0
          ? Math.round(subjectFinals.reduce((s, v) => s + v, 0) / subjectFinals.length)
          : 0;
    } else {
      compiledAverage =
        examsTaken > 0
          ? Math.round(cells.reduce((sum, c) => sum + c.scorePercentage, 0) / examsTaken)
          : 0;
      for (const cell of cells) {
        const units = examById.get(cell.examId)?.creditUnits ?? 3;
        totalCreditUnits += units;
        totalGradePoints += cell.gradePoint * units;
      }
    }

    const gpa =
      totalCreditUnits > 0 ? Math.round((totalGradePoints / totalCreditUnits) * 100) / 100 : 0;
    const overallEval = evaluateWithGradingSystemServer(compiledAverage, activeGradingSystem);

    return {
      studentKey: row.studentKey,
      candidateId: row.candidateId,
      candidateName: row.candidateName,
      candidateEmail: row.candidateEmail,
      candidateRegNo: row.candidateRegNo,
      candidateClass: row.candidateClass,
      scoresByExam: row.cells,
      examsTaken,
      examsPassed,
      totalPointsEarned,
      totalMaxPoints,
      totalCreditUnits,
      totalGradePoints,
      gpa,
      rank: 1,
      compiledAverage,
      letterGrade: overallEval.grade,
      remark: overallEval.remark,
    };
  });

  unsortedStudents.sort((a, b) =>
    activeGradingSystem.useGpa
      ? b.gpa - a.gpa ||
        b.compiledAverage - a.compiledAverage ||
        a.candidateName.localeCompare(b.candidateName)
      : b.compiledAverage - a.compiledAverage || a.candidateName.localeCompare(b.candidateName)
  );

  const students = unsortedStudents.map((s, idx) => {
    if (idx === 0) return { ...s, rank: 1 };
    const prev = unsortedStudents[idx - 1];
    const tied = activeGradingSystem.useGpa
      ? s.gpa === prev.gpa && s.compiledAverage === prev.compiledAverage
      : s.compiledAverage === prev.compiledAverage;
    const rank = tied ? prev.rank : idx + 1;
    unsortedStudents[idx].rank = rank;
    return { ...s, rank };
  });

  const lecturers: CompiledLecturerSummary[] = Array.from(lecturerMap.values())
    .map((entry) => {
      const subCount = entry.submissions.length;
      const avg =
        subCount > 0
          ? Math.round(
              entry.submissions.reduce((sum, a) => sum + a.scorePercentage, 0) / subCount
            )
          : null;
      const passRate =
        subCount > 0
          ? Math.round((entry.submissions.filter((a) => a.passed).length / subCount) * 100)
          : null;
      return {
        lecturerId: entry.lecturerId,
        lecturerName: entry.lecturerName,
        lecturerEmail: entry.lecturerEmail,
        examCount: entry.examIds.size,
        submissionCount: subCount,
        uniqueStudents: entry.studentKeys.size,
        averageScore: avg,
        passRate,
      };
    })
    .sort((a, b) => b.submissionCount - a.submissionCount || a.lecturerName.localeCompare(b.lecturerName));

  const allCells = students.flatMap((s) => Object.values(s.scoresByExam));
  const overallAverage =
    allCells.length > 0
      ? Math.round(allCells.reduce((sum, c) => sum + c.scorePercentage, 0) / allCells.length)
      : null;
  const overallPassRate =
    allCells.length > 0
      ? Math.round((allCells.filter((c) => c.passed).length / allCells.length) * 100)
      : null;

  return {
    institutionId: inst.id,
    institutionName: inst.name,
    institutionLevel: instLevel,
    gradingSystem: activeGradingSystem,
    isCustomGrading,
    policy,
    scope,
    selectedTerm,
    selectedClass,
    availableTerms,
    availableClasses,
    caWeightPercent,
    examWeightPercent,
    combineCaAndExamBySubject,
    generatedAt: new Date().toISOString(),
    totalLecturers: lecturers.length,
    totalExams: exams.length,
    totalStudents: students.length,
    totalSubmissions: scopedAttempts.length,
    overallAverage,
    overallPassRate,
    lecturers,
    exams,
    students,
  };
}
