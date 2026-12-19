import type { CookieOptions, RequestHandler, Response } from 'express';
import type { Config } from '../config.ts';
import type { Db } from '../db/knex.ts';
import { SESSION_COOKIE, findSession, type SessionUser } from '../services/sessions.ts';
import { HttpError } from './errors.ts';

export function cookieOptions(config: Config): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/' };
}

export function setSessionCookie(res: Response, config: Config, token: string, expiresAt: Date): void {
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(config), expires: expiresAt });
}

export function clearSessionCookie(res: Response, config: Config): void {
  res.clearCookie(SESSION_COOKIE, cookieOptions(config));
}

/** Rejette la requête si elle ne porte pas de cookie de session valide. */
export function requireAuth(db: Db, config: Config): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string' || token.length === 0) {
      throw new HttpError(401, 'Authentification requise.');
    }
    const session = await findSession(db, token, config.sessionTtlDays);
    if (!session) {
      clearSessionCookie(res, config);
      throw new HttpError(401, 'Session expirée, veuillez vous reconnecter.');
    }
    res.locals.session = session;
    next();
  };
}

export function sessionOf(res: Response): SessionUser {
  return res.locals.session as SessionUser;
}

/**
 * Protection CSRF pour les requêtes authentifiées par cookie. Les appels qui modifient l'état doivent porter un en-tête
 * personnalisé (que les navigateurs n'ajoutent jamais aux envois de formulaires inter-sites, et qui force un preflight
 * CORS que cette API n'approuve jamais) et, quand le navigateur envoie un Origin, il doit être le nôtre.
 */
export function csrfGuard(config: Config): RequestHandler {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  return (req, _res, next) => {
    if (safeMethods.has(req.method)) return next();
    if (req.get('x-requested-with') !== 'korvyxa') {
      throw new HttpError(403, 'Requête refusée (en-tête de sécurité manquant).');
    }
    const origin = req.get('origin');
    if (origin) {
      const self = `${req.protocol}://${req.get('host')}`;
      if (origin !== self && origin !== config.clientOrigin) {
        throw new HttpError(403, 'Origine non autorisée.');
      }
    }
    next();
  };
}
