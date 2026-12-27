import type { Request, Response } from 'express';
import CatalogModel from '../models/CatalogModel.ts';

export const getAll = async (_req: Request, res: Response) => {
    const filters = res.locals.query;

    const { items, total } = await CatalogModel.search(filters);

    return res.status(200).json({
        items,
        total,
        limit: filters.limit,
        offset: filters.offset,
    });
};

export const getById = async (req: Request, res: Response) => {
    const exercise = await CatalogModel.findById(String(req.params.id));

    if (!exercise) {
        return res.status(404).json({ error: 'Exercice introuvable.' });
    }

    return res.status(200).json(exercise);
};
