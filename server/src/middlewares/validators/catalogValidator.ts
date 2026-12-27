import { z } from 'zod';
import { EQUIPMENT, MUSCLE_GROUPS } from '@korvyxa/shared';

/** Un filtre laissé vide (`?q=&muscle=`) équivaut à un filtre absent. */
const emptyAsMissing = <T extends z.ZodType>(schema: T) =>
    z.preprocess((value) => (value === '' ? undefined : value), schema);

export const validateCatalogList = z.object({
    // PostgreSQL refuse le caractère nul dans un texte.
    q: emptyAsMissing(z.string().trim().max(100).regex(/^[^\0]*$/).optional()),
    muscle: emptyAsMissing(z.enum(MUSCLE_GROUPS).optional()),
    equipment: emptyAsMissing(z.enum(EQUIPMENT).optional()),
    limit: emptyAsMissing(z.coerce.number().int().min(1).max(1000).default(200)),
    offset: emptyAsMissing(z.coerce.number().int().min(0).default(0)),
});

/** Identifiants d'origine : lettres, chiffres, « _ » et « - ». */
export const validateCatalogId = z.object({ id: z.string().max(100).regex(/^[\w-]+$/) });
