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
  addWhitelistEntries,
  approveOrUpdateInstitutionMember,
  buildHydratedActiveSessionPayload,
  canUserAccessExam,
  canUserManageExam,
  canViewExamEntryCode,
  changeUserPassword,
  checkExamLaunchEligibility,
  checkExamSubmissionEligibility,
  checkSinglePracticeQuestion,
  compileInstitutionResults,
  createEmailPasswordResetCode,
  createIndividualUser,
  createInstitutionAccount,
  createMemberResetCode,
  createServerExamSession,
  deleteAttemptForUser,
  deleteCustomExam,
  discardServerSession,
  findActiveUserExamSession,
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
  issueEmailVerificationCode,
  linkUserToInstitution,
  listActiveSessionsForUser,
  listAttemptsForUser,
  listAuditLogsForInstitution,
  listExamsForUser,
  normalizeInstitutionLevel,
  overrideAttemptQuestionGrade,
  publishExamResults,
  recordAuditLog,
  regenerateInstitutionCode,
  regenerateUserRecoveryKey,
  removeMemberFromInstitution,
  removeWhitelistEntry,
  resetPasswordWithRecovery,
  resolveMembershipOnLink,
  rotateExamEntryCode,
  sanitizeAttemptForViewer,
  sanitizeExamForUser,
  saveCustomExam,
  setExamEntryReleaseState,
  toPublicUser,
  unlinkUserFromInstitution,
  updateInstitutionGradingSystem,
  updateInstitutionSettings,
  updateServerSessionProgress,
  updateTeacherGradingSystem,
  updateUserAcademicProfile,
  validateAndBuildExam,
  validateAndBuildGradingSystem,
  verifyExamEntryCode,
  verifyUserEmailWithCode,
} from './server/store.ts';
import type { StoredUser } from './server/store.ts';
import { AiGradingError } from './server/aiGrading.ts';
import {
  isEmailDeliveryConfigured,
  sendEmailVerificationEmail,
  sendPasswordResetEmail,
} from './server/mailer.ts';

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
      res.status(403).json({
        error: 'Your session could not be verified. Please refresh the page and sign in again.',
      });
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
    res.status(403).json({
      error: 'Your session could not be verified. Please refresh the page and sign in again.',
    });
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
    res.json({ institutionName: null, joinPolicy: null });
    return;
  }
  const inst = findInstitutionByEmailDomain(email);
  res.json({
    institutionName: inst ? inst.name : null,
    joinPolicy: inst ? inst.joinPolicy : null,
  });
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
    const joinPolicy =
      body.joinPolicy === 'open' || body.joinPolicy === 'roster_only' || body.joinPolicy === 'approval_required'
        ? body.joinPolicy
        : 'approval_required';

    const result = createInstitutionAccount({
      institutionName,
      adminName,
      email,
      passwordHash,
      domain: domain || undefined,
      level: institutionLevel,
      joinPolicy,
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

  const requestedRole = body.role === 'teacher' ? 'teacher' : 'student';
  let resolvedRole: 'student' | 'teacher' = requestedRole;
  const institutionCode = sanitizeString(body.institutionCode, 32).toUpperCase();
  let studentRegNo = sanitizeString(body.studentRegNo, 40) || undefined;
  let departmentOrClass = sanitizeString(body.departmentOrClass, 60) || undefined;
  let institutionId: string | undefined;
  let membershipStatus: 'approved' | 'pending' = 'approved';

  if (institutionCode) {
    const inst = findInstitutionByCode(institutionCode);
    if (!inst) {
      res.status(400).json({
        error: 'The institution code provided was not found. Leave it blank or verify the code.',
      });
      return;
    }
    const resolution = resolveMembershipOnLink(inst, email, requestedRole);
    if (!resolution.allowed) {
      res.status(403).json({ error: resolution.error || 'Email is not on the institution roster.' });
      return;
    }
    institutionId = inst.id;
    membershipStatus = resolution.status;
    resolvedRole = resolution.resolvedRole;
    if (!studentRegNo && resolution.whitelistEntry?.studentRegNo) {
      studentRegNo = resolution.whitelistEntry.studentRegNo;
    }
    if (!departmentOrClass && resolution.whitelistEntry?.departmentOrClass) {
      departmentOrClass = resolution.whitelistEntry.departmentOrClass;
    }
  } else {
    const domainInst = findInstitutionByEmailDomain(email);
    if (domainInst) {
      const resolution = resolveMembershipOnLink(domainInst, email, requestedRole);
      if (resolution.allowed) {
        institutionId = domainInst.id;
        membershipStatus = resolution.status;
        resolvedRole = resolution.resolvedRole;
        if (!studentRegNo && resolution.whitelistEntry?.studentRegNo) {
          studentRegNo = resolution.whitelistEntry.studentRegNo;
        }
        if (!departmentOrClass && resolution.whitelistEntry?.departmentOrClass) {
          departmentOrClass = resolution.whitelistEntry.departmentOrClass;
        }
      }
    }
  }

  const { user, recoveryKey } = createIndividualUser({
    name,
    email,
    passwordHash,
    role: resolvedRole,
    institutionId,
    membershipStatus,
    studentRegNo,
    departmentOrClass,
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

app.put('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = typeof body.name === 'string' ? sanitizeString(body.name, 80) : undefined;
  if (name !== undefined && name.length < 2) {
    res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    return;
  }
  const studentRegNo =
    body.studentRegNo !== undefined ? sanitizeString(body.studentRegNo, 40) : undefined;
  const departmentOrClass =
    body.departmentOrClass !== undefined ? sanitizeString(body.departmentOrClass, 60) : undefined;

  updateUserAcademicProfile(user, { name, studentRegNo, departmentOrClass });
  res.json({ user: toPublicUser(user) });
});

app.post('/api/auth/verify-email/request', requireAuth, authRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.emailVerified) {
    res.json({ alreadyVerified: true, user: toPublicUser(user) });
    return;
  }
  const issued = issueEmailVerificationCode(user);
  if (isEmailDeliveryConfigured()) {
    try {
      await sendEmailVerificationEmail({
        to: user.email,
        name: user.name,
        code: issued.code,
        expiresMinutes: 15,
      });
      res.json({
        sentViaEmail: true,
        expiresAt: issued.expiresAt,
        user: toPublicUser(user),
      });
      return;
    } catch (err) {
      console.error('Failed to send email verification message:', err);
      res.status(502).json({
        error: 'Unable to send the verification email right now. Please try again later.',
      });
      return;
    }
  }
  res.json({
    sentViaEmail: false,
    code: issued.code,
    expiresAt: issued.expiresAt,
    user: toPublicUser(user),
  });
});

app.post('/api/auth/verify-email/confirm', requireAuth, authRateLimiter, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  const code = sanitizeString((req.body as Record<string, unknown>)?.code, 16);
  const outcome = verifyUserEmailWithCode(user, code);
  if (!outcome.ok) {
    res.status(400).json({ error: outcome.error || 'Verification failed.' });
    return;
  }
  res.json({ verified: true, user: toPublicUser(user) });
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

const forgotPasswordCooldowns = new Map<string, number>();

app.post('/api/auth/forgot-password', authRateLimiter, async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = normalizeEmail(body.email);

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  if (!isEmailDeliveryConfigured()) {
    res.status(503).json({
      error:
        'Password reset emails are not enabled yet. Please ask your school administrator for a temporary reset code.',
    });
    return;
  }

  const now = Date.now();
  const nextAllowedAt = forgotPasswordCooldowns.get(email) ?? 0;
  if (now < nextAllowedAt) {
    const waitSeconds = Math.max(1, Math.ceil((nextAllowedAt - now) / 1000));
    res.status(429).json({
      error: `Please wait ${waitSeconds}s before requesting another reset code.`,
      retryAfterSeconds: waitSeconds,
    });
    return;
  }

  forgotPasswordCooldowns.set(email, now + 45 * 1000);
  if (forgotPasswordCooldowns.size > 5000) {
    forgotPasswordCooldowns.clear();
  }

  const issued = createEmailPasswordResetCode(email);
  if (issued) {
    try {
      await sendPasswordResetEmail({
        to: issued.user.email,
        name: issued.user.name,
        code: issued.code,
        expiresMinutes: 15,
      });
    } catch (err) {
      console.error('Failed to send password reset email:', err);
      res.status(502).json({
        error:
          'Unable to send the reset code right now. Please try again later or ask your administrator for help.',
      });
      return;
    }
  }

  res.json({
    ok: true,
    message:
      'If an account matches that email address, a 6-digit password reset code has been sent.',
  });
});

app.post('/api/auth/reset-password', authRateLimiter, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = normalizeEmail(body.email);
  const recoveryCode = sanitizeString(body.recoveryCode, 64);

  if (!isValidEmail(email) || !recoveryCode) {
    res.status(400).json({ error: 'Valid email and verification code are required.' });
    return;
  }

  const lockedSeconds = checkLoginLockout(email);
  if (lockedSeconds > 0) {
    res.status(429).json({
      error: `Too many failed reset attempts. Please wait ${Math.ceil(lockedSeconds / 60)} minute(s).`,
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
        error: 'Too many failed reset attempts. Temporarily locked for 5 minutes.',
        retryAfterSeconds: status.lockedSeconds,
      });
      return;
    }
    res.status(401).json({ error: result.error || 'Invalid or expired verification code.' });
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
  const result = linkUserToInstitution(user, code);
  if (result.error || !result.institution) {
    res
      .status(result.error?.includes('roster') ? 403 : 404)
      .json({ error: result.error || 'No institution found matching that join code.' });
    return;
  }
  recordAuditLog({
    institutionId: result.institution.id,
    actor: user,
    action: 'MEMBER_JOINED',
    targetType: 'member',
    targetId: user.id,
    details: `${user.name} (${user.email}) linked via join code (status: ${user.membershipStatus}).`,
  });
  res.json({ user: toPublicUser(user) });
});

