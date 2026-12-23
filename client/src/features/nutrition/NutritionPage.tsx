import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, Droplet, Plus, Search, Star, Trash2, Utensils } from 'lucide-react';
import { MEALS, MEAL_LABELS, type Meal } from '@korvyxa/shared';
import { BarsChart, ChartCard, SERIES_COLORS } from '../../components/charts.tsx';
import { EntityForm, type FieldDef } from '../../components/EntityForm.tsx';
import { PeriodPicker, usePeriodState } from '../../components/PeriodPicker.tsx';
import { useConfirm } from '../../components/Toast.tsx';
import { Card, Empty, Loading, NumberInput, Page, Progress, Sheet, useTabParam } from '../../components/ui.tsx';
import type { LocalRow } from '../../db/db.ts';
import { useRows, useSettings } from '../../db/hooks.ts';
import { patchRow, removeRow, saveRow } from '../../db/repo.ts';
import {
  MACRO_META,
  averages,
  dailyTotals,
  scaleFood,
  targetRatio,
  type DayTotals,
  type Food,
  type MealEntry,
  type NutritionTargets,
} from '../../domain/nutrition.ts';
import { addDays, formatDay, formatDayLong, formatDayYear, today } from '../../lib/dates.ts';
import { formatNumber } from '../../lib/format.ts';
import { bucketFor, bucketStart, bucketsIn } from '../../lib/periods.ts';

const TABS = [
  { value: 'jour', label: 'Journée' },
  { value: 'historique', label: 'Historique' },
  { value: 'aliments', label: 'Aliments' },
];

const TARGET_KEYS = ['calories', 'proteinG', 'carbsG', 'fatG', 'fiberG', 'waterMl'] as const;

function defaultMeal(): Meal {
  const hour = new Date().getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 18) return 'snack';
  return 'dinner';
}

const MACRO_FIELDS: FieldDef[] = [
  { name: 'calories', label: 'Calories', type: 'number', unit: 'kcal' },
  { name: 'proteinG', label: 'Protéines', type: 'number', unit: 'g' },
  { name: 'carbsG', label: 'Glucides', type: 'number', unit: 'g' },
  { name: 'fatG', label: 'Lipides', type: 'number', unit: 'g' },
  { name: 'fiberG', label: 'Fibres', type: 'number', unit: 'g' },
];

function TargetBars({ day, targets }: { day: DayTotals; targets: NutritionTargets }) {
  return (
    <div className="stack tight">
      {TARGET_KEYS.map((key) => {
        const meta = MACRO_META[key];
        const value = day[key];
        const target = targets[key];
        const ratio = targetRatio(value, target);
        return (
          <div key={key} className="stack" style={{ gap: 4 }}>
            <div className="spread small">
              <span className="secondary">{meta.label}</span>
              <span className="num">
                <strong>{formatNumber(value, 0)}</strong>
                {target != null ? ` / ${formatNumber(target, 0)}` : ''} {meta.unit}
              </span>
            </div>
            {target != null && <Progress ratio={ratio ?? 0} className={ratio != null && ratio > 1.05 ? 'over' : ''} label={meta.label} />}
          </div>
        );
      })}
      {TARGET_KEYS.every((k) => targets[k] == null) && <p className="small muted">Définissez vos objectifs quotidiens dans l’onglet Aliments ou dans les réglages.</p>}
    </div>
  );
}

