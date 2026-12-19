import { useEffect, useState } from 'react';
import { LogOut, Monitor, Moon, Plus, Sun, Trash2 } from 'lucide-react';
import { changePasswordSchema, type UserProfile } from '@korvyxa/shared';
import { useAuth } from '../../auth/AuthContext.tsx';
import { EntityForm } from '../../components/EntityForm.tsx';
import { useConfirm, useToast } from '../../components/Toast.tsx';
import { Card, DurationInput, Field, KeyValue, Page, Segmented, Sheet } from '../../components/ui.tsx';
import { useSettings, useSync } from '../../db/hooks.ts';
import { ApiError, NetworkError, api } from '../../sync/api.ts';
import { formatDateTime, formatDayYear } from '../../lib/dates.ts';
import { getThemeChoice, setThemeChoice, type ThemeChoice } from '../../lib/theme.ts';
import { TargetsSheet } from '../nutrition/NutritionPage.tsx';

interface SessionInfo {
  id: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

function describeAgent(ua: string): string {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navigateur';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' · ');
}

const apiMessage = (error: unknown) =>
  error instanceof NetworkError ? 'Une connexion au serveur est nécessaire pour cette action.' : error instanceof ApiError ? error.message : 'Erreur inattendue.';

function SecurityCard() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    api<{ sessions: SessionInfo[] }>('/auth/sessions')
      .then((r) => setSessions(r.sessions))
      .catch((e) => setError(apiMessage(e)));
  useEffect(() => {
    void load();
  }, []);

  return (
    <>
      <Card title="Profil">
        <EntityForm
          fields={[{ name: 'displayName', label: 'Prénom ou pseudo', type: 'text', required: true, full: true }]}
          initial={{ displayName: user?.displayName ?? '' }}
          onSubmit={async (values) => {
            try {
              const { user: profile } = await api<{ user: UserProfile }>('/auth/profile', { method: 'PATCH', body: { displayName: values.displayName } });
              updateUser(profile);
              toast('Profil mis à jour.');
            } catch (e) {
              throw new Error(apiMessage(e));
            }
          }}
        />
        <div style={{ marginTop: 12 }}>
          <KeyValue label="E-mail">{user?.email}</KeyValue>
          <KeyValue label="Compte créé le">{user ? formatDayYear(user.createdAt.slice(0, 10)) : ''}</KeyValue>
        </div>
      </Card>

      <Card
        title="Sécurité"
        action={
          <button type="button" className="btn subtle sm" onClick={() => setPasswordOpen(true)}>
            Changer le mot de passe
          </button>
        }
      >
        <p className="small muted" style={{ marginBottom: 8 }}>
          Appareils connectés. Révoquez une session que vous ne reconnaissez pas.
        </p>
        {error && <p className="field-error">{error}</p>}
        {sessions?.map((s) => (
          <div key={s.id} className="kv">
            <span>
              {describeAgent(s.userAgent)} {s.current && <span className="badge accent">Cet appareil</span>}
              <br />
              <span className="small muted">Dernière activité : {formatDateTime(s.lastSeenAt)}</span>
            </span>
            {!s.current && (
              <button
                type="button"
                className="btn ghost sm"
                onClick={() =>
                  void api(`/auth/sessions/${s.id}`, { method: 'DELETE' })
                    .then(load)
                    .catch((e) => toast(apiMessage(e), { kind: 'error' }))
                }
              >
                Révoquer
              </button>
            )}
          </div>
        ))}
      </Card>

      <Sheet open={passwordOpen} onClose={() => setPasswordOpen(false)} title="Changer le mot de passe">
        <EntityForm
          fields={[
            { name: 'currentPassword', label: 'Mot de passe actuel', type: 'password', autoComplete: 'current-password', required: true, full: true },
            { name: 'newPassword', label: 'Nouveau mot de passe', type: 'password', autoComplete: 'new-password', required: true, full: true, hint: '10 caractères minimum. Les autres appareils seront déconnectés.' },
          ]}
          initial={{ currentPassword: '', newPassword: '' }}
          onCancel={() => setPasswordOpen(false)}
          onSubmit={async (values) => {
            const parsed = changePasswordSchema.parse(values);
            try {
              await api('/auth/password', { method: 'POST', body: parsed });
            } catch (e) {
              throw new Error(apiMessage(e));
            }
            setPasswordOpen(false);
            toast('Mot de passe modifié. Les autres sessions ont été fermées.');
            void load();
          }}
        />
      </Sheet>
    </>
  );
}

function DangerZone() {
  const { logout, forget } = useAuth();
  const sync = useSync();
  const confirm = useConfirm();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const signOut = async () => {
    const pending = sync.pending + sync.rejected.length + sync.conflicts.length;
    const ok = await confirm({
      title: 'Se déconnecter ?',
      message: pending
        ? `${pending} modification(s) n’ont pas encore été envoyées au serveur et seront perdues. Synchronisez d’abord ou exportez une sauvegarde.`
        : 'La copie locale de vos données sera effacée de cet appareil. Elles restent sur le serveur.',
      confirmLabel: 'Se déconnecter',
      danger: pending > 0,
    });
    if (ok) await logout();
  };

  const remove = async () => {
    setError(null);
    try {
      await api('/auth/account', { method: 'DELETE', body: { password } });
      await forget();
      toast('Compte et données supprimés.');
    } catch (e) {
      setError(apiMessage(e));
    }
  };

  return (
    <Card title="Compte">
      <div className="stack tight">
        <button type="button" className="btn subtle block" onClick={() => void signOut()}>
          <LogOut size={18} aria-hidden /> Se déconnecter de cet appareil
        </button>
        <button type="button" className="btn danger block" onClick={() => setDeleting(true)}>
          <Trash2 size={18} aria-hidden /> Supprimer mon compte et toutes mes données
        </button>
      </div>
      <Sheet
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Supprimer le compte"
        footer={
          <>
            <button type="button" className="btn subtle" onClick={() => setDeleting(false)}>
              Annuler
            </button>
            <button type="button" className="btn danger" disabled={!password} onClick={() => void remove()}>
              Supprimer définitivement
            </button>
          </>
        }
      >
        <div className="stack">
          <p className="secondary">
            Toutes vos données (séances, mesures, photos, nutrition, objectifs…) seront supprimées du serveur et de cet appareil.
            Cette action est irréversible. Exportez une sauvegarde avant si vous souhaitez les conserver.
          </p>
          <Field label="Mot de passe" error={error ?? undefined} required>
            {({ id, invalid, describedBy }) => (
              <input id={id} type="password" className="input" autoComplete="current-password" value={password} aria-invalid={invalid || undefined} aria-describedby={describedBy} onChange={(e) => setPassword(e.target.value)} />
            )}
          </Field>
        </div>
      </Sheet>
    </Card>
  );
}