app.post('/api/institution/leave', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  if (user.role === 'institution') {
    res.status(400).json({ error: 'Institution administrators cannot leave their organization.' });
    return;
  }
  const prevInstId = user.institutionId;
  unlinkUserFromInstitution(user);
  if (prevInstId) {
    recordAuditLog({
      institutionId: prevInstId,
      actor: user,
      action: 'MEMBER_LEFT',
      targetType: 'member',
      targetId: user.id,
      details: `${user.name} unlinked from the institution.`,
    });
  }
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
        code: '',
        ownerId: '',
        members: [],
        whitelist: [],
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
  if (user.role === 'teacher' && user.membershipStatus !== 'approved') {
    res.status(403).json({
      error: 'Your institution membership is pending administrator approval.',
    });
    return;
  }
  const policy = req.query.policy === 'latest' ? 'latest' : 'best';
  const term = sanitizeString(req.query.term, 40) || undefined;
  const classLevel = sanitizeString(req.query.classLevel, 40) || undefined;
  const report = compileInstitutionResults(user, policy, { term, classLevel });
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
    res.status(403).json({ error: 'You do not have permission to perform this action.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const patch: {
    level?: 'primary' | 'secondary' | 'tertiary';
    joinPolicy?: 'open' | 'approval_required' | 'roster_only';
  } = {};

  if (body.level !== undefined) {
    if (body.level !== 'primary' && body.level !== 'secondary' && body.level !== 'tertiary') {
      res.status(400).json({ error: 'Institution level must be primary, secondary, or tertiary.' });
      return;
    }
    patch.level = body.level;
  }

  if (body.joinPolicy !== undefined) {
    if (
      body.joinPolicy !== 'open' &&
      body.joinPolicy !== 'approval_required' &&
      body.joinPolicy !== 'roster_only'
    ) {
      res.status(400).json({ error: 'Please select a valid member verification policy.' });
      return;
    }
    patch.joinPolicy = body.joinPolicy;
  }

  if (!patch.level && !patch.joinPolicy) {
    res.status(400).json({ error: 'Provide at least one institution setting to update.' });
    return;
  }

  updateInstitutionSettings(inst, patch);
  const changedParts: string[] = [];
  if (patch.level) changedParts.push(`level → ${patch.level}`);
  if (patch.joinPolicy) changedParts.push(`join policy → ${patch.joinPolicy}`);
  recordAuditLog({
    institutionId: inst.id,
    actor: user,
    action: 'SETTINGS_UPDATE',
    targetType: 'institution',
    targetId: inst.id,
    details: `Updated institution settings (${changedParts.join(', ')}).`,
  });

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
    res.status(403).json({ error: 'You do not have permission to perform this action.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  if (body.resetToDefault === true) {
    updateInstitutionGradingSystem(inst, null);
    recordAuditLog({
      institutionId: inst.id,
      actor: user,
      action: 'GRADING_RESET',
      targetType: 'grading_system',
      targetId: inst.id,
      details: `Reset school grading standard to ${inst.level} default.`,
    });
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
  recordAuditLog({
    institutionId: inst.id,
    actor: user,
    action: 'GRADING_UPDATE',
    targetType: 'grading_system',
    targetId: inst.id,
    details: `Updated school grading standard "${gradingSystem.name}" (${gradingSystem.caWeightPercent ?? 30}% CA / ${gradingSystem.examWeightPercent ?? 70}% Exam).`,
  });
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
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    const nextCode = regenerateInstitutionCode(inst);
    recordAuditLog({
      institutionId: inst.id,
      actor: user,
      action: 'JOIN_CODE_ROTATED',
      targetType: 'institution',
      targetId: inst.id,
      details: `Regenerated institution join code (${nextCode}).`,
    });
    res.json({ code: nextCode, user: toPublicUser(user) });
  }
);

app.patch(
  '/api/institution/members/:memberId',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    if (user.role !== 'institution' || !user.institutionId) {
      res.status(403).json({ error: 'Only institution administrators can manage members.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const membershipStatus =
      body.membershipStatus === 'approved' || body.membershipStatus === 'pending'
        ? body.membershipStatus
        : undefined;
    const role = body.role === 'teacher' || body.role === 'student' ? body.role : undefined;
    const studentRegNo =
      body.studentRegNo !== undefined ? sanitizeString(body.studentRegNo, 40) : undefined;
    const departmentOrClass =
      body.departmentOrClass !== undefined ? sanitizeString(body.departmentOrClass, 60) : undefined;

    const updated = approveOrUpdateInstitutionMember({
      institutionId: user.institutionId,
      memberId: String(req.params.memberId),
      membershipStatus,
      role,
      studentRegNo,
      departmentOrClass,
    });
    if (!updated) {
      res.status(404).json({ error: 'Member not found or cannot be modified.' });
      return;
    }
    recordAuditLog({
      institutionId: user.institutionId,
      actor: user,
      action: membershipStatus === 'approved' ? 'MEMBER_APPROVED' : 'MEMBER_UPDATED',
      targetType: 'member',
      targetId: updated.id,
      details: `Updated ${updated.name} (${updated.email}): status=${updated.membershipStatus}, role=${updated.role}${updated.studentRegNo ? `, reg=${updated.studentRegNo}` : ''}.`,
    });
    res.json({ institution: getInstitutionSummary(user.institutionId) });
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
    const targetMember = findUserById(String(req.params.memberId));
    const removed = removeMemberFromInstitution(user.institutionId, String(req.params.memberId));
    if (!removed) {
      res.status(404).json({ error: 'Member not found or cannot be removed.' });
      return;
    }
    recordAuditLog({
      institutionId: user.institutionId,
      actor: user,
      action: 'MEMBER_REMOVED',
      targetType: 'member',
      targetId: String(req.params.memberId),
      details: `Removed ${targetMember?.name || req.params.memberId} (${targetMember?.email || ''}) from institution.`,
    });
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
    recordAuditLog({
      institutionId: user.institutionId,
      actor: user,
      action: 'MEMBER_RESET_CODE',
      targetType: 'member',
      targetId: String(req.params.memberId),
      details: `Issued a temporary 15-minute password reset code for ${created.memberName}.`,
    });
    res.json(created);
  }
);

app.post(
  '/api/institution/whitelist',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    if (user.role !== 'institution' || !user.institutionId) {
      res
        .status(403)
        .json({ error: 'Only institution administrators can manage the pre-approved roster.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawEntries = Array.isArray(body.entries) ? body.entries : [body];
    if (rawEntries.length === 0 || rawEntries.length > 500) {
      res.status(400).json({ error: 'Provide between 1 and 500 roster entries per upload.' });
      return;
    }

    const cleaned: Array<{
      email: string;
      name?: string;
      role: 'student' | 'teacher';
      studentRegNo?: string;
      departmentOrClass?: string;
    }> = [];

    for (const item of rawEntries) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const email = normalizeEmail(obj.email);
      if (!isValidEmail(email)) continue;
      cleaned.push({
        email,
        name: sanitizeString(obj.name, 80) || undefined,
        role: obj.role === 'teacher' ? 'teacher' : 'student',
        studentRegNo: sanitizeString(obj.studentRegNo, 40) || undefined,
        departmentOrClass: sanitizeString(obj.departmentOrClass, 60) || undefined,
      });
    }

    if (cleaned.length === 0) {
      res.status(400).json({ error: 'No valid email addresses were found in your roster submission.' });
      return;
    }

    const result = addWhitelistEntries(user.institutionId, cleaned);
    recordAuditLog({
      institutionId: user.institutionId,
      actor: user,
      action: 'WHITELIST_UPDATED',
      targetType: 'whitelist',
      targetId: user.institutionId,
      details: `Added/updated ${result.addedCount} pre-approved roster entry(ies) (${result.autoApprovedCount} pending member(s) auto-approved).`,
    });
    res.json({
      ...result,
      institution: getInstitutionSummary(user.institutionId),
    });
  }
);

app.delete(
  '/api/institution/whitelist/:entryId',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    if (user.role !== 'institution' || !user.institutionId) {
      res
        .status(403)
        .json({ error: 'Only institution administrators can manage the pre-approved roster.' });
      return;
    }
    const removed = removeWhitelistEntry(user.institutionId, String(req.params.entryId));
    if (!removed) {
      res.status(404).json({ error: 'Roster entry not found.' });
      return;
    }
    recordAuditLog({
      institutionId: user.institutionId,
      actor: user,
      action: 'WHITELIST_REMOVED',
      targetType: 'whitelist',
      targetId: String(req.params.entryId),
      details: 'Removed a pre-approved roster entry.',
    });
    res.json({ institution: getInstitutionSummary(user.institutionId) });
  }
);

app.get(
  '/api/institution/audit-logs',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    if (user.role !== 'institution' || !user.institutionId) {
      res
        .status(403)
        .json({ error: 'Only institution administrators can view the institution activity log.' });
      return;
    }
    const logs = listAuditLogsForInstitution(user.institutionId);
    res.json({ logs });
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
    res.status(400).json({ error: error || 'Please check the assessment details and try again.' });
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
      res.status(400).json({
        error: error || 'One or more imported assessments contain missing or invalid details.',
      });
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

  const { exam, entryCode, error } = validateAndBuildExam(req.body, user, existing);
  if (error || !exam) {
    res.status(400).json({ error: error || 'Please check the assessment details and try again.' });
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
    recordAuditLog({
      institutionId: existing.institutionId || user.institutionId,
      actor: user,
      action: 'ENTRY_CODE_ROTATED',
      targetType: 'exam',
      targetId: existing.id,
      details: `Rotated entry code for "${existing.title}".`,
    });
    res.json({ entryCode: nextCode, exam: sanitizeExamForUser(existing, user) });
  }
);

app.post(
  '/api/exams/:id/entry-code-release',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const existing = getRawExamById(String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'Assessment not found.' });
      return;
    }
    if (!canViewExamEntryCode(existing, user) || !existing.isCustom) {
      res.status(403).json({
        error: 'Only the assessment author or institution administrator can hold or release entry.',
      });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const released = Boolean(body.released);
    const windowMinutes =
      body.windowMinutes === 0
        ? 0
        : typeof body.windowMinutes === 'number' && Number.isFinite(body.windowMinutes)
          ? body.windowMinutes
          : undefined;
    const updated = setExamEntryReleaseState(existing, released, windowMinutes);
    if (!updated) {
      res.status(400).json({ error: 'Unable to update entry release state for this exam.' });
      return;
    }
    recordAuditLog({
      institutionId: existing.institutionId || user.institutionId,
      actor: user,
      action: released ? 'ENTRY_CODE_RELEASED' : 'ENTRY_CODE_HELD',
      targetType: 'exam',
      targetId: existing.id,
      details: released
        ? `Released entry for "${existing.title}"${updated.entryCodeWindowMinutes ? ` (${updated.entryCodeWindowMinutes}m window)` : ''}.`
        : `Locked/held entry for "${existing.title}".`,
    });
    res.json({ exam: sanitizeExamForUser(updated, user) });
  }
);

app.post(
  '/api/exams/:id/publish-results',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const existing = getRawExamById(String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'Assessment not found.' });
      return;
    }
    if (!canUserManageExam(existing, user)) {
      res.status(403).json({
        error: 'Only the assessment author or institution administrator can publish or hold results.',
      });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const published = Boolean(body.published);
    const outcome = publishExamResults(existing, published);
    recordAuditLog({
      institutionId: existing.institutionId || user.institutionId,
      actor: user,
      action: published ? 'RESULTS_PUBLISHED' : 'RESULTS_HELD',
      targetType: 'exam',
      targetId: existing.id,
      details: `${published ? 'Published' : 'Held'} results for "${existing.title}" (${outcome.updatedAttemptCount} submission(s)).`,
    });
    res.json({
      exam: sanitizeExamForUser(outcome.exam, user),
      updatedAttemptCount: outcome.updatedAttemptCount,
    });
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
  if (exam.isCustom && !canUserManageExam(exam, user)) {
    res.status(403).json({
      error: 'Only the assessment author or institution administrator can export this assessment.',
    });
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

  // Concurrent exam sitting lock: prevent parallel sessions for the same student + exam
  if (user && !canUserManageExam(exam, user)) {
    const existingActive = findActiveUserExamSession(exam.id, user.id);
    if (existingActive) {
      const payload = buildHydratedActiveSessionPayload(existingActive, user);
      res.status(409).json({
        error:
          'You already have an active sitting in progress for this assessment. Resume your existing session instead of opening a second tab or device.',
        code: 'ACTIVE_SESSION_EXISTS',
        activeSession: payload,
      });
      return;
    }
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
  const now = Date.now();

  res.json({
    sessionId: session.sessionId,
    startedAt: session.startedAtIso,
    expiresAt: new Date(session.expiresAtMs).toISOString(),
    serverNow: new Date(now).toISOString(),
    secondsRemaining: Math.max(0, Math.ceil((session.expiresAtMs - now) / 1000)),
    exam: sanitized,
    questions,
  });
});

app.get('/api/sessions/active', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.currentUser!;
  const sessions = listActiveSessionsForUser(user.id)
    .map((s) => buildHydratedActiveSessionPayload(s, user))
    .filter((item): item is NonNullable<typeof item> => item !== null);
  res.json({
    sessions,
    serverNow: new Date().toISOString(),
  });
});

app.get('/api/sessions/:sessionId', attachOptionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const session = getServerSession(String(req.params.sessionId));
  if (!session || session.status !== 'active') {
    res.status(404).json({ error: 'This assessment sitting has expired or could not be found.' });
    return;
  }
  if (session.userId && req.currentUser?.id !== session.userId) {
    res.status(403).json({ error: 'This assessment sitting belongs to another account. Please sign in with the right account.' });
    return;
  }
  const payload = buildHydratedActiveSessionPayload(session, req.currentUser ?? null);
  if (!payload) {
    res.status(404).json({ error: 'Assessment no longer accessible.' });
    return;
  }
  res.json({ session: payload });
});

