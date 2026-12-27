import type { NextFunction, Request, Response } from 'express';

export const notFound = (_req: Request, res: Response) => {
    return res.status(404).json({ error: 'Ressource introuvable.' });
};

/**
 * Toutes les erreurs imprévues arrivent ici : Express 5 transmet celles des fonctions async,
 * donc pas besoin de try/catch dans chaque controller.
 */
export const errorHandler = (error: any, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;

    if (error?.type === 'entity.too.large') {
        return res.status(413).json({ error: 'Requête trop volumineuse.' });
    }

    if (error?.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'JSON invalide.' });
    }

    // Ne jamais divulguer les détails internes (SQL, traces de pile) au client.
    console.error('[erreur]', error);
    return res.status(500).json({ error: 'Erreur interne du serveur.' });
};
