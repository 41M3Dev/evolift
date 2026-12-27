import type { CookieOptions, NextFunction, Request, Response } from 'express';
import config from '../config/env.ts';
import SessionModel from '../models/SessionModel.ts';

export const SESSION_COOKIE = 'korvyxa_session';

declare global {
    namespace Express {
        interface Request {
            /** Rempli par `authenticate` : à n'utiliser que dans les routes protégées. */
            user: { id: string; sessionId: string };
        }
    }
}

const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
};

export const setSessionCookie = (res: Response, session: { token: string; expiresAt: Date }) => {
    res.cookie(SESSION_COOKIE, session.token, { ...cookieOptions, expires: session.expiresAt });
};

export const clearSessionCookie = (res: Response) => {
    res.clearCookie(SESSION_COOKIE, cookieOptions);
};

/** Rejette la requête si elle ne porte pas de cookie de session valide. */
export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];

    if (typeof token !== 'string' || !token) {
        return res.status(401).json({ error: 'Authentification requise.' });
    }

    const session = await SessionModel.findByToken(token);

    if (!session) {
        clearSessionCookie(res);
        return res.status(401).json({ error: 'Session expirée, veuillez vous reconnecter.' });
    }

    req.user = { id: session.userId, sessionId: session.id };
    next();
};

/** Bloque l'inscription quand ALLOW_REGISTRATION=false. */
export const registrationOpen = (_req: Request, res: Response, next: NextFunction) => {
    if (!config.allowRegistration) {
        return res.status(403).json({ error: 'La création de compte est désactivée sur ce serveur.' });
    }
    next();
};