app.put(
  '/api/sessions/:sessionId/progress',
  attachOptionalAuth,
  (req: AuthenticatedRequest, res: Response) => {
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
    let answers: Record<string, string[]> | undefined;
    if (body.answers && typeof body.answers === 'object') {
      answers = {};
      for (const [k, v] of Object.entries(body.answers as Record<string, unknown>)) {
        if (Array.isArray(v)) {
          answers[sanitizeString(k, 64)] = v.map((id) => sanitizeString(id, 24)).slice(0, 6);
        }
      }
    }

    let textAnswers: Record<string, string> | undefined;
    if (body.textAnswers && typeof body.textAnswers === 'object') {
      textAnswers = {};
      for (const [k, v] of Object.entries(body.textAnswers as Record<string, unknown>)) {
        if (typeof v === 'string') {
          textAnswers[sanitizeString(k, 64)] = v.slice(0, 3000);
        }
      }
    }

    const flaggedIds = Array.isArray(body.flaggedIds)
      ? body.flaggedIds.map((id) => sanitizeString(id, 64)).slice(0, 120)
      : undefined;

    const currentIndex =
      typeof body.currentIndex === 'number' && Number.isFinite(body.currentIndex)
        ? Math.max(0, Math.floor(body.currentIndex))
        : undefined;

    const tabSwitchCount =
      typeof body.tabSwitchCount === 'number' && Number.isFinite(body.tabSwitchCount)
        ? Math.max(0, Math.floor(body.tabSwitchCount))
        : undefined;

    const result = updateServerSessionProgress({
      session,
      answers,
      textAnswers,
      flaggedIds,
      currentIndex,
      tabSwitchCount,
    });

    if (!result.ok && 'error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    if (!('session' in result)) {
      res.status(400).json({ error: 'Unable to save your current progress right now.' });
      return;
    }

    const now = Date.now();
    res.json({
      ok: true,
      updatedAt: result.session.updatedAtMs,
      expiresAt: new Date(result.session.expiresAtMs).toISOString(),
      serverNow: new Date(now).toISOString(),
      secondsRemaining: Math.max(0, Math.ceil((result.session.expiresAtMs - now) / 1000)),
    });
  }
);

