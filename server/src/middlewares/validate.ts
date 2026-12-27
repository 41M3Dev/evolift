import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';

/**
 * Valide une partie de la requête avec un schéma Zod, puis la remplace par les données nettoyées.
 * Les données de `query` sont à lire dans `res.locals.query` (req.query est en lecture seule avec Express 5).
 */
const validate = (schema: ZodType, source: 'body' | 'query' | 'params' = 'body') => {
    return (req: Request, res: Response, next: NextFunction) => {
        const result = schema.safeParse(req[source]);

        if (!result.success) {
            return res.status(400).json({
                error: 'Données invalides.',
                issues: result.error.issues.map((issue) => ({
                    path: issue.path.join('.'),
                    message: issue.message,
                })),
            });
        }

        if (source === 'body') req.body = result.data;
        if (source === 'query') res.locals.query = result.data;

        next();
    };
};

export default validate;
