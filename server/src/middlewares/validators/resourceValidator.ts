import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { isTableName, zDate, zId } from '@korvyxa/shared';

/** Refuse toute table absente de la liste partagée. */
export const validateTable = (req: Request, res: Response, next: NextFunction) => {
    if (!isTableName(req.params.table)) {
        return res.status(404).json({ error: 'Ressource inconnue.' });
    }
    next();
};

export const validateId = z.object({ id: zId });

export const validateList = z.object({
    from: zDate.optional(),
    to: zDate.optional(),
    limit: z.coerce.number().int().min(1).max(1000).default(200),
    offset: z.coerce.number().int().min(0).default(0),
});

export const validateSave = z.strictObject({
    data: z.record(z.string(), z.unknown()),
    baseVersion: z.number().int().min(0).optional(),
});

export const validateRemove = z.object({
    baseVersion: z.coerce.number().int().min(0).optional(),
});
