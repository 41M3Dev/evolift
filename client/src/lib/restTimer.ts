// Minuteur de repos partagé entre les écrans : il continue de tourner pendant que l'utilisateur consulte une autre page.
// Stocké sous forme d'horodatage de fin, pour rester juste après la mise en veille du téléphone.

export interface RestState {
  endsAt: number;
  totalSec: number;
}

let state: RestState | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const restTimer = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: (): RestState | null => state,
  start(seconds: number): void {
    if (seconds <= 0) return;
    state = { endsAt: Date.now() + seconds * 1000, totalSec: seconds };
    emit();
  },
  add(seconds: number): void {
    if (!state) return;
    state = { endsAt: state.endsAt + seconds * 1000, totalSec: state.totalSec + seconds };
    emit();
  },
  stop(): void {
    state = null;
    emit();
  },
};
