import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowRight, Dumbbell } from 'lucide-react';

/** Photo d'accueil : à déposer dans client/public/images/. Sans fichier, l'emplacement reste neutre. */
const WELCOME_PHOTO = '/images/bienvenue.jpg';

/**
 * Bouton glissant « Commencer ». Faire glisser le rond vert jusqu'au bout ouvre l'inscription ; un simple
 * appui (ou Entrée) fait la même chose, pour ne jamais exiger de geste de glissement.
 */
function SlideToStart({ onComplete }: { onComplete: () => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; moved: boolean } | null>(null);
  const [offset, setOffset] = useState(0);

  const max = () => {
    const track = trackRef.current;
    return track ? track.clientWidth - 64 - 8 : 0;
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX - offset, moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (!start.current) return;
    const next = Math.min(max(), Math.max(0, event.clientX - start.current.x));
    if (Math.abs(next) > 4) start.current.moved = true;
    setOffset(next);
  };
  const onPointerUp = () => {
    const state = start.current;
    start.current = null;
    if (!state) return;
    if (!state.moved || offset >= max() * 0.8) {
      setOffset(max());
      onComplete();
    } else setOffset(0);
  };

  return (
    <div ref={trackRef} className="slide-cta">
      <span className="slide-cta-label" aria-hidden>
        Commencer
      </span>
      <button
        type="button"
        className="slide-cta-knob"
        aria-label="Commencer : créer un compte"
        style={{ transform: `translateX(${offset}px)`, transition: start.current ? 'none' : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          start.current = null;
          setOffset(0);
        }}
        onClick={(event) => {
          // Les clics clavier (detail = 0) n'émettent pas d'événements pointeur.
          if (event.detail === 0) onComplete();
        }}
      >
        <ArrowRight size={26} strokeWidth={2.4} aria-hidden />
      </button>
    </div>
  );
}

export function WelcomePage() {
  const navigate = useNavigate();
  useEffect(() => {
    document.title = 'Bienvenue · KORVYXA';
  }, []);
  return (
    <main className="welcome">
      <div className="welcome-photo" style={{ ['--photo' as string]: `url(${WELCOME_PHOTO})` }} aria-hidden>
        <Dumbbell size={72} strokeWidth={1.2} />
      </div>
      <div className="brand welcome-brand">
        <img src="/favicon.svg" alt="" />
        KORVYXA
      </div>
      <div className="welcome-content">
        <div className="welcome-text">
          <h1>Suivez chaque séance, même hors ligne</h1>
          <p>Séances, mesures, nutrition et récupération au même endroit, sur votre téléphone.</p>
        </div>
        <SlideToStart onComplete={() => navigate('/inscription')} />
        <p className="welcome-login">
          Déjà inscrit ? <Link to="/connexion">Se connecter</Link>
        </p>
      </div>
    </main>
  );
}
