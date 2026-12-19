import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useToast } from './Toast.tsx';

/**
 * Enregistre le service worker et prévient l'utilisateur quand une nouvelle version est prête. La mise à jour
 * n'est appliquée que s'il l'accepte, jamais au milieu d'une séance.
 */
export function UpdatePrompt() {
  const toast = useToast();
  const {
    needRefresh: [needRefresh],
    offlineReady: [offlineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Chercher une nouvelle version toutes les heures tant que l'app reste ouverte.
      if (registration) setInterval(() => void registration.update().catch(() => {}), 60 * 60 * 1000);
    },
  });

  useEffect(() => {
    if (offlineReady) toast('Application prête à fonctionner hors ligne.');
  }, [offlineReady, toast]);

  useEffect(() => {
    if (needRefresh) {
      toast('Nouvelle version disponible.', {
        action: { label: 'Mettre à jour', run: () => void updateServiceWorker(true) },
      });
    }
  }, [needRefresh, toast, updateServiceWorker]);

  return null;
}
