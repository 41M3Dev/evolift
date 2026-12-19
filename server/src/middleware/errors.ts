import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new HttpError(404, 'Ressource introuvable.'));
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (res.headersSent) return;
  if (error instanceof ZodError) {
    res.status(400).json({
      error: 'Données invalides.',
      issues: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, details: error.details });
    return;
  }
  const bodyError = error as { type?: string; status?: number };
  if (bodyError.type === 'entity.too.large') {
    res.status(413).json({ error: 'Requête trop volumineuse.' });
    return;
  }
  if (bodyError.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'JSON invalide.' });
    return;
  }
  // Ne jamais divulguer les détails internes (SQL, traces de pile) au client.
  console.error('[erreur]', error);
  res.status(500).json({ error: 'Erreur interne du serveur.' });
};
