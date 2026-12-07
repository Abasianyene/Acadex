import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../src/types/exam.ts';
import {
  getAppSettingDb,
  loadActiveSessionsDb,
  removeSessionDb,
  removeUserSessionsDb,
  saveSessionDb,
  setAppSettingDb,
} from './db.ts';

function resolveSessionSigningSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  const stored = getAppSettingDb('session_signing_secret');
  if (stored && stored.length >= 32) {
    return stored;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  setAppSettingDb('session_signing_secret', generated);
  return generated;
}

const SESSION_SIGNING_SECRET = resolveSessionSigningSecret();

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const SESSION_COOKIE_NAME = 'acadex_sid';

export interface TokenSession {
  sessionId: string;
  userId: string;
  role: UserRole;
  tokenHash: string | null;
  expiresAt: number;
}

const activeSessions = new Map<string, TokenSession>();

for (const row of loadActiveSessionsDb(Date.now())) {
  activeSessions.set(row.session_id, {
    sessionId: row.session_id,
    userId: row.user_id,
    role: row.role,
    tokenHash: row.token_hash,
    expiresAt: row.expires_at,
  });
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuffer = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(password, salt, 64);
    if (keyBuffer.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuffer, derived);
  } catch {
    return false;
  }
}

function encodeBase64Url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function decodeBase64Url(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function computeTokenDigest(payloadPart: string, validatorSecret: string): string {
  return crypto
    .createHash('sha256')
    .update(`${payloadPart}.${validatorSecret}`)
    .digest('hex');
}

export function createAuthToken(userId: string, role: UserRole): string {
  const sessionId = crypto.randomBytes(24).toString('hex');
  const validator = crypto.randomBytes(24).toString('base64url');
  const expiresAt = Date.now() + TOKEN_TTL_MS;

  const payload = encodeBase64Url(
    JSON.stringify({
      sid: sessionId,
      uid: userId,
      role,
      exp: expiresAt,
    })
  );

  const tokenHash = computeTokenDigest(payload, validator);

  activeSessions.set(sessionId, {
    sessionId,
    userId,
    role,
    tokenHash,
    expiresAt,
  });
  saveSessionDb({
    session_id: sessionId,
    user_id: userId,
    role,
    token_hash: tokenHash,
    expires_at: expiresAt,
  });

  const hmac = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(`${payload}.${validator}`)
    .digest('base64url');
  return `${payload}.${validator}.${hmac}`;
}

export function verifyAuthToken(token: string): TokenSession | null {
  if (!token || typeof token !== 'string' || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [payloadPart, validatorPart, hmacPart] = parts;
  if (!payloadPart || !validatorPart || !hmacPart) return null;

  const expectedHmac = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(`${payloadPart}.${validatorPart}`)
    .digest('base64url');
  const sigBuf = Buffer.from(hmacPart);
  const expectedBuf = Buffer.from(expectedHmac);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(decodeBase64Url(payloadPart)) as {
      sid?: string;
      uid?: string;
      role?: UserRole;
      exp?: number;
    };
    if (!parsed.sid || !parsed.uid || !parsed.exp) return null;
    if (Date.now() > parsed.exp) {
      activeSessions.delete(parsed.sid);
      removeSessionDb(parsed.sid);
      return null;
    }

    const session = activeSessions.get(parsed.sid);
    if (!session || session.userId !== parsed.uid || Date.now() > session.expiresAt) {
      activeSessions.delete(parsed.sid);
      removeSessionDb(parsed.sid);
      return null;
    }

    if (!session.tokenHash) {
      activeSessions.delete(parsed.sid);
      removeSessionDb(parsed.sid);
      return null;
    }

    const presentedHash = computeTokenDigest(payloadPart, validatorPart);
    const presentedBuf = Buffer.from(presentedHash, 'hex');
    const storedBuf = Buffer.from(session.tokenHash, 'hex');
    if (presentedBuf.length !== storedBuf.length || !crypto.timingSafeEqual(presentedBuf, storedBuf)) {
      return null;
    }

    return session;
  } catch {
    return null;
  }
}

export function revokeAuthToken(token: string): void {
  const session = verifyAuthToken(token);
  if (session) {
    activeSessions.delete(session.sessionId);
    removeSessionDb(session.sessionId);
  }
}

export function revokeAllUserSessions(userId: string): void {
  for (const [sid, session] of activeSessions.entries()) {
    if (session.userId === userId) {
      activeSessions.delete(sid);
    }
  }
  removeUserSessionsDb(userId);
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export function extractSessionCookie(req: Request): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = pair.slice(0, eqIndex).trim();
    if (key === SESSION_COOKIE_NAME) {
      const val = pair.slice(eqIndex + 1).trim();
      return val ? decodeURIComponent(val) : null;
    }
  }
  return null;
}

export function isRequestHttps(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSeconds = Math.floor(TOKEN_TTL_MS / 1000);
  const https = isRequestHttps(req);
  const attrs = https
    ? `HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${maxAgeSeconds}`
    : `HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`);
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isRequestHttps(req);
  const attrs = https
    ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0'
    : 'HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; ${attrs}`);
}

