import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { CloudOff } from 'lucide-react';
import { useAuth } from './auth/AuthContext.tsx';
import { AppShell, ProfilePage } from './components/AppShell.tsx';
import { Empty, Loading } from './components/ui.tsx';
import { UpdatePrompt } from './components/UpdatePrompt.tsx';
import { useSettings, useSync } from './db/hooks.ts';
import { LoginPage, RegisterPage } from './features/auth/AuthPages.tsx';
import { WelcomePage } from './features/auth/WelcomePage.tsx';

const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage.tsx'));
const BodyPage = lazy(() => import('./features/body/BodyPage.tsx'));
const TrainingPage = lazy(() => import('./features/training/TrainingPage.tsx'));
const WorkoutPage = lazy(() => import('./features/training/WorkoutPage.tsx'));
const ExercisePage = lazy(() => import('./features/training/ExercisePage.tsx'));
const TemplatePage = lazy(() => import('./features/training/TemplatePage.tsx'));
const CardioPage = lazy(() => import('./features/cardio/CardioPage.tsx'));
const EventPage = lazy(() => import('./features/cardio/EventPage.tsx'));
const NutritionPage = lazy(() => import('./features/nutrition/NutritionPage.tsx'));
const RecoveryPage = lazy(() => import('./features/recovery/RecoveryPage.tsx'));
const GoalsPage = lazy(() => import('./features/goals/GoalsPage.tsx'));
const AnalyticsPage = lazy(() => import('./features/analytics/AnalyticsPage.tsx'));
const DataPage = lazy(() => import('./features/data/DataPage.tsx'));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage.tsx'));

/** Première connexion sur un appareil : attendre le téléchargement initial avant d'afficher des écrans vides. */
function InitialSyncGate({ children }: { children: React.ReactNode }) {
  const sync = useSync();
  const { ready } = useSettings();
  const { engine, logout } = useAuth();
  if (sync.initialised || ready) return <>{children}</>;
  const blocked = sync.state === 'offline' || sync.state === 'error' || sync.state === 'auth' || !sync.online;
  return (
    <div className="auth">
      {blocked ? (
        <Empty icon={CloudOff} title="Première synchronisation impossible">
          {sync.state === 'auth'
            ? 'Votre session a expiré avant le premier chargement des données.'
            : 'Une connexion au serveur est nécessaire pour charger vos données une première fois sur cet appareil.'}
          <span className="row tight" style={{ justifyContent: 'center', marginTop: 12 }}>
            {sync.state !== 'auth' && (
              <button type="button" className="btn primary" onClick={() => void engine?.syncNow()}>
                Réessayer
              </button>
            )}
            <button type="button" className="btn subtle" onClick={() => void logout()}>
              Se déconnecter
            </button>
          </span>
        </Empty>
      ) : (
        <Loading label="Chargement de vos données…" />
      )}
    </div>
  );
}

/** Le service worker est enregistré sur tous les écrans, connecté ou non, pour que la page de connexion fonctionne aussi hors ligne. */
export function App() {
  return (
    <>
      <UpdatePrompt />
      <Screens />
    </>
  );
}

function Screens() {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <div className="auth">
        <Loading />
      </div>
    );
  }

  if (status === 'anonymous') {
    return (
      <Routes>
        <Route path="/" element={<WelcomePage />} />
        <Route path="/connexion" element={<LoginPage />} />
        <Route path="/inscription" element={<RegisterPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  return (
    <InitialSyncGate>
      <AppShell>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/corps" element={<BodyPage />} />
            <Route path="/entrainement" element={<TrainingPage />} />
            <Route path="/entrainement/seance/:id" element={<WorkoutPage />} />
            <Route path="/entrainement/exercice/:id" element={<ExercisePage />} />
            <Route path="/entrainement/modele/:id" element={<TemplatePage />} />
            <Route path="/cardio" element={<CardioPage />} />
            <Route path="/cardio/evenement/:id" element={<EventPage />} />
            <Route path="/nutrition" element={<NutritionPage />} />
            <Route path="/recuperation" element={<RecoveryPage />} />
            <Route path="/objectifs" element={<GoalsPage />} />
            <Route path="/analyses" element={<AnalyticsPage />} />
            <Route path="/donnees" element={<DataPage />} />
            <Route path="/reglages" element={<SettingsPage />} />
            <Route path="/profil" element={<ProfilePage />} />
            <Route path="/plus" element={<Navigate to="/profil" replace />} />
            <Route path="/connexion" element={<Navigate to="/" replace />} />
            <Route path="/inscription" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AppShell>
    </InitialSyncGate>
  );
}
