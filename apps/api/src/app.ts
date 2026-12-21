import crypto from 'node:crypto';
import path from 'node:path';
import Fastify, { type FastifyRequest, type FastifyReply } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import type { PrismaClient, Prisma, User } from '@prisma/client';
import {
  adminLoginSchema,
  changeAdminPasswordSchema,
  contactDecisionSchema,
  createContactRequestSchema,
  createInviteSchema,
  createProfileSchema,
  createReportSchema,
  formatIndianPhoneDisplay,
  normalizeIndianPhone,
  profileDecisionSchema,
  registrationDecisionSchema,
  reportResolveSchema,
  sendOtpSchema,
  signupRequestSchema,
  updateProfileSchema,
  verifyOtpSchema
} from '@madhwa/shared';
import type { AppEnv } from './config/env.js';
import {
  extractSessionToken,
  makeAuthGuards,
  SESSION_COOKIE_NAME,
  SESSION_TTL_DAYS,
  hashSessionToken
} from './plugins/auth.js';
import { hashPassword, verifyPassword } from './services/password.js';
import {
  createOtpProvider,
  generateOtpCode,
  hashOtpCode,
  type IOtpProvider
} from './services/otp.js';
import {
  createStorageService,
  MAX_PHOTO_BYTES,
  type IStorageService
} from './services/storage.js';
import {
  getAdminAuditAndAnalytics,
  getAdminCounts,
  writeAuditLog
} from './services/audit.js';
import { presentProfileDetail, presentProfileSummary } from './services/presenter.js';

export interface BuildAppOptions {
  prisma: PrismaClient;
  env: AppEnv;
  otpProvider?: IOtpProvider;
  storage?: IStorageService;
  uploadsDir?: string;
}

