import type { NextFunction, Request, Response } from 'express';
import config from '../config/env.ts';

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

/**
 * Protection CSRF pour les requêtes authentifiées par cookie. Les appels qui modifient l'état doivent porter un
 * en-tête personnalisé (que les navigateurs n'ajoutent jamais aux envois de formulaires inter-sites, et qui force un
 * preflight CORS que cette API n'approuve jamais) et, quand le navigateur envoie un Origin, il doit être le nôtre.
 */
const csrf = (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.includes(req.method)) {
        return next();
    }

    if (req.get('x-requested-with') !== 'korvyxa') {
        return res.status(403).json({ error: 'Requête refusée (en-tête de sécurité manquant).' });
    }

    const origin = req.get('origin');
    const self = `${req.protocol}://${req.get('host')}`;

    if (origin && origin !== self && origin !== config.clientOrigin) {
        return res.status(403).json({ error: 'Origine non autorisée.' });
    }

    next();
};

export default csrf;
