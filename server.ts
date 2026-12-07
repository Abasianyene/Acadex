import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkEntryCodeLockout,
  checkLoginLockout,
  clearEntryCodeFailures,
  clearLoginFailures,
  clearSessionCookie,
  createAuthToken,
  createRateLimiter,
  extractBearerToken,
  extractSessionCookie,
  hasValidCsrfGuard,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  recordEntryCodeFailure,
  recordLoginFailure,
  revokeAuthToken,
  sanitizeString,
  securityHeadersMiddleware,
  setSessionCookie,
  stripDangerousKeys,
  validatePasswordStrength,
  verifyAuthToken,
  verifyPassword,
} from './server/security.ts';
import {
  canUserAccessExam,
  canUserManageExam,
  canViewExamEntryCode,
  changeUserPassword,
  checkExamLaunchEligibility,
  checkExamSubmissionEligibility,
  checkSinglePracticeQuestion,
  compileInstitutionResults,
  createIndividualUser,
  createInstitutionAccount,
  createMemberResetCode,
  createServerExamSession,
  deleteAttemptForUser,
  deleteCustomExam,
  findInstitutionByCode,
  findInstitutionByEmailDomain,
  findInstitutionById,
  findUserByEmail,
  findUserById,
  getExamAnalyticsReport,
  getInstitutionSummary,
  getRawExamById,
  getServerSession,
  gradeAndStoreSubmission,
  linkUserToInstitution,
  listAttemptsForUser,
  listExamsForUser,
  normalizeInstitutionLevel,
  overrideAttemptQuestionGrade,
  regenerateInstitutionCode,
  regenerateUserRecoveryKey,
  removeMemberFromInstitution,
  resetPasswordWithRecovery,
  rotateExamEntryCode,
  sanitizeExamForUser,
  saveCustomExam,
  toPublicUser,
  unlinkUserFromInstitution,
  updateInstitutionGradingSystem,
  updateInstitutionLevel,
  updateTeacherGradingSystem,
  validateAndBuildExam,
  validateAndBuildGradingSystem,
  verifyExamEntryCode,
} from './server/store.ts';
import type { StoredUser } from './server/store.ts';
import { AiGradingError } from './server/aiGrading.ts';

interface AuthenticatedRequest extends Request {
  currentUser?: StoredUser;
  authToken?: string;
}

const app = express();
const PORT = 3000;
const isProduction = process.env.NODE_ENV === 'production';

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use(express.json({ limit: '256kb' }));

app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.body && typeof req.body === 'object') {
    req.body = stripDangerousKeys(req.body);
  }
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  message: 'Too many authentication attempts. Please wait a few minutes before trying again.',
});

const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 200,
  message: 'Too many requests. Please slow down and try again.',
});

app.use('/api', apiRateLimiter);

function resolveAuthFromRequest(req: Request): {
  user?: StoredUser;
  token?: string;
  viaCookie: boolean;
} {
  const bearer = extractBearerToken(req);
  if (bearer) {
    const session = verifyAuthToken(bearer);
    if (session) {
      const user = findUserById(session.userId);
      if (user) return { user, token: bearer, viaCookie: false };
    }
    return { viaCookie: false };
  }

  const cookieToken = extractSessionCookie(req);
  if (cookieToken) {
    const session = verifyAuthToken(cookieToken);
    if (session) {
      const user = findUserById(session.userId);
      if (user) return { user, token: cookieToken, viaCookie: true };
    }
  }
  return { viaCookie: false };
}

function attachOptionalAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const resolved = resolveAuthFromRequest(req);
  if (resolved.user) {
    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (resolved.viaCookie && isMutating && !hasValidCsrfGuard(req)) {
      res.status(403).json({ error: 'Invalid request origin for session cookie.' });
      return;
    }
    req.currentUser = resolved.user;
    req.authToken = resolved.token;
  }
  next();
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const resolved = resolveAuthFromRequest(req);
  if (!resolved.user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (resolved.viaCookie && isMutating && !hasValidCsrfGuard(req)) {
    res.status(403).json({ error: 'Invalid request origin for session cookie.' });
    return;
  }
  req.currentUser = resolved.user;
  req.authToken = resolved.token;
  next();
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

app.get('/api/institutions/domain-hint', (req: Request, res: Response) => {
  const email = normalizeEmail(req.query.email);
  if (!email.includes('@')) {
    res.json({ institutionName: null });
    return;
  }
  const inst = findInstitutionByEmailDomain(email);
  res.json({ institutionName: inst ? inst.name : null });
});

app.post('/api/auth/signup', authRateLimiter, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const accountCategory = body.accountCategory === 'institution' ? 'institution' : 'individual';
  const email = normalizeEmail(body.email);

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  if (findUserByEmail(email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const passwordError = validatePasswordStrength(body.password);
  if (passwordError) {
    res.status(400).json({ error: passwordError });
    return;
  }

  const passwordHash = hashPassword(body.password as string);

  if (accountCategory === 'institution') {
    const institutionName = sanitizeString(body.institutionName, 120);
    const adminName = sanitizeString(body.name, 80);
    const domain = sanitizeString(body.domain, 100).toLowerCase();

    if (!institutionName || institutionName.length < 2) {
      res.status(400).json({ error: 'Institution name must be at least 2 characters.' });
      return;
    }
    if (!adminName || adminName.length < 2) {
      res.status(400).json({ error: 'Administrator full name is required.' });
      return;
    }
    if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
      res.status(400).json({ error: 'Please provide a valid domain (e.g., university.edu).' });
      return;
    }

    const institutionLevel = normalizeInstitutionLevel(body.institutionLevel);

    const result = createInstitutionAccount({
      institutionName,
      adminName,
      email,
      passwordHash,
      domain: domain || undefined,
      level: institutionLevel,
    });

    if (result.error) {
      res.status(409).json({ error: result.error });
      return;
    }

    const token = createAuthToken(result.user.id, result.user.role);
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: toPublicUser(result.user),
      recoveryKey: result.recoveryKey,
    });
    return;
  }

  const name = sanitizeString(body.name, 80);
  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    return;
  }

  const role = body.role === 'teacher' ? 'teacher' : 'student';
  const institutionCode = sanitizeString(body.institutionCode, 32).toUpperCase();
  let institutionId: string | undefined;

  if (institutionCode) {
    const inst = findInstitutionByCode(institutionCode);
    if (!inst) {
      res.status(400).json({
        error: 'The institution code provided was not found. Leave it blank or verify the code.',
      });
      return;
    }
    institutionId = inst.id;
  } else {
    // Automatically link students/lecturers whose email domain matches a registered institution
    const domainInst = findInstitutionByEmailDomain(email);
    if (domainInst) {
      institutionId = domainInst.id;
    }
  }

  const { user, recoveryKey } = createIndividualUser({
    name,
    email,
    passwordHash,
    role,
    institutionId,
  });

  const token = createAuthToken(user.id, user.role);
  setSessionCookie(req, res, token);
  res.status(201).json({
    token,
    user: toPublicUser(user),
    recoveryKey,
  });
});

app.post('/api/auth/login', authRateLimiter, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  const expectedCategory =
    body.accountCategory === 'institution' || body.accountCategory === 'individual'
      ? body.accountCategory
      : null;

  if (!isValidEmail(email) || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const lockedSeconds = checkLoginLockout(email);
  if (lockedSeconds > 0) {
    res.status(429).json({
      error: `Account temporarily locked due to repeated failed sign-ins. Try again in ${Math.ceil(
        lockedSeconds / 60
      )} minute(s).`,
      retryAfterSeconds: lockedSeconds,
    });
    return;
  }

  const user = findUserByEmail(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    const status = recordLoginFailure(email);
    if (status.lockedSeconds > 0) {
      res.status(429).json({
        error: 'Too many failed sign-in attempts. Account temporarily locked for 5 minutes.',
        retryAfterSeconds: status.lockedSeconds,
      });
      return;
    }
    res.status(401).json({
      error: `Invalid email or password. ${status.attemptsLeft} attempt(s) remaining before temporary lockout.`,
    });
    return;
  }

  if (expectedCategory && user.accountCategory !== expectedCategory) {
    res.status(403).json({
      error:
        expectedCategory === 'institution'
          ? 'This email belongs to an Individual account. Switch to the Individual login tab.'
          : 'This email belongs to an Institution account. Switch to the Institution login tab.',
    });
    return;
  }

  clearLoginFailures(email);
  const token = createAuthToken(user.id, user.role);
  setSessionCookie(req, res, token);
  res.json({
    token,
    user: toPublicUser(user),
  });
});

