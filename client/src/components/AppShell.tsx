import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate, useNavigationType } from 'react-router';
import {
  Activity,
  ChartColumn,
  ClipboardList,
  Database,
  Droplet,
  Dumbbell,
  House,
  Moon,
  Plus,
  Scale,
  Settings,
  Target,
  TriangleAlert,
  UserRound,
  Utensils,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext.tsx';
import { useSync, type SyncView } from '../db/hooks.ts';
import { ApiError } from '../sync/api.ts';
import { RestBar, useRestTimer } from './RestBar.tsx';
import { ensurePersistentStorage } from '../lib/storage.ts';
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

/** Onglets de la barre flottante : icônes seules, chacune nommée pour les lecteurs d'écran. */
const TABS: Array<{ to: string; label: string; icon: Icon; match: (path: string, search: URLSearchParams) => boolean }> = [
  { to: '/', label: 'Accueil', icon: House, match: (path) => path === '/' },
  {
    to: '/entrainement',
    label: 'Séances',
    icon: Dumbbell,
    match: (path, search) =>
      path.startsWith('/entrainement') && !path.startsWith('/entrainement/modele') && search.get('onglet') !== 'programmes',
  },
  {
    to: '/entrainement?onglet=programmes',
    label: 'Plan',
    icon: ClipboardList,
    match: (path, search) => path.startsWith('/entrainement/modele') || (path === '/entrainement' && search.get('onglet') === 'programmes'),
  },
  { to: '/analyses', label: 'Stats', icon: ChartColumn, match: (path) => path.startsWith('/analyses') },
  {
    to: '/profil',
    label: 'Profil',
    icon: UserRound,
    match: (path) => PROFILE_SECTIONS.some((item) => path.startsWith(item.to)) || path === '/profil',
  },
];

/** Sections rangées derrière l'onglet Profil. */
const PROFILE_SECTIONS = NAV.filter((item) => !['/', '/entrainement', '/analyses'].includes(item.to));

function TabBar() {
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  return (
    <nav className="tabbar" aria-label="Navigation principale">
      {TABS.map((tab) => {
        const active = tab.match(location.pathname, search);
        return (
          <Link key={tab.label} to={tab.to} aria-label={tab.label} aria-current={active ? 'page' : undefined}>
            <tab.icon size={24} strokeWidth={active ? 2.4 : 2} aria-hidden />
          </Link>
        );
      })}
    </nav>
  );
}

/** Panneau d'ajout rapide, ouvert depuis l'accueil. */
export function QuickAddSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  return (
    <Sheet open={open} onClose={onClose} title="Ajouter">
      <div className="quick-grid">
        {QUICK_ACTIONS.map((action) => (
          <button
            key={action.to}
            type="button"
            className="btn subtle"
            onClick={() => {
              onClose();
              navigate(action.to);
            }}
          >
            <action.icon size={20} aria-hidden />
            {action.label}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** Barre latérale du tableau de bord ordinateur (à partir de 1024px) : reprise de la version d'origine. */
function Sidebar({ onAdd }: { onAdd: () => void }) {
  return (
    <aside className="sidebar" aria-label="Navigation principale">
      <Link to="/" className="brand">
        <img src="/favicon.svg" alt="" />
        KORVYXA
      </Link>
      <button type="button" className="btn primary" onClick={onAdd}>
        <Plus size={18} aria-hidden />
        Ajouter
      </button>
      {NAV.map((item) => (
        <div key={item.to} style={{ display: 'contents' }}>
          {item.group && <div className="side-group">{item.group}</div>}
          <NavLink to={item.to} end={item.to === '/'}>
            <item.icon size={18} aria-hidden />
            {item.label}
          </NavLink>
        </div>
      ))}
      <div className="side-foot">
        <SyncPill />
      </div>
    </aside>
  );
}

/** Positions de scroll par entrée d'historique, pour la session en cours. */
const scrollPositions = new Map<string, number>();

/**
 * Nouvel écran : retour en haut, et focus sur le titre pour les lecteurs d'écran.
 * Retour arrière (bouton Retour ou geste système) : l'écran retrouve sa position de scroll. Les données se chargent
 * de façon asynchrone, donc la position est réappliquée jusqu'à ce que la page soit assez haute (1,5 s au plus),
 * et abandonnée dès que l'utilisateur fait défiler lui-même.
 */
function useScrollRestoration(mainRef: React.RefObject<HTMLElement | null>) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const keyRef = useRef(location.key);
  const previousPath = useRef<string | null>(null);

  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => scrollPositions.set(keyRef.current, window.scrollY));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  // Avant le prochain évènement de scroll : la page qui vient d'être remplacée ne doit pas enregistrer sa position
  // tronquée sous sa propre entrée.
  useLayoutEffect(() => {
    keyRef.current = location.key;
  }, [location.key]);

  useEffect(() => {
    const pathChanged = previousPath.current !== null && previousPath.current !== location.pathname;
    const first = previousPath.current === null;
    previousPath.current = location.pathname;
    // Changement d'onglet ou de filtre dans la même page (remplacement d'URL) : on ne bouge pas.
    if (!first && !pathChanged && navigationType !== 'POP') return;

    const focusTitle = () => mainRef.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    const target = navigationType === 'POP' ? scrollPositions.get(location.key) : undefined;
    if (target === undefined || target === 0) {
      if (pathChanged || first) window.scrollTo(0, 0);
      focusTitle();
      return;
    }

    let cancelled = false;
    const stop = () => {
      cancelled = true;
    };
    window.addEventListener('wheel', stop, { passive: true, once: true });
    window.addEventListener('touchstart', stop, { passive: true, once: true });
    window.addEventListener('keydown', stop, { once: true });
    const started = performance.now();
    let frame = 0;
    const apply = () => {
      if (cancelled) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.min(target, Math.max(0, max)));
      if (max < target && performance.now() - started < 1500) frame = requestAnimationFrame(apply);
    };
    focusTitle();
    apply();
    return () => {
      stop();
      cancelAnimationFrame(frame);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [location.key, location.pathname, navigationType, mainRef]);
}

export function AppShell({ children }: { children: ReactNode }) {
  const [reloginOpen, setReloginOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const sync = useSync();
  const rest = useRestTimer();
  const toast = useToast();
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

  useScrollRestoration(mainRef);

  // Demander une fois au navigateur de ne pas purger la base locale (saisies hors ligne comprises).
  useEffect(() => {
    void ensurePersistentStorage();
  }, []);

  // Sur mobile, la séance en cours est un écran immersif : pas de barre flottante, la barre de repos prend le bas.
  // Sur ordinateur, la barre latérale reste affichée.
  const hideNav = location.pathname.startsWith('/entrainement/seance/');
  const problems = sync.conflicts.length + sync.rejected.length;

  return (
    <div className={`app ${hideNav ? 'no-nav' : ''} ${rest ? 'resting' : ''}`}>
      <a href="#contenu" className="skip-link">
        Aller au contenu
      </a>

      <Sidebar onAdd={() => setQuickOpen(true)} />

      <main className="main" id="contenu" ref={mainRef}>
        {(sync.state === 'auth' || problems > 0) && (
          <div className="page" style={{ marginBottom: 12 }}>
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

      {!hideNav && <TabBar />}
      <QuickAddSheet open={quickOpen} onClose={() => setQuickOpen(false)} />
      <ReloginSheet open={reloginOpen} onClose={() => setReloginOpen(false)} />
      <RestBar />
    </div>
  );
}

/** Initiales affichées dans l'avatar (« Aimé Adjassa » → « AA »). */
export function initials(name: string | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

export function Avatar({ name, size = 48 }: { name: string | undefined; size?: number }) {
  return (
    <span className="avatar" style={{ ['--avatar' as string]: `${size}px` }} aria-hidden>
      {initials(name)}
    </span>
  );
}

/** Onglet Profil : identité, état de synchro et accès aux sections qui ne tiennent pas dans la barre. */
export function ProfilePage() {
  const { user } = useAuth();
  useEffect(() => {
    document.title = 'Profil · KORVYXA';
  }, []);
  return (
    <div className="page">
      <header className="page-header">
        <h1 tabIndex={-1}>Profil</h1>
      </header>
      <section className="card xl profile-card">
        <div className="row">
          <Avatar name={user?.displayName} size={64} />
          <div className="grow">
            <p className="card-title">{user?.displayName}</p>
            <p className="card-sub">{user?.email}</p>
          </div>
        </div>
        <SyncPill />
      </section>
      <section className="card" aria-labelledby="profil-suivi">
        <h2 id="profil-suivi" className="card-title" style={{ marginBottom: 16 }}>
          Suivi et compte
        </h2>
        <div className="menu-grid">
          {PROFILE_SECTIONS.map((item) => (
            <Link key={item.to} to={item.to} className="menu-tile">
              <item.icon size={22} aria-hidden />
              <span>
                {item.label}
                <br />
                <span className="small secondary">{item.hint}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
