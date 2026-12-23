// Briques de présentation partagées par tous les écrans.
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Minus, X } from 'lucide-react';
import { formatClock, formatNumber, formatSigned, parseClock, parseNumber } from '../lib/format.ts';
import { useIsDesktop } from '../lib/useIsDesktop.ts';
import { useConfirm } from './Toast.tsx';

type Icon = ComponentType<{ size?: number | string; strokeWidth?: number | string; 'aria-hidden'?: boolean }>;

// ---------- Navigation ----------

/**
 * Retour à l'écran précédent de l'app, qui retrouve son état (onglet et filtres dans l'URL, scroll restauré par
 * AppShell). Sans écran précédent dans l'app (lien direct, PWA rouverte), on va sur `fallback` au lieu de quitter
 * l'app : `history.length` compte aussi les pages visitées avant elle, d'où l'index posé par le routeur.
 */
export function useGoBack(fallback: string): () => void {
  const navigate = useNavigate();
  const confirmLeave = useConfirmLeave();
  return async () => {
    if (dirtyForms.size > 0 && !(await confirmLeave())) return;
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === 'number' && idx > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  };
}

// ---------- Modifications non enregistrées ----------

/** Formulaires modifiés et non enregistrés, sur tout l'écran. */
const dirtyForms = new Set<symbol>();

interface SheetGuard {
  register(id: symbol): () => void;
}
const SheetGuardContext = createContext<SheetGuard | null>(null);

function useConfirmLeave(): () => Promise<boolean> {
  const confirm = useConfirm();
  return () =>
    confirm({
      title: 'Quitter sans enregistrer ?',
      message: 'Les modifications de ce formulaire seront perdues.',
      confirmLabel: 'Quitter',
      danger: true,
    });
}

/**
 * Signale un formulaire modifié : le bouton Retour et la fermeture du panneau qui le contient (croix, fond, Échap)
 * demandent alors confirmation, et le navigateur prévient avant un rechargement ou une fermeture d'onglet.
 * Un bouton Annuler explicite ferme sans confirmation.
 */
export function useUnsavedChanges(dirty: boolean) {
  const sheet = useContext(SheetGuardContext);
  useEffect(() => {
    if (!dirty) return;
    const id = Symbol('formulaire');
    dirtyForms.add(id);
    const unregister = sheet?.register(id);
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      dirtyForms.delete(id);
      unregister?.();
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [dirty, sheet]);
}

/** Bouton retour commun : rond, en haut à gauche, 48px. */
export function BackButton({ fallback }: { fallback: string }) {
  const goBack = useGoBack(fallback);
  return (
    <button type="button" className="btn icon md back" aria-label="Retour" onClick={goBack}>
      <ArrowLeft size={20} aria-hidden />
    </button>
  );
}

// ---------- Structure de page ----------

export function Page(props: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** Écran de repli du bouton retour ; affiche une flèche de retour. */
  back?: string;
  /**
   * `mobile` : retour affiché seulement sur mobile, pour les sections rangées derrière l'onglet Profil, qui ont
   * leur propre entrée dans la barre latérale sur ordinateur.
   */
  backOn?: 'always' | 'mobile';
  children: ReactNode;
}) {
  const isDesktop = useIsDesktop();
  useEffect(() => {
    document.title = `${props.title} · KORVYXA`;
  }, [props.title]);
  const showBack = props.back && !(props.backOn === 'mobile' && isDesktop);
  return (
    <div className="page">
      <header className="page-header">
        <div className="row tight grow">
          {showBack && <BackButton fallback={props.back!} />}
          <div className="grow">
            <h1 tabIndex={-1}>{props.title}</h1>
            {props.subtitle && <p className="page-sub">{props.subtitle}</p>}
          </div>
        </div>
        {props.actions && <div className="row tight wrap">{props.actions}</div>}
      </header>
      {props.children}
    </div>
  );
}

export function Card(props: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  /** Grande carte (rayon 30px). */
  xl?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`card ${props.flush ? 'flush' : ''} ${props.xl ? 'xl' : ''} ${props.className ?? ''}`}>
      {(props.title || props.action) && (
        <div className="card-head">
          <div>
            {props.title && <h2 className="card-title">{props.title}</h2>}
            {props.subtitle && <p className="card-sub">{props.subtitle}</p>}
          </div>
          {props.action}
        </div>
      )}
      {props.children}
    </section>
  );
}

