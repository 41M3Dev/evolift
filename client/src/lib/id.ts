/** Identifiant RFC 4122 v4, généré sur l'appareil pour pouvoir créer des lignes hors ligne. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // `randomUUID` exige un contexte sécurisé ; `getRandomValues` fonctionne partout.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0'));
  return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10).join('')}`;
}

/** Espace de noms fixe des identifiants dérivés à l'import (ne jamais le changer : les ids déjà importés en dépendent). */
export const IMPORT_NAMESPACE = '6f1d2c8e-4b7a-5e93-9c10-3a5b7d9e2f41';

function formatUuid(b: Uint8Array): string {
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0'));
  return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10, 16).join('')}`;
}

/**
 * Identifiant RFC 4122 v5 (SHA-1 de l'espace de noms + nom) : le même nom donne toujours le même identifiant.
 * Utilise Web Crypto, disponible en contexte sécurisé (HTTPS ou localhost) ; renvoie null sinon, à l'appelant
 * de se replier sur un identifiant aléatoire.
 */
export async function uuidV5(name: string, namespace = IMPORT_NAMESPACE): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const hex = namespace.replace(/-/g, '');
  const ns = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) ns[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  const bytes = new TextEncoder().encode(name);
  const input = new Uint8Array(ns.length + bytes.length);
  input.set(ns);
  input.set(bytes, ns.length);
  const hash = new Uint8Array(await subtle.digest('SHA-1', input));
  const b = hash.slice(0, 16);
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  return formatUuid(b);
}
