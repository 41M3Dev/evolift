// Fine surcouche de fetch pour l'API KORVYXA (même origine, session par cookie).

export class ApiError extends Error {
  status: number;
  issues?: Array<{ path: string; message: string }>;

  constructor(status: number, message: string, issues?: Array<{ path: string; message: string }>) {
    super(message);
    this.status = status;
    this.issues = issues;
  }
}

/** La requête n'a jamais atteint le serveur (hors ligne, DNS, serveur arrêté). */
export class NetworkError extends Error {
  constructor() {
    super('Connexion au serveur impossible.');
  }
}

export async function api<T>(path: string, options: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 30_000);
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        // Exigé par la protection CSRF du serveur sur chaque requête qui modifie l'état.
        'X-Requested-With': 'korvyxa',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 204) return undefined as T;
  const isJson = response.headers.get('content-type')?.includes('application/json');
  // Une réponse non JSON signifie qu'on n'a pas atteint l'API (portail captif, page d'erreur de proxy…).
  if (!isJson) {
    if (response.status >= 500 || response.ok) throw new NetworkError();
    throw new ApiError(response.status, `Erreur ${response.status}`);
  }
  const payload = await response.json();
  if (!response.ok) {
    throw new ApiError(response.status, payload?.error ?? `Erreur ${response.status}`, payload?.issues);
  }
  return payload as T;
}