app.post('/api/auth/logout', attachOptionalAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.authToken) {
    revokeAuthToken(req.authToken);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    user: toPublicUser(req.currentUser!),
    token: req.authToken,
  });
});

app.post('/api/auth/change-password', requireAuth, authRateLimiter, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = body.newPassword;

  if (!currentPassword) {
    res.status(400).json({ error: 'Current password is required.' });
    return;
  }
  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) {
    res.status(400).json({ error: strengthError });
    return;
  }

  const changed = changeUserPassword(user, currentPassword, hashPassword(newPassword as string));
  if (!changed) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  if (req.authToken) revokeAuthToken(req.authToken);
  const nextToken = createAuthToken(user.id, user.role);
  setSessionCookie(req, res, nextToken);
  res.json({ token: nextToken, user: toPublicUser(user) });
});

app.post('/api/auth/recovery-key/regenerate', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  const recoveryKey = regenerateUserRecoveryKey(user);
  res.json({ recoveryKey, user: toPublicUser(user) });
});

app.post('/api/auth/reset-password', authRateLimiter, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = normalizeEmail(body.email);
  const recoveryCode = sanitizeString(body.recoveryCode, 64);

  if (!isValidEmail(email) || !recoveryCode) {
    res.status(400).json({ error: 'Valid email and recovery key or reset code are required.' });
    return;
  }

  const lockedSeconds = checkLoginLockout(email);
  if (lockedSeconds > 0) {
    res.status(429).json({
      error: `Too many failed recovery attempts. Please wait ${Math.ceil(lockedSeconds / 60)} minute(s).`,
      retryAfterSeconds: lockedSeconds,
    });
    return;
  }

  const strengthError = validatePasswordStrength(body.newPassword);
  if (strengthError) {
    res.status(400).json({ error: strengthError });
    return;
  }

  const result = resetPasswordWithRecovery({
    email,
    recoveryOrResetCode: recoveryCode,
    newPasswordHash: hashPassword(body.newPassword as string),
  });

  if (result.error || !result.user) {
    const status = recordLoginFailure(email);
    if (status.lockedSeconds > 0) {
      res.status(429).json({
        error: 'Too many failed recovery attempts. Temporarily locked for 5 minutes.',
        retryAfterSeconds: status.lockedSeconds,
      });
      return;
    }
    res.status(401).json({ error: result.error || 'Invalid recovery credentials.' });
    return;
  }

  clearLoginFailures(email);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/institution/join', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.role === 'institution') {
    res.status(400).json({ error: 'Institution accounts already manage their own organization.' });
    return;
  }
  const code = sanitizeString((req.body as Record<string, unknown>)?.code, 32).toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'Please enter an institution code.' });
    return;
  }
  const inst = linkUserToInstitution(user, code);
  if (!inst) {
    res.status(404).json({ error: 'No institution found matching that join code.' });
    return;
  }
  res.json({ user: toPublicUser(user) });
});

app.post('/api/institution/leave', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.role === 'institution') {
    res.status(400).json({ error: 'Institution administrators cannot leave their organization.' });
    return;
  }
  unlinkUserFromInstitution(user);
  res.json({ user: toPublicUser(user) });
});

app.get('/api/institution', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (!user.institutionId) {
    res.status(404).json({ error: 'You are not currently linked to an institution.' });
    return;
  }
  const summary = getInstitutionSummary(user.institutionId);
  if (!summary) {
    res.status(404).json({ error: 'Institution not found.' });
    return;
  }
  if (user.role !== 'institution') {
    res.json({
      institution: {
        ...summary,
        members: [],
      },
    });
    return;
  }
  res.json({ institution: summary });
});

