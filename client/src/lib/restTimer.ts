// Minuteur de repos partagé entre les écrans : il continue de tourner pendant que l'utilisateur consulte une autre page.
// Stocké sous forme d'horodatage de fin, pour rester juste après la mise en veille du téléphone.

export interface RestState {
  endsAt: number;
  totalSec: number;
  /** Millisecondes restantes au moment de la pause ; null quand le minuteur tourne. */
  pausedMs: number | null;
}

const STORAGE_KEY = 'korvyxa.restTimer';

/** Relit le minuteur sauvegardé (rechargement de la page) s'il n'est pas déjà terminé. */
function load(now = Date.now()): RestState | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<RestState>;
    const valid =
      typeof saved.endsAt === 'number' &&
      typeof saved.totalSec === 'number' &&
      saved.totalSec > 0 &&
      (saved.pausedMs === null || (typeof saved.pausedMs === 'number' && saved.pausedMs > 0));
    if (!valid) return null;
    const rest = saved as RestState;
    // En pause, le temps restant est figé ; sinon, l'heure de fin ne doit pas être dépassée.
    return rest.pausedMs != null || rest.endsAt > now ? rest : null;
  } catch {
    return null;
  }
}

function save(rest: RestState | null): void {
  try {
    if (rest) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Stockage indisponible ou plein : le minuteur continue en mémoire.
  }
}

let state: RestState | null = typeof window === 'undefined' ? null : load();
const listeners = new Set<() => void>();
/** Chaque changement est sauvegardé pour survivre à un rechargement, puis signalé aux écrans abonnés. */
const emit = () => {
  save(state);
  listeners.forEach((l) => l());
};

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

const CHOICES_KEY = 'korvyxa.restChoices';

/** Repos choisis pendant la séance : id de la série → secondes avant la série suivante. */
export type RestChoices = Record<string, number>;

function loadChoices(): RestChoices {
  try {
    return (JSON.parse(sessionStorage.getItem(CHOICES_KEY) ?? '{}') as RestChoices | null) ?? {};
  } catch {
    return {};
  }
}

let choices: RestChoices = typeof window === 'undefined' ? {} : loadChoices();

/** Propres à l'appareil et à la session du navigateur : ni l'exercice ni les réglages ne sont modifiés. */
export const restChoices = {
  get: (): RestChoices => choices,
  /** null : revenir au repos par défaut de l'exercice. */
  set(setId: string, seconds: number | null): RestChoices {
    const { [setId]: _previous, ...others } = choices;
    choices = seconds == null ? others : { ...others, [setId]: seconds };
    try {
      sessionStorage.setItem(CHOICES_KEY, JSON.stringify(choices));
    } catch {
      // Stockage indisponible ou plein : les choix restent en mémoire.
    }
    return choices;
  },
};
