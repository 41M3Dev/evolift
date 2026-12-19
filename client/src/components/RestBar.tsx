import { useEffect, useState, useSyncExternalStore } from 'react';
import { Pause, Play } from 'lucide-react';
import { formatClock } from '../lib/format.ts';
import { remainingMs, restTimer } from '../lib/restTimer.ts';

/** État du minuteur de repos, partagé avec la structure de l'app (pour réserver la place de la barre). */
export function useRestTimer() {
  return useSyncExternalStore(restTimer.subscribe, restTimer.get);
}

/** Barre flottante affichée pendant une période de repos : Passer, chrono, +15 s, pause. */
export function RestBar() {
  const rest = useRestTimer();
  const [now, setNow] = useState(Date.now());
  const paused = rest?.pausedMs != null;

  useEffect(() => {
    if (!rest || paused) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [rest, paused]);

  const remaining = rest ? Math.ceil(remainingMs(rest, now) / 1000) : 0;

  useEffect(() => {
    if (!rest || paused || remaining > 0) return;
    // Signal haptique quand c'est pris en charge (Android) ; la barre signale elle-même la fin visuellement.
    navigator.vibrate?.([200, 100, 200]);
    const timer = setTimeout(() => restTimer.stop(), 2500);
    return () => clearTimeout(timer);
  }, [rest, paused, remaining]);

  if (!rest) return null;
  const done = remaining === 0;
  return (
    <div className={`rest-bar ${paused ? 'paused' : ''}`} role="timer" aria-label={paused ? 'Temps de repos, en pause' : 'Temps de repos'}>
      <button type="button" className="btn rest-skip" onClick={() => restTimer.stop()}>
        {done ? 'Fermer' : 'Passer'}
      </button>
      <span className="rest-time" aria-live={done ? 'assertive' : 'off'}>
        {done ? 'Go !' : formatClock(remaining)}
      </span>
      <button type="button" className="btn rest-add" aria-label="Ajouter 15 secondes" disabled={done} onClick={() => restTimer.add(15)}>
        +15 s
      </button>
      <button
        type="button"
        className="btn icon lg rest-pause"
        aria-label={paused ? 'Reprendre le repos' : 'Mettre le repos en pause'}
        aria-pressed={paused}
        disabled={done}
        onClick={() => (paused ? restTimer.resume() : restTimer.pause())}
      >
        {paused ? <Play size={22} aria-hidden /> : <Pause size={22} aria-hidden />}
      </button>
      <span className="rest-progress" aria-hidden>
        <span style={{ width: `${Math.min(100, (remaining / rest.totalSec) * 100)}%` }} />
      </span>
    </div>
  );
}
