// Point de bascule mobile / ordinateur, partagé avec le CSS (@media (min-width: 1024px)).
// Sert à ne rendre que la variante utile d'un écran, plutôt que de masquer l'autre en CSS.
import { useSyncExternalStore } from 'react';

const QUERY = '(min-width: 1024px)';
const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(QUERY) : null;

function subscribe(onChange: () => void): () => void {
  media?.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
}

const isDesktop = () => media?.matches ?? false;

export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, isDesktop, () => false);
}
