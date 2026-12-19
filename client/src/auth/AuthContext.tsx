// État de session. Le profil connecté est mis en cache sur l'appareil pour que l'app s'ouvre hors ligne ;
// la session serveur (cookie httpOnly) n'est nécessaire que pour synchroniser.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { UserProfile } from '@korvyxa/shared';
import { deleteLocalDb, openDb } from '../db/db.ts';
import { setChangeListener } from '../db/repo.ts';
import { ApiError, NetworkError, api } from '../sync/api.ts';
import { SyncEngine } from '../sync/engine.ts';

const USER_KEY = 'korvyxa.user';

type AuthStatus = 'loading' | 'anonymous' | 'ready';

interface AuthValue {
  status: AuthStatus;
  user: UserProfile | null;
  engine: SyncEngine | null;
  login(email: string, password: string): Promise<void>;
  register(email: string, password: string, displayName: string): Promise<void>;
  /** Déconnecte et efface la copie locale des données de cet appareil. */
  logout(): Promise<void>;
  updateUser(user: UserProfile): void;
  /** Oublie le compte localement après sa suppression sur le serveur. */
  forget(): Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

function readCachedUser(): UserProfile | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

function cacheUser(user: UserProfile | null): void {
  try {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    // Sans stockage, la session ne survivra simplement pas à un rechargement.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  const engineRef = useRef<SyncEngine | null>(null);

  const startSession = useCallback((profile: UserProfile) => {
    engineRef.current?.stop();
    const next = new SyncEngine(openDb(profile.id));
    engineRef.current = next;
    setChangeListener(next.schedule);
    cacheUser(profile);
    setUser(profile);
    setEngine(next);
    setStatus('ready');
    void next.start();
  }, []);

  const endSession = useCallback(async () => {
    engineRef.current?.stop();
    engineRef.current = null;
    setChangeListener(() => {});
    setEngine(null);
    setUser(null);
    cacheUser(null);
    await deleteLocalDb();
    setStatus('anonymous');
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cached = readCachedUser();
    if (cached) {
      // Ouverture immédiate depuis l'appareil ; le moteur de synchro signale lui-même une session expirée.
      startSession(cached);
      return;
    }
    api<{ user: UserProfile }>('/auth/me')
      .then(({ user: profile }) => {
        if (!cancelled) startSession(profile);
      })
      .catch(() => {
        if (!cancelled) setStatus('anonymous');
      });
    return () => {
      cancelled = true;
    };
  }, [startSession]);

  useEffect(() => () => engineRef.current?.stop(), []);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      user,
      engine,
      async login(email, password) {
        const { user: profile } = await api<{ user: UserProfile }>('/auth/login', {
          method: 'POST',
          body: { email, password },
        });
        const current = engineRef.current;
        if (current && user && user.id === profile.id) {
          // Réauthentification du même compte : on garde les données locales et on reprend la synchro.
          cacheUser(profile);
          setUser(profile);
          void current.syncNow();
          return;
        }
        if (current) await deleteLocalDb();
        startSession(profile);
      },
      async register(email, password, displayName) {
        const { user: profile } = await api<{ user: UserProfile }>('/auth/register', {
          method: 'POST',
          body: { email, password, displayName },
        });
        startSession(profile);
      },
      async logout() {
        try {
          await api('/auth/logout', { method: 'POST' });
        } catch (error) {
          // Hors ligne : le cookie reste jusqu'à son expiration, mais la copie de l'appareil est quand même effacée.
          if (!(error instanceof NetworkError) && !(error instanceof ApiError)) throw error;
        }
        await endSession();
      },
      updateUser(profile) {
        cacheUser(profile);
        setUser(profile);
      },
      forget: endSession,
    }),
    [status, user, engine, startSession, endSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth doit être utilisé dans AuthProvider.');
  return value;
}
