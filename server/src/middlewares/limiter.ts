import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import config from '../config/env.ts';

/** Limite le nombre de requêtes par IP sur une fenêtre en minutes (désactivé pendant les tests). */
const limiter = (limit: number, minutes: number, message: string): RequestHandler => {
    if (!config.rateLimit) {
        return (_req, _res, next) => next();
    }

    return rateLimit({
        windowMs: minutes * 60 * 1000,
        limit,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: { error: message },
    });
};

export default limiter;
