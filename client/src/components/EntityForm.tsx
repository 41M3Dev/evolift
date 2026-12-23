// Formulaire déclaratif utilisé pour chaque enregistrement simple (mesure, activité, repas, objectif…).
// La validation n'est pas dupliquée ici : `onSubmit` enregistre via le repository, qui valide
// avec le schéma Zod partagé, et chaque erreur est rattachée à son champ.
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ZodError } from 'zod';
import { Trash2 } from 'lucide-react';
import { DurationInput, Field, NumberInput, ScoreInput, useUnsavedChanges, type Option } from './ui.tsx';

export type Values = Record<string, unknown>;

interface BaseField {
  name: string;
  label: string;
  required?: boolean;
  hint?: string;
  /** Occupe les deux colonnes de la grille du formulaire. */
  full?: boolean;
  visible?: (values: Values) => boolean;
}

export type FieldDef =
  | (BaseField & { type: 'text'; placeholder?: string; autoComplete?: string })
  | (BaseField & { type: 'password'; autoComplete: string })
  | (BaseField & { type: 'textarea'; placeholder?: string })
  | (BaseField & { type: 'number'; unit?: string; integer?: boolean; placeholder?: string })
  | (BaseField & { type: 'date' })
  | (BaseField & { type: 'duration'; placeholder?: string })
  | (BaseField & { type: 'select'; options: Option[] })
  | (BaseField & { type: 'score'; low: string; high: string })
  | (BaseField & { type: 'switch' });

/** Champ vide, null et absent comptent pour la même valeur. */
function sameValue(a: unknown, b: unknown): boolean {
  const empty = (v: unknown) => v === null || v === undefined || v === '';
  if (empty(a) && empty(b)) return true;
  return a === b;
}

