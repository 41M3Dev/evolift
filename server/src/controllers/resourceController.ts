import type { Request, Response } from 'express';
import type { MutationResult, TableName } from '@korvyxa/shared';
import ResourceModel from '../models/ResourceModel.ts';
import { applyMutations, toWire } from '../services/sync.ts';

// `table` et `id` sont déjà vérifiés par les validators de la route.
const getParams = (req: Request) => ({
    table: req.params.table as TableName,
    id: req.params.id as string,
});

/** Réponse commune quand une écriture n'a pas été appliquée. */
const sendFailure = (res: Response, result: MutationResult) => {
    if (result.status === 'conflict') {
        return res.status(409).json({ error: 'Conflit de version.', row: result.row });
    }
    return res.status(422).json({ error: result.status === 'rejected' ? result.error : undefined });
};

export const getAll = async (req: Request, res: Response) => {
    const { table } = getParams(req);
    const filters = res.locals.query;

    const rows = await new ResourceModel(table).findAllByUser(req.user.id, filters);

    return res.status(200).json({
        items: rows.map(toWire),
        limit: filters.limit,
        offset: filters.offset,
    });
};

export const getById = async (req: Request, res: Response) => {
    const { table, id } = getParams(req);

    const row = await new ResourceModel(table).findByIdForUser(id, req.user.id);

    if (!row) {
        return res.status(404).json({ error: 'Élément introuvable.' });
    }

    return res.status(200).json(toWire(row));
};

/** Création ou remplacement. Sans `baseVersion`, la version du serveur est écrasée. */
export const save = async (req: Request, res: Response) => {
    const { table, id } = getParams(req);
    const { data, baseVersion } = req.body;

    const [result] = await applyMutations(req.user.id, [
        { table, op: 'upsert', id, data, baseVersion: baseVersion ?? 0, force: baseVersion === undefined },
    ]);

    if (result.status !== 'applied') {
        return sendFailure(res, result);
    }

    return res.status(200).json(result.row);
};

export const remove = async (req: Request, res: Response) => {
    const { table, id } = getParams(req);
    const { baseVersion } = res.locals.query;

    const [result] = await applyMutations(req.user.id, [
        { table, op: 'delete', id, baseVersion: baseVersion ?? 0, force: baseVersion === undefined },
    ]);

    if (result.status !== 'applied') {
        return sendFailure(res, result);
    }

    return res.status(204).end();
};
