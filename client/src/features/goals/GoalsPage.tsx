import { useMemo, useState } from 'react';
import { Plus, Target } from 'lucide-react';
import { GOAL_STATUSES, GOAL_STATUS_LABELS, GOAL_TYPES, GOAL_TYPE_LABELS, type GoalType } from '@korvyxa/shared';
import { ChartCard, SERIES_COLORS, TimeChart } from '../../components/charts.tsx';
import { EntityForm, type FieldDef, type Values } from '../../components/EntityForm.tsx';
import { useConfirm, useToast } from '../../components/Toast.tsx';
import { Card, Chips, Empty, Loading, Page, Progress, Sheet, useSessionState } from '../../components/ui.tsx';
import { useRows, useSettings, useTraining } from '../../db/hooks.ts';
import { removeRow, saveRow } from '../../db/repo.ts';
import {
  defaultUnit,
  goalProgress,
  isAutoTracked,
  metricOptions,
  type Goal,
  type GoalProgress,
  type GoalSources,
} from '../../domain/goals.ts';
import { formatDayYear, formatRelativeDay, today } from '../../lib/dates.ts';
import { formatNumber } from '../../lib/format.ts';

export function useGoalSources(): GoalSources | undefined {
  const measurements = useRows('body_measurements');
  const training = useTraining();
  const cardio = useRows('cardio_activities');
  const meals = useRows('meal_entries');
  const water = useRows('water_logs');
  const checkins = useRows('goal_checkins');
  return useMemo(() => {
    if (!measurements || !training || !cardio || !meals || !water || !checkins) return undefined;
    return { measurements, training, cardio, meals, water, checkins };
  }, [measurements, training, cardio, meals, water, checkins]);
}

const TYPE_HINTS: Record<GoalType, string> = {
  weight: 'Suivi automatique à partir de vos pesées.',
  body_composition: 'Suivi automatique à partir de vos mesures corporelles.',
  strength: 'Meilleure charge (ou 1RM estimé) réalisée sur l’exercice depuis le début de l’objectif.',
  reps: 'Meilleure série en répétitions sur l’exercice depuis le début de l’objectif.',
  distance: 'Plus longue distance parcourue en une activité depuis le début de l’objectif.',
  endurance: 'Plus longue durée d’effort continu (minutes) en une activité.',
  frequency: 'Moyenne de séances par semaine sur les 4 dernières semaines.',
  nutrition: 'Moyenne quotidienne sur les 7 derniers jours renseignés.',
  custom: 'Mis à jour manuellement par des points d’étape.',
};