app.get('/api/institution/compilation', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.role !== 'institution' && user.role !== 'teacher') {
    res.status(403).json({
      error: 'Only Institution administrators and linked lecturers can access result compilation.',
    });
    return;
  }
  if (!user.institutionId) {
    res.status(404).json({ error: 'You are not currently linked to an institution.' });
    return;
  }
  const policy = req.query.policy === 'latest' ? 'latest' : 'best';
  const report = compileInstitutionResults(user, policy);
  if (!report) {
    res.status(404).json({ error: 'Institution compilation data not found.' });
    return;
  }
  res.json({ report });
});

app.put('/api/institution/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.role !== 'institution' || !user.institutionId) {
    res.status(403).json({ error: 'Only institution administrators can update institution settings.' });
    return;
  }
  const inst = findInstitutionById(user.institutionId);
  if (!inst || inst.ownerId !== user.id) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (
    body.level !== 'primary' &&
    body.level !== 'secondary' &&
    body.level !== 'tertiary'
  ) {
    res.status(400).json({ error: 'Institution level must be primary, secondary, or tertiary.' });
    return;
  }
  updateInstitutionLevel(inst, body.level);
  res.json({
    institution: getInstitutionSummary(inst.id),
    user: toPublicUser(user),
  });
});

app.put('/api/institution/grading', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.role !== 'institution' || !user.institutionId) {
    res.status(403).json({
      error: 'Only institution administrators can customize the school grading standard.',
    });
    return;
  }
  const inst = findInstitutionById(user.institutionId);
  if (!inst || inst.ownerId !== user.id) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  if (body.resetToDefault === true) {
    updateInstitutionGradingSystem(inst, null);
    const summary = getInstitutionSummary(inst.id)!;
    res.json({
      institution: summary,
      gradingSystem: summary.gradingSystem,
      user: toPublicUser(user),
    });
    return;
  }

  const { gradingSystem, error } = validateAndBuildGradingSystem(body.gradingSystem ?? body);
  if (error || !gradingSystem) {
    res.status(400).json({ error: error || 'Invalid grading system configuration.' });
    return;
  }

  updateInstitutionGradingSystem(inst, gradingSystem);
  const summary = getInstitutionSummary(inst.id)!;
  res.json({
    institution: summary,
    gradingSystem: summary.gradingSystem,
    user: toPublicUser(user),
  });
});

app.put('/api/teacher/grading', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.role !== 'teacher') {
    res.status(403).json({
      error: 'Only Teacher or Lecturer accounts can configure teacher grading scales.',
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  if (body.resetToSchoolDefault === true) {
    updateTeacherGradingSystem(user, null);
    const publicUser = toPublicUser(user);
    res.json({
      gradingSystem: publicUser.gradingSystem,
      user: publicUser,
    });
    return;
  }

  const { gradingSystem, error } = validateAndBuildGradingSystem(body.gradingSystem ?? body);
  if (error || !gradingSystem) {
    res.status(400).json({ error: error || 'Invalid grading system configuration.' });
    return;
  }

  updateTeacherGradingSystem(user, gradingSystem);
  const publicUser = toPublicUser(user);
  res.json({
    gradingSystem: publicUser.gradingSystem,
    user: publicUser,
  });
});

app.post(
  '/api/institution/regenerate-code',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    if (user.role !== 'institution' || !user.institutionId) {
      res.status(403).json({ error: 'Only institution administrators can regenerate join codes.' });
      return;
    }
    const inst = findInstitutionById(user.institutionId);
    if (!inst || inst.ownerId !== user.id) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    const nextCode = regenerateInstitutionCode(inst);
    res.json({ code: nextCode, user: toPublicUser(user) });
  }
);