export function EntityForm(props: {
  fields: FieldDef[];
  initial: Values;
  onSubmit: (values: Values) => Promise<void> | void;
  submitLabel?: string;
  onDelete?: () => void;
  onCancel?: () => void;
  /** Contenu supplémentaire affiché au-dessus des boutons, selon les valeurs en cours. */
  children?: (values: Values, set: (name: string, value: unknown) => void) => ReactNode;
  /** Appelé à chaque modification ; peut renvoyer des mises à jour dérivées à fusionner. */
  onChange?: (name: string, value: unknown, values: Values) => Values | void;
}) {
  const [values, setValues] = useState<Values>(props.initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  // Saisie en cours : confirmation avant de quitter l'écran ou de fermer le panneau sans enregistrer.
  const dirty = Object.keys(values).some((name) => !sameValue(values[name], props.initial[name]));
  useUnsavedChanges(dirty && !busy);

  const set = (name: string, value: unknown) => {
    setValues((current) => {
      const next = { ...current, [name]: value };
      const derived = props.onChange?.(name, value, next);
      return derived ? { ...next, ...derived } : next;
    });
    if (errors[name]) setErrors((current) => ({ ...current, [name]: '' }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const missing: Record<string, string> = {};
    for (const field of props.fields) {
      if (!field.required || (field.visible && !field.visible(values))) continue;
      const value = values[field.name];
      if (value === null || value === undefined || value === '') missing[field.name] = 'Champ requis';
    }
    if (Object.keys(missing).length) {
      setErrors(missing);
      focusFirstInvalid();
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      await props.onSubmit(values);
    } catch (error) {
      if (error instanceof ZodError) {
        const next: Record<string, string> = {};
        const known = new Set(props.fields.map((f) => f.name));
        let other: string | null = null;
        for (const issue of error.issues) {
          const name = String(issue.path[0] ?? '');
          if (known.has(name)) next[name] ??= issue.message;
          else other ??= `${name ? `${name} : ` : ''}${issue.message}`;
        }
        setErrors(next);
        setFormError(other);
        focusFirstInvalid();
      } else {
        setFormError(error instanceof Error ? error.message : "L'enregistrement a échoué.");
      }
    } finally {
      setBusy(false);
    }
  };

  const focusFirstInvalid = () => {
    requestAnimationFrame(() => {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });
  };

  return (
    <form ref={formRef} className="stack entity-form" onSubmit={submit} noValidate>
      <div className="form-grid">
        {props.fields.map((field) => {
          if (field.visible && !field.visible(values)) return null;
          const value = values[field.name];
          const error = errors[field.name] || undefined;
          const wide = field.full || field.type === 'textarea' || field.type === 'score' || field.type === 'switch';
          const className = wide ? 'full' : '';

          if (field.type === 'score') {
            return (
              <div key={field.name} className="full">
                <ScoreInput
                  label={field.label}
                  low={field.low}
                  high={field.high}
                  value={(value as number | null) ?? null}
                  onChange={(v) => set(field.name, v)}
                />
              </div>
            );
          }
          if (field.type === 'switch') {
            return (
              <label key={field.name} className="switch full">
                <span>{field.label}</span>
                <input type="checkbox" checked={Boolean(value)} onChange={(e) => set(field.name, e.target.checked)} />
              </label>
            );
          }
          return (
            <Field key={field.name} label={field.label} required={field.required} hint={field.hint} error={error} className={className}>
              {({ id, describedBy, invalid }) => {
                switch (field.type) {
                  case 'number':
                    return (
                      <NumberInput
                        id={id}
                        value={(value as number | null) ?? null}
                        onChange={(v) => set(field.name, v)}
                        unit={field.unit}
                        integer={field.integer}
                        placeholder={field.placeholder}
                        invalid={invalid}
                        describedBy={describedBy}
                      />
                    );
                  case 'duration':
                    return (
                      <DurationInput
                        id={id}
                        value={(value as number | null) ?? null}
                        onChange={(v) => set(field.name, v)}
                        invalid={invalid}
                        describedBy={describedBy}
                        placeholder={field.placeholder}
                      />
                    );
                  case 'date':
                    return (
                      <input
                        id={id}
                        type="date"
                        className="input"
                        value={(value as string | null) ?? ''}
                        aria-invalid={invalid || undefined}
                        aria-describedby={describedBy}
                        onChange={(e) => set(field.name, e.target.value || null)}
                      />
                    );
                  case 'select':
                    return (
                      <select
                        id={id}
                        className="select"
                        value={(value as string | null) ?? ''}
                        aria-invalid={invalid || undefined}
                        aria-describedby={describedBy}
                        onChange={(e) => set(field.name, e.target.value === '' ? null : e.target.value)}
                      >
                        {!field.required && <option value="">—</option>}
                        {field.required && (value === null || value === undefined || value === '') && (
                          <option value="" disabled>
                            Choisir…
                          </option>
                        )}
                        {field.options.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    );
                  case 'textarea':
                    return (
                      <textarea
                        id={id}
                        className="textarea"
                        value={(value as string) ?? ''}
                        placeholder={field.placeholder}
                        aria-invalid={invalid || undefined}
                        aria-describedby={describedBy}
                        onChange={(e) => set(field.name, e.target.value)}
                      />
                    );
                  default:
                    return (
                      <input
                        id={id}
                        type={field.type === 'password' ? 'password' : 'text'}
                        className="input"
                        value={(value as string) ?? ''}
                        placeholder={field.type === 'text' ? field.placeholder : undefined}
                        autoComplete={field.autoComplete ?? 'off'}
                        aria-invalid={invalid || undefined}
                        aria-describedby={describedBy}
                        onChange={(e) => set(field.name, e.target.value)}
                      />
                    );
                }
              }}
            </Field>
          );
        })}
      </div>

      {props.children?.(values, set)}

      {formError && (
        <p className="field-error" role="alert">
          {formError}
        </p>
      )}

      <div className="form-actions">
        {props.onDelete && (
          <button type="button" className="btn danger icon" aria-label="Supprimer" onClick={props.onDelete}>
            <Trash2 size={18} aria-hidden />
          </button>
        )}
        {props.onCancel && (
          <button type="button" className="btn subtle" onClick={props.onCancel}>
            Annuler
          </button>
        )}
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? <span className="spinner" aria-hidden /> : null}
          {props.submitLabel ?? 'Enregistrer'}
        </button>
      </div>
    </form>
  );
}