function MealSheet(props: { open: boolean; onClose: () => void; date: string; entry: MealEntry | null; initialMeal: Meal }) {
  const foods = useRows('foods');
  const confirm = useConfirm();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Food | null>(null);
  const [manual, setManual] = useState(false);
  const [quantity, setQuantity] = useState<number | null>(1);
  const [meal, setMeal] = useState<Meal>(props.initialMeal);

  useEffect(() => {
    if (props.open) {
      setQuery('');
      setPicked(null);
      setManual(Boolean(props.entry));
      setQuantity(1);
      setMeal(props.entry?.meal ?? props.initialMeal);
    }
  }, [props.open, props.entry, props.initialMeal]);

  const q = query.trim().toLowerCase();
  const list = (foods ?? [])
    .filter((f) => !q || f.name.toLowerCase().includes(q))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'fr'))
    .slice(0, 30);

  const addFood = async () => {
    if (!picked || !quantity || quantity <= 0) return;
    await saveRow('meal_entries', { date: props.date, meal, name: picked.name, foodId: picked.id, quantity, ...scaleFood(picked, quantity) });
    props.onClose();
  };

  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.entry ? 'Modifier l’entrée' : 'Ajouter un aliment'}>
      {!manual && !picked && (
        <div className="stack">
          <label className="field">
            <span className="field-label">Repas</span>
            <select className="select" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>
              {MEALS.map((m) => (
                <option key={m} value={m}>
                  {MEAL_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
          <div className="input-unit">
            <input type="search" className="input" placeholder="Rechercher un aliment" aria-label="Rechercher un aliment" value={query} onChange={(e) => setQuery(e.target.value)} />
            <span className="unit" aria-hidden>
              <Search size={16} />
            </span>
          </div>
          {list.length > 0 ? (
            <div className="card flush">
              <div className="list">
                {list.map((f) => (
                  <button key={f.id} type="button" className="list-item" onClick={() => setPicked(f)}>
                    {f.favorite && <Star size={16} aria-label="Favori" style={{ color: 'var(--warning)', flex: 'none' }} />}
                    <span className="list-item-main">
                      <span className="list-item-title">{f.name}</span>
                      <span className="list-item-sub">
                        {f.servingLabel} · {formatNumber(f.calories, 0)} kcal · P {formatNumber(f.proteinG, 0)} g
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="small muted">
              {foods?.length ? 'Aucun aliment trouvé.' : 'Votre liste d’aliments est vide : saisissez manuellement, puis enregistrez vos aliments fréquents.'}
            </p>
          )}
          <button type="button" className="btn subtle" onClick={() => setManual(true)}>
            <Plus size={18} aria-hidden /> Saisie manuelle
          </button>
        </div>
      )}

      {picked && (
        <div className="stack">
          <p>
            <strong>{picked.name}</strong> <span className="muted">· {picked.servingLabel}</span>
          </p>
          <div className="field">
            <span className="field-label">Nombre de portions</span>
            <NumberInput value={quantity} onChange={setQuantity} ariaLabel="Nombre de portions" autoFocus />
          </div>
          <div className="row tight wrap">
            {[0.5, 1, 1.5, 2].map((q2) => (
              <button key={q2} type="button" className="chip" aria-pressed={quantity === q2} onClick={() => setQuantity(q2)}>
                × {formatNumber(q2, 1)}
              </button>
            ))}
          </div>
          {quantity != null && quantity > 0 && (
            <p className="small secondary num">
              {Object.entries(scaleFood(picked, quantity))
                .map(([k, v]) => `${MACRO_META[k as keyof typeof MACRO_META].label} ${formatNumber(v, 0)} ${MACRO_META[k as keyof typeof MACRO_META].unit}`)
                .join(' · ')}
            </p>
          )}
          <div className="row tight">
            <button type="button" className="btn subtle grow" onClick={() => setPicked(null)}>
              Retour
            </button>
            <button type="button" className="btn primary grow" disabled={!quantity || quantity <= 0} onClick={() => void addFood()}>
              Ajouter
            </button>
          </div>
        </div>
      )}

      {manual && (
        <EntityForm
          key={props.entry?.id ?? 'manual'}
          fields={[
            { name: 'name', label: 'Aliment ou plat', type: 'text', required: true, full: true },
            { name: 'meal', label: 'Repas', type: 'select', required: true, options: MEALS.map((m) => ({ value: m, label: MEAL_LABELS[m] })) },
            { name: 'date', label: 'Date', type: 'date', required: true },
            ...MACRO_FIELDS,
            { name: 'saveFood', label: 'Enregistrer dans mes aliments pour la prochaine fois', type: 'switch', visible: () => !props.entry },
          ]}
          initial={props.entry ? { ...props.entry } : { name: query.trim(), meal, date: props.date, calories: null, saveFood: false }}
          onCancel={props.entry ? props.onClose : () => setManual(false)}
          onDelete={
            props.entry
              ? async () => {
                  if (await confirm({ title: 'Supprimer cette entrée ?', confirmLabel: 'Supprimer', danger: true })) {
                    await removeRow('meal_entries', props.entry!.id);
                    props.onClose();
                  }
                }
              : undefined
          }
          onSubmit={async (values) => {
            const macros = {
              calories: (values.calories as number | null) ?? 0,
              proteinG: (values.proteinG as number | null) ?? 0,
              carbsG: (values.carbsG as number | null) ?? 0,
              fatG: (values.fatG as number | null) ?? 0,
              fiberG: (values.fiberG as number | null) ?? 0,
            };
            let foodId = props.entry?.foodId ?? null;
            if (values.saveFood) foodId = (await saveRow('foods', { name: String(values.name), servingLabel: '1 portion', ...macros })).id;
            await saveRow('meal_entries', {
              ...(props.entry ? { id: props.entry.id } : {}),
              date: String(values.date),
              meal: values.meal as Meal,
              name: String(values.name),
              foodId,
              quantity: props.entry?.quantity ?? 1,
              ...macros,
            });
            props.onClose();
          }}
        />
      )}
    </Sheet>
  );
}

function WaterSheet({ open, onClose, date }: { open: boolean; onClose: () => void; date: string }) {
  const [amount, setAmount] = useState<number | null>(250);
  const add = async (ml: number) => {
    await saveRow('water_logs', { date, amountMl: Math.round(ml) });
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Ajouter de l’eau">
      <div className="stack">
        <div className="quick-grid">
          {[150, 250, 330, 500, 750, 1000].map((ml) => (
            <button key={ml} type="button" className="btn subtle" onClick={() => void add(ml)}>
              <Droplet size={18} aria-hidden /> {ml} ml
            </button>
          ))}
        </div>
        <div className="row tight">
          <div className="grow">
            <NumberInput value={amount} onChange={setAmount} unit="ml" integer ariaLabel="Quantité personnalisée" />
          </div>
          <button type="button" className="btn primary" disabled={!amount || amount <= 0} onClick={() => amount && void add(amount)}>
            Ajouter
          </button>
        </div>
      </div>
    </Sheet>
  );
}

function DayTab({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const meals = useRows('meal_entries');
  const water = useRows('water_logs');
  const { settings } = useSettings();
  const [params, setParams] = useSearchParams();
  const [mealSheet, setMealSheet] = useState<{ entry: MealEntry | null; meal: Meal } | null>(null);
  const [waterOpen, setWaterOpen] = useState(false);

  useEffect(() => {
    const copy = new URLSearchParams(params);
    let changed = false;
    if (params.get('nouveau') === '1') {
      setMealSheet({ entry: null, meal: defaultMeal() });
      copy.delete('nouveau');
      changed = true;
    }
    if (params.get('eau') === '1') {
      setWaterOpen(true);
      copy.delete('eau');
      changed = true;
    }
    if (changed) setParams(copy, { replace: true });
  }, [params, setParams]);

  if (!meals || !water) return <Loading />;
  const dayMeals = meals.filter((m) => m.date === date);
  const dayWater = water.filter((w) => w.date === date);
  const totals = dailyTotals(meals, water, { from: date, to: date })[0]!;

  return (
    <div className="stack">
      <div className="spread">
        <button type="button" className="btn ghost icon" aria-label="Jour précédent" onClick={() => setDate(addDays(date, -1))}>
          <ChevronLeft size={20} aria-hidden />
        </button>
        <label className="stack" style={{ gap: 0, alignItems: 'center' }}>
          <strong style={{ textTransform: 'capitalize' }}>{formatDayLong(date)}</strong>
          <input type="date" className="sr-only" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Choisir la date" />
        </label>
        <button type="button" className="btn ghost icon" aria-label="Jour suivant" disabled={date >= today()} onClick={() => setDate(addDays(date, 1))}>
          <ChevronRight size={20} aria-hidden />
        </button>
      </div>

      <Card title="Objectifs du jour">
        <TargetBars day={totals} targets={settings.nutritionTargets} />
      </Card>

      <div className="row tight">
        <button type="button" className="btn primary grow" onClick={() => setMealSheet({ entry: null, meal: defaultMeal() })}>
          <Plus size={18} aria-hidden /> Aliment
        </button>
        <button type="button" className="btn subtle grow" onClick={() => setWaterOpen(true)}>
          <Droplet size={18} aria-hidden /> Eau
        </button>
      </div>

      {MEALS.map((meal) => {
        const items = dayMeals.filter((m) => m.meal === meal).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
        const kcal = items.reduce((t, m) => t + m.calories, 0);
        return (
          <Card
            key={meal}
            title={MEAL_LABELS[meal]}
            subtitle={items.length ? `${formatNumber(kcal, 0)} kcal` : undefined}
            action={
              <button type="button" className="btn ghost icon sm" aria-label={`Ajouter au ${MEAL_LABELS[meal].toLowerCase()}`} onClick={() => setMealSheet({ entry: null, meal })}>
                <Plus size={18} aria-hidden />
              </button>
            }
            flush
          >
            {items.length > 0 && (
              <div className="list">
                {items.map((m) => (
                  <button key={m.id} type="button" className="list-item" onClick={() => setMealSheet({ entry: m, meal: m.meal })}>
                    <span className="list-item-main">
                      <span className="list-item-title">
                        {m.name}
                        {m.quantity !== 1 && <span className="muted"> × {formatNumber(m.quantity, 2)}</span>}
                      </span>
                      <span className="list-item-sub num">
                        P {formatNumber(m.proteinG, 0)} g · G {formatNumber(m.carbsG, 0)} g · L {formatNumber(m.fatG, 0)} g
                      </span>
                    </span>
                    <span className="list-item-end num">{formatNumber(m.calories, 0)} kcal</span>
                  </button>
                ))}
              </div>
            )}
          </Card>
        );
      })}

      {dayWater.length > 0 && (
        <Card title="Eau" subtitle={`${formatNumber(totals.waterMl, 0)} ml`} flush>
          <div className="list">
            {dayWater.map((w) => (
              <div key={w.id} className="list-item">
                <Droplet size={16} aria-hidden style={{ color: 'var(--violet-text)' }} />
                <span className="list-item-main num">{w.amountMl} ml</span>
                <button type="button" className="btn ghost icon sm" aria-label={`Supprimer ${w.amountMl} ml`} onClick={() => void removeRow('water_logs', w.id)}>
                  <Trash2 size={16} aria-hidden />
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <MealSheet open={mealSheet !== null} onClose={() => setMealSheet(null)} date={date} entry={mealSheet?.entry ?? null} initialMeal={mealSheet?.meal ?? 'snack'} />
      <WaterSheet open={waterOpen} onClose={() => setWaterOpen(false)} date={date} />
    </div>
  );
}

function HistoryTab({ onPick }: { onPick: (date: string) => void }) {
  const meals = useRows('meal_entries');
  const water = useRows('water_logs');
  const { settings } = useSettings();
  const period = usePeriodState('30d');
  const days = useMemo(() => (meals && water ? dailyTotals(meals, water, period.period) : []), [meals, water, period.period]);
  if (!meals || !water) return <Loading />;
  const avg = averages(days);
  const targets = settings.nutritionTargets;
  const bucket = bucketFor(period.period);
  const buckets = bucketsIn(period.period, bucket);
  const grouped = buckets.map((b) => {
    const inBucket = days.filter((d) => d.hasMeals && bucketStart(d.date, bucket) === b);
    const mean = (k: 'calories' | 'proteinG') => (inBucket.length ? Math.round(inBucket.reduce((t, d) => t + d[k], 0) / inBucket.length) : null);
    return { label: formatDay(b), calories: mean('calories'), proteinG: mean('proteinG'), days: inBucket.length };
  });
  const cell = (value: number | null, target: number | null, unit: string) => (
    <>
      <strong>{value == null ? '—' : formatNumber(value, 0)}</strong>
      <span className="muted">{target != null ? ` / ${formatNumber(target, 0)}` : ''} {unit}</span>
    </>
  );
  return (
    <div className="stack">
      <PeriodPicker state={period} />
      <Card title="Moyennes quotidiennes" subtitle={`Calculées sur ${avg.loggedDays} jour${avg.loggedDays > 1 ? 's' : ''} renseigné${avg.loggedDays > 1 ? 's' : ''} sur ${avg.totalDays}. Les jours sans saisie ne sont pas comptés comme des jours à zéro.`}>
        <div>
          <div className="kv">
            <span>Calories</span>
            <span>{cell(avg.calories, targets.calories, 'kcal')}</span>
          </div>
          <div className="kv">
            <span>Protéines</span>
            <span>{cell(avg.proteinG, targets.proteinG, 'g')}</span>
          </div>
          <div className="kv">
            <span>Glucides</span>
            <span>{cell(avg.carbsG, targets.carbsG, 'g')}</span>
          </div>
          <div className="kv">
            <span>Lipides</span>
            <span>{cell(avg.fatG, targets.fatG, 'g')}</span>
          </div>
          <div className="kv">
            <span>Fibres</span>
            <span>{cell(avg.fiberG, targets.fiberG, 'g')}</span>
          </div>
          <div className="kv">
            <span>Eau</span>
            <span>{cell(avg.waterMl, targets.waterMl, 'ml')}</span>
          </div>
        </div>
      </Card>
      <ChartCard
        title={bucket === 'day' ? 'Calories par jour' : 'Calories : moyenne par jour renseigné'}
        subtitle={bucket === 'day' ? undefined : bucket === 'week' ? 'Par semaine' : 'Par mois'}
        empty={avg.loggedDays === 0}
        table={{ columns: ['Période', 'kcal', 'Protéines (g)', 'Jours renseignés'], rows: grouped.map((g) => [g.label, g.calories ?? '—', g.proteinG ?? '—', g.days]) }}
      >
        <BarsChart
          data={grouped}
          series={[{ key: 'calories', label: 'Calories', color: SERIES_COLORS[1]! }]}
          unit="kcal"
          target={targets.calories != null ? { value: targets.calories, label: 'Objectif' } : undefined}
          ariaLabel="Calories par période"
        />
      </ChartCard>
      <ChartCard title="Protéines" empty={avg.loggedDays === 0} table={{ columns: ['Période', 'g'], rows: grouped.map((g) => [g.label, g.proteinG ?? '—']) }}>
        <BarsChart
          data={grouped}
          series={[{ key: 'proteinG', label: 'Protéines', color: SERIES_COLORS[0]! }]}
          unit="g"
          target={targets.proteinG != null ? { value: targets.proteinG, label: 'Objectif' } : undefined}
          ariaLabel="Protéines par période"
        />
      </ChartCard>
      <Card title="Jours" flush>
        <div className="list">
          {[...days]
            .filter((d) => d.logged)
            .reverse()
            .map((d) => (
              <button key={d.date} type="button" className="list-item" onClick={() => onPick(d.date)}>
                <span className="list-item-main">
                  <span className="list-item-title">{formatDayYear(d.date)}</span>
                  <span className="list-item-sub num">
                    P {formatNumber(d.proteinG, 0)} g · G {formatNumber(d.carbsG, 0)} g · L {formatNumber(d.fatG, 0)} g · eau {formatNumber(d.waterMl, 0)} ml
                  </span>
                </span>
                <span className="list-item-end num">{formatNumber(d.calories, 0)} kcal</span>
              </button>
            ))}
          {!days.some((d) => d.logged) && <Empty compact icon={Utensils} title="Aucune saisie sur la période" />}
        </div>
      </Card>
    </div>
  );
}

function FoodsTab() {
  const foods = useRows('foods');
  const { settings, update } = useSettings();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Food | 'new' | null>(null);
  const [targetsOpen, setTargetsOpen] = useState(false);
  if (!foods) return <Loading />;
  const sorted = [...foods].sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'fr'));
  return (
    <div className="stack">
      <div className="row tight wrap">
        <button type="button" className="btn subtle" onClick={() => setEditing('new')}>
          <Plus size={18} aria-hidden /> Aliment
        </button>
        <button type="button" className="btn subtle" onClick={() => setTargetsOpen(true)}>
          Objectifs quotidiens
        </button>
      </div>
      <p className="small muted">
        Valeurs nutritionnelles saisies par vous (étiquette, table de composition…). Aucune base de données externe n’est requise.
      </p>
      {sorted.length === 0 ? (
        <Empty icon={Utensils} title="Aucun aliment enregistré">Enregistrez vos aliments fréquents pour les ajouter en deux touches.</Empty>
      ) : (
        <div className="card flush">
          <div className="list">
            {sorted.map((f) => (
              <div key={f.id} className="list-item">
                <button
                  type="button"
                  className="btn ghost icon sm"
                  aria-pressed={f.favorite}
                  aria-label={f.favorite ? `Retirer ${f.name} des favoris` : `Ajouter ${f.name} aux favoris`}
                  onClick={() => void patchRow('foods', f.id, { favorite: !f.favorite })}
                >
                  <Star size={18} aria-hidden fill={f.favorite ? 'currentColor' : 'none'} style={{ color: f.favorite ? 'var(--warning)' : undefined }} />
                </button>
                <button type="button" className="list-item-main" style={{ background: 'none', border: 0, padding: 0, textAlign: 'left' }} onClick={() => setEditing(f)}>
                  <span className="list-item-title">{f.name}</span>
                  <span className="list-item-sub num">
                    {f.servingLabel} · {formatNumber(f.calories, 0)} kcal · P {formatNumber(f.proteinG, 0)} · G {formatNumber(f.carbsG, 0)} · L {formatNumber(f.fatG, 0)}
                  </span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nouvel aliment' : 'Aliment'}>
        {editing !== null && (
          <EntityForm
            fields={[
              { name: 'name', label: 'Nom', type: 'text', required: true, full: true },
              { name: 'servingLabel', label: 'Portion de référence', type: 'text', full: true, hint: 'Ex. « 100 g », « 1 pot de 150 g », « 1 scoop ».' },
              ...MACRO_FIELDS,
              { name: 'favorite', label: 'Favori', type: 'switch' },
            ]}
            initial={editing === 'new' ? { name: '', servingLabel: '100 g', favorite: false } : { ...editing }}
            onCancel={() => setEditing(null)}
            onDelete={
              editing === 'new'
                ? undefined
                : async () => {
                    if (await confirm({ title: `Supprimer « ${editing.name} » ?`, message: 'Les repas déjà saisis sont conservés.', confirmLabel: 'Supprimer', danger: true })) {
                      await removeRow('foods', editing.id);
                      setEditing(null);
                    }
                  }
            }
            onSubmit={async (values) => {
              const zero = (k: string) => (values[k] as number | null) ?? 0;
              await saveRow('foods', {
                ...(editing === 'new' ? {} : { id: editing.id }),
                name: String(values.name),
                servingLabel: String(values.servingLabel || '1 portion'),
                calories: zero('calories'),
                proteinG: zero('proteinG'),
                carbsG: zero('carbsG'),
                fatG: zero('fatG'),
                fiberG: zero('fiberG'),
                favorite: Boolean(values.favorite),
              });
              setEditing(null);
            }}
          />
        )}
      </Sheet>
      <TargetsSheet open={targetsOpen} onClose={() => setTargetsOpen(false)} targets={settings.nutritionTargets} onSave={(t) => update({ nutritionTargets: t })} />
    </div>
  );
}

export function TargetsSheet(props: { open: boolean; onClose: () => void; targets: NutritionTargets; onSave: (t: NutritionTargets) => Promise<void> }) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Objectifs nutritionnels quotidiens">
      <EntityForm
        fields={[
          { name: 'calories', label: 'Calories', type: 'number', unit: 'kcal', integer: true },
          { name: 'proteinG', label: 'Protéines', type: 'number', unit: 'g', integer: true },
          { name: 'carbsG', label: 'Glucides', type: 'number', unit: 'g', integer: true },
          { name: 'fatG', label: 'Lipides', type: 'number', unit: 'g', integer: true },
          { name: 'fiberG', label: 'Fibres', type: 'number', unit: 'g', integer: true },
          { name: 'waterMl', label: 'Eau', type: 'number', unit: 'ml', integer: true },
        ]}
        initial={{ ...props.targets }}
        onCancel={props.onClose}
        onSubmit={async (values) => {
          await props.onSave(Object.fromEntries(TARGET_KEYS.map((k) => [k, (values[k] as number | null) ?? null])) as NutritionTargets);
          props.onClose();
        }}
      >
        {() => <p className="small muted">Laissez vide ce que vous ne souhaitez pas suivre. Ces valeurs vous appartiennent : l’application n’impose aucun calcul.</p>}
      </EntityForm>
    </Sheet>
  );
}

export default function NutritionPage() {
  const [tab, setTab] = useTabParam(TABS);
  const [date, setDate] = useState(today());
  return (
    <Page back="/profil" backOn="mobile" title="Nutrition" subtitle="Calories, macronutriments et hydratation">
      <div className="tabs" role="tablist" aria-label="Sections nutrition">
        {TABS.map((t) => (
          <button key={t.value} type="button" role="tab" className="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'jour' ? (
        <DayTab date={date} setDate={setDate} />
      ) : tab === 'historique' ? (
        <HistoryTab
          onPick={(d) => {
            setDate(d);
            setTab('jour');
          }}
        />
      ) : (
        <FoodsTab />
      )}
    </Page>
  );
}

export type { LocalRow };
