import type { Request, Response } from 'express';
import { applyMutations, pullChanges } from '../services/sync.ts';

/** Reçoit les modifications faites sur l'appareil. */
export const push = async (req: Request, res: Response) => {
    const results = await applyMutations(req.user.id, req.body.mutations);

    return res.status(200).json({ results });
};

/** Renvoie les modifications du serveur que l'appareil n'a pas encore. */
export const pull = async (req: Request, res: Response) => {
    const { since, limit } = res.locals.query;

    return res.status(200).json(await pullChanges(req.user.id, since, limit));
};