app.delete(
  '/api/institution/members/:memberId',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    if (user.role !== 'institution' || !user.institutionId) {
      res.status(403).json({ error: 'Only institution administrators can remove members.' });
      return;
    }
    const removed = removeMemberFromInstitution(user.institutionId, String(req.params.memberId));
    if (!removed) {
      res.status(404).json({ error: 'Member not found or cannot be removed.' });
      return;
    }
    res.json({ institution: getInstitutionSummary(user.institutionId) });
  }
);

app.post(
  '/api/institution/members/:memberId/reset-code',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    if (user.role !== 'institution' || !user.institutionId) {
      res.status(403).json({ error: 'Only institution administrators can issue reset codes.' });
      return;
    }
    const created = createMemberResetCode(user.institutionId, String(req.params.memberId));
    if (!created) {
      res.status(404).json({ error: 'Member not found in your institution.' });
      return;
    }
    res.json(created);
  }
);

app.get('/api/exams', attachOptionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const exams = listExamsForUser(req.currentUser ?? null);
  res.json({ exams });
});

app.post('/api/exams', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.role !== 'teacher' && user.role !== 'institution') {
    res.status(403).json({
      error: 'Only Lecturer / Teacher or Institution accounts can author formal assessments.',
    });
    return;
  }

  const { exam, entryCode, error } = validateAndBuildExam(req.body, user);
  if (error || !exam) {
    res.status(400).json({ error: error || 'Invalid assessment payload.' });
    return;
  }

  saveCustomExam(exam, entryCode);
  res.status(201).json({ exam: sanitizeExamForUser(exam, user) });
});

app.post('/api/exams/import', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.role !== 'teacher' && user.role !== 'institution') {
    res.status(403).json({
      error: 'Only Lecturer / Teacher or Institution accounts can import exams.',
    });
    return;
  }

  const body = req.body as { exams?: unknown[] };
  const items = Array.isArray(body?.exams) ? body.exams : Array.isArray(req.body) ? req.body : [req.body];
  if (items.length === 0 || items.length > 20) {
    res.status(400).json({ error: 'Import between 1 and 20 exams at a time.' });
    return;
  }

  const created = [];
  for (const item of items) {
    const { exam, entryCode, error } = validateAndBuildExam(item, user);
    if (error || !exam) {
      res.status(400).json({ error: error || 'Invalid exam in import payload.' });
      return;
    }
    saveCustomExam(exam, entryCode);
    created.push(sanitizeExamForUser(exam, user));
  }

  res.status(201).json({ exams: created });
});

app.put('/api/exams/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  const existing = getRawExamById(String(req.params.id));
  if (!existing) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  if (!canUserManageExam(existing, user)) {
    res.status(403).json({ error: 'You do not have permission to edit this assessment.' });
    return;
  }

  const { exam, entryCode, error } = validateAndBuildExam(req.body, user, existing.id);
  if (error || !exam) {
    res.status(400).json({ error: error || 'Invalid assessment payload.' });
    return;
  }
  exam.createdAt = existing.createdAt;
  saveCustomExam(exam, entryCode);
  res.json({ exam: sanitizeExamForUser(exam, user) });
});

app.post(
  '/api/exams/:id/rotate-code',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const existing = getRawExamById(String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'Assessment not found.' });
      return;
    }
    if (!canViewExamEntryCode(existing, user)) {
      res.status(403).json({
        error: 'Only the lecturer or school administrator can rotate this exam entry code.',
      });
      return;
    }
    if (!existing.requiresEntryCode) {
      res.status(400).json({ error: 'This assessment does not use an entry code.' });
      return;
    }
    const nextCode = rotateExamEntryCode(existing.id);
    res.json({ entryCode: nextCode, exam: sanitizeExamForUser(existing, user) });
  }
);

app.delete('/api/exams/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  const existing = getRawExamById(String(req.params.id));
  if (!existing) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  if (!canUserManageExam(existing, user)) {
    res.status(403).json({ error: 'You do not have permission to delete this assessment.' });
    return;
  }
  deleteCustomExam(existing.id);
  res.json({ ok: true });
});

app.get('/api/exams/:id/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.role !== 'teacher' && user.role !== 'institution') {
    res.status(403).json({
      error: 'Only Lecturer / Teacher or Institution accounts can export answer keys.',
    });
    return;
  }
  const exam = getRawExamById(String(req.params.id));
  if (!exam || !canUserAccessExam(exam, user)) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  res.json({ exam });
});

