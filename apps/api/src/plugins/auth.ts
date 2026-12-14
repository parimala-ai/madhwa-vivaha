import crypto from 'node:crypto';
import type { FastifyRequest, FastifyReply } from 'fastify';
import type { PrismaClient, User } from '@prisma/client';

export const SESSION_COOKIE_NAME = 'mv_session';
export const SESSION_TTL_DAYS = 14;

export function hashSessionToken(rawToken: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
}

export function extractSessionToken(req: FastifyRequest): string | null {
  const cookieTok = req.cookies?.[SESSION_COOKIE_NAME];
  if (cookieTok) return cookieTok;
  const headerTok = req.headers['x-session-token'];
  if (typeof headerTok === 'string' && headerTok.trim()) return headerTok.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

export async function resolveSessionUser(
  req: FastifyRequest,
  prisma: PrismaClient,
  secret: string
): Promise<User | null> {
  const rawToken = extractSessionToken(req);
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken, secret);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: { user: true }
  });
  if (!session || session.expiresAt < new Date()) {
    if (session) {
      await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    }
    return null;
  }
  return session.user;
}

export function makeAuthGuards(prisma: PrismaClient, secret: string) {
  async function attachUser(req: FastifyRequest) {
    req.currentUser = await resolveSessionUser(req, prisma, secret);
  }

  async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
    if (!req.currentUser) {
      req.currentUser = await resolveSessionUser(req, prisma, secret);
    }
    if (!req.currentUser) {
      return reply.code(401).send({ error: 'Please sign in first.' });
    }
  }

  async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
    if (!req.currentUser) {
      req.currentUser = await resolveSessionUser(req, prisma, secret);
    }
    if (!req.currentUser || req.currentUser.role !== 'ADMIN') {
      return reply.code(403).send({ error: 'Admin authorization required.' });
    }
  }

  return { attachUser, requireAuth, requireAdmin };
}
