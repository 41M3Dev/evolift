import { Router } from 'express';
import { z } from 'zod';
import { pushSchema, type Mutation } from '@korvyxa/shared';
import type { Db } from '../db/knex.ts';
import { sessionOf } from '../middleware/auth.ts';
import { applyMutations, pullChanges } from '../services/sync.ts';

const pullQuery = z.object({
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(2000).default(1000),
});

/** Endpoints par lots utilisés par le client offline-first. Montés derrière `requireAuth`. */
export function syncRouter(db: Db): Router {
  const router = Router();

  router.post('/push', async (req, res) => {
    const { mutations } = pushSchema.parse(req.body);
    const results = await applyMutations(db, sessionOf(res).userId, mutations as Mutation[]);
    res.json({ results });
  });

  router.get('/pull', async (req, res) => {
    const { since, limit } = pullQuery.parse(req.query);
    res.json(await pullChanges(db, sessionOf(res).userId, since, limit));
  });

  return router;
}
