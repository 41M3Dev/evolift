import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { loginSchema, registerSchema } from '@korvyxa/shared';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Field } from '../../components/ui.tsx';
import { ApiError, NetworkError } from '../../sync/api.ts';

type Errors = Record<string, string>;

function describe(error: unknown): string {
  if (error instanceof NetworkError) return 'Serveur injoignable. Une connexion est nécessaire pour se connecter.';
  if (error instanceof ApiError) return error.message;
  return 'Une erreur inattendue est survenue.';
}

function PasswordField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  autoComplete: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <Field label={props.label} error={props.error} hint={props.hint} required>
      {({ id, invalid, describedBy }) => (
        <div className="input-unit">
          <input
            id={id}
            type={visible ? 'text' : 'password'}
            className="input"
            autoComplete={props.autoComplete}
            value={props.value}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(e) => props.onChange(e.target.value)}
          />
          <button
            type="button"
            className="btn ghost icon"
            style={{ position: 'absolute', right: 4, top: 4 }}
            aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            aria-pressed={visible}
            onClick={() => setVisible((v) => !v)}
          >
            {visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
          </button>
        </div>
      )}
    </Field>
  );
}

function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  useEffect(() => {
    document.title = `${title} · KORVYXA`;
  }, [title]);
  return (
    <main className="auth">
      <div className="auth-card">
        <Link to="/" className="btn icon md" aria-label="Retour à l’accueil">
          <ArrowLeft size={20} aria-hidden />
        </Link>
        <div className="auth-head">
          <h1>{title}</h1>
          <p className="page-sub">{subtitle}</p>
        </div>
        {children}
      </div>
    </main>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setFormError(null);
    setBusy(true);
    try {
      await login(parsed.data.email, parsed.data.password);
    } catch (error) {
      setFormError(describe(error));
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Connexion" subtitle="Retrouvez vos séances, mesures et statistiques.">
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Adresse e-mail" error={errors.email} required>
          {({ id, invalid, describedBy }) => (
            <input
              id={id}
              type="email"
              className="input"
              autoComplete="username"
              inputMode="email"
              autoCapitalize="none"
              value={email}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <PasswordField
          label="Mot de passe"
          value={password}
          onChange={setPassword}
          error={errors.password ? 'Mot de passe requis' : undefined}
          autoComplete="current-password"
        />
        {formError && (
          <p className="field-error" role="alert">
            {formError}
          </p>
        )}
        <button type="submit" className="btn primary block" disabled={busy}>
          {busy && <span className="spinner" aria-hidden />}
          Se connecter
        </button>
      </form>
      <p className="secondary small auth-switch">
        Pas encore de compte ?{' '}
        <Link to="/inscription" className="link">
          Créer un compte
        </Link>
      </p>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = registerSchema.safeParse({ displayName, email, password });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setFormError(null);
    setBusy(true);
    try {
      await register(parsed.data.email, parsed.data.password, parsed.data.displayName);
    } catch (error) {
      if (error instanceof ApiError && error.issues?.length) {
        setErrors(Object.fromEntries(error.issues.map((i) => [i.path, i.message])));
      } else setFormError(describe(error));
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Créer un compte" subtitle="Vos données restent les vôtres : exportables et supprimables à tout moment.">
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Prénom ou pseudo" error={errors.displayName} required>
          {({ id, invalid, describedBy }) => (
            <input
              id={id}
              type="text"
              className="input"
              autoComplete="nickname"
              value={displayName}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          )}
        </Field>
        <Field label="Adresse e-mail" error={errors.email} required>
          {({ id, invalid, describedBy }) => (
            <input
              id={id}
              type="email"
              className="input"
              autoComplete="username"
              inputMode="email"
              autoCapitalize="none"
              value={email}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <PasswordField
          label="Mot de passe"
          value={password}
          onChange={setPassword}
          error={errors.password}
          hint="10 caractères minimum. Une phrase de passe est idéale."
          autoComplete="new-password"
        />
        {formError && (
          <p className="field-error" role="alert">
            {formError}
          </p>
        )}
        <button type="submit" className="btn primary block" disabled={busy}>
          {busy && <span className="spinner" aria-hidden />}
          Créer mon compte
        </button>
      </form>
      <p className="secondary small auth-switch">
        Déjà inscrit ?{' '}
        <Link to="/connexion" className="link">
          Se connecter
        </Link>
      </p>
    </AuthLayout>
  );
}