app.get('/api/exams/:id/analytics', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = getExamAnalyticsReport(String(req.params.id), req.currentUser!);
  if (result.error || !result.report) {
    res.status(result.status ?? 403).json({ error: result.error || 'Unable to load analytics.' });
    return;
  }
  res.json({ report: result.report });
});

app.post('/api/exams/:id/start', attachOptionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser ?? null;
  const exam = getRawExamById(String(req.params.id));
  if (!exam || !canUserAccessExam(exam, user)) {
    res.status(404).json({ error: 'Assessment not found or access restricted.' });
    return;
  }

  const eligibility = checkExamLaunchEligibility(exam, user);
  if ('error' in eligibility) {
    res.status(eligibility.status).json({ error: eligibility.error });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;

  if (exam.requiresEntryCode) {
    const providedCode = sanitizeString(body.entryCode, 32).toUpperCase();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const lockKey = `${user?.id || ip}:${exam.id}`;
    const lockedSeconds = checkEntryCodeLockout(lockKey);

    if (lockedSeconds > 0) {
      res.status(429).json({
        error: `Too many invalid exam entry codes. Please wait ${lockedSeconds}s before trying again.`,
        retryAfterSeconds: lockedSeconds,
      });
      return;
    }

    if (!providedCode) {
      res.status(403).json({
        error: 'This exam requires the unique entry code provided by your lecturer or school.',
      });
      return;
    }

    if (!verifyExamEntryCode(exam, providedCode)) {
      const status = recordEntryCodeFailure(lockKey);
      if (status.lockedSeconds > 0) {
        res.status(429).json({
          error: `Too many incorrect entry code attempts. Locked for ${status.lockedSeconds} seconds.`,
          retryAfterSeconds: status.lockedSeconds,
        });
        return;
      }
      res.status(403).json({
        error: `Invalid exam entry code. Please confirm the code with your lecturer (${status.attemptsLeft} attempt(s) remaining).`,
      });
      return;
    }

    clearEntryCodeFailures(lockKey);
  }

  const shuffleQuestions = Boolean(body.shuffleQuestions);
  const shuffleOptions = Boolean(body.shuffleOptions);

  const sanitized = sanitizeExamForUser(exam, user);
  let questions = sanitized.questions.map((q) => {
    const opts = [...q.options];
    if (shuffleOptions && q.type !== 'boolean' && q.type !== 'short_answer') {
      for (let i = opts.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [opts[i], opts[j]] = [opts[j], opts[i]];
      }
    }
    return { ...q, options: opts };
  });

  if (shuffleQuestions) {
    for (let i = questions.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [questions[i], questions[j]] = [questions[j], questions[i]];
    }
  }

  const session = createServerExamSession(
    exam,
    user,
    questions.map((q) => q.id)
  );

  res.json({
    sessionId: session.sessionId,
    startedAt: session.startedAtIso,
    exam: sanitized,
    questions,
  });
});