function GoalSheet({ open, onClose, goal, sources }: { open: boolean; onClose: () => void; goal: Goal | null; sources: GoalSources }) {
  const { settings } = useSettings();
  const confirm = useConfirm();
  const exercises = [...sources.training.exerciseById.values()].filter((e) => !e.archived).sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  const fields: FieldDef[] = [
    { name: 'type', label: 'Type d’objectif', type: 'select', required: true, full: true, options: GOAL_TYPES.map((t) => ({ value: t, label: GOAL_TYPE_LABELS[t] })) },
    { name: 'title', label: 'Intitulé', type: 'text', required: true, full: true },
    {
      name: 'metric',
      label: 'Mesure suivie',
      type: 'select',
      required: true,
      full: true,
      options: [],
      visible: (v) => metricOptions(v.type as GoalType, settings.customMeasurements).length > 0,
    },
    {
      name: 'exerciseId',
      label: 'Exercice',
      type: 'select',
      required: true,
      full: true,
      options: exercises.map((e) => ({ value: e.id, label: e.name })),
      visible: (v) => v.type === 'strength' || v.type === 'reps',
    },
    { name: 'startValue', label: 'Valeur de départ', type: 'number', required: true },
    { name: 'targetValue', label: 'Valeur cible', type: 'number', required: true },
    { name: 'unit', label: 'Unité', type: 'text' },
    { name: 'startDate', label: 'Date de début', type: 'date', required: true },
    { name: 'targetDate', label: 'Date cible (facultative)', type: 'date' },
    { name: 'status', label: 'Statut', type: 'select', required: true, options: GOAL_STATUSES.map((s) => ({ value: s, label: GOAL_STATUS_LABELS[s] })), visible: () => goal !== null },
    { name: 'notes', label: 'Notes', type: 'textarea' },
  ];

  // Les options de métrique dépendent du type sélectionné : on les résout à chaque rendu.
  const resolved = (values: Values): FieldDef[] =>
    fields.map((f) => (f.name === 'metric' && f.type === 'select' ? { ...f, options: metricOptions(values.type as GoalType, settings.customMeasurements) } : f));

  const initial: Values = goal
    ? { ...goal }
    : { type: 'weight', title: '', metric: '', startDate: today(), unit: 'kg', status: 'active', notes: '', startValue: null, targetValue: null };

  return (
    <Sheet open={open} onClose={onClose} title={goal ? 'Modifier l’objectif' : 'Nouvel objectif'}>
      <GoalFormInner
        key={goal?.id ?? 'new'}
        resolved={resolved}
        initial={initial}
        goal={goal}
        sources={sources}
        onClose={onClose}
        onDelete={
          goal
            ? async () => {
                if (await confirm({ title: 'Supprimer cet objectif ?', message: 'Son historique de points d’étape sera supprimé.', confirmLabel: 'Supprimer', danger: true })) {
                  await removeRow('goals', goal.id);
                  onClose();
                }
              }
            : undefined
        }
      />
    </Sheet>
  );
}

function GoalFormInner(props: {
  resolved: (values: Values) => FieldDef[];
  initial: Values;
  goal: Goal | null;
  sources: GoalSources;
  onClose: () => void;
  onDelete?: () => void;
}) {
  const { settings } = useSettings();
  const [type, setType] = useState(props.initial.type as GoalType);
  const fields = props.resolved({ ...props.initial, type });
  return (
    <EntityForm
      fields={fields}
      initial={props.initial}
      onCancel={props.onClose}
      onDelete={props.onDelete}
      onChange={(name, value, values) => {
        if (name === 'type') {
          const t = value as GoalType;
          setType(t);
          const options = metricOptions(t, settings.customMeasurements);
          return { metric: options[0]?.value ?? '', unit: options[0]?.unit ?? defaultUnit(t), exerciseId: null };
        }
        if (name === 'metric') {
          const option = metricOptions(values.type as GoalType, settings.customMeasurements).find((o) => o.value === value);
          if (option) return { unit: option.unit };
        }
        return undefined;
      }}
      onSubmit={async (values) => {
        if (values.targetDate && values.startDate && String(values.targetDate) < String(values.startDate)) {
          throw new Error('La date cible doit suivre la date de début.');
        }
        if (values.startValue === values.targetValue) throw new Error('La valeur cible doit différer de la valeur de départ.');
        const needsExercise = values.type === 'strength' || values.type === 'reps';
        await saveRow('goals', {
          ...(props.goal ? { id: props.goal.id } : {}),
          ...values,
          exerciseId: needsExercise ? (values.exerciseId as string | null) : null,
          metric: metricOptions(values.type as GoalType, settings.customMeasurements).length ? String(values.metric ?? '') : '',
        } as never);
        props.onClose();
      }}
    >
      {(values, set) => {
        const t = values.type as GoalType;
        const preview = buildPreview(values, props.sources);
        return (
          <div className="stack tight">
            <p className="small muted">{TYPE_HINTS[t]}</p>
            {preview != null && values.startValue == null && (
              <button type="button" className="btn subtle sm" onClick={() => set('startValue', preview)}>
                Utiliser la valeur actuelle comme départ ({formatNumber(preview, 1)})
              </button>
            )}
          </div>
        );
      }}
    </EntityForm>
  );
}

