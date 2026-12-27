import { z } from 'zod';

export { pushSchema as validatePush } from '@korvyxa/shared';

export const validatePull = z.object({
    since: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(2000).default(1000),
});