export function Loading({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className="empty" role="status">
      <span className="spinner" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function Empty(props: { icon?: Icon; title: string; children?: ReactNode; action?: ReactNode; compact?: boolean }) {
  const IconCmp = props.icon;
  return (
    <div className={`empty ${props.compact ? 'compact' : ''}`}>
      {IconCmp && <IconCmp size={props.compact ? 24 : 32} strokeWidth={1.5} aria-hidden />}
      <strong>{props.title}</strong>
      {props.children && <p>{props.children}</p>}
      {props.action}
    </div>
  );
}

// ---------- Statistiques ----------

/**
 * Variation signée. `goodWhen` indique le sens souhaitable ; sans lui, l'écart reste
 * neutre (une variation de poids n'est ni bonne ni mauvaise en soi).
 */
export function Delta(props: { value: number | null; digits?: number; unit?: string; goodWhen?: 'up' | 'down'; label?: string }) {
  if (props.value == null) return null;
  const { value } = props;
  const rounded = Number(value.toFixed(props.digits ?? 1));
  const direction = rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat';
  const tone = direction === 'flat' || !props.goodWhen ? '' : direction === props.goodWhen ? 'good' : 'bad';
  const IconCmp = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : Minus;
  return (
    <span className={`delta ${tone}`}>
      <IconCmp size={14} aria-hidden />
      {formatSigned(rounded, props.digits ?? 1)}
      {props.unit ? ` ${props.unit}` : ''}
      {props.label && <span className="muted" style={{ fontWeight: 400, marginLeft: 4 }}>{props.label}</span>}
    </span>
  );
}

export function Stat(props: {
  label: string;
  value: ReactNode;
  unit?: string;
  icon?: Icon;
  foot?: ReactNode;
  to?: string;
}) {
  const IconCmp = props.icon;
  const body = (
    <div className="stat">
      <span className="stat-label">
        {IconCmp && <IconCmp size={15} aria-hidden />}
        {props.label}
      </span>
      <span className="stat-value num">
        {props.value}
        {props.unit && <span className="unit">{props.unit}</span>}
      </span>
      <span className="stat-foot">{props.foot}</span>
    </div>
  );
  return props.to ? (
    <Link to={props.to} className="card">
      {body}
    </Link>
  ) : (
    <div className="card">{body}</div>
  );
}

/** Groupe de stats : chaque Stat devient une sous-carte #2B2B2F (label en haut, valeur dessous). */
export function StatGroup({ children, columns = 2 }: { children: ReactNode; columns?: 2 | 3 | 'auto' }) {
  const variant = columns === 3 ? 'three' : columns === 'auto' ? 'auto' : '';
  return <div className={`stat-group ${variant}`}>{children}</div>;
}

/** Pastille d'info (38px) : icône facultative + texte court. */
export function InfoChip({ icon: IconCmp, children }: { icon?: Icon; children: ReactNode }) {
  return (
    <span className="info-chip">
      {IconCmp && <IconCmp size={16} aria-hidden />}
      {children}
    </span>
  );
}

export function Progress({ ratio, className = '', label }: { ratio: number; className?: string; label?: string }) {
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div
      className={`progress ${className}`}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Ring({ ratio, size = 64, children }: { ratio: number; size?: number; children?: ReactNode }) {
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, ratio));
  return (
    <div className="ring" style={{ ['--size' as string]: `${size}px` }}>
      <svg width={size} height={size} aria-hidden>
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle
          className="ring-fill"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped)}
        />
      </svg>
      <span className="ring-label">{children ?? `${Math.round(clamped * 100)}%`}</span>
    </div>
  );
}

// ---------- Contrôles de navigation ----------

export interface Option<V extends string = string> {
  value: V;
  label: string;
}