app.delete(
  '/api/sessions/:sessionId',
  attachOptionalAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const session = getServerSession(String(req.params.sessionId));
    if (!session) {
      res.json({ ok: true });
      return;
    }
    if (session.userId && req.currentUser?.id !== session.userId) {
      res.status(403).json({ error: 'Session does not belong to the signed-in user.' });
      return;
    }
    discardServerSession(session.sessionId);
    res.json({ ok: true });
  }
);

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

    if (serverSess && serverSess.userId && user?.id !== serverSess.userId) {
      res.status(403).json({ error: 'Session does not belong to the signed-in user.' });
      return;
    }

    if (exam.requiresEntryCode) {
      if (!serverSess || serverSess.examId !== exam.id) {
        res.status(403).json({ error: 'Please unlock and start the exam before submitting.' });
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

      res.status(201).json({ attempt: sanitizeAttemptForViewer(attempt, user) });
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
  const outcome = deleteAttemptForUser(String(req.params.id), req.currentUser!);
  if (!outcome.ok) {
    res
      .status(outcome.status ?? 404)
      .json({ error: outcome.error || 'Result record not found or access denied.' });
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
    res.status(400).json({ error: 'Please select a question before saving a mark.' });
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
  res.status(404).json({ error: 'The requested action could not be found.' });
});

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({ error: 'We could not read your request. Please refresh the page and try again.' });
    return;
  }

  if (
    err &&
    typeof err === 'object' &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.too.large'
  ) {
    res.status(413).json({ error: 'This submission or file is too large. Please shorten long text or upload a smaller file.' });
    return;
  }

  console.error('[Acadex Server Error]', err);
  if (req.path.startsWith('/api/')) {
    res.status(500).json({ error: 'Something unexpected went wrong. Please try again in a moment.' });
    return;
  }
  res.status(500).send('Something unexpected went wrong. Please try again in a moment.');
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
    app.use((_req: Request, res: Response) => {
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