/** Valeur actuelle de la métrique en cours de configuration, pour la proposer comme valeur de départ. */
function buildPreview(values: Values, sources: GoalSources): number | null {
  if (!values.type || values.type === 'custom') return null;
  const draft = {
    id: 'draft',
    type: values.type,
    metric: values.metric ?? '',
    exerciseId: values.exerciseId ?? null,
    startDate: '0000-01-01',
    startValue: 0,
    targetValue: 1,
  } as unknown as Goal;
  return goalProgress(draft, sources).current;
}

function GoalCard({ goal, progress, onOpen }: { goal: Goal; progress: GoalProgress; onOpen: () => void }) {
  const fmt = (v: number | null) => (v == null ? '—' : formatNumber(v, 1));
  const late = progress.timeRatio != null && goal.status === 'active' && !progress.reached && progress.ratio + 0.1 < progress.timeRatio;
  return (
    <button type="button" className="card" onClick={onOpen}>
      <div className="stack tight">
        <div className="spread">
          <span className="card-title">{goal.title}</span>
          {goal.status !== 'active' ? (
            <span className={`badge ${goal.status === 'achieved' ? 'good' : ''}`}>{GOAL_STATUS_LABELS[goal.status]}</span>
          ) : progress.reached ? (
            <span className="badge good">Cible atteinte</span>
          ) : late ? (
            <span className="badge warn">En retard sur le calendrier</span>
          ) : null}
        </div>
        <span className="small muted">{GOAL_TYPE_LABELS[goal.type]}</span>
        <div className="spread num">
          <span className="small secondary">Départ {fmt(goal.startValue)}</span>
          <strong>
            {fmt(progress.current)} {goal.unit}
          </strong>
          <span className="small secondary">Cible {fmt(goal.targetValue)}</span>
        </div>
        <Progress ratio={progress.ratio} className={goal.status === 'achieved' || progress.ratio >= 1 ? 'good' : ''} label={`Progression : ${goal.title}`} />
        <span className="small muted">
          {Math.round(progress.ratio * 100)} % du chemin
          {progress.current == null && ' · aucune donnée depuis le début'}
          {progress.daysLeft != null && goal.status === 'active' && (progress.daysLeft >= 0 ? ` · ${progress.daysLeft} j restants` : ` · échéance dépassée de ${-progress.daysLeft} j`)}
        </span>
      </div>
    </button>
  );
}

