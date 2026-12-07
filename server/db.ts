import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { UserRole } from '../src/types/exam.ts';

const dataDir = path.resolve(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'acadex.sqlite');

export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS institutions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    domain TEXT UNIQUE,
    level TEXT NOT NULL,
    join_policy TEXT NOT NULL DEFAULT 'approval_required',
    custom_grading_json TEXT,
    owner_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    account_category TEXT NOT NULL,
    institution_id TEXT,
    membership_status TEXT NOT NULL DEFAULT 'approved',
    student_reg_no TEXT,
    department_or_class TEXT,
    custom_grading_json TEXT,
    recovery_key_hash TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS institution_whitelist (
    id TEXT PRIMARY KEY,
    institution_id TEXT NOT NULL,
    email TEXT NOT NULL,
    name TEXT,
    role TEXT NOT NULL DEFAULT 'student',
    student_reg_no TEXT,
    department_or_class TEXT,
    added_at TEXT NOT NULL,
    UNIQUE(institution_id, email)
  );

  CREATE TABLE IF NOT EXISTS custom_exams (
    id TEXT PRIMARY KEY,
    exam_json TEXT NOT NULL,
    entry_code TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS seed_entry_codes (
    exam_id TEXT PRIMARY KEY,
    entry_code TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attempts (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL,
    candidate_id TEXT,
    institution_id TEXT,
    completed_at TEXT NOT NULL,
    attempt_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS auth_sessions (
    session_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    token_hash TEXT,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS exam_sessions (
    session_id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL,
    user_id TEXT,
    started_at_ms INTEGER NOT NULL,
    started_at_iso TEXT NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    duration_minutes INTEGER NOT NULL,
    question_ids_json TEXT NOT NULL,
    answers_json TEXT NOT NULL,
    text_answers_json TEXT NOT NULL,
    flagged_ids_json TEXT NOT NULL,
    current_index INTEGER NOT NULL DEFAULT 0,
    tab_switch_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    updated_at_ms INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    institution_id TEXT,
    actor_id TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

function ensureColumn(table: string, column: string, definition: string): void {
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  } catch {
    // Column already exists
  }
}

ensureColumn('institutions', 'join_policy', "TEXT NOT NULL DEFAULT 'approval_required'");
ensureColumn('users', 'membership_status', "TEXT NOT NULL DEFAULT 'approved'");
ensureColumn('users', 'student_reg_no', 'TEXT');
ensureColumn('users', 'department_or_class', 'TEXT');
ensureColumn('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'verification_code_hash', 'TEXT');
ensureColumn('users', 'verification_expires_at', 'INTEGER');
ensureColumn('auth_sessions', 'token_hash', 'TEXT');

export interface DbInstitutionRow {
  id: string;
  name: string;
  code: string;
  domain: string | null;
  level: string;
  join_policy: string | null;
  custom_grading_json: string | null;
  owner_id: string;
  created_at: string;
}

export interface DbUserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: string;
  account_category: string;
  institution_id: string | null;
  membership_status: string | null;
  student_reg_no: string | null;
  department_or_class: string | null;
  email_verified?: number | null;
  verification_code_hash?: string | null;
  verification_expires_at?: number | null;
  custom_grading_json: string | null;
  recovery_key_hash: string | null;
  created_at: string;
}

export interface DbWhitelistRow {
  id: string;
  institution_id: string;
  email: string;
  name: string | null;
  role: string;
  student_reg_no: string | null;
  department_or_class: string | null;
  added_at: string;
}

export interface DbCustomExamRow {
  id: string;
  exam_json: string;
  entry_code: string | null;
  created_at: string;
}

export interface DbSeedCodeRow {
  exam_id: string;
  entry_code: string;
}

export interface DbAttemptRow {
  id: string;
  attempt_json: string;
}

export interface DbSessionRow {
  session_id: string;
  user_id: string;
  role: UserRole;
  token_hash: string | null;
  expires_at: number;
}

export interface DbExamSessionRow {
  session_id: string;
  exam_id: string;
  user_id: string | null;
  started_at_ms: number;
  started_at_iso: string;
  expires_at_ms: number;
  duration_minutes: number;
  question_ids_json: string;
  answers_json: string;
  text_answers_json: string;
  flagged_ids_json: string;
  current_index: number;
  tab_switch_count: number;
  status: string;
  updated_at_ms: number;
}

export interface DbResetTokenRow {
  token_hash: string;
  user_id: string;
  expires_at: number;
  used: number;
}

export interface DbAuditLogRow {
  id: string;
  institution_id: string | null;
  actor_id: string;
  actor_name: string;
  actor_role: string;
  action: string;
  target_type: string;
  target_id: string | null;
  details: string;
  created_at: string;
}

const stmtUpsertInstitution = db.prepare(`
  INSERT INTO institutions (id, name, code, domain, level, join_policy, custom_grading_json, owner_id, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name,
    code = excluded.code,
    domain = excluded.domain,
    level = excluded.level,
    join_policy = excluded.join_policy,
    custom_grading_json = excluded.custom_grading_json,
    owner_id = excluded.owner_id
`);

const stmtUpsertUser = db.prepare(`
  INSERT INTO users (
    id, name, email, password_hash, role, account_category, institution_id, membership_status,
    student_reg_no, department_or_class, email_verified, verification_code_hash, verification_expires_at,
    custom_grading_json, recovery_key_hash, created_at
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name,
    email = excluded.email,
    password_hash = excluded.password_hash,
    role = excluded.role,
    account_category = excluded.account_category,
    institution_id = excluded.institution_id,
    membership_status = excluded.membership_status,
    student_reg_no = excluded.student_reg_no,
    department_or_class = excluded.department_or_class,
    email_verified = excluded.email_verified,
    verification_code_hash = excluded.verification_code_hash,
    verification_expires_at = excluded.verification_expires_at,
    custom_grading_json = excluded.custom_grading_json,
    recovery_key_hash = excluded.recovery_key_hash
`);

const stmtUpsertWhitelist = db.prepare(`
  INSERT INTO institution_whitelist (id, institution_id, email, name, role, student_reg_no, department_or_class, added_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(institution_id, email) DO UPDATE SET
    name = excluded.name,
    role = excluded.role,
    student_reg_no = excluded.student_reg_no,
    department_or_class = excluded.department_or_class
`);

const stmtDeleteWhitelist = db.prepare('DELETE FROM institution_whitelist WHERE id = ? AND institution_id = ?');

const stmtUpsertExam = db.prepare(`
  INSERT INTO custom_exams (id, exam_json, entry_code, created_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    exam_json = excluded.exam_json,
    entry_code = excluded.entry_code
`);

const stmtDeleteExam = db.prepare('DELETE FROM custom_exams WHERE id = ?');

const stmtUpsertSeedCode = db.prepare(`
  INSERT INTO seed_entry_codes (exam_id, entry_code)
  VALUES (?, ?)
  ON CONFLICT(exam_id) DO UPDATE SET entry_code = excluded.entry_code
`);

const stmtUpsertAttempt = db.prepare(`
  INSERT INTO attempts (id, exam_id, candidate_id, institution_id, completed_at, attempt_json)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    attempt_json = excluded.attempt_json
`);

const stmtDeleteAttempt = db.prepare('DELETE FROM attempts WHERE id = ?');

const stmtUpsertSession = db.prepare(`
  INSERT INTO auth_sessions (session_id, user_id, role, token_hash, expires_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(session_id) DO UPDATE SET
    token_hash = excluded.token_hash,
    expires_at = excluded.expires_at
`);

const stmtDeleteSession = db.prepare('DELETE FROM auth_sessions WHERE session_id = ?');
const stmtDeleteExpiredSessions = db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?');
const stmtDeleteUserSessions = db.prepare('DELETE FROM auth_sessions WHERE user_id = ?');

const stmtUpsertExamSession = db.prepare(`
  INSERT INTO exam_sessions (
    session_id, exam_id, user_id, started_at_ms, started_at_iso, expires_at_ms, duration_minutes,
    question_ids_json, answers_json, text_answers_json, flagged_ids_json, current_index,
    tab_switch_count, status, updated_at_ms
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(session_id) DO UPDATE SET
    answers_json = excluded.answers_json,
    text_answers_json = excluded.text_answers_json,
    flagged_ids_json = excluded.flagged_ids_json,
    current_index = excluded.current_index,
    tab_switch_count = excluded.tab_switch_count,
    status = excluded.status,
    updated_at_ms = excluded.updated_at_ms
`);

const stmtInsertResetToken = db.prepare(`
  INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, used)
  VALUES (?, ?, ?, 0)
  ON CONFLICT(token_hash) DO UPDATE SET
    user_id = excluded.user_id,
    expires_at = excluded.expires_at,
    used = 0
`);

const stmtFindResetToken = db.prepare(`
  SELECT token_hash, user_id, expires_at, used
  FROM password_reset_tokens
  WHERE token_hash = ?
`);

const stmtMarkResetTokenUsed = db.prepare(`
  UPDATE password_reset_tokens SET used = 1 WHERE token_hash = ?
`);

const stmtDeleteResetTokensByUser = db.prepare(`
  DELETE FROM password_reset_tokens WHERE user_id = ?
`);

const stmtInsertAuditLog = db.prepare(`
  INSERT INTO audit_logs (id, institution_id, actor_id, actor_name, actor_role, action, target_type, target_id, details, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const stmtListAuditLogsForInstitution = db.prepare(`
  SELECT * FROM audit_logs
  WHERE institution_id = ?
  ORDER BY created_at DESC
  LIMIT 150
`);

export function loadAllInstitutionsDb(): DbInstitutionRow[] {
  return db.prepare('SELECT * FROM institutions').all() as unknown as DbInstitutionRow[];
}

export function loadAllUsersDb(): DbUserRow[] {
  return db.prepare('SELECT * FROM users').all() as unknown as DbUserRow[];
}

export function loadAllWhitelistDb(): DbWhitelistRow[] {
  return db
    .prepare('SELECT * FROM institution_whitelist ORDER BY added_at DESC')
    .all() as unknown as DbWhitelistRow[];
}

export function loadAllCustomExamsDb(): DbCustomExamRow[] {
  return db
    .prepare('SELECT * FROM custom_exams ORDER BY created_at DESC')
    .all() as unknown as DbCustomExamRow[];
}

export function loadAllSeedCodesDb(): DbSeedCodeRow[] {
  return db.prepare('SELECT * FROM seed_entry_codes').all() as unknown as DbSeedCodeRow[];
}

export function loadAllAttemptsDb(): DbAttemptRow[] {
  return db
    .prepare('SELECT id, attempt_json FROM attempts ORDER BY completed_at DESC')
    .all() as unknown as DbAttemptRow[];
}

export function loadActiveSessionsDb(nowMs: number): DbSessionRow[] {
  stmtDeleteExpiredSessions.run(nowMs);
  return db
    .prepare('SELECT session_id, user_id, role, token_hash, expires_at FROM auth_sessions WHERE expires_at > ?')
    .all(nowMs) as unknown as DbSessionRow[];
}

export function loadActiveExamSessionsDb(): DbExamSessionRow[] {
  return db
    .prepare("SELECT * FROM exam_sessions WHERE status = 'active'")
    .all() as unknown as DbExamSessionRow[];
}

export function saveInstitutionDb(row: DbInstitutionRow): void {
  stmtUpsertInstitution.run(
    row.id,
    row.name,
    row.code,
    row.domain,
    row.level,
    row.join_policy,
    row.custom_grading_json,
    row.owner_id,
    row.created_at
  );
}

export function saveUserDb(row: DbUserRow): void {
  stmtUpsertUser.run(
    row.id,
    row.name,
    row.email,
    row.password_hash,
    row.role,
    row.account_category,
    row.institution_id,
    row.membership_status,
    row.student_reg_no,
    row.department_or_class,
    row.email_verified ?? 0,
    row.verification_code_hash ?? null,
    row.verification_expires_at ?? null,
    row.custom_grading_json,
    row.recovery_key_hash,
    row.created_at
  );
}

export function saveWhitelistEntryDb(row: DbWhitelistRow): void {
  stmtUpsertWhitelist.run(
    row.id,
    row.institution_id,
    row.email,
    row.name,
    row.role,
    row.student_reg_no,
    row.department_or_class,
    row.added_at
  );
}

export function removeWhitelistEntryDb(id: string, institutionId: string): boolean {
  const result = stmtDeleteWhitelist.run(id, institutionId) as { changes?: number };
  return (result.changes ?? 0) > 0;
}

export function saveCustomExamDb(
  id: string,
  examJson: string,
  entryCode: string | null,
  createdAt: string
): void {
  stmtUpsertExam.run(id, examJson, entryCode, createdAt);
}

export function removeCustomExamDb(id: string): void {
  stmtDeleteExam.run(id);
}

export function saveSeedCodeDb(examId: string, entryCode: string): void {
  stmtUpsertSeedCode.run(examId, entryCode);
}

export function saveAttemptDb(params: {
  id: string;
  examId: string;
  candidateId: string | null;
  institutionId: string | null;
  completedAt: string;
  attemptJson: string;
}): void {
  stmtUpsertAttempt.run(
    params.id,
    params.examId,
    params.candidateId,
    params.institutionId,
    params.completedAt,
    params.attemptJson
  );
}

export function removeAttemptDb(id: string): void {
  stmtDeleteAttempt.run(id);
}

export function saveSessionDb(session: DbSessionRow): void {
  stmtUpsertSession.run(
    session.session_id,
    session.user_id,
    session.role,
    session.token_hash,
    session.expires_at
  );
}

export function removeSessionDb(sessionId: string): void {
  stmtDeleteSession.run(sessionId);
}

export function removeUserSessionsDb(userId: string): void {
  stmtDeleteUserSessions.run(userId);
}

export function saveExamSessionDb(row: DbExamSessionRow): void {
  stmtUpsertExamSession.run(
    row.session_id,
    row.exam_id,
    row.user_id,
    row.started_at_ms,
    row.started_at_iso,
    row.expires_at_ms,
    row.duration_minutes,
    row.question_ids_json,
    row.answers_json,
    row.text_answers_json,
    row.flagged_ids_json,
    row.current_index,
    row.tab_switch_count,
    row.status,
    row.updated_at_ms
  );
}

export function savePasswordResetTokenDb(tokenHash: string, userId: string, expiresAt: number): void {
  stmtInsertResetToken.run(tokenHash, userId, expiresAt);
}

export function getPasswordResetTokenDb(tokenHash: string): DbResetTokenRow | undefined {
  return stmtFindResetToken.get(tokenHash) as unknown as DbResetTokenRow | undefined;
}

export function markPasswordResetTokenUsedDb(tokenHash: string): void {
  stmtMarkResetTokenUsed.run(tokenHash);
}

export function deletePasswordResetTokensByUserDb(userId: string): void {
  stmtDeleteResetTokensByUser.run(userId);
}

export function insertAuditLogDb(row: DbAuditLogRow): void {
  stmtInsertAuditLog.run(
    row.id,
    row.institution_id,
    row.actor_id,
    row.actor_name,
    row.actor_role,
    row.action,
    row.target_type,
    row.target_id,
    row.details,
    row.created_at
  );
}

export function listAuditLogsByInstitutionDb(institutionId: string): DbAuditLogRow[] {
  return stmtListAuditLogsForInstitution.all(institutionId) as unknown as DbAuditLogRow[];
}

export function getAppSettingDb(key: string): string | undefined {
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(key) as unknown as { value?: string } | undefined;
  return row?.value;
}

export function setAppSettingDb(key: string, value: string): void {
  db.prepare(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}