export async function buildApp(opts: BuildAppOptions) {
  const { prisma, env } = opts;
  const uploadsDir = opts.uploadsDir ?? path.resolve(process.cwd(), 'uploads');
  const otpProvider = opts.otpProvider ?? createOtpProvider(env);
  const storage = opts.storage ?? createStorageService(env, uploadsDir);

  const app = Fastify({ logger: env.NODE_ENV !== 'test', trustProxy: true });
  app.decorateRequest('currentUser', null);

  await app.register(helmet, {
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  });

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        cb(null, true);
      } else {
        cb(null, false);
      }
    },
    credentials: true
  });

  await app.register(cookie);
  await app.register(multipart, {
    limits: {
      fileSize: MAX_PHOTO_BYTES,
      files: 4
    }
  });

  if (env.NODE_ENV !== 'test') {
    await app.register(rateLimit, {
      max: 120,
      timeWindow: '1 minute'
    });
  }

  const { attachUser, requireAuth, requireAdmin } = makeAuthGuards(prisma, env.SESSION_SECRET);
  app.addHook('onRequest', attachUser);

  // Health
  app.get('/api/health', async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, service: 'madhwa-vivaha-api', otpMode: env.OTP_MODE };
  });

  // --- AUTH & CLOSED-COMMUNITY SIGN-UP ---
  app.post('/api/auth/signup-request', async (req, reply) => {
    const parsed = signupRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message || 'Invalid sign-up details.' });
    }
    const normPhone = normalizeIndianPhone(parsed.data.phone);
    if (!normPhone) {
      return reply.code(400).send({
        error: 'Please enter a valid 10-digit Indian mobile number (starting with 6, 7, 8, or 9).'
      });
    }
    const displayPhone = formatIndianPhoneDisplay(normPhone);
    const existingUser = await prisma.user.findUnique({ where: { phone: normPhone } });
    if (existingUser) {
      return reply.code(409).send({
        error: 'This mobile number is already approved. Please switch to Sign In.'
      });
    }

    const cleanName = parsed.data.name.trim();
    const cleanReferredBy = (parsed.data.referredBy || '').trim();

    const saved = await prisma.registrationRequest.upsert({
      where: { phone: normPhone },
      update: {
        phoneDisplay: displayPhone,
        name: cleanName,
        referredBy: cleanReferredBy,
        status: 'PENDING_ADMIN',
        reviewedByUserId: null,
        reviewedAt: null
      },
      create: {
        phone: normPhone,
        phoneDisplay: displayPhone,
        name: cleanName,
        referredBy: cleanReferredBy,
        status: 'PENDING_ADMIN'
      }
    });

    await writeAuditLog(prisma, {
      fallbackPhone: displayPhone,
      action: 'SIGNUP_REQUESTED',
      targetId: saved.id,
      details: `Sign-up request by ${cleanName} (${displayPhone})${cleanReferredBy ? ` • Referred by: ${cleanReferredBy}` : ''}`,
      ipAddress: req.ip
    });

    return reply.code(201).send({
      ok: true,
      phone: displayPhone,
      name: saved.name,
      referredBy: saved.referredBy,
      status: saved.status,
      message: `Thank you! Community Admin (Ashwini) will contact you on ${displayPhone} for verification before activating your access.`
    });
  });

  app.post('/api/auth/send-otp', async (req, reply) => {
    const parsed = sendOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid Indian mobile number.' });
    }
    const normPhone = normalizeIndianPhone(parsed.data.phone);
    if (!normPhone) {
      return reply.code(400).send({
        error: 'Please enter a valid 10-digit Indian mobile number (starting with 6, 7, 8, or 9).'
      });
    }
    const displayPhone = formatIndianPhoneDisplay(normPhone);
    const existingUser = await prisma.user.findUnique({ where: { phone: normPhone } });

    if (!existingUser) {
      const regReq = await prisma.registrationRequest.findUnique({ where: { phone: normPhone } });
      await writeAuditLog(prisma, {
        fallbackPhone: displayPhone,
        action: 'LOGIN_BLOCKED_UNAPPROVED',
        targetId: regReq?.id ?? '',
        details: `Blocked OTP request for unapproved mobile ${displayPhone} (status: ${regReq?.status ?? 'NONE'})`,
        ipAddress: req.ip
      });

      const msg =
        regReq?.status === 'PENDING_ADMIN'
          ? 'Your sign-up request is awaiting admin approval. Ashwini will contact you on this number for verification.'
          : regReq?.status === 'DECLINED'
            ? 'Your registration request was not approved. Please contact Community Admin (Ashwini).'
            : 'Closed community access: please sign up first so our admin can contact you for verification.';

      return reply.code(403).send({
        error: msg,
        registrationStatus: regReq?.status ?? 'NONE'
      });
    }

    if (existingUser.role === 'ADMIN') {
      await writeAuditLog(prisma, {
        user: existingUser,
        fallbackPhone: displayPhone,
        action: 'ADMIN_OTP_BLOCKED',
        details: `Blocked SMS/Demo OTP attempt for admin mobile ${displayPhone}`,
        ipAddress: req.ip
      });
      return reply.code(403).send({
        error: 'SMS OTP is disabled for admin accounts. Please use the dedicated Admin Sign In (/admin/login).',
        isAdminAccount: true
      });
    }

    const code = generateOtpCode(normPhone, env.OTP_MODE);
    const codeHash = hashOtpCode(normPhone, code, env.SESSION_SECRET);

    await prisma.otpChallenge.create({
      data: {
        phone: normPhone,
        codeHash,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000)
      }
    });

    const delivery = await otpProvider.sendOtp(normPhone, code);

    await writeAuditLog(prisma, {
      user: existingUser,
      fallbackPhone: displayPhone,
      action: 'OTP_REQUESTED',
      details: `Requested ${env.OTP_MODE} SMS OTP for ${displayPhone}`,
      ipAddress: req.ip
    });

    return {
      ok: true,
      phone: displayPhone,
      isNewUser: false,
      otpMode: env.OTP_MODE,
      ...(delivery.demoCode ? { demoCode: delivery.demoCode } : {}),
      message: delivery.demoCode ? 'Demo SMS code generated.' : 'SMS code sent.'
    };
  });

  async function issueUserSession(
    user: User,
    req: FastifyRequest,
    reply: FastifyReply,
    ttlHours: number
  ) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(rawToken, env.SESSION_SECRET);
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

    await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        ipAddress: req.ip,
        expiresAt
      }
    });

    reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      path: '/',
      expires: expiresAt
    });

    const adminCounts = await getAdminCounts(prisma);
    return {
      token: rawToken,
      user: {
        id: user.id,
        phone: user.phoneDisplay,
        name: user.name,
        role: user.role,
        city: user.city,
        relation: user.relation
      },
      isNewUser: false,
      adminCounts
    };
  }

  app.post('/api/auth/verify-otp', async (req, reply) => {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid verification input.' });
    }
    const normPhone = normalizeIndianPhone(parsed.data.phone);
    if (!normPhone) {
      return reply.code(400).send({ error: 'Valid Indian mobile number is required.' });
    }
    const displayPhone = formatIndianPhoneDisplay(normPhone);

    const user = await prisma.user.findUnique({ where: { phone: normPhone } });
    if (!user) {
      await writeAuditLog(prisma, {
        fallbackPhone: displayPhone,
        action: 'LOGIN_BLOCKED_UNAPPROVED',
        details: `Blocked OTP verification for unapproved mobile ${displayPhone}`,
        ipAddress: req.ip
      });
      return reply.code(403).send({
        error: 'Account not approved yet. Please submit Sign Up and wait for admin verification.'
      });
    }

    if (user.role === 'ADMIN') {
      await writeAuditLog(prisma, {
        user,
        fallbackPhone: displayPhone,
        action: 'ADMIN_OTP_BLOCKED',
        details: `Blocked OTP verification attempt for admin mobile ${displayPhone}`,
        ipAddress: req.ip
      });
      return reply.code(403).send({
        error: 'SMS OTP is disabled for admin accounts. Please use Admin Sign In (/admin/login).'
      });
    }

    const challenge = await prisma.otpChallenge.findFirst({
      where: {
        phone: normPhone,
        consumedAt: null,
        expiresAt: { gt: new Date() }
      },
      orderBy: { createdAt: 'desc' }
    });

    const expectedHash = hashOtpCode(normPhone, parsed.data.code, env.SESSION_SECRET);
    if (!challenge || challenge.attempts >= 5 || challenge.codeHash !== expectedHash) {
      if (challenge && challenge.attempts < 5) {
        await prisma.otpChallenge.update({
          where: { id: challenge.id },
          data: { attempts: { increment: 1 } }
        });
      }
      await writeAuditLog(prisma, {
        user,
        fallbackPhone: displayPhone,
        action: 'LOGIN_FAILED',
        details: `Invalid or expired SMS code entered for ${displayPhone}`,
        ipAddress: req.ip
      });
      return reply.code(400).send({ error: 'Invalid or expired 6-digit SMS code.' });
    }

    await prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: new Date() }
    });

    await writeAuditLog(prisma, {
      user,
      action: 'LOGIN_SUCCESS',
      targetId: user.id,
      details: `Signed in as ${user.name} (${user.role})`,
      ipAddress: req.ip
    });

    return issueUserSession(user, req, reply, SESSION_TTL_DAYS * 24);
  });

  app.post('/api/auth/admin-login', async (req, reply) => {
    const parsed = adminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid credentials.' });
    }
    const normPhone = normalizeIndianPhone(parsed.data.phone);
    if (!normPhone) {
      return reply.code(400).send({ error: 'Valid Indian mobile number is required.' });
    }
    const displayPhone = formatIndianPhoneDisplay(normPhone);

    const user = await prisma.user.findUnique({ where: { phone: normPhone } });
    if (!user || user.role !== 'ADMIN') {
      await writeAuditLog(prisma, {
        fallbackPhone: displayPhone,
        action: 'ADMIN_LOGIN_FAILED',
        details: `Admin login attempted with non-admin mobile ${displayPhone}`,
        ipAddress: req.ip
      });
      return reply.code(401).send({ error: 'Invalid admin credentials.' });
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await writeAuditLog(prisma, {
        user,
        action: 'ADMIN_LOGIN_LOCKED',
        targetId: user.id,
        details: `Blocked admin login while account locked (${displayPhone})`,
        ipAddress: req.ip
      });
      return reply.code(429).send({
        error: 'Too many failed password attempts. Please wait 15 minutes and try again.'
      });
    }

    let storedHash = user.passwordHash;
    if (!storedHash && env.ADMIN_PASSWORD) {
      storedHash = await hashPassword(env.ADMIN_PASSWORD);
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: storedHash }
      });
    }
    if (!storedHash) {
      return reply.code(503).send({
        error: 'Admin password is not configured. Set ADMIN_PASSWORD on the server first.'
      });
    }

    const valid = await verifyPassword(parsed.data.password, storedHash);
    if (!valid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= 5;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil: shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null
        }
      });
      await writeAuditLog(prisma, {
        user,
        action: shouldLock ? 'ADMIN_LOGIN_LOCKED' : 'ADMIN_LOGIN_FAILED',
        targetId: user.id,
        details: shouldLock
          ? `Admin account locked for 15 minutes after 5 failed password attempts (${displayPhone})`
          : `Failed admin password attempt (${nextAttempts}/5) for ${displayPhone}`,
        ipAddress: req.ip
      });
      return reply.code(shouldLock ? 429 : 401).send({
        error: shouldLock
          ? 'Too many failed password attempts. Account locked for 15 minutes.'
          : 'Invalid admin credentials.'
      });
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil) {
      await prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null }
      });
    }

    await writeAuditLog(prisma, {
      user,
      action: 'ADMIN_LOGIN_SUCCESS',
      targetId: user.id,
      details: `Admin signed in via password: ${user.name} (${displayPhone})`,
      ipAddress: req.ip
    });

    // Shorter 24h session TTL for privileged admin sessions
    return issueUserSession(user, req, reply, 24);
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (req) => {
    const user = req.currentUser!;
    const adminCounts = await getAdminCounts(prisma);
    return {
      user: {
        id: user.id,
        phone: user.phoneDisplay,
        name: user.name,
        role: user.role,
        city: user.city,
        relation: user.relation
      },
      adminCounts
    };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME];
    const headerTok =
      typeof req.headers['x-session-token'] === 'string' ? req.headers['x-session-token'] : null;
    const rawTok = rawCookie || headerTok;

    if (rawTok) {
      const tokenHash = hashSessionToken(rawTok, env.SESSION_SECRET);
      await prisma.session.deleteMany({ where: { tokenHash } });
    }
    if (req.currentUser) {
      await writeAuditLog(prisma, {
        user: req.currentUser,
        action: 'LOGOUT',
        targetId: req.currentUser.id,
        details: `Signed out: ${req.currentUser.name}`,
        ipAddress: req.ip
      });
    }
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return { ok: true };
  });

  // --- PHOTO UPLOADS & PRIVATE PHOTO SERVING ---
  async function extractUploadBuffer(
    req: FastifyRequest
  ): Promise<{ ok: true; buffer: Buffer } | { ok: false; error: string }> {
    if (req.isMultipart()) {
      const file = await req.file();
      if (!file) {
        return { ok: false, error: 'No image file provided.' };
      }
      return { ok: true, buffer: await file.toBuffer() };
    }
    const body = req.body as { dataUrl?: string } | null;
    const dataUrl = body?.dataUrl || '';
    const match = /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/.exec(dataUrl);
    if (!match) {
      return { ok: false, error: 'Only JPEG, PNG, or WebP images are supported.' };
    }
    return { ok: true, buffer: Buffer.from(match[2], 'base64') };
  }

  async function sendStoredPhoto(decodedKey: string, reply: FastifyReply) {
    const signed = await storage.getSignedPhotoUrl(decodedKey);
    if (signed) {
      return reply.redirect(signed);
    }
    const file = await storage.getPhotoStream(decodedKey);
    if (!file) {
      return reply.code(404).send({ error: 'Photo not found.' });
    }
    return reply
      .header('Cache-Control', 'private, max-age=300')
      .type(file.mimeType)
      .send(file.buffer);
  }

  app.post('/api/uploads', { preHandler: requireAuth }, async (req, reply) => {
    const user = req.currentUser!;
    const extracted = await extractUploadBuffer(req);
    if (!extracted.ok) {
      return reply.code(400).send({ error: extracted.error });
    }

    try {
      const stored = await storage.putPhoto(extracted.buffer, `uploads/${user.id}`);
      await writeAuditLog(prisma, {
        user,
        action: 'PHOTO_UPLOADED',
        targetId: stored.storageKey,
        details: `Uploaded sanitized photo (${stored.sizeBytes} bytes)`,
        ipAddress: req.ip
      });
      return reply.code(201).send({
        storageKey: stored.storageKey,
        url: `/api/photos/${encodeURIComponent(stored.storageKey)}`,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes
      });
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Failed to process image.'
      });
    }
  });

  app.get('/api/photos/*', { preHandler: requireAuth }, async (req, reply) => {
    const rawKey = (req.params as { '*': string })['*'] || '';
    const decodedKey = decodeURIComponent(rawKey);

    const photoRow = await prisma.profilePhoto.findFirst({
      where: { storageKey: decodedKey },
      include: { profile: true }
    });

    const viewer = req.currentUser;
    if (photoRow) {
      const isPrivileged = Boolean(
        viewer && (viewer.role === 'ADMIN' || viewer.id === photoRow.profile.ownerUserId)
      );
      if (photoRow.profile.status !== 'APPROVED' && !isPrivileged) {
        return reply.code(403).send({ error: 'Photo is awaiting admin approval.' });
      }
    } else {
      const ownsDraft = Boolean(
        viewer &&
          (viewer.role === 'ADMIN' || decodedKey.startsWith(`uploads/${viewer.id}/`))
      );
      if (!ownsDraft) {
        return reply.code(403).send({ error: 'Unauthorized photo access.' });
      }
    }

    return sendStoredPhoto(decodedKey, reply);
  });

  // --- PROFILES ---
  app.get('/api/profiles', { preHandler: requireAuth }, async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const viewer = req.currentUser;

    const where: Prisma.ProfileWhereInput = { status: 'APPROVED' };
    const andClauses: Prisma.ProfileWhereInput[] = [];

    if (q.city?.trim()) {
      const city = q.city.trim();
      andClauses.push({
        OR: [
          { city: { contains: city, mode: 'insensitive' } },
          { familyOrigin: { contains: city, mode: 'insensitive' } }
        ]
      });
    }
    if (q.matha?.trim() && q.matha !== 'Any Matha') {
      andClauses.push({ matha: { contains: q.matha.trim(), mode: 'insensitive' } });
    }
    if (q.gotra?.trim() && q.gotra !== 'Any Gotra') {
      andClauses.push({ gotra: { equals: q.gotra.trim(), mode: 'insensitive' } });
    }
    if (q.gender?.trim() && q.gender !== 'All') {
      const g = q.gender.trim().toUpperCase();
      if (g === 'BRIDE' || g === 'GROOM') {
        andClauses.push({ gender: g });
      }
    }
    if (q.education?.trim() && q.education !== 'Any Degree') {
      const ed = q.education.trim();
      if (/b\.e\.|m\.tech|eng/i.test(ed)) {
        andClauses.push({
          OR: [
            { education: { contains: 'B.E.', mode: 'insensitive' } },
            { education: { contains: 'M.Tech', mode: 'insensitive' } },
            { education: { contains: 'B.Tech', mode: 'insensitive' } }
          ]
        });
      } else if (/ca|mba/i.test(ed)) {
        andClauses.push({
          OR: [
            { education: { contains: 'CA', mode: 'insensitive' } },
            { education: { contains: 'Chartered', mode: 'insensitive' } },
            { education: { contains: 'MBA', mode: 'insensitive' } }
          ]
        });
      } else if (/mbbs|md/i.test(ed)) {
        andClauses.push({
          OR: [
            { education: { contains: 'MBBS', mode: 'insensitive' } },
            { education: { contains: 'MD', mode: 'insensitive' } }
          ]
        });
      } else {
        andClauses.push({ education: { contains: ed, mode: 'insensitive' } });
      }
    }
    if (q.minAge && !Number.isNaN(Number(q.minAge))) {
      andClauses.push({ age: { gte: Number(q.minAge) } });
    }
    if (q.maxAge && !Number.isNaN(Number(q.maxAge))) {
      andClauses.push({ age: { lte: Number(q.maxAge) } });
    }
    if (q.search?.trim()) {
      const s = q.search.trim();
      andClauses.push({
        OR: [
          { fullName: { contains: s, mode: 'insensitive' } },
          { city: { contains: s, mode: 'insensitive' } },
          { familyOrigin: { contains: s, mode: 'insensitive' } },
          { gotra: { contains: s, mode: 'insensitive' } },
          { matha: { contains: s, mode: 'insensitive' } },
          { education: { contains: s, mode: 'insensitive' } }
        ]
      });
    }
    if (andClauses.length) {
      where.AND = andClauses;
    }

    const profiles = await prisma.profile.findMany({
      where,
      include: { photos: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { createdAt: 'asc' }
    });

    const reqMap = new Map<string, Awaited<ReturnType<typeof prisma.contactRequest.findFirst>>>();
    if (viewer && profiles.length) {
      const reqs = await prisma.contactRequest.findMany({
        where: {
          requesterUserId: viewer.id,
          targetProfileId: { in: profiles.map((p) => p.id) }
        },
        orderBy: { createdAt: 'desc' }
      });
      for (const r of reqs) {
        if (!reqMap.has(r.targetProfileId)) reqMap.set(r.targetProfileId, r);
      }
    }

    const presented = await Promise.all(
      profiles.map((p) => presentProfileSummary(p, viewer, reqMap.get(p.id) ?? null, storage))
    );

    const activeFilterKeys = Object.entries(q).filter(([, v]) => Boolean(v && v.trim()));
    if (viewer && activeFilterKeys.length > 0) {
      await writeAuditLog(prisma, {
        user: viewer,
        action: 'SEARCH_FILTERED',
        details: `Filtered profiles (${activeFilterKeys.map(([k, v]) => `${k}=${v}`).join(', ')}) -> ${presented.length} results`,
        ipAddress: req.ip
      });
    }

    return {
      profiles: presented,
      total: presented.length,
      adminCounts: await getAdminCounts(prisma)
    };
  });

  app.get('/api/profiles/:code', { preHandler: requireAuth }, async (req, reply) => {
    const { code } = req.params as { code: string };
    const viewer = req.currentUser;
    const profile = await prisma.profile.findFirst({
      where: { OR: [{ displayCode: code }, { id: code }] },
      include: { photos: { orderBy: { sortOrder: 'asc' } } }
    });

    if (!profile) {
      return reply.code(404).send({ error: 'Profile not found.' });
    }

    const isPrivileged = Boolean(
      viewer && (viewer.role === 'ADMIN' || viewer.id === profile.ownerUserId)
    );
    if (profile.status !== 'APPROVED' && !isPrivileged) {
      return reply.code(403).send({ error: 'Profile is awaiting admin approval.' });
    }

    const contactReq = viewer
      ? await prisma.contactRequest.findFirst({
          where: { requesterUserId: viewer.id, targetProfileId: profile.id },
          orderBy: { createdAt: 'desc' }
        })
      : null;

    if (viewer) {
      await writeAuditLog(prisma, {
        user: viewer,
        action: 'PROFILE_VIEWED',
        targetId: profile.displayCode,
        details: `Viewed profile ${profile.fullName} (${profile.displayCode})`,
        ipAddress: req.ip
      });
    }

    return {
      profile: await presentProfileDetail(profile, viewer, contactReq, storage)
    };
  });

  async function verifyAndResolvePhotos(
    photoKeys: string[],
    userRole: string,
    userId: string,
    allowedExistingKeys?: Set<string>,
    allowedPrefix?: string
  ): Promise<
    | { ok: true; photos: { storageKey: string; mimeType: string; sizeBytes: number }[] }
    | { ok: false; status: number; error: string }
  > {
    if (new Set(photoKeys).size !== photoKeys.length) {
      return { ok: false, status: 400, error: 'Duplicate photos are not allowed.' };
    }
    const verifiedPhotos: { storageKey: string; mimeType: string; sizeBytes: number }[] = [];
    for (const key of photoKeys) {
      const allowedOwner =
        userRole === 'ADMIN' ||
        Boolean(allowedExistingKeys?.has(key)) ||
        (allowedPrefix ? key.startsWith(allowedPrefix) : false) ||
        (userId ? key.startsWith(`uploads/${userId}/`) || key.startsWith('seed/') : false);
      if (!allowedOwner) {
        return { ok: false, status: 403, error: 'Invalid photo ownership.' };
      }
      if (env.STORAGE_MODE === 'local') {
        const stream = await storage.getPhotoStream(key);
        if (!stream) {
          return { ok: false, status: 400, error: `Photo not found: ${key}` };
        }
        verifiedPhotos.push({
          storageKey: key,
          mimeType: stream.mimeType,
          sizeBytes: stream.buffer.byteLength
        });
      } else {
        verifiedPhotos.push({ storageKey: key, mimeType: 'image/webp', sizeBytes: 0 });
      }
    }
    return { ok: true, photos: verifiedPhotos };
  }

  function mapProfileFields(data: ReturnType<typeof createProfileSchema.parse>) {
    return {
      fullName: data.fullName,
      gender: data.gender,
      age: data.age,
      height: data.height,
      gotra: data.gotra,
      matha: data.matha,
      nakshatraRashi: data.nakshatraRashi,
      motherTongue: data.motherTongue,
      languagesSpoken: data.languagesSpoken,
      education: data.education,
      profession: data.profession,
      city: data.city,
      familyOrigin: data.familyOrigin,
      bio: data.bio,
      fatherName: data.fatherName,
      fatherOccupation: data.fatherOccupation,
      fatherCity: data.fatherCity,
      motherName: data.motherName,
      motherOccupation: data.motherOccupation,
      motherCity: data.motherCity,
      contactPhone: formatIndianPhoneDisplay(data.contactPhone),
      residentialAddress: data.residentialAddress
    };
  }

  async function nextProfileDisplayCode() {
    const existingCodes = await prisma.profile.findMany({ select: { displayCode: true } });
    let maxNum = 1047;
    for (const row of existingCodes) {
      const m = /^MV-(\d+)$/.exec(row.displayCode);
      if (m) {
        const n = Number(m[1]);
        if (n > maxNum) maxNum = n;
      }
    }
    return `MV-${maxNum + 1}`;
  }

  app.post('/api/profiles', { preHandler: requireAuth }, async (req, reply) => {
    const user = req.currentUser!;
    const parsed = createProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid profile data.' });
    }

    const data = parsed.data;
    const photoCheck = await verifyAndResolvePhotos(data.photoKeys, user.role, user.id);
    if (!photoCheck.ok) {
      return reply.code(photoCheck.status).send({ error: photoCheck.error });
    }
    const verifiedPhotos = photoCheck.photos;
    const displayCode = await nextProfileDisplayCode();

    const created = await prisma.profile.create({
      data: {
        displayCode,
        ownerUserId: user.id,
        ...mapProfileFields(data),
        status: 'PENDING_ADMIN',
        addressVerified: false,
        phoneVerified: false,
        photos: {
          create: verifiedPhotos.map((ph, idx) => ({
            storageKey: ph.storageKey,
            sortOrder: idx,
            mimeType: ph.mimeType,
            sizeBytes: ph.sizeBytes
          }))
        }
      },
      include: { photos: { orderBy: { sortOrder: 'asc' } } }
    });

    await writeAuditLog(prisma, {
      user,
      action: 'PROFILE_CREATED',
      targetId: created.displayCode,
      details: `Submitted new profile ${created.fullName} (${created.displayCode}) for admin approval`,
      ipAddress: req.ip
    });

    return reply.code(201).send({
      profile: await presentProfileDetail(created, user, null, storage),
      adminCounts: await getAdminCounts(prisma)
    });
  });

  app.put('/api/profiles/:code', { preHandler: requireAuth }, async (req, reply) => {
    const user = req.currentUser!;
    const { code } = req.params as { code: string };

    const existing = await prisma.profile.findFirst({
      where: { OR: [{ displayCode: code }, { id: code }] },
      include: { photos: { orderBy: { sortOrder: 'asc' } } }
    });
    if (!existing) {
      return reply.code(404).send({ error: 'Profile not found.' });
    }

    const isAdmin = user.role === 'ADMIN';
    if (!isAdmin && existing.ownerUserId !== user.id) {
      return reply.code(403).send({ error: 'Only the profile owner or an admin can edit this profile.' });
    }
    if (existing.status === 'SUSPENDED' && !isAdmin) {
      return reply.code(403).send({ error: 'Suspended profiles can only be modified by an administrator.' });
    }

    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid profile data.' });
    }

    const data = parsed.data;
    const oldKeys = new Set(existing.photos.map((p) => p.storageKey));
    const photoCheck = await verifyAndResolvePhotos(data.photoKeys, user.role, user.id, oldKeys);
    if (!photoCheck.ok) {
      return reply.code(photoCheck.status).send({ error: photoCheck.error });
    }
    const verifiedPhotos = photoCheck.photos;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.profilePhoto.deleteMany({ where: { profileId: existing.id } });
      return tx.profile.update({
        where: { id: existing.id },
        data: {
          ...mapProfileFields(data),
          ...(isAdmin
            ? {
                reviewedByUserId: user.id,
                reviewedAt: new Date()
              }
            : {
                status: 'PENDING_ADMIN',
                addressVerified: false,
                phoneVerified: false,
                reviewedByUserId: null,
                reviewedAt: null
              }),
          photos: {
            create: verifiedPhotos.map((ph, idx) => ({
              storageKey: ph.storageKey,
              sortOrder: idx,
              mimeType: ph.mimeType,
              sizeBytes: ph.sizeBytes
            }))
          }
        },
        include: { photos: { orderBy: { sortOrder: 'asc' } } }
      });
    });

    const keptKeys = new Set(data.photoKeys);
    const removedKeys = [...oldKeys].filter((k) => !keptKeys.has(k));
    for (const removedKey of removedKeys) {
      if (removedKey.startsWith('seed/')) continue;
      const refs = await prisma.profilePhoto.count({ where: { storageKey: removedKey } });
      if (refs === 0) {
        await storage.deletePhoto?.(removedKey);
      }
    }

    await writeAuditLog(prisma, {
      user,
      action: 'PROFILE_UPDATED',
      targetId: updated.displayCode,
      details: `${isAdmin ? 'Admin' : 'Owner'} updated profile ${updated.fullName} (${updated.displayCode}; ${verifiedPhotos.length} photos${isAdmin ? '' : ', queued for re-approval'})`,
      ipAddress: req.ip
    });

    return {
      profile: await presentProfileDetail(updated, user, null, storage),
      adminCounts: await getAdminCounts(prisma)
    };
  });

  // --- CONTACT REQUESTS ---
  app.post('/api/contact-requests', { preHandler: requireAuth }, async (req, reply) => {
    const user = req.currentUser!;
    const parsed = createContactRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid request.' });
    }

    const target = await prisma.profile.findFirst({
      where: {
        OR: [{ displayCode: parsed.data.targetProfileId }, { id: parsed.data.targetProfileId }],
        status: 'APPROVED'
      }
    });
    if (!target) {
      return reply.code(404).send({ error: 'Verified profile not found.' });
    }

    const existing = await prisma.contactRequest.findFirst({
      where: {
        requesterUserId: user.id,
        targetProfileId: target.id,
        status: { in: ['PENDING_ADMIN', 'APPROVED'] }
      }
    });
    if (existing) {
      return { request: existing, adminCounts: await getAdminCounts(prisma) };
    }

    const created = await prisma.contactRequest.create({
      data: {
        requesterUserId: user.id,
        targetProfileId: target.id,
        requesterRelation: parsed.data.relationshipNote || user.relation,
        note: parsed.data.note || 'Requesting verified parent contact and residential address.',
        status: 'PENDING_ADMIN'
      }
    });

    await writeAuditLog(prisma, {
      user,
      action: 'CONTACT_REQUESTED',
      targetId: target.displayCode,
      details: `Requested contact details for ${target.fullName} (${target.displayCode})`,
      ipAddress: req.ip
    });

    return reply.code(201).send({
      request: created,
      adminCounts: await getAdminCounts(prisma)
    });
  });

  app.get('/api/my-requests', { preHandler: requireAuth }, async (req) => {
    const user = req.currentUser!;
    const [requests, myProfiles] = await Promise.all([
      prisma.contactRequest.findMany({
        where: { requesterUserId: user.id },
        include: {
          target: { include: { photos: { orderBy: { sortOrder: 'asc' } } } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.profile.findMany({
        where: { ownerUserId: user.id },
        include: { photos: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    const mappedRequests = await Promise.all(
      requests.map(async (r) => {
        const approved = r.status === 'APPROVED';
        const photoUrl =
          r.target.photos.length > 0
            ? (await storage.getSignedPhotoUrl(r.target.photos[0].storageKey)) ||
              `/api/photos/${encodeURIComponent(r.target.photos[0].storageKey)}`
            : null;
        return {
          id: r.id,
          targetProfileId: r.target.displayCode,
          targetProfileName: r.target.fullName,
          targetPhoto: photoUrl,
          targetGotraMatha: `${r.target.gotra} Gotra • ${r.target.matha}`,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
          reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
          contactPhone: approved ? r.target.contactPhone : null,
          residentialAddress: approved ? r.target.residentialAddress : null
        };
      })
    );

    const submittedProfiles = await Promise.all(
      myProfiles.map((p) => presentProfileDetail(p, user, null, storage))
    );

    return {
      contactRequests: mappedRequests,
      submittedProfiles,
      adminCounts: await getAdminCounts(prisma)
    };
  });

  // --- REPORTS ---
  app.post('/api/reports', { preHandler: requireAuth }, async (req, reply) => {
    const user = req.currentUser!;
    const parsed = createReportSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid report.' });
    }

    const prof = await prisma.profile.findFirst({
      where: { OR: [{ displayCode: parsed.data.profileId }, { id: parsed.data.profileId }] }
    });
    if (!prof) {
      return reply.code(404).send({ error: 'Profile not found.' });
    }

    const rep = await prisma.report.create({
      data: {
        profileId: prof.id,
        reporterUserId: user.id,
        reason: parsed.data.reason,
        status: 'OPEN'
      }
    });

    await writeAuditLog(prisma, {
      user,
      action: 'PROFILE_REPORTED',
      targetId: prof.displayCode,
      details: `Reported ${prof.fullName} (${prof.displayCode}): ${parsed.data.reason}`,
      ipAddress: req.ip
    });

    return reply.code(201).send({
      report: rep,
      adminCounts: await getAdminCounts(prisma)
    });
  });

  // --- ADMIN ROUTES ---
  app.get('/api/admin/queue', { preHandler: requireAdmin }, async (req) => {
    const admin = req.currentUser!;
    const [pendingRegistrations, pendingProfiles, pendingContacts, openReports, counts] =
      await Promise.all([
        prisma.registrationRequest.findMany({
          where: { status: 'PENDING_ADMIN' },
          orderBy: { createdAt: 'asc' }
        }),
        prisma.profile.findMany({
          where: { status: 'PENDING_ADMIN' },
          include: { photos: { orderBy: { sortOrder: 'asc' } } },
          orderBy: { createdAt: 'asc' }
        }),
        prisma.contactRequest.findMany({
          where: { status: 'PENDING_ADMIN' },
          include: { requester: true, target: true },
          orderBy: { createdAt: 'asc' }
        }),
        prisma.report.findMany({
          where: { status: 'OPEN' },
          include: { profile: true, reporter: true },
          orderBy: { createdAt: 'asc' }
        }),
        getAdminCounts(prisma)
      ]);

    return {
      pendingRegistrations: pendingRegistrations.map((reg) => ({
        id: reg.id,
        name: reg.name,
        phone: reg.phoneDisplay,
        referredBy: reg.referredBy,
        status: reg.status,
        createdAt: reg.createdAt.toISOString()
      })),
      pendingProfiles: await Promise.all(
        pendingProfiles.map((p) => presentProfileDetail(p, admin, null, storage))
      ),
      pendingContacts: pendingContacts.map((r) => ({
        id: r.id,
        requesterName: r.requester.name,
        requesterPhone: r.requester.phoneDisplay,
        requesterRelation: r.requesterRelation,
        targetProfileId: r.target.displayCode,
        targetProfileName: r.target.fullName,
        note: r.note,
        status: r.status,
        createdAt: r.createdAt.toISOString()
      })),
      openReports: openReports.map((rep) => ({
        id: rep.id,
        profileId: rep.profile.displayCode,
        profileName: rep.profile.fullName,
        reporterName: rep.reporter.name,
        reason: rep.reason,
        status: rep.status,
        createdAt: rep.createdAt.toISOString()
      })),
      counts
    };
  });

  app.post(
    '/api/admin/registrations/:id/decision',
    { preHandler: requireAdmin },
    async (req, reply) => {
      const admin = req.currentUser!;
      const { id } = req.params as { id: string };
      const parsed = registrationDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Decision must be APPROVE or DECLINE.' });
      }

      const reg = await prisma.registrationRequest.findUnique({ where: { id } });
      if (!reg) {
        return reply.code(404).send({ error: 'Sign-up request not found.' });
      }

      const isApprove = parsed.data.decision === 'APPROVE';
      const relation = reg.referredBy
        ? `Referred by ${reg.referredBy}`
        : 'Verified Community Member';

      const updated = await prisma.$transaction(async (tx) => {
        const savedReg = await tx.registrationRequest.update({
          where: { id: reg.id },
          data: {
            status: isApprove ? 'APPROVED' : 'DECLINED',
            reviewedByUserId: admin.id,
            reviewedAt: new Date()
          }
        });
        if (isApprove) {
          await tx.user.upsert({
            where: { phone: reg.phone },
            update: {
              phoneDisplay: reg.phoneDisplay,
              name: reg.name,
              relation
            },
            create: {
              phone: reg.phone,
              phoneDisplay: reg.phoneDisplay,
              name: reg.name,
              role: 'MEMBER',
              relation,
              consentAcceptedAt: new Date()
            }
          });
        }
        return savedReg;
      });

      await writeAuditLog(prisma, {
        user: admin,
        action: 'ADMIN_REGISTRATION_DECISION',
        targetId: updated.id,
        details: `Admin ${parsed.data.decision} sign-up for ${updated.name} (${updated.phoneDisplay})${updated.referredBy ? ` [Referred by: ${updated.referredBy}]` : ''}`,
        ipAddress: req.ip
      });

      return {
        registration: updated,
        counts: await getAdminCounts(prisma)
      };
    }
  );

  app.post('/api/admin/profiles/:code/decision', { preHandler: requireAdmin }, async (req, reply) => {
    const admin = req.currentUser!;
    const { code } = req.params as { code: string };
    const parsed = profileDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Decision must be APPROVE or DECLINE.' });
    }

    const prof = await prisma.profile.findFirst({
      where: { OR: [{ displayCode: code }, { id: code }] }
    });
    if (!prof) {
      return reply.code(404).send({ error: 'Profile not found.' });
    }

    const isApprove = parsed.data.decision === 'APPROVE';
    const updated = await prisma.profile.update({
      where: { id: prof.id },
      data: {
        status: isApprove ? 'APPROVED' : 'DECLINED',
        addressVerified: isApprove,
        phoneVerified: isApprove,
        reviewedByUserId: admin.id,
        reviewedAt: new Date()
      }
    });

    await writeAuditLog(prisma, {
      user: admin,
      action: 'ADMIN_PROFILE_DECISION',
      targetId: updated.displayCode,
      details: `Admin ${parsed.data.decision} profile ${updated.fullName} (${updated.displayCode})`,
      ipAddress: req.ip
    });

    return {
      profile: updated,
      counts: await getAdminCounts(prisma)
    };
  });

  app.post(
    '/api/admin/contact-requests/:id/decision',
    { preHandler: requireAdmin },
    async (req, reply) => {
      const admin = req.currentUser!;
      const { id } = req.params as { id: string };
      const parsed = contactDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Decision must be APPROVE or HOLD.' });
      }

      const existing = await prisma.contactRequest.findUnique({
        where: { id },
        include: { requester: true, target: true }
      });
      if (!existing) {
        return reply.code(404).send({ error: 'Contact request not found.' });
      }

      const updated = await prisma.contactRequest.update({
        where: { id },
        data: {
          status: parsed.data.decision === 'APPROVE' ? 'APPROVED' : 'HELD',
          reviewedByUserId: admin.id,
          reviewedAt: new Date()
        }
      });

      await writeAuditLog(prisma, {
        user: admin,
        action: 'ADMIN_CONTACT_DECISION',
        targetId: existing.target.displayCode,
        details: `Admin ${parsed.data.decision} contact request for ${existing.requester.name} -> ${existing.target.fullName}`,
        ipAddress: req.ip
      });

      return {
        request: updated,
        counts: await getAdminCounts(prisma)
      };
    }
  );

  app.post('/api/admin/reports/:id/resolve', { preHandler: requireAdmin }, async (req, reply) => {
    const admin = req.currentUser!;
    const { id } = req.params as { id: string };
    const parsed = reportResolveSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Action must be DISMISS or SUSPEND_PROFILE.' });
    }

    const rep = await prisma.report.findUnique({
      where: { id },
      include: { profile: true }
    });
    if (!rep) {
      return reply.code(404).send({ error: 'Report not found.' });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const r = await tx.report.update({
        where: { id },
        data: {
          status: 'RESOLVED',
          resolutionAction: parsed.data.action,
          resolvedAt: new Date()
        }
      });
      if (parsed.data.action === 'SUSPEND_PROFILE') {
        await tx.profile.update({
          where: { id: rep.profileId },
          data: { status: 'SUSPENDED' }
        });
      }
      return r;
    });

    await writeAuditLog(prisma, {
      user: admin,
      action: 'ADMIN_REPORT_RESOLVED',
      targetId: rep.profile.displayCode,
      details: `Admin resolved report ${rep.id} (${parsed.data.action}) on ${rep.profile.fullName}`,
      ipAddress: req.ip
    });

    return {
      report: updated,
      counts: await getAdminCounts(prisma)
    };
  });

  app.get('/api/admin/audit', { preHandler: requireAdmin }, async (req) => {
    const q = req.query as { category?: string; search?: string };
    const [result, counts] = await Promise.all([
      getAdminAuditAndAnalytics(prisma, { category: q.category, search: q.search }),
      getAdminCounts(prisma)
    ]);
    return {
      ...result,
      counts
    };
  });

  app.post('/api/admin/change-password', { preHandler: requireAdmin }, async (req, reply) => {
    const admin = req.currentUser!;
    const parsed = changeAdminPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message || 'Invalid password input.' });
    }

    const currentHash = admin.passwordHash;
    if (currentHash) {
      const matches = await verifyPassword(parsed.data.currentPassword, currentHash);
      if (!matches) {
        return reply.code(400).send({ error: 'Current password is incorrect.' });
      }
    } else if (env.ADMIN_PASSWORD && parsed.data.currentPassword !== env.ADMIN_PASSWORD) {
      return reply.code(400).send({ error: 'Current password is incorrect.' });
    }

    const nextHash = await hashPassword(parsed.data.newPassword);
    await prisma.user.update({
      where: { id: admin.id },
      data: { passwordHash: nextHash, failedLoginAttempts: 0, lockedUntil: null }
    });

    const rawTok = extractSessionToken(req);
    const keepHash = rawTok ? hashSessionToken(rawTok, env.SESSION_SECRET) : '';
    await prisma.session.deleteMany({
      where: {
        userId: admin.id,
        ...(keepHash ? { tokenHash: { not: keepHash } } : {})
      }
    });

    await writeAuditLog(prisma, {
      user: admin,
      action: 'ADMIN_PASSWORD_CHANGED',
      targetId: admin.id,
      details: `Admin ${admin.name} rotated admin password`,
      ipAddress: req.ip
    });

    return { ok: true };
  });

  // --- PILOT INVITE LINKS (DIRECT PROFILE SUBMISSION) ---
  function computeInviteStatus(inv: {
    revokedAt: Date | null;
    expiresAt: Date;
    usedCount: number;
    maxUses: number;
  }): 'ACTIVE' | 'USED' | 'EXPIRED' | 'REVOKED' {
    if (inv.revokedAt) return 'REVOKED';
    if (inv.expiresAt <= new Date()) return 'EXPIRED';
    if (inv.usedCount >= inv.maxUses) return 'USED';
    return 'ACTIVE';
  }

  async function resolveActiveInvite(token: string) {
    const invite = await prisma.inviteLink.findUnique({ where: { token } });
    if (!invite) {
      return { ok: false as const, status: 404, error: 'Invite link not found.' };
    }
    if (invite.revokedAt) {
      return {
        ok: false as const,
        status: 410,
        error: 'This invite link has been revoked. Please contact Community Admin (Ashwini).'
      };
    }
    if (invite.expiresAt <= new Date()) {
      return {
        ok: false as const,
        status: 410,
        error: 'This invite link has expired. Please ask Community Admin (Ashwini) for a new link.'
      };
    }
    if (invite.usedCount >= invite.maxUses) {
      return {
        ok: false as const,
        status: 410,
        error: 'This invite link has already been used for the maximum allowed profiles.'
      };
    }
    return { ok: true as const, invite };
  }

  app.get('/api/admin/invites', { preHandler: requireAdmin }, async () => {
    const invites = await prisma.inviteLink.findMany({ orderBy: { createdAt: 'desc' } });
    return {
      invites: invites.map((inv) => ({
        id: inv.id,
        token: inv.token,
        inviteeName: inv.inviteeName,
        inviteePhone: inv.inviteePhone,
        note: inv.note,
        maxUses: inv.maxUses,
        usedCount: inv.usedCount,
        status: computeInviteStatus(inv),
        expiresAt: inv.expiresAt.toISOString(),
        revokedAt: inv.revokedAt ? inv.revokedAt.toISOString() : null,
        createdAt: inv.createdAt.toISOString()
      }))
    };
  });

  app.post('/api/admin/invites', { preHandler: requireAdmin }, async (req, reply) => {
    const admin = req.currentUser!;
    const parsed = createInviteSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message || 'Invalid invite input.' });
    }

    const rawPhone = (parsed.data.inviteePhone || '').trim();
    const formattedPhone = rawPhone ? formatIndianPhoneDisplay(rawPhone) : null;
    const token = crypto.randomBytes(18).toString('base64url');
    const expiresAt = new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000);

    const created = await prisma.inviteLink.create({
      data: {
        token,
        inviteeName: parsed.data.inviteeName.trim(),
        inviteePhone: formattedPhone,
        note: (parsed.data.note || '').trim(),
        maxUses: parsed.data.maxUses,
        expiresAt,
        createdByUserId: admin.id
      }
    });

    await writeAuditLog(prisma, {
      user: admin,
      action: 'INVITE_CREATED',
      targetId: created.id,
      details: `Created pilot invite for ${created.inviteeName}${formattedPhone ? ` (${formattedPhone})` : ''} [max ${created.maxUses}]`,
      ipAddress: req.ip
    });

    return reply.code(201).send({
      invite: {
        id: created.id,
        token: created.token,
        inviteeName: created.inviteeName,
        inviteePhone: created.inviteePhone,
        note: created.note,
        maxUses: created.maxUses,
        usedCount: created.usedCount,
        status: computeInviteStatus(created),
        expiresAt: created.expiresAt.toISOString(),
        revokedAt: null,
        createdAt: created.createdAt.toISOString()
      }
    });
  });

  app.post('/api/admin/invites/:id/revoke', { preHandler: requireAdmin }, async (req, reply) => {
    const admin = req.currentUser!;
    const { id } = req.params as { id: string };
    const existing = await prisma.inviteLink.findUnique({ where: { id } });
    if (!existing) {
      return reply.code(404).send({ error: 'Invite not found.' });
    }
    const updated = await prisma.inviteLink.update({
      where: { id },
      data: { revokedAt: existing.revokedAt ?? new Date() }
    });

    await writeAuditLog(prisma, {
      user: admin,
      action: 'INVITE_REVOKED',
      targetId: updated.id,
      details: `Revoked pilot invite for ${updated.inviteeName}`,
      ipAddress: req.ip
    });

    return {
      invite: {
        id: updated.id,
        status: computeInviteStatus(updated)
      }
    };
  });

  app.get('/api/invites/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const check = await resolveActiveInvite(token);
    if (!check.ok) {
      return reply.code(check.status).send({ error: check.error });
    }
    const inv = check.invite;
    return {
      valid: true,
      inviteeName: inv.inviteeName,
      note: inv.note,
      maxUses: inv.maxUses,
      usedCount: inv.usedCount,
      remainingUses: inv.maxUses - inv.usedCount,
      expiresAt: inv.expiresAt.toISOString()
    };
  });

  app.post('/api/invites/:token/uploads', async (req, reply) => {
    const { token } = req.params as { token: string };
    const check = await resolveActiveInvite(token);
    if (!check.ok) {
      return reply.code(check.status).send({ error: check.error });
    }
    const extracted = await extractUploadBuffer(req);
    if (!extracted.ok) {
      return reply.code(400).send({ error: extracted.error });
    }

    try {
      const stored = await storage.putPhoto(
        extracted.buffer,
        `uploads/invite-${check.invite.id}`
      );
      await writeAuditLog(prisma, {
        fallbackPhone: check.invite.inviteePhone || '',
        action: 'PHOTO_UPLOADED',
        targetId: stored.storageKey,
        details: `Invite upload by ${check.invite.inviteeName} (${stored.sizeBytes} bytes)`,
        ipAddress: req.ip
      });
      return reply.code(201).send({
        storageKey: stored.storageKey,
        url: `/api/invites/${encodeURIComponent(token)}/photos/${encodeURIComponent(stored.storageKey)}`,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes
      });
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Failed to process image.'
      });
    }
  });

  app.get('/api/invites/:token/photos/*', async (req, reply) => {
    const { token } = req.params as { token: string; '*': string };
    const rawKey = (req.params as { '*': string })['*'] || '';
    const decodedKey = decodeURIComponent(rawKey);

    const invite = await prisma.inviteLink.findUnique({ where: { token } });
    if (
      !invite ||
      invite.revokedAt ||
      invite.expiresAt <= new Date() ||
      !decodedKey.startsWith(`uploads/invite-${invite.id}/`)
    ) {
      return reply.code(403).send({ error: 'Unauthorized invite photo access.' });
    }

    return sendStoredPhoto(decodedKey, reply);
  });

  app.post('/api/invites/:token/submit', async (req, reply) => {
    const { token } = req.params as { token: string };
    const check = await resolveActiveInvite(token);
    if (!check.ok) {
      return reply.code(check.status).send({ error: check.error });
    }
    const invite = check.invite;

    const parsed = createProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message || 'Invalid profile data.' });
    }

    const data = parsed.data;
    const photoCheck = await verifyAndResolvePhotos(
      data.photoKeys,
      'MEMBER',
      '',
      undefined,
      `uploads/invite-${invite.id}/`
    );
    if (!photoCheck.ok) {
      return reply.code(photoCheck.status).send({ error: photoCheck.error });
    }
    const verifiedPhotos = photoCheck.photos;
    const displayCode = await nextProfileDisplayCode();
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const claim = await tx.inviteLink.updateMany({
        where: {
          id: invite.id,
          revokedAt: null,
          expiresAt: { gt: now },
          usedCount: { lt: invite.maxUses }
        },
        data: { usedCount: { increment: 1 } }
      });
      if (claim.count === 0) {
        return null;
      }
      const created = await tx.profile.create({
        data: {
          displayCode,
          ownerUserId: invite.createdByUserId,
          ...mapProfileFields(data),
          status: 'PENDING_ADMIN',
          addressVerified: false,
          phoneVerified: false,
          photos: {
            create: verifiedPhotos.map((ph, idx) => ({
              storageKey: ph.storageKey,
              sortOrder: idx,
              mimeType: ph.mimeType,
              sizeBytes: ph.sizeBytes
            }))
          }
        }
      });
      return created;
    });

    if (!result) {
      return reply.code(410).send({
        error: 'This invite link is no longer active or has reached its usage limit.'
      });
    }

    await writeAuditLog(prisma, {
      fallbackPhone: formatIndianPhoneDisplay(data.contactPhone),
      action: 'INVITE_PROFILE_SUBMITTED',
      targetId: result.displayCode,
      details: `Pilot invite (${invite.inviteeName}) submitted profile ${result.fullName} (${result.displayCode}) for admin approval`,
      ipAddress: req.ip
    });

    return reply.code(201).send({
      profileCode: result.displayCode,
      fullName: result.fullName,
      remainingUses: Math.max(0, invite.maxUses - (invite.usedCount + 1)),
      message: `Thank you! Profile ${result.fullName} (${result.displayCode}) has been submitted for Ashwini's admin verification.`
    });
  });

  return app;
}