function PreferencesCard() {
  const { settings, update, ready } = useSettings();
  const [theme, setTheme] = useState<ThemeChoice>(getThemeChoice());
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [unit, setUnit] = useState('cm');

  const addMeasurement = async () => {
    const name = label.trim();
    if (!name) return;
    const base = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 30) || 'mesure';
    let key = base;
    for (let i = 2; settings.customMeasurements.some((m) => m.key === key); i += 1) key = `${base}_${i}`;
    await update({ customMeasurements: [...settings.customMeasurements, { key, label: name, unit: unit.trim() || 'cm' }] });
    setLabel('');
  };

  return (
    <>
      <Card title="Apparence">
        <Segmented
          label="Thème"
          value={theme}
          onChange={(value) => {
            setTheme(value);
            setThemeChoice(value);
          }}
          options={[
            { value: 'dark', label: 'Sombre' },
            { value: 'light', label: 'Clair' },
            { value: 'system', label: 'Système' },
          ]}
        />
        <p className="small muted" style={{ marginTop: 8 }}>
          {theme === 'dark' ? <Moon size={14} aria-hidden /> : theme === 'light' ? <Sun size={14} aria-hidden /> : <Monitor size={14} aria-hidden />} Réglage propre à cet appareil.
        </p>
      </Card>

      <Card title="Entraînement">
        <div className="field">
          <span className="field-label">Temps de repos par défaut entre les séries</span>
          <DurationInput value={settings.restTimerSec} onChange={(v) => v != null && v <= 3600 && void update({ restTimerSec: v })} ariaLabel="Temps de repos par défaut" placeholder="1:30" />
          <span className="field-hint">Le minuteur démarre quand vous validez une série. 0:00 pour le désactiver.</span>
        </div>
      </Card>

      <Card
        title="Nutrition"
        action={
          <button type="button" className="btn subtle sm" onClick={() => setTargetsOpen(true)} disabled={!ready}>
            Modifier
          </button>
        }
      >
        <KeyValue label="Calories">{settings.nutritionTargets.calories ?? '—'}</KeyValue>
        <KeyValue label="Protéines">{settings.nutritionTargets.proteinG != null ? `${settings.nutritionTargets.proteinG} g` : '—'}</KeyValue>
        <KeyValue label="Eau">{settings.nutritionTargets.waterMl != null ? `${settings.nutritionTargets.waterMl} ml` : '—'}</KeyValue>
      </Card>

      <Card title="Mensurations personnalisées" subtitle="S’ajoutent au formulaire de mesures corporelles (ex. tour de cou, d’avant-bras, de mollet).">
        <div className="stack tight">
          {settings.customMeasurements.map((m) => (
            <div key={m.key} className="kv">
              <span>
                {m.label} <span className="muted small">({m.unit})</span>
              </span>
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => void update({ customMeasurements: settings.customMeasurements.filter((x) => x.key !== m.key) })}
              >
                Retirer
              </button>
            </div>
          ))}
          <form
            className="row tight"
            onSubmit={(e) => {
              e.preventDefault();
              void addMeasurement();
            }}
          >
            <input className="input grow" placeholder="Nom de la mesure" aria-label="Nom de la mesure" value={label} onChange={(e) => setLabel(e.target.value)} />
            <input className="input" style={{ width: 80 }} aria-label="Unité" value={unit} onChange={(e) => setUnit(e.target.value)} />
            <button type="submit" className="btn subtle icon" aria-label="Ajouter la mesure" disabled={!label.trim() || !ready}>
              <Plus size={18} aria-hidden />
            </button>
          </form>
          <p className="small muted">Retirer une mesure la masque des formulaires ; les valeurs déjà saisies restent dans vos exports.</p>
        </div>
      </Card>

      <TargetsSheet open={targetsOpen} onClose={() => setTargetsOpen(false)} targets={settings.nutritionTargets} onSave={(t) => update({ nutritionTargets: t })} />
    </>
  );
}

export default function SettingsPage() {
  return (
    <Page title="Réglages">
      <div className="grid wide" style={{ alignItems: 'start' }}>
        <div className="stack">
          <PreferencesCard />
        </div>
        <div className="stack">
          <SecurityCard />
          <DangerZone />
          <Card title="Confidentialité">
            <p className="small secondary">
              Vos données sont stockées dans votre base PostgreSQL et sur vos appareils connectés. Aucune donnée n’est envoyée
              à un service tiers. Les mots de passe sont hachés (scrypt) et les sessions sont protégées par un cookie
              httpOnly. Les estimations (composition corporelle, calories, 1RM) ne constituent pas un avis médical.
            </p>
          </Card>
        </div>
      </div>
    </Page>
  );
}
