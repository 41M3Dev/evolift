// Accès REST classique à chaque table appartenant à l'utilisateur :
//   GET    /api/v1/:table            liste (filtres : from, to, limit, offset)
//   GET    /api/v1/:table/:id        lecture d'une ligne
//   PUT    /api/v1/:table/:id        création ou remplacement ({ data, baseVersion? })
//   DELETE /api/v1/:table/:id        suppression (?baseVersion=)
// Les écritures passent par le même moteur que les endpoints de synchro, donc validation, propriété,
// versionnage et cascades se comportent à l'identique.
import { Router } from 'express';
import { z } from 'zod';
import { isTableName, tableDef, zDate, zId, type TableName } from '@korvyxa/shared';
import type { Db } from '../db/knex.ts';
import { sessionOf } from '../middleware/auth.ts';
import { HttpError } from '../middleware/errors.ts';
import { applyMutations, toWire } from '../services/sync.ts';

const listQuery = z.object({
  from: zDate.optional(),
  to: zDate.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
  offset: z.coerce.number().int().min(0).default(0),
});

const putBody = z.strictObject({
  data: z.record(z.string(), z.unknown()),
  baseVersion: z.number().int().min(0).optional(),
});

const deleteQuery = z.object({ baseVersion: z.coerce.number().int().min(0).optional() });

function tableParam(value: unknown): TableName {
  if (!isTableName(value)) throw new HttpError(404, 'Ressource inconnue.');
  return value;
}

/** Colonne contenant le jour calendaire de la ligne, quand la table en a une. */
function dateField(table: TableName): string | null {
  const shape = (tableDef(table).schema as unknown as { shape: Record<string, unknown> }).shape;
  if ('date' in shape) return 'date';
  if ('eventDate' in shape) return 'eventDate';
  return null;
}

export function resourcesRouter(db: Db): Router {
  const router = Router();

  router.get('/:table', async (req, res) => {
    const table = tableParam(req.params.table);
    const query = listQuery.parse(req.query);
    const dateColumn = dateField(table);
    const rows = await db(table)
      .where({ userId: sessionOf(res).userId })
      .whereNull('deletedAt')
      .modify((qb) => {
        if (dateColumn && query.from) qb.where(dateColumn, '>=', query.from);
        if (dateColumn && query.to) qb.where(dateColumn, '<=', query.to);
        qb.orderBy(dateColumn ?? 'createdAt', 'desc').orderBy('id');
      })
      .limit(query.limit)
      .offset(query.offset);
    res.json({ items: rows.map(toWire), limit: query.limit, offset: query.offset });
  });

  router.get('/:table/:id', async (req, res) => {
    const table = tableParam(req.params.table);
    const id = zId.parse(req.params.id);
    const row = await db(table).where({ id, userId: sessionOf(res).userId }).whereNull('deletedAt').first();
    if (!row) throw new HttpError(404, 'Élément introuvable.');
    res.json(toWire(row));
  });

  router.put('/:table/:id', async (req, res) => {
    const table = tableParam(req.params.table);
    const id = zId.parse(req.params.id);
    const body = putBody.parse(req.body);
    const [result] = await applyMutations(db, sessionOf(res).userId, [
      {
        table,
        op: 'upsert',
        id,
        data: body.data,
        baseVersion: body.baseVersion ?? 0,
        force: body.baseVersion === undefined,
      },
    ]);
    if (result!.status === 'applied') res.json(result!.row);
    else if (result!.status === 'conflict') res.status(409).json({ error: 'Conflit de version.', row: result!.row });
    else throw new HttpError(422, result!.error);
  });

  router.delete('/:table/:id', async (req, res) => {
    const table = tableParam(req.params.table);
    const id = zId.parse(req.params.id);
    const { baseVersion } = deleteQuery.parse(req.query);
    const [result] = await applyMutations(db, sessionOf(res).userId, [
      { table, op: 'delete', id, baseVersion: baseVersion ?? 0, force: baseVersion === undefined },
    ]);
    if (result!.status === 'applied') res.status(204).end();
    else if (result!.status === 'conflict') res.status(409).json({ error: 'Conflit de version.', row: result!.row });
    else throw new HttpError(422, result!.error);
  });

  return router;
}