app.post(
  '/api/sessions/:sessionId/check',
  attachOptionalAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const session = getServerSession(String(req.params.sessionId));
    if (!session) {
      res.status(404).json({ error: 'Assessment session expired or not found.' });
      return;
    }
    if (session.userId && req.currentUser?.id !== session.userId) {
      res.status(403).json({ error: 'Session does not belong to the signed-in user.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const questionId = sanitizeString(body.questionId, 64);
    const selectedOptionIds = Array.isArray(body.selectedOptionIds)
      ? body.selectedOptionIds.map((id) => sanitizeString(id, 24))
      : [];
    const textAnswer = typeof body.textAnswer === 'string' ? body.textAnswer.slice(0, 3000) : '';

    try {
      const feedback = await checkSinglePracticeQuestion({
        session,
        questionId,
        selectedOptionIds,
        textAnswer,
      });

      if (!feedback) {
        res
          .status(400)
          .json({ error: 'Instant answer verification is only enabled for practice quizzes.' });
        return;
      }

      res.json({ feedback });
    } catch (err) {
      if (err instanceof AiGradingError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  }
);

app.post(
  '/api/exams/:id/submit',
  attachOptionalAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser ?? null;
    const exam = getRawExamById(String(req.params.id));
    if (!exam || !canUserAccessExam(exam, user)) {
      res.status(404).json({ error: 'Assessment not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const sessionId = sanitizeString(body.sessionId, 64) || undefined;
    const serverSess = sessionId ? getServerSession(sessionId) : undefined;

    if (exam.requiresEntryCode) {
      if (!serverSess || serverSess.examId !== exam.id) {
        res.status(403).json({ error: 'Valid unlocked exam session is required for submission.' });
        return;
      }
    }

    const submitEligibility = checkExamSubmissionEligibility(exam, user, serverSess);
    if ('error' in submitEligibility) {
      res.status(submitEligibility.status).json({ error: submitEligibility.error });
      return;
    }

    const answersRaw =
      body.answers && typeof body.answers === 'object' ? (body.answers as Record<string, unknown>) : {};
    const textRaw =
      body.textAnswers && typeof body.textAnswers === 'object'
        ? (body.textAnswers as Record<string, unknown>)
        : {};

    const answers: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(answersRaw)) {
      if (Array.isArray(v)) {
        answers[k] = v.map((id) => sanitizeString(id, 24)).slice(0, 6);
      }
    }

    const textAnswers: Record<string, string> = {};
    for (const [k, v] of Object.entries(textRaw)) {
      if (typeof v === 'string') {
        textAnswers[k] = v.slice(0, 3000);
      }
    }

    const flaggedIds = Array.isArray(body.flaggedIds)
      ? body.flaggedIds.map((id) => sanitizeString(id, 64))
      : [];
    const questionOrder = Array.isArray(body.questionOrder)
      ? body.questionOrder.map((id) => sanitizeString(id, 64))
      : undefined;

    try {
      const attempt = await gradeAndStoreSubmission({
        exam,
        user,
        candidateName: sanitizeString(body.candidateName, 80),
        answers,
        textAnswers,
        flaggedIds,
        questionOrder,
        durationSecondsUsed: Number(body.durationSecondsUsed) || 1,
        tabSwitchCount:
          typeof body.tabSwitchCount === 'number' && Number.isFinite(body.tabSwitchCount)
            ? Math.max(0, Math.floor(body.tabSwitchCount))
            : undefined,
        sessionId,
      });

      res.status(201).json({ attempt });
    } catch (err) {
      if (err instanceof AiGradingError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  }
);

app.get('/api/attempts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const attempts = listAttemptsForUser(req.currentUser!);
  res.json({ attempts });
});

app.delete('/api/attempts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const deleted = deleteAttemptForUser(String(req.params.id), req.currentUser!);
  if (!deleted) {
    res.status(404).json({ error: 'Result record not found or access denied.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/attempts/:id/override', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const questionId = sanitizeString(body.questionId, 64);
  const pointsEarned = Number(body.pointsEarned);
  const overrideNote = typeof body.overrideNote === 'string' ? body.overrideNote : undefined;

  if (!questionId) {
    res.status(400).json({ error: 'Question identifier is required.' });
    return;
  }

  const outcome = overrideAttemptQuestionGrade({
    attemptId: String(req.params.id),
    user: req.currentUser!,
    questionId,
    pointsEarned,
    overrideNote,
  });

  if (outcome.error || !outcome.attempt) {
    res.status(outcome.status ?? 400).json({ error: outcome.error || 'Unable to update mark.' });
    return;
  }

  res.json({ attempt: outcome.attempt });
});

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }

  if (
    err &&
    typeof err === 'object' &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.too.large'
  ) {
    res.status(413).json({ error: 'Request payload exceeds the 256 KB security limit.' });
    return;
  }

  console.error('[Acadex Server Error]', err);
  if (req.path.startsWith('/api/')) {
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
    return;
  }
  res.status(500).send('An unexpected error occurred.');
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Acadex server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
