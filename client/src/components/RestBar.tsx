import { useEffect, useState, useSyncExternalStore } from 'react';
import { Plus, X } from 'lucide-react';
import { formatClock } from '../lib/format.ts';
import { restTimer } from '../lib/restTimer.ts';

/** Compte à rebours flottant affiché pendant une période de repos. */
export function RestBar() {
  const rest = useSyncExternalStore(restTimer.subscribe, restTimer.get);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!rest) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [rest]);

  const remaining = rest ? Math.max(0, Math.ceil((rest.endsAt - now) / 1000)) : 0;

  useEffect(() => {
    if (!rest || remaining > 0) return;
    // Signal haptique quand c'est pris en charge (Android) ; la barre signale elle-même la fin visuellement.
    navigator.vibrate?.([200, 100, 200]);
    const timer = setTimeout(() => restTimer.stop(), 2500);
    return () => clearTimeout(timer);
  }, [rest, remaining]);

  if (!rest) return null;
  const done = remaining === 0;
  return (
    <div className="rest-bar" role="timer" aria-label="Temps de repos">
      <span className="rest-time">{done ? 'Go !' : formatClock(remaining)}</span>
      <span className="grow small secondary">{done ? 'Repos terminé' : 'Repos'}</span>
      {!done && (
        <button type="button" className="btn subtle sm" onClick={() => restTimer.add(15)}>
          <Plus size={14} aria-hidden />
          15 s
        </button>
      )}
      <button type="button" className="btn ghost icon sm" aria-label="Arrêter le minuteur" onClick={() => restTimer.stop()}>
        <X size={18} aria-hidden />
      </button>
      <span className="rest-progress" style={{ width: `${(remaining / rest.totalSec) * 100}%` }} />
    </div>
  );
}