export function Tabs<V extends string>(props: { tabs: Option<V>[]; value: V; onChange: (value: V) => void; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={props.label}>
      {props.tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          className="tab"
          aria-selected={tab.value === props.value}
          onClick={() => props.onChange(tab.value)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/**
 * État d'interface (filtre, recherche, période) conservé le temps de la session de l'onglet du navigateur : il
 * survit au départ vers un autre écran et au retour. Sans `key`, se comporte comme useState.
 */
export function useSessionState<T>(key: string | undefined, initial: T | (() => T)): [T, (value: T) => void] {
  const storageKey = key ? `korvyxa.ui.${key}` : null;
  const [value, setValue] = useState<T>(() => {
    if (storageKey) {
      try {
        const raw = sessionStorage.getItem(storageKey);
        if (raw !== null) return JSON.parse(raw) as T;
      } catch {
        // Stockage indisponible (navigation privée stricte) : valeur par défaut.
      }
    }
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  const set = useCallback(
    (next: T) => {
      setValue(next);
      if (!storageKey) return;
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Quota dépassé ou stockage indisponible : l'état reste en mémoire.
      }
    },
    [storageKey],
  );
  return [value, set];
}

/** État de l'onglet stocké dans l'URL (?onglet=…) pour que les onglets aient un lien direct et survivent à un rechargement. */
export function useTabParam<V extends string>(tabs: Option<V>[], param = 'onglet'): [V, (value: V) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(param);
  const value = tabs.some((t) => t.value === raw) ? (raw as V) : tabs[0]!.value;
  const set = (next: V) => {
    const copy = new URLSearchParams(params);
    if (next === tabs[0]!.value) copy.delete(param);
    else copy.set(param, next);
    setParams(copy, { replace: true });
  };
  return [value, set];
}

export function Segmented<V extends string>(props: { options: Option<V>[]; value: V; onChange: (value: V) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={props.label}>
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === props.value}
          onClick={() => props.onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Indique sur quel bord d'une rangée défilante il reste du contenu (`data-more` : start, end, both), pour que le
 * fondu n'apparaisse que là, et amène l'élément sélectionné dans la zone visible à l'affichage.
 */
function useScrollHint<T extends HTMLElement>(contentKey: string) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      const start = el.scrollLeft > 2;
      const end = el.scrollLeft < max - 2;
      const more = start && end ? 'both' : start ? 'start' : end ? 'end' : '';
      if (more) el.dataset.more = more;
      else delete el.dataset.more;
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [contentKey]);
  useEffect(() => {
    const el = ref.current;
    const selected = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!el || !selected) return;
    const box = el.getBoundingClientRect();
    const item = selected.getBoundingClientRect();
    if (item.right > box.right) el.scrollLeft += item.right - box.right + 32;
    else if (item.left < box.left) el.scrollLeft -= box.left - item.left + 32;
    // À l'affichage seulement : ensuite, c'est l'utilisateur qui fait défiler.
  }, []);
  return ref;
}

/**
 * Pastilles à choix unique. Par défaut, une rangée qui défile horizontalement (fondu sur le bord où il reste des
 * choix) ; `wrap` pour un petit ensemble fixe, affiché en entier sur plusieurs lignes.
 */
export function Chips<V extends string>(props: { options: Option<V>[]; value: V; onChange: (value: V) => void; label: string; wrap?: boolean }) {
  const ref = useScrollHint<HTMLDivElement>(props.options.map((o) => o.value).join('|'));
  return (
    <div ref={ref} className={`chips ${props.wrap ? 'wrap' : ''}`} role="group" aria-label={props.label}>
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="chip"
          aria-pressed={option.value === props.value}
          onClick={() => props.onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// ---------- Panneau (sheet) ----------

/** Panneaux ouverts, du plus ancien au plus récent. */
const openSheets: symbol[] = [];

export function Sheet(props: {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const { open, onClose } = props;
  const confirmLeave = useConfirmLeave();
  const dirty = useRef(new Set<symbol>());
  const guard = useMemo<SheetGuard>(
    () => ({
      register(id) {
        dirty.current.add(id);
        return () => dirty.current.delete(id);
      },
    }),
    [],
  );
  // Fermeture sans passer par les boutons du formulaire : confirmation si une saisie serait perdue.
  const requestClose = useCallback(async () => {
    if (dirty.current.size > 0 && !(await confirmLeave())) return;
    onClose();
  }, [confirmLeave, onClose]);
  // Lu par l'écouteur clavier sans le réinstaller à chaque rendu du parent (sinon le focus repartirait au début).
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const id = Symbol('panneau');
    openSheets.push(id);
    const onKey = (event: KeyboardEvent) => {
      // Panneaux superposés (confirmation au-dessus d'un formulaire) : Échap ne ferme que celui du dessus.
      if (event.key === 'Escape' && openSheets[openSheets.length - 1] === id) {
        event.stopPropagation();
        void requestCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Déplacer le focus dans la boîte de dialogue, sauf si un champ à l'intérieur l'a déjà pris (autoFocus).
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    return () => {
      openSheets.splice(openSheets.indexOf(id), 1);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      className="sheet-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) void requestClose();
      }}
    >
      <div
        ref={ref}
        className={`sheet ${props.wide ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="sheet-head">
          <h2 id={titleId}>{props.title}</h2>
          <button type="button" className="btn icon" aria-label="Fermer" onClick={() => void requestClose()}>
            <X size={20} aria-hidden />
          </button>
        </div>
        <SheetGuardContext.Provider value={guard}>
          <div className="sheet-body">{props.children}</div>
        </SheetGuardContext.Provider>
        {props.footer && <div className="sheet-foot">{props.footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- Contrôles de formulaire ----------

export function Field(props: {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: (ids: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
}) {
  const id = useId();
  const messageId = `${id}-msg`;
  const hasMessage = Boolean(props.error || props.hint);
  return (
    <div className={`field ${props.className ?? ''}`}>
      <label htmlFor={id}>
        {props.label}
        {props.required && (
          <span className="req" aria-hidden>
            {' '}
            *
          </span>
        )}
      </label>
      {props.children({ id, describedBy: hasMessage ? messageId : undefined, invalid: Boolean(props.error) })}
      {props.error ? (
        <span id={messageId} className="field-error" role="alert">
          {props.error}
        </span>
      ) : props.hint ? (
        <span id={messageId} className="field-hint">
          {props.hint}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Champ texte numérique. Conserve le texte brut pendant la saisie (pour que « 82, » ne soit pas réécrit sous le
 * curseur), accepte la virgule décimale française et renvoie un nombre ou null.
 */
export function NumberInput(props: {
  id?: string;
  value: number | null;
  onChange: (value: number | null) => void;
  unit?: string;
  placeholder?: string;
  integer?: boolean;
  className?: string;
  invalid?: boolean;
  describedBy?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
  onBlur?: () => void;
}) {
  const [text, setText] = useState(props.value == null ? '' : String(props.value).replace('.', ','));
  const lastEmitted = useRef(props.value);

  useEffect(() => {
    // N'écraser le texte que si la valeur a changé de l'extérieur (pas en écho de la saisie).
    if (props.value !== lastEmitted.current) {
      lastEmitted.current = props.value;
      setText(props.value == null ? '' : String(props.value).replace('.', ','));
    }
  }, [props.value]);

  const input = (
    <input
      id={props.id}
      className={props.className ?? 'input'}
      type="text"
      inputMode={props.integer ? 'numeric' : 'decimal'}
      autoComplete="off"
      enterKeyHint="done"
      value={text}
      placeholder={props.placeholder}
      aria-invalid={props.invalid || undefined}
      aria-describedby={props.describedBy}
      aria-label={props.ariaLabel}
      autoFocus={props.autoFocus}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={props.onBlur}
      onChange={(event) => {
        const raw = event.target.value;
        if (!/^-?\d*[.,]?\d*$/.test(raw.replace(/\s/g, ''))) return;
        setText(raw);
        const parsed = parseNumber(raw);
        const next = parsed != null && props.integer ? Math.round(parsed) : parsed;
        lastEmitted.current = next;
        props.onChange(next);
      }}
    />
  );
  if (!props.unit) return input;
  return (
    <div className="input-unit">
      {input}
      <span className="unit" aria-hidden>
        {props.unit}
      </span>
    </div>
  );
}

/** Durée saisie en « mm:ss » ou « h:mm:ss » (un nombre seul signifie des minutes), renvoyée en secondes. */
export function DurationInput(props: {
  id?: string;
  value: number | null;
  onChange: (seconds: number | null) => void;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [text, setText] = useState(props.value == null ? '' : formatClock(props.value));
  const lastEmitted = useRef(props.value);
  useEffect(() => {
    if (props.value !== lastEmitted.current) {
      lastEmitted.current = props.value;
      setText(props.value == null ? '' : formatClock(props.value));
    }
  }, [props.value]);
  return (
    <input
      id={props.id}
      className={props.className ?? 'input'}
      type="text"
      inputMode="text"
      autoComplete="off"
      placeholder={props.placeholder ?? 'mm:ss'}
      value={text}
      aria-invalid={props.invalid || undefined}
      aria-describedby={props.describedBy}
      aria-label={props.ariaLabel}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => {
        const raw = event.target.value;
        if (!/^[\d:.,\s]*$/.test(raw)) return;
        setText(raw);
        const parsed = parseClock(raw);
        lastEmitted.current = parsed;
        props.onChange(parsed);
      }}
      onBlur={() => {
        if (lastEmitted.current != null) setText(formatClock(lastEmitted.current));
      }}
    />
  );
}

export function ScoreInput(props: {
  value: number | null;
  onChange: (value: number | null) => void;
  label: string;
  low: string;
  high: string;
}) {
  return (
    <div className="field">
      <span className="field-label">{props.label}</span>
      <div className="score" role="group" aria-label={props.label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={props.value === n}
            aria-label={`${n} sur 5`}
            onClick={() => props.onChange(props.value === n ? null : n)}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="score-scale">
        <span>{props.low}</span>
        <span>{props.high}</span>
      </div>
    </div>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="kv">
      <span>{label}</span>
      <span>{children}</span>
    </div>
  );
}

export { formatNumber };
export type { Icon };