function GoalDetail({ goal, progress, onEdit, onClose }: { goal: Goal; progress: GoalProgress; onEdit: () => void; onClose: () => void }) {
  const checkins = useRows('goal_checkins');
  const toast = useToast();
  const mine = (checkins ?? []).filter((c) => c.goalId === goal.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  return (
    <Sheet open onClose={onClose} title={goal.title} wide>
      <div className="stack">
        <ChartCard
          title="Historique"
          subtitle={isAutoTracked(goal) ? 'Calculé à partir de vos saisies.' : 'Vos points d’étape.'}
          empty={progress.history.length === 0}
          emptyText={isAutoTracked(goal) ? 'Aucune donnée enregistrée depuis le début de l’objectif.' : 'Ajoutez un premier point d’étape.'}
          table={{ columns: ['Date', `Valeur (${goal.unit})`], rows: [...progress.history].reverse().map((p) => [formatDayYear(p.date), formatNumber(p.value, 1)]) }}
        >
          <TimeChart
            data={progress.history.map((p) => ({ date: p.date, v: p.value }))}
            series={[{ key: 'v', label: goal.title, color: SERIES_COLORS[0]! }]}
            unit={goal.unit}
            target={{ value: goal.targetValue, label: 'Cible' }}
            ariaLabel={`Historique de l’objectif ${goal.title}`}
          />
        </ChartCard>
        {!isAutoTracked(goal) && (
          <Card title="Points d’étape">
            <EntityForm
              key={mine.length}
              fields={[
                { name: 'date', label: 'Date', type: 'date', required: true },
                { name: 'value', label: `Valeur (${goal.unit || 'unité'})`, type: 'number', required: true },
                { name: 'note', label: 'Note', type: 'text', full: true },
              ]}
              initial={{ date: today(), value: null, note: '' }}
              submitLabel="Ajouter le point"
              onSubmit={async (values) => {
                await saveRow('goal_checkins', { goalId: goal.id, date: String(values.date), value: values.value as number, note: String(values.note ?? '') });
                toast('Point d’étape ajouté.');
              }}
            />
            <div style={{ marginTop: 12 }}>
              {mine.map((c) => (
                <div key={c.id} className="kv">
                  <span>
                    {formatRelativeDay(c.date)}
                    {c.note && <span className="muted small"> · {c.note}</span>}
                  </span>
                  <span className="row tight">
                    <strong>
                      {formatNumber(c.value, 1)} {goal.unit}
                    </strong>
                    <button type="button" className="btn ghost sm" onClick={() => void removeRow('goal_checkins', c.id)}>
                      Supprimer
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}
        {goal.notes && <p className="secondary">{goal.notes}</p>}
        <button type="button" className="btn subtle" onClick={onEdit}>
          Modifier l’objectif
        </button>
      </div>
    </Sheet>
  );
}

export default function GoalsPage() {
  const goals = useRows('goals');
  const sources = useGoalSources();
  const [filter, setFilter] = useSessionState<'active' | 'achieved' | 'abandoned' | 'all'>('objectifs.statut', 'active');
  const [editing, setEditing] = useState<Goal | 'new' | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);

  if (!goals || !sources) return <Loading />;
  const list = goals
    .filter((g) => filter === 'all' || g.status === filter)
    .map((g) => ({ goal: g, progress: goalProgress(g, sources) }))
    .sort((a, b) => (a.goal.targetDate ?? '9999') .localeCompare(b.goal.targetDate ?? '9999'));
  const viewed = viewing ? list.find((x) => x.goal.id === viewing) ?? (() => {
    const g = goals.find((x) => x.id === viewing);
    return g ? { goal: g, progress: goalProgress(g, sources) } : null;
  })() : null;

  return (
    <Page
      title="Objectifs"
      back="/profil"
      backOn="mobile"
      subtitle="Plusieurs objectifs peuvent être suivis en parallèle"
      actions={
        <button type="button" className="btn primary" onClick={() => setEditing('new')}>
          <Plus size={18} aria-hidden /> Objectif
        </button>
      }
    >
      <Chips
        wrap
        label="Statut"
        options={[
          { value: 'active', label: 'En cours' },
          { value: 'achieved', label: 'Atteints' },
          { value: 'abandoned', label: 'Abandonnés' },
          { value: 'all', label: 'Tous' },
        ]}
        value={filter}
        onChange={(v) => setFilter(v as typeof filter)}
      />
      {list.length === 0 ? (
        <Empty icon={Target} title={goals.length ? 'Aucun objectif dans cette catégorie' : 'Aucun objectif'}>
          {goals.length
            ? undefined
            : 'Exemples : descendre à 78 kg, passer sous 15 % de masse grasse (estimée), 100 kg au développé couché, 2 min de suspension à la barre, 3 séances par semaine.'}
        </Empty>
      ) : (
        <div className="grid wide">
          {list.map(({ goal, progress }) => (
            <GoalCard key={goal.id} goal={goal} progress={progress} onOpen={() => setViewing(goal.id)} />
          ))}
        </div>
      )}
      {viewed && (
        <GoalDetail
          goal={viewed.goal}
          progress={viewed.progress}
          onClose={() => setViewing(null)}
          onEdit={() => {
            setEditing(viewed.goal);
            setViewing(null);
          }}
        />
      )}
      <GoalSheet open={editing !== null} onClose={() => setEditing(null)} goal={editing === 'new' ? null : editing} sources={sources} />
    </Page>
  );
}
