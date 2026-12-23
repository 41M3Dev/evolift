// Minuteur de repos partagé entre les écrans : il continue de tourner pendant que l'utilisateur consulte une autre page.
// Stocké sous forme d'horodatage de fin, pour rester juste après la mise en veille du téléphone.

export interface RestState {
  endsAt: number;
  totalSec: number;
  /** Millisecondes restantes au moment de la pause ; null quand le minuteur tourne. */
  pausedMs: number | null;
}

let state: RestState | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Millisecondes restantes, en tenant compte d'une éventuelle pause. */
export function remainingMs(rest: RestState, now = Date.now()): number {
  return Math.max(0, rest.pausedMs ?? rest.endsAt - now);
}

export const restTimer = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: (): RestState | null => state,
  start(seconds: number): void {
    if (seconds <= 0) return;
    state = { endsAt: Date.now() + seconds * 1000, totalSec: seconds, pausedMs: null };
    emit();
  },
  add(seconds: number): void {
    if (!state) return;
    const ms = seconds * 1000;
    state =
      state.pausedMs != null
        ? { ...state, pausedMs: state.pausedMs + ms, totalSec: state.totalSec + seconds }
        : { ...state, endsAt: state.endsAt + ms, totalSec: state.totalSec + seconds };
    emit();
  },
  pause(): void {
    if (!state || state.pausedMs != null) return;
    state = { ...state, pausedMs: remainingMs(state) };
    emit();
  },
  resume(): void {
    if (!state || state.pausedMs == null) return;
    state = { ...state, endsAt: Date.now() + state.pausedMs, pausedMs: null };
    emit();
  },
  stop(): void {
    state = null;
    emit();
  },
};
