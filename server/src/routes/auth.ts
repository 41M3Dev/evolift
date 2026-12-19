import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  DEFAULT_EXERCISES,
  changePasswordSchema,
  deleteAccountSchema,
  loginSchema,
  registerSchema,
  settingsSchema,
  updateProfileSchema,
  type UserProfile,
} from '@korvyxa/shared';
import type { Config } from '../config.ts';
import type { Db } from '../db/knex.ts';
import { clearSessionCookie, requireAuth, sessionOf, setSessionCookie } from '../middleware/auth.ts';
import { HttpError } from '../middleware/errors.ts';
import { hashPassword, verifyDummy, verifyPassword } from '../services/password.ts';
import { SESSION_COOKIE, createSession, deleteSession } from '../services/sessions.ts';
import { exportUserData } from '../services/sync.ts';

function toProfile(user: { id: string; email: string; displayName: string; createdAt: Date }): UserProfile {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    createdAt: new Date(user.createdAt).toISOString(),
  };
}

export function authRouter(db: Db, config: Config): Router {
  const router = Router();
  const auth = requireAuth(db, config);

  const limiter = (limit: number, windowMinutes: number): RequestHandler =>
    config.rateLimit
      ? rateLimit({
          windowMs: windowMinutes * 60 * 1000,
          limit,
          standardHeaders: 'draft-8',
          legacyHeaders: false,
          message: { error: 'Trop de tentatives. Réessayez dans quelques minutes.' },
        })
      : (_req, _res, next) => next();

  router.post('/register', limiter(10, 60), async (req, res) => {
    if (!config.allowRegistration) {
      throw new HttpError(403, 'La création de compte est désactivée sur ce serveur.');
    }
    const input = registerSchema.parse(req.body);
    const passwordHash = await hashPassword(input.password);

    const user = await db.transaction(async (trx) => {
      const inserted = await trx('users')
        .insert({ email: input.email, passwordHash, displayName: input.displayName })
        .onConflict('email')
        .ignore()
        .returning('*');
      if (inserted.length === 0) {
        throw new HttpError(409, 'Un compte existe déjà avec cette adresse e-mail.');
      }
      const created = inserted[0];
      const defaults = settingsSchema.parse({});
      await trx('settings').insert({
        id: randomUUID(),
        userId: created.id,
        nutritionTargets: JSON.stringify(defaults.nutritionTargets),
        dashboardWidgets: JSON.stringify(defaults.dashboardWidgets),
        dashboardPeriod: defaults.dashboardPeriod,
        customMeasurements: JSON.stringify(defaults.customMeasurements),
        customCardioTypes: JSON.stringify(defaults.customCardioTypes),
        restTimerSec: defaults.restTimerSec,
      });
      await trx('exercises').insert(
        DEFAULT_EXERCISES.map((exercise) => ({
          id: randomUUID(),
          userId: created.id,
          ...exercise,
          isCustom: false,
        })),
      );
      return created;
    });

    const session = await createSession(db, user.id, config.sessionTtlDays, req.get('user-agent') ?? '');
    setSessionCookie(res, config, session.token, session.expiresAt);
    res.status(201).json({ user: toProfile(user) });
  });

  router.post('/login', limiter(15, 15), async (req, res) => {
    const input = loginSchema.parse(req.body);
    const user = await db('users').where({ email: input.email }).first();
    const valid = user ? await verifyPassword(input.password, user.passwordHash) : false;
    if (!user) await verifyDummy(input.password);
    if (!user || !valid) throw new HttpError(401, 'E-mail ou mot de passe incorrect.');

    const session = await createSession(db, user.id, config.sessionTtlDays, req.get('user-agent') ?? '');
    setSessionCookie(res, config, session.token, session.expiresAt);
    res.json({ user: toProfile(user) });
  });

  router.post('/logout', async (req, res) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string' && token) await deleteSession(db, token);
    clearSessionCookie(res, config);
    res.status(204).end();
  });

  router.get('/me', auth, async (_req, res) => {
    const user = await db('users').where({ id: sessionOf(res).userId }).first();
    if (!user) throw new HttpError(401, 'Compte introuvable.');
    res.json({ user: toProfile(user) });
  });

  router.patch('/profile', auth, async (req, res) => {
    const input = updateProfileSchema.parse(req.body);
    const [user] = await db('users')
      .where({ id: sessionOf(res).userId })
      .update({ displayName: input.displayName, updatedAt: new Date() })
      .returning('*');
    res.json({ user: toProfile(user) });
  });

  router.post('/password', auth, limiter(10, 15), async (req, res) => {
    const input = changePasswordSchema.parse(req.body);
    const { userId, sessionId } = sessionOf(res);
    const user = await db('users').where({ id: userId }).first();
    if (!user || !(await verifyPassword(input.currentPassword, user.passwordHash))) {
      throw new HttpError(403, 'Mot de passe actuel incorrect.');
    }
    await db.transaction(async (trx) => {
      await trx('users')
        .where({ id: userId })
        .update({ passwordHash: await hashPassword(input.newPassword), updatedAt: new Date() });
      // Tous les autres appareils doivent se reconnecter avec le nouveau mot de passe.
      await trx('sessions').where({ userId }).whereNot({ id: sessionId }).delete();
    });
    res.status(204).end();
  });

  router.get('/sessions', auth, async (_req, res) => {
    const { userId, sessionId } = sessionOf(res);
    const sessions = await db('sessions')
      .where({ userId })
      .where('expiresAt', '>', new Date())
      .orderBy('lastSeenAt', 'desc')
      .select('id', 'userAgent', 'createdAt', 'lastSeenAt');
    res.json({
      sessions: sessions.map((s) => ({ ...s, current: s.id === sessionId })),
    });
  });

  router.delete('/sessions/:id', auth, async (req, res) => {
    const { userId, sessionId } = sessionOf(res);
    if (req.params.id === sessionId) throw new HttpError(400, 'Utilisez la déconnexion pour fermer cette session.');
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id))) throw new HttpError(404, 'Session introuvable.');
    await db('sessions').where({ id: req.params.id, userId }).delete();
    res.status(204).end();
  });

  // ---- Données du compte : portabilité et effacement ----

  router.get('/export', auth, async (_req, res) => {
    const { userId } = sessionOf(res);
    const user = await db('users').where({ id: userId }).first();
    const tables = await exportUserData(db, userId);
    res.setHeader('Content-Disposition', 'attachment; filename="korvyxa-export.json"');
    res.json({
      app: 'korvyxa',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      user: toProfile(user),
      tables,
    });
  });

  router.delete('/account', auth, limiter(10, 15), async (req, res) => {
    const input = deleteAccountSchema.parse(req.body);
    const { userId } = sessionOf(res);
    const user = await db('users').where({ id: userId }).first();
    if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
      throw new HttpError(403, 'Mot de passe incorrect.');
    }
    // ON DELETE CASCADE supprime les sessions et chaque ligne appartenant à l'utilisateur, pierres tombales comprises.
    await db('users').where({ id: userId }).delete();
    clearSessionCookie(res, config);
    res.status(204).end();
  });

  return router;
}