export function hasValidCsrfGuard(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'Acadex-SPA') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (typeof origin === 'string' && typeof host === 'string' && host.length > 0) {
    try {
      const parsed = new URL(origin);
      return parsed.host === host;
    } catch {
      return false;
    }
  }
  return false;
}

export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

export function extractEmailDomain(email: string): string {
  const atIndex = email.lastIndexOf('@');
  if (atIndex <= 0) return '';
  return email.slice(atIndex + 1).trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  if (!email || email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function validatePasswordStrength(password: unknown): string | null {
  if (typeof password !== 'string') return 'Password is required.';
  if (password.length < 8) return 'Password must be at least 8 characters long.';
  if (password.length > 128) return 'Password must be at most 128 characters long.';
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include at least one letter and one number.';
  }
  return null;
}

export function sanitizeString(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function stripDangerousKeys<T>(value: T, depth = 0): T {
  if (depth > 12 || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    clean[key] = stripDangerousKeys(val, depth + 1);
  }
  return clean as T;
}

export function generateInstitutionCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i += 1) {
    part1 += alphabet[bytes[i] % alphabet.length];
    part2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  return `ACX-${part1}-${part2}`;
}

export function generateExamEntryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i += 1) {
    part1 += alphabet[bytes[i] % alphabet.length];
  }
  for (let i = 4; i < 6; i += 1) {
    part2 += alphabet[bytes[i] % alphabet.length];
  }
  return `EXM-${part1}-${part2}`;
}

export function generateRecoveryKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let p1 = '';
  let p2 = '';
  for (let i = 0; i < 4; i += 1) {
    p1 += alphabet[bytes[i] % alphabet.length];
    p2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  return `ACX-REC-${p1}-${p2}`;
}

export function generateResetTokenCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function hashSecretToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim().toUpperCase()).digest('hex');
}

export function verifyEntryCodeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided.trim().toUpperCase(), 'utf8');
  const b = Buffer.from(expected.trim().toUpperCase(), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message: string;
}) {
  const buckets = new Map<string, RateLimitBucket>();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const existing = buckets.get(ip);

    if (!existing || now > existing.resetAt) {
      buckets.set(ip, { count: 1, resetAt: now + options.windowMs });
      if (buckets.size > 5000) {
        for (const [key, bucket] of buckets.entries()) {
          if (now > bucket.resetAt) buckets.delete(key);
        }
      }
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: options.message,
        retryAfterSeconds,
      });
      return;
    }

    next();
  };
}

interface LockoutRecord {
  failures: number;
  lockedUntil: number;
}

const loginFailures = new Map<string, LockoutRecord>();
const entryCodeFailures = new Map<string, LockoutRecord>();
const MAX_LOGIN_FAILURES = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;
const ENTRY_LOCKOUT_DURATION_MS = 2 * 60 * 1000;

export function checkLoginLockout(email: string): number {
  const record = loginFailures.get(email);
  if (!record) return 0;
  if (record.lockedUntil > Date.now()) {
    return Math.ceil((record.lockedUntil - Date.now()) / 1000);
  }
  if (record.lockedUntil > 0) {
    loginFailures.delete(email);
  }
  return 0;
}

export function recordLoginFailure(email: string): { lockedSeconds: number; attemptsLeft: number } {
  const existing = loginFailures.get(email) ?? { failures: 0, lockedUntil: 0 };
  const failures = existing.failures + 1;
  if (failures >= MAX_LOGIN_FAILURES) {
    const lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
    loginFailures.set(email, { failures, lockedUntil });
    return { lockedSeconds: Math.ceil(LOCKOUT_DURATION_MS / 1000), attemptsLeft: 0 };
  }
  loginFailures.set(email, { failures, lockedUntil: 0 });
  return { lockedSeconds: 0, attemptsLeft: MAX_LOGIN_FAILURES - failures };
}

export function clearLoginFailures(email: string): void {
  loginFailures.delete(email);
}

export function checkEntryCodeLockout(key: string): number {
  const record = entryCodeFailures.get(key);
  if (!record) return 0;
  if (record.lockedUntil > Date.now()) {
    return Math.ceil((record.lockedUntil - Date.now()) / 1000);
  }
  if (record.lockedUntil > 0) {
    entryCodeFailures.delete(key);
  }
  return 0;
}

export function recordEntryCodeFailure(key: string): { lockedSeconds: number; attemptsLeft: number } {
  const existing = entryCodeFailures.get(key) ?? { failures: 0, lockedUntil: 0 };
  const failures = existing.failures + 1;
  if (failures >= MAX_LOGIN_FAILURES) {
    const lockedUntil = Date.now() + ENTRY_LOCKOUT_DURATION_MS;
    entryCodeFailures.set(key, { failures, lockedUntil });
    return { lockedSeconds: Math.ceil(ENTRY_LOCKOUT_DURATION_MS / 1000), attemptsLeft: 0 };
  }
  entryCodeFailures.set(key, { failures, lockedUntil: 0 });
  return { lockedSeconds: 0, attemptsLeft: MAX_LOGIN_FAILURES - failures };
}

export function clearEntryCodeFailures(key: string): void {
  entryCodeFailures.delete(key);
}

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-XSS-Protection', '0');
  next();
}
