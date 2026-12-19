// Sélecteurs de valeur tactiles : roue de chiffres (taille), règle graduée (poids) et pastilles à choix.
// Chacun reste utilisable au clavier et annoncé correctement par les lecteurs d'écran.
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import type { Option } from './ui.tsx';

/** Attend la fin du défilement (inertie comprise) avant de lire la position. */
function useScrollSettle(onSettle: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(onSettle, 90);
  };
}

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// ---------- Roue de chiffres ----------

/** Liste verticale qui s'aimante sur la valeur centrale (ex. taille en cm). */
export function WheelPicker(props: {
  values: number[];
  value: number;
  onChange: (value: number) => void;
  label: string;
  unit?: string;
  format?: (value: number) => string;
}) {
  const ROW = 56;
  const ref = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const index = Math.max(0, props.values.indexOf(props.value));
  const format = props.format ?? String;

  const scrollTo = (i: number, smooth: boolean) => {
    ref.current?.scrollTo({ top: i * ROW, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
  };

  // Position initiale et changements venus de l'extérieur.
  useEffect(() => {
    const el = ref.current;
    if (el && Math.round(el.scrollTop / ROW) !== index) scrollTo(index, false);
  }, [index]);

  const settle = useScrollSettle(() => {
    const el = ref.current;
    if (!el) return;
    const i = Math.min(props.values.length - 1, Math.max(0, Math.round(el.scrollTop / ROW)));
    if (props.values[i] !== props.value) props.onChange(props.values[i]!);
  });

  const onKeyDown = (event: KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 };
    let next = index;
    if (event.key in steps) next = index + steps[event.key]!;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = props.values.length - 1;
    else return;
    event.preventDefault();
    next = Math.min(props.values.length - 1, Math.max(0, next));
    props.onChange(props.values[next]!);
    scrollTo(next, true);
  };

  return (
    <div className="wheel-frame">
      <div
        ref={ref}
        className="wheel"
        role="listbox"
        tabIndex={0}
        aria-label={props.unit ? `${props.label} (${props.unit})` : props.label}
        aria-activedescendant={`${baseId}-${index}`}
        onScroll={settle}
        onKeyDown={onKeyDown}
      >
        <ul className="wheel-list" role="presentation">
          {props.values.map((v, i) => (
            <li
              key={v}
              id={`${baseId}-${i}`}
              className="wheel-item"
              role="option"
              aria-selected={i === index}
              onClick={() => {
                props.onChange(v);
                scrollTo(i, true);
              }}
            >
              {format(v)}
              {i === index && props.unit ? <span className="small secondary" style={{ marginLeft: 6 }}>{props.unit}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ---------- Règle graduée ----------

/** Règle horizontale qui défile sous un repère vert fixe (ex. poids en kg, au dixième). */
export function RulerPicker(props: {
  min: number;
  max: number;
  /** Pas d'une graduation (0,1 par défaut). */
  step?: number;
  /** Nombre de graduations entre deux repères chiffrés (10 par défaut). */
  majorEvery?: number;
  value: number;
  onChange: (value: number) => void;
  label: string;
  unit: string;
}) {
  const TICK = 12;
  const step = props.step ?? 0.1;
  const majorEvery = props.majorEvery ?? 10;
  const count = Math.round((props.max - props.min) / step) + 1;
  const decimals = step < 1 ? 1 : 0;
  const ref = useRef<HTMLDivElement>(null);
  const index = Math.min(count - 1, Math.max(0, Math.round((props.value - props.min) / step)));
  const valueAt = (i: number) => Number((props.min + i * step).toFixed(decimals));
  const display = props.value.toLocaleString('fr-FR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

  const scrollTo = (i: number, smooth: boolean) => {
    ref.current?.scrollTo({ left: i * TICK, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
  };

  useEffect(() => {
    const el = ref.current;
    if (el && Math.round(el.scrollLeft / TICK) !== index) scrollTo(index, false);
  }, [index]);

  const settle = useScrollSettle(() => {
    const el = ref.current;
    if (!el) return;
    const i = Math.min(count - 1, Math.max(0, Math.round(el.scrollLeft / TICK)));
    const next = valueAt(i);
    if (next !== props.value) props.onChange(next);
  });

  const onKeyDown = (event: KeyboardEvent) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowDown: -1,
      ArrowRight: 1,
      ArrowUp: 1,
      PageDown: -majorEvery,
      PageUp: majorEvery,
    };
    let next = index;
    if (event.key in steps) next = index + steps[event.key]!;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    else return;
    event.preventDefault();
    next = Math.min(count - 1, Math.max(0, next));
    props.onChange(valueAt(next));
    scrollTo(next, true);
  };

  return (
    <div className="ruler">
      <p className="ruler-value" aria-hidden>
        {display}
        <span className="unit">{props.unit}</span>
      </p>
      <div className="ruler-track">
        <div
          ref={ref}
          className="ruler-scroll"
          role="slider"
          tabIndex={0}
          aria-label={props.label}
          aria-valuemin={props.min}
          aria-valuemax={props.max}
          aria-valuenow={props.value}
          aria-valuetext={`${display} ${props.unit}`}
          onScroll={settle}
          onKeyDown={onKeyDown}
        >
          <div className="ruler-ticks" aria-hidden>
            {Array.from({ length: count }, (_, i) => {
              const major = i % majorEvery === 0;
              return (
                <span key={i} className={`ruler-tick ${major ? 'major' : ''}`}>
                  {major && <span className="ruler-label">{valueAt(i)}</span>}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Pastilles à choix ----------

/** Choix unique sous forme de pastilles (sélection en vert), avec la sémantique d'un groupe radio. */
export function ChoiceChips<V extends string>(props: {
  options: Option<V>[];
  value: V | null;
  onChange: (value: V) => void;
  label: string;
  /** Une pastille par ligne, pleine largeur (écrans de questions). */
  stacked?: boolean;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const current = props.options.findIndex((o) => o.value === props.value);

  const onKeyDown = (event: KeyboardEvent, i: number) => {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = (i + delta + props.options.length) % props.options.length;
    props.onChange(props.options[next]!.value);
    refs.current[next]?.focus();
  };

  return (
    <div
      className={`chips wrap ${props.stacked ? 'stacked' : ''}`}
      role="radiogroup"
      aria-label={props.label}
      style={props.stacked ? { flexDirection: 'column' } : undefined}
    >
      {props.options.map((option, i) => {
        const checked = option.value === props.value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            className="chip"
            aria-checked={checked}
            tabIndex={checked || (current === -1 && i === 0) ? 0 : -1}
            style={props.stacked ? { minHeight: 58, justifyContent: 'flex-start', paddingInline: 20 } : undefined}
            onClick={() => props.onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, i)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
