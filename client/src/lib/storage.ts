// Stockage persistant : sans lui, le navigateur peut purger IndexedDB (et donc les saisies pas encore synchronisées)
// quand l'espace manque. La demande est faite une seule fois par session ; aucune erreur ne remonte si l'API
// est absente ou si le navigateur refuse.

let request: Promise<boolean> | null = null;

/** Indique si le stockage de l'app est protégé contre la purge. `false` si l'API est absente ou en erreur. */
export async function isStoragePersisted(): Promise<boolean> {
  try {
    return (await navigator.storage?.persisted?.()) ?? false;
  } catch {
    return false;
  }
}

/**
 * Demande le stockage persistant s'il ne l'est pas déjà. Appelée au démarrage de l'app connectée ; les appels
 * suivants de la session réutilisent la première réponse, pour ne jamais redemander en boucle.
 */
export function ensurePersistentStorage(): Promise<boolean> {
  request ??= (async () => {
    try {
      const storage = navigator.storage;
      if (!storage?.persisted || !storage.persist) return false;
      if (await storage.persisted()) return true;
      return await storage.persist();
    } catch {
      return false;
    }
  })();
  return request;
}
