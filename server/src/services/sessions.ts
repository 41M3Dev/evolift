// Sessions côté serveur : le navigateur détient un jeton aléatoire opaque dans un cookie httpOnly,
// la base ne stocke que son SHA-256.
import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../db/knex.ts';

export const SESSION_COOKIE = 'korvyxa_session';

const DAY_MS = 24 * 60 * 60 * 1000;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export interface SessionUser {
  sessionId: string;
  userId: string;
}

export async function createSession(
  db: Db,
  userId: string,
  ttlDays: number,
  userAgent: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + ttlDays * DAY_MS);
  await db('sessions').insert({
    userId,
    tokenHash: hashToken(token),
    userAgent: userAgent.slice(0, 300),
    expiresAt,
  });
  return { token, expiresAt };
}

/** Associe un jeton de cookie à sa session, en repoussant l'expiration au plus une fois par jour. */
export async function findSession(db: Db, token: string, ttlDays: number): Promise<SessionUser | null> {
  const session = await db('sessions').where({ tokenHash: hashToken(token) }).first();
  if (!session) return null;
  const now = Date.now();
  if (new Date(session.expiresAt).getTime() <= now) {
    await db('sessions').where({ id: session.id }).delete();
    return null;
  }
  if (now - new Date(session.lastSeenAt).getTime() > DAY_MS) {
    await db('sessions')
      .where({ id: session.id })
      .update({ lastSeenAt: new Date(now), expiresAt: new Date(now + ttlDays * DAY_MS) });
  }
  return { sessionId: session.id, userId: session.userId };
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db('sessions').where({ tokenHash: hashToken(token) }).delete();
}

export async function purgeExpiredSessions(db: Db): Promise<void> {
  await db('sessions').where('expiresAt', '<=', new Date()).delete();
}
