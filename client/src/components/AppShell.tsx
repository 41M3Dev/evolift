import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import {
  Activity,
  ChartColumn,
  Database,
  Droplet,
  Dumbbell,
  House,
  LayoutGrid,
  Moon,
  Plus,
  Scale,
  Settings,
  Target,
  TriangleAlert,
  Utensils,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext.tsx';
import { useSync, type SyncView } from '../db/hooks.ts';
import { ApiError } from '../sync/api.ts';
import { RestBar } from './RestBar.tsx';
import { useToast } from './Toast.tsx';
import { Field, Sheet, type Icon } from './ui.tsx';

export const NAV: Array<{ to: string; label: string; icon: Icon; group?: string; hint: string }> = [
  { to: '/', label: 'Accueil', icon: House, hint: 'Vue d’ensemble' },
  { to: '/entrainement', label: 'Musculation', icon: Dumbbell, group: 'Suivi', hint: 'Séances, programmes, exercices' },
  { to: '/cardio', label: 'Cardio', icon: Activity, hint: 'Activités et événements' },
  { to: '/corps', label: 'Corps', icon: Scale, hint: 'Poids, mensurations, photos' },
  { to: '/nutrition', label: 'Nutrition', icon: Utensils, hint: 'Repas, macros, hydratation' },
  { to: '/recuperation', label: 'Récupération', icon: Moon, hint: 'Sommeil et forme' },
  { to: '/objectifs', label: 'Objectifs', icon: Target, group: 'Pilotage', hint: 'Cibles et progression' },
  { to: '/analyses', label: 'Analyses', icon: ChartColumn, hint: 'Tendances et comparaisons' },
  { to: '/donnees', label: 'Données', icon: Database, group: 'Compte', hint: 'Export, import, synchronisation' },
  { to: '/reglages', label: 'Réglages', icon: Settings, hint: 'Profil, apparence, compte' },
];

function syncLabel(sync: SyncView): { className: string; text: string } {
  if (sync.state === 'auth') return { className: 'error', text: 'Session expirée' };
  if (!sync.online || sync.state === 'offline') {
    return { className: 'offline', text: sync.pending ? `Hors ligne · ${sync.pending} en attente` : 'Hors ligne' };
  }
  if (sync.conflicts.length) return { className: 'error', text: `${sync.conflicts.length} conflit${sync.conflicts.length > 1 ? 's' : ''}` };
  if (sync.state === 'syncing') return { className: 'syncing', text: 'Synchronisation…' };
  if (sync.state === 'error') return { className: 'error', text: 'Erreur de synchro' };
  if (sync.pending) return { className: 'pending', text: `${sync.pending} en attente` };
  return { className: '', text: 'Synchronisé' };
}

export function SyncPill() {
  const sync = useSync();
  const { className, text } = syncLabel(sync);
  return (
    <Link to="/donnees?onglet=sync" className={`sync-pill ${className}`} aria-label={`État de synchronisation : ${text}`}>
      <span className="dot" aria-hidden />
      {text}
    </Link>
  );
}

const QUICK_ACTIONS: Array<{ to: string; label: string; icon: Icon }> = [
  { to: '/entrainement?nouveau=1', label: 'Séance', icon: Dumbbell },
  { to: '/cardio?nouveau=1', label: 'Cardio', icon: Activity },
  { to: '/corps?nouveau=1', label: 'Pesée / mesures', icon: Scale },
  { to: '/nutrition?nouveau=1', label: 'Repas', icon: Utensils },
  { to: '/nutrition?eau=1', label: 'Eau', icon: Droplet },
  { to: '/recuperation?nouveau=1', label: 'Sommeil', icon: Moon },
];

function ReloginSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, login } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      await login(user.email, password);
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Connexion au serveur impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Se reconnecter">
      <form className="stack" onSubmit={submit}>
        <p className="secondary small">
          Votre session a expiré. Vos données restent sur cet appareil ; reconnectez-vous pour reprendre la
          synchronisation.
        </p>
        <Field label="Mot de passe" error={error ?? undefined}>
          {({ id, invalid, describedBy }) => (
            <input
              id={id}
              type="password"
              className="input"
              autoComplete="current-password"
              autoFocus
              value={password}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <button type="submit" className="btn primary" disabled={busy || password.length === 0}>
          Se reconnecter
        </button>
      </form>
    </Sheet>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [quickOpen, setQuickOpen] = useState(false);
  const [reloginOpen, setReloginOpen] = useState(false);
  const sync = useSync();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const wasOnline = useRef(sync.online);

  // Annoncer une seule fois les changements de connectivité, plutôt qu'un bandeau permanent.
  useEffect(() => {
    if (wasOnline.current === sync.online) return;
    wasOnline.current = sync.online;
    toast(
      sync.online
        ? 'Connexion rétablie, synchronisation en cours.'
        : 'Hors ligne : vos saisies sont enregistrées sur l’appareil.',
    );
  }, [sync.online, toast]);

  // Nouvel écran : retour en haut, et focus sur le titre pour les utilisateurs de lecteur d'écran.
  useEffect(() => {
    window.scrollTo(0, 0);
    mainRef.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }, [location.pathname]);

  const go = (to: string) => {
    setQuickOpen(false);
    navigate(to);
  };

  const problems = sync.conflicts.length + sync.rejected.length;

  return (
    <div className="app">
      <a href="#contenu" className="skip-link">
        Aller au contenu
      </a>

      <aside className="sidebar" aria-label="Navigation principale">
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" />
          KORVYXA
        </Link>
        <button type="button" className="btn primary" onClick={() => setQuickOpen(true)}>
          <Plus size={18} aria-hidden />
          Ajouter
        </button>
        {NAV.map((item) => (
          <div key={item.to} style={{ display: 'contents' }}>
            {item.group && <div className="side-group">{item.group}</div>}
            <NavLink to={item.to} end={item.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              <item.icon size={18} aria-hidden />
              {item.label}
            </NavLink>
          </div>
        ))}
        <div className="side-foot">
          <SyncPill />
        </div>
      </aside>

      <main className="main" id="contenu" ref={mainRef}>
        <div className="page mobile-only" style={{ marginBottom: 12, animation: 'none' }}>
          <div className="spread">
            <Link to="/" className="brand" style={{ fontSize: '0.9375rem' }}>
              <img src="/favicon.svg" alt="" style={{ width: 24, height: 24, borderRadius: 7 }} />
              KORVYXA
            </Link>
            <SyncPill />
          </div>
        </div>

        {(sync.state === 'auth' || problems > 0) && (
          <div className="page" style={{ marginBottom: 12, animation: 'none' }}>
            {sync.state === 'auth' && (
              <div className="banner warn" role="alert">
                <TriangleAlert size={18} aria-hidden />
                <span>Session expirée : la synchronisation est en pause, vos saisies restent enregistrées sur l’appareil.</span>
                <button type="button" className="btn sm subtle" onClick={() => setReloginOpen(true)}>
                  Se reconnecter
                </button>
              </div>
            )}
            {problems > 0 && (
              <div className="banner bad" role="alert">
                <TriangleAlert size={18} aria-hidden />
                <span>
                  {problems} modification{problems > 1 ? 's' : ''} à vérifier (conflit ou refus du serveur).
                </span>
                <Link to="/donnees?onglet=sync" className="btn sm subtle">
                  Résoudre
                </Link>
              </div>
            )}
          </div>
        )}

        {children}
      </main>

      <nav className="bottom-nav" aria-label="Navigation principale">
        <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
          <House size={22} aria-hidden />
          Accueil
        </NavLink>
        <NavLink to="/entrainement" className={({ isActive }) => (isActive ? 'active' : '')}>
          <Dumbbell size={22} aria-hidden />
          Séances
        </NavLink>
        <button type="button" className="nav-add" aria-label="Ajouter une entrée" onClick={() => setQuickOpen(true)}>
          <Plus size={26} aria-hidden />
        </button>
        <NavLink to="/corps" className={({ isActive }) => (isActive ? 'active' : '')}>
          <Scale size={22} aria-hidden />
          Corps
        </NavLink>
        <NavLink to="/plus" className={({ isActive }) => (isActive ? 'active' : '')}>
          <LayoutGrid size={22} aria-hidden />
          Plus
        </NavLink>
      </nav>

      <Sheet open={quickOpen} onClose={() => setQuickOpen(false)} title="Ajouter">
        <div className="quick-grid">
          {QUICK_ACTIONS.map((action) => (
            <button key={action.to} type="button" className="btn subtle" onClick={() => go(action.to)}>
              <action.icon size={20} aria-hidden />
              {action.label}
            </button>
          ))}
        </div>
      </Sheet>

      <ReloginSheet open={reloginOpen} onClose={() => setReloginOpen(false)} />
      <RestBar />
    </div>
  );
}

/** Écran « Plus » sur téléphone : toutes les sections qui ne tiennent pas dans la barre du bas. */
export function MorePage() {
  useEffect(() => {
    document.title = 'Plus · KORVYXA';
  }, []);
  return (
    <div className="page">
      <header className="page-header">
        <h1 tabIndex={-1}>Plus</h1>
      </header>
      <div className="menu-grid">
        {NAV.filter((item) => !['/', '/entrainement', '/corps'].includes(item.to)).map((item) => (
          <Link key={item.to} to={item.to} className="menu-tile">
            <item.icon size={22} aria-hidden />
            <span>
              {item.label}
              <br />
              <span className="small muted">{item.hint}</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
