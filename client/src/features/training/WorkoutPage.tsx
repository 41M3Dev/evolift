// Saisie de séance en direct, pensée pour une utilisation à une main entre les séries : chaque série est une ligne de grands
// champs, le bouton de validation la valide et lance le minuteur de repos.
import { memo, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  EllipsisVertical,
  Flag,
  Menu,
  NotebookPen,
  Pencil,
  Plus,
  Save,
  Timer,
  Trash2,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  MUSCLE_GROUP_LABELS,
  WORKOUT_CATEGORIES,
  WORKOUT_CATEGORY_LABELS,
  type TrackingMode,
} from '@korvyxa/shared';
import { EntityForm } from '../../components/EntityForm.tsx';
import { useConfirm, useToast } from '../../components/Toast.tsx';
import { BackButton, Card, DurationInput, Empty, Loading, NumberInput, Page, Sheet, StatGroup } from '../../components/ui.tsx';
import type { LocalRow } from '../../db/db.ts';
import { useRow, useSettings, useTraining } from '../../db/hooks.ts';
import { patchRow, removeRow, saveRow } from '../../db/repo.ts';
import {
  RECORD_LABELS,
  RECORD_UNITS,
  entryMetrics,
  previousEntry,
  recentValues,
  recordsOfWorkout,
  workoutMetrics,
  type SessionEntry,
  type SetValueField,
} from '../../domain/training.ts';
import { formatRelativeDay } from '../../lib/dates.ts';
import { formatClock, formatNumber, formatVolume } from '../../lib/format.ts';
import { restChoices, restTimer } from '../../lib/restTimer.ts';
import { addExerciseToWorkout, addSet, countUncheckedFilled, duplicateWorkout, finishWorkout, moveExercise, saveAsTemplate } from './actions.ts';
import { ExercisePicker } from './ExercisePicker.tsx';

type SetField = SetValueField;

/** Valeurs récentes proposées pour chaque champ d'un exercice. */
type RecentByField = Partial<Record<SetField, number[]>>;

const COLUMNS: Record<TrackingMode, Array<{ field: SetField; label: string }>> = {
  weight_reps: [
    { field: 'weightKg', label: 'kg' },
    { field: 'reps', label: 'Reps' },
  ],
  reps: [{ field: 'reps', label: 'Reps' }],
  duration: [{ field: 'durationSec', label: 'Durée' }],
  weight_duration: [
    { field: 'weightKg', label: 'kg' },
    { field: 'durationSec', label: 'Durée' },
  ],
  weight_distance: [
    { field: 'weightKg', label: 'kg' },
    { field: 'distanceM', label: 'm' },
  ],
};

export function describeSet(set: LocalRow<'workout_sets'>, mode: TrackingMode): string {
  const parts: string[] = [];
  if (mode !== 'reps' && mode !== 'duration' && set.weightKg != null) parts.push(`${formatNumber(set.weightKg, 2)} kg`);
  if ((mode === 'weight_reps' || mode === 'reps') && set.reps != null) parts.push(`${set.reps}`);
  if ((mode === 'duration' || mode === 'weight_duration') && set.durationSec != null) parts.push(formatClock(set.durationSec));
  if (mode === 'weight_distance' && set.distanceM != null) parts.push(`${formatNumber(set.distanceM, 0)} m`);
  return parts.join(' × ') || '—';
}

/** Texte d'une valeur récente, au format de saisie de l'app (virgule décimale, mm:ss). */
function formatRecent(field: SetField, value: number): string {
  if (field === 'weightKg') return `${formatNumber(value, 2)} kg`;
  if (field === 'reps') return `${value} reps`;
  if (field === 'durationSec') return formatClock(value);
  return `${formatNumber(value, 0)} m`;
}

const FIELD_NAMES: Record<SetField, string> = { weightKg: 'charge', reps: 'répétitions', durationSec: 'durée', distanceM: 'distance' };

/**
 * Valeurs récentes en un tap sous la prochaine série à faire : toucher une pastille remplit le champ. Affichées sous
 * une seule série (la première non cochée), pour ne pas surcharger l'écran ni décaler la saisie au focus.
 */
function RecentValues(props: { set: LocalRow<'workout_sets'>; index: number; mode: TrackingMode; recent: RecentByField }) {
  const groups = COLUMNS[props.mode]
    .map(({ field }) => ({ field, values: props.recent[field] ?? [] }))
    .filter((g) => g.values.length > 0);
  if (groups.length === 0) return null;
  return (
    <div className="recent-values">
      <span className="recent-label">Récent</span>
      {groups.map(({ field, values }) => (
        <div key={field} className="recent-group" role="group" aria-label={`Valeurs récentes : ${FIELD_NAMES[field]}`}>
          {values.map((value) => (
            <button
              key={value}
              type="button"
              className="chip recent-chip"
              aria-pressed={props.set[field] === value}
              aria-label={`Série ${props.index + 1} : ${FIELD_NAMES[field]} ${formatRecent(field, value)}`}
              onClick={() => void patchRow('workout_sets', props.set.id, { [field]: value })}
            >
              {formatRecent(field, value)}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function SetRow(props: {
  set: LocalRow<'workout_sets'>;
  index: number;
  mode: TrackingMode;
  previous?: LocalRow<'workout_sets'>;
  editable: boolean;
  restSec: number;
  /** Série en cours : bordure ambre sur ses champs. */
  current: boolean;
  onMore: () => void;
}) {
  const { set, mode } = props;
  const columns = COLUMNS[mode];
  const update = (patch: Partial<LocalRow<'workout_sets'>>) => void patchRow('workout_sets', set.id, patch);
  const toggle = () => {
    const completed = !set.completed;
    update({ completed });
    if (completed && props.restSec > 0) restTimer.start(props.restSec);
  };
  return (
    <div className={`set-grid set-row ${set.completed ? 'done' : ''} ${props.current ? 'current' : ''}`} style={{ ['--cols' as string]: columns.length + 1 }}>
      <button
        type="button"
        className={`set-index ${set.isWarmup ? 'warmup' : ''}`}
        onClick={props.onMore}
        aria-label={`Série ${props.index + 1}${set.isWarmup ? ' (échauffement)' : ''} : options`}
      >
        <span>{props.index + 1}</span>
        <span className="set-type" aria-hidden>
          {set.isWarmup ? 'ÉCH.' : 'TRAV.'}
        </span>
      </button>
      {columns.map(({ field, label }) =>
        field === 'durationSec' ? (
          <DurationInput
            key={field}
            className="set-input"
            value={set.durationSec}
            onChange={(v) => update({ durationSec: v })}
            placeholder={props.previous?.durationSec != null ? formatClock(props.previous.durationSec) : '0:00'}
            ariaLabel={`Série ${props.index + 1} : durée`}
          />
        ) : (
          <NumberInput
            key={field}
            className="set-input"
            value={set[field]}
            integer={field === 'reps'}
            onChange={(v) => update({ [field]: v })}
            placeholder={props.previous?.[field] != null ? formatNumber(props.previous[field], 2) : '0'}
            ariaLabel={`Série ${props.index + 1} : ${label}`}
          />
        ),
      )}
      <NumberInput
        className="set-input rpe"
        value={set.rpe}
        onChange={(v) => update({ rpe: v })}
        placeholder="–"
        ariaLabel={`Série ${props.index + 1} : RPE`}
      />
      <button
        type="button"
        className="set-check"
        aria-pressed={set.completed}
        aria-label={set.completed ? `Série ${props.index + 1} validée` : `Valider la série ${props.index + 1}`}
        onClick={toggle}
        disabled={!props.editable && !set.completed}
      >
        <Check size={20} strokeWidth={2.5} aria-hidden />
      </button>
    </div>
  );
}

const REST_PRESETS = [30, 60, 90, 120, 180];
const REST_MAX = 3600;

/** Repos entre deux séries : une ligne avec le temps et « Lancer » ; toucher le temps déplie les choix. */
function RestRow(props: {
  /** Numéro de la série qui précède le repos. */
  after: number;
  restSec: number;
  /** Temps choisi pour cet intervalle ; null tant que le temps par défaut s'applique. */
  chosen: number | null;
  onChoose: (seconds: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const label = `Repos après la série ${props.after}`;
  return (
    <div className="rest-row" role="group" aria-label={label}>
      <button type="button" className="btn subtle sm rest-choice" aria-expanded={open} aria-label={`${label} : ${formatClock(props.restSec)}, modifier`} onClick={() => setOpen(!open)}>
        <Timer size={16} aria-hidden />
        Repos {formatClock(props.restSec)}
        <ChevronDown size={16} aria-hidden />
      </button>
      <button
        type="button"
        className="btn sm"
        aria-label={`Lancer le repos après la série ${props.after}`}
        disabled={props.restSec <= 0}
        onClick={() => {
          restTimer.start(props.restSec);
          setOpen(false);
        }}
      >
        Lancer
      </button>
      {open && (
        <div className="rest-options">
          {REST_PRESETS.map((seconds) => (
            <button key={seconds} type="button" className="chip recent-chip" aria-pressed={props.restSec === seconds} onClick={() => props.onChoose(seconds)}>
              {formatClock(seconds)}
            </button>
          ))}
          <DurationInput
            className="set-input"
            value={props.chosen}
            onChange={(v) => (v == null || v <= REST_MAX) && props.onChoose(v)}
            placeholder={formatClock(props.restSec)}
            ariaLabel={`${label} : autre durée`}
          />
        </div>
      )}
    </div>
  );
}

function ExerciseBlock(props: {
  entry: SessionEntry;
  previous: SessionEntry | null;
  defaultRest: number;
  isFirst: boolean;
  isLast: boolean;
  onMove: (direction: -1 | 1) => void;
  editable: boolean;
  /** Séance en cours : lignes de repos entre les séries. */
  inProgress: boolean;
  /** Exercice en cours de la séance : carte ambre et série active repérée. */
  live?: boolean;
  /** Valeurs récentes de l'exercice, par champ. */
  recent: RecentByField;
}) {
  const { entry, previous } = props;
  const confirm = useConfirm();
  const [menu, setMenu] = useState(false);
  const [setMenuFor, setSetMenuFor] = useState<LocalRow<'workout_sets'> | null>(null);
  const [notes, setNotes] = useState(false);
  const mode = entry.exercise.trackingMode;
  const columns = COLUMNS[mode];
  const metrics = entryMetrics(entry);
  const restSec = entry.item.restSec ?? props.defaultRest;
  const [chosenRest, setChosenRest] = useState(restChoices.get);
  const prevSets = previous?.workSets ?? [];
  const currentSetId = props.live ? entry.sets.find((s) => !s.completed)?.id : undefined;
  // Pastilles de valeurs récentes : sous la prochaine série à faire de chaque exercice.
  const recentSetId = props.editable ? entry.sets.find((s) => !s.completed)?.id : undefined;
  const note = entry.item.notes || entry.exercise.notes;

  const removeExercise = async () => {
    setMenu(false);
    if (await confirm({ title: `Retirer « ${entry.exercise.name} » ?`, message: 'Ses séries seront supprimées.', confirmLabel: 'Retirer', danger: true })) {
      await removeRow('workout_exercises', entry.item.id);
    }
  };

  return (
    <Card className={props.live ? 'exercise-live' : undefined}>
      <div className="card-head">
        <div className="grow">
          {props.live && (
            <p className="live-label">
              <Zap size={14} aria-hidden /> Exercice en cours
            </p>
          )}
          <Link to={`/entrainement/exercice/${entry.exercise.id}`} className="card-title">
            {entry.exercise.name}
          </Link>
          <p className="card-sub">
            {MUSCLE_GROUP_LABELS[entry.exercise.muscleGroup]}
            {previous && ` · Dernière fois (${formatRelativeDay(previous.workout.date)}) : ${previous.workSets.map((s) => describeSet(s, mode)).join(', ') || '—'}`}
          </p>
        </div>
        <button type="button" className="btn icon" aria-label={`Options de ${entry.exercise.name}`} onClick={() => setMenu(true)}>
          <EllipsisVertical size={18} aria-hidden />
        </button>
      </div>

      {props.live && note && (
        <p className="exercise-note">
          <NotebookPen size={16} aria-hidden />
          <span>{note}</span>
        </p>
      )}

      <div className="stack tight">
        <div className="set-grid head" style={{ ['--cols' as string]: columns.length + 1 }} aria-hidden>
          <span>Série</span>
          {columns.map((c) => (
            <span key={c.field}>{c.label === 'kg' ? 'Kg' : c.label}</span>
          ))}
          <span>RPE</span>
          <span>OK</span>
        </div>
        {entry.sets.map((set, i) => (
          <div key={set.id} className="stack tight">
            <SetRow
              set={set}
              index={i}
              mode={mode}
              previous={prevSets[i]}
              editable={props.editable}
              restSec={(i < entry.sets.length - 1 ? chosenRest[set.id] : undefined) ?? restSec}
              current={set.id === currentSetId}
              onMore={() => setSetMenuFor(set)}
            />
            {set.id === recentSetId && <RecentValues set={set} index={i} mode={mode} recent={props.recent} />}
            {props.inProgress && i < entry.sets.length - 1 && (
              <RestRow
                after={i + 1}
                restSec={chosenRest[set.id] ?? restSec}
                chosen={chosenRest[set.id] ?? null}
                onChoose={(seconds) => setChosenRest(restChoices.set(set.id, seconds))}
              />
            )}
          </div>
        ))}
        {entry.sets.length === 0 && <p className="small secondary">Aucune série.</p>}
        <div className="spread">
          <button type="button" className="btn subtle sm" onClick={() => void addSet(entry)}>
            <Plus size={16} aria-hidden />
            Série
          </button>
          <span className="small secondary num">
            {metrics.volume > 0 && `${formatNumber(metrics.volume, 0)} kg · `}
            Repos {formatClock(restSec)}
          </span>
        </div>
        {!props.live && entry.item.notes && <p className="small secondary">{entry.item.notes}</p>}
      </div>

      <Sheet open={menu} onClose={() => setMenu(false)} title={entry.exercise.name}>
        <div className="stack tight">
          <button type="button" className="btn subtle block" disabled={props.isFirst} onClick={() => { props.onMove(-1); setMenu(false); }}>
            <ArrowUp size={18} aria-hidden /> Monter
          </button>
          <button type="button" className="btn subtle block" disabled={props.isLast} onClick={() => { props.onMove(1); setMenu(false); }}>
            <ArrowDown size={18} aria-hidden /> Descendre
          </button>
          <button type="button" className="btn subtle block" onClick={() => { setMenu(false); setNotes(true); }}>
            <NotebookPen size={18} aria-hidden /> Repos, ressenti et notes
          </button>
          <button type="button" className="btn danger block" onClick={() => void removeExercise()}>
            <Trash2 size={18} aria-hidden /> Retirer de la séance
          </button>
        </div>
      </Sheet>

      <Sheet open={notes} onClose={() => setNotes(false)} title={entry.exercise.name}>
        <EntityForm
          fields={[
            { name: 'restSec', label: 'Temps de repos', type: 'duration', hint: `Par défaut : ${formatClock(props.defaultRest)}` },
            { name: 'rpe', label: 'Difficulté ressentie (RPE 1–10)', type: 'number' },
            { name: 'notes', label: 'Commentaires', type: 'textarea' },
          ]}
          initial={{ restSec: entry.item.restSec, rpe: entry.item.rpe, notes: entry.item.notes }}
          onCancel={() => setNotes(false)}
          onSubmit={async (values) => {
            await saveRow('workout_exercises', { ...entry.item, ...values } as LocalRow<'workout_exercises'>);
            setNotes(false);
          }}
        />
      </Sheet>

      <Sheet open={setMenuFor !== null} onClose={() => setSetMenuFor(null)} title="Série">
        {setMenuFor && (
          <div className="stack">
            <label className="switch">
              <span>Série d'échauffement (ÉCH., exclue des statistiques)</span>
              <input
                type="checkbox"
                checked={setMenuFor.isWarmup}
                onChange={(e) => {
                  void patchRow('workout_sets', setMenuFor.id, { isWarmup: e.target.checked });
                  setSetMenuFor({ ...setMenuFor, isWarmup: e.target.checked });
                }}
              />
            </label>
            <div className="field">
              <span className="field-label">Ressenti de la série (RPE 1–10)</span>
              <NumberInput
                value={setMenuFor.rpe}
                onChange={(v) => {
                  void patchRow('workout_sets', setMenuFor.id, { rpe: v });
                  setSetMenuFor({ ...setMenuFor, rpe: v });
                }}
                ariaLabel="RPE de la série"
              />
            </div>
            <button
              type="button"
              className="btn danger block"
              onClick={() => {
                void removeRow('workout_sets', setMenuFor.id);
                setSetMenuFor(null);
              }}
            >
              <Trash2 size={18} aria-hidden /> Supprimer la série
            </button>
          </div>
        )}
      </Sheet>
    </Card>
  );
}

/** Un exercice est terminé quand il a des séries et qu'elles sont toutes validées. */
function isEntryDone(entry: SessionEntry): boolean {
  return entry.sets.length > 0 && entry.sets.every((set) => set.completed);
}

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/** Chrono de séance isolé dans son propre composant : seul lui se redessine chaque seconde. */
const ElapsedClock = memo(function ElapsedClock({ startedAt }: { startedAt: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  if (!startedAt) return <span>—</span>;
  const label = formatElapsed(now - new Date(startedAt).getTime());
  return (
    <span role="timer" aria-label={`Durée de la séance : ${label}`}>
      {label}
    </span>
  );
});

/** Carte « Ensuite » : l'exercice qui suit l'exercice en cours. */
function NextUp({ entry }: { entry: SessionEntry | null }) {
  return (
    <section className="next-up" aria-label="Ensuite">
      <span className="list-icon info" aria-hidden>
        <ChevronRight size={20} />
      </span>
      <div className="grow">
        <p className="next-up-label">Ensuite</p>
        <p className="next-up-title">{entry ? entry.exercise.name : 'Dernier exercice de la séance'}</p>
        {entry && (
          <p className="small secondary">
            {entry.sets.length} série{entry.sets.length > 1 ? 's' : ''} · {MUSCLE_GROUP_LABELS[entry.exercise.muscleGroup]}
          </p>
        )}
      </div>
    </section>
  );
}

function elapsedMinutes(workout: LocalRow<'workouts'>): number | null {
  if (!workout.startedAt) return null;
  return Math.max(1, Math.round((Date.now() - new Date(workout.startedAt).getTime()) / 60_000));
}

export default function WorkoutPage() {
  const { id } = useParams();
  const workout = useRow('workouts', id);
  const index = useTraining();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [picker, setPicker] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [templating, setTemplating] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  /** Choix demandé à la fin quand des séries remplies ne sont pas cochées : valider, supprimer ou annuler (null). */
  const [filledPrompt, setFilledPrompt] = useState<{ count: number; resolve: (choice: 'validate' | 'delete' | null) => void } | null>(null);
  const askFilled = (count: number) =>
    new Promise<'validate' | 'delete' | null>((resolve) => setFilledPrompt({ count, resolve }));
  const answerFilled = (choice: 'validate' | 'delete' | null) => {
    filledPrompt?.resolve(choice);
    setFilledPrompt(null);
  };

  const entries = useMemo(() => (index && id ? (index.byWorkout.get(id) ?? []) : []), [index, id]);
  const inProgressStatus = workout?.status === 'in_progress';

  // La séance en cours est un écran plein (sans dégradé ni verre en fond).
  useEffect(() => {
    if (!inProgressStatus) return;
    document.body.classList.add('solid-screen');
    return () => document.body.classList.remove('solid-screen');
  }, [inProgressStatus]);

  if (workout === undefined || !index) return <Loading />;
  if (workout === null) {
    return (
      <Page title="Séance introuvable" back="/entrainement">
        <Empty title="Cette séance n'existe plus">Elle a peut-être été supprimée sur un autre appareil.</Empty>
      </Page>
    );
  }

  const inProgress = workout.status === 'in_progress';
  const metrics = workoutMetrics(index, workout.id);
  const records = inProgress ? [] : recordsOfWorkout(index, workout.id);
  const volume = formatVolume(metrics.volume);
  const totalSets = entries.reduce((n, e) => n + e.sets.length, 0);
  const doneSets = entries.reduce((n, e) => n + e.sets.filter((set) => set.completed).length, 0);
  const progress = totalSets ? Math.round((doneSets / totalSets) * 100) : 0;
  const doneCount = entries.filter(isEntryDone).length;
  const firstOpen = entries.findIndex((e) => !isEntryDone(e));
  const currentIndex = firstOpen === -1 ? entries.length - 1 : firstOpen;

  const remove = async () => {
    if (await confirm({ title: 'Supprimer cette séance ?', message: 'Les exercices et séries enregistrés seront supprimés.', confirmLabel: 'Supprimer', danger: true })) {
      await removeRow('workouts', workout.id);
      restTimer.stop();
      toast('Séance supprimée.');
      navigate('/entrainement', { replace: true });
    }
  };

  const duplicate = async () => {
    const newId = await duplicateWorkout(workout.id);
    if (newId) {
      toast('Séance dupliquée pour aujourd’hui.');
      navigate(`/entrainement/seance/${newId}`);
    }
  };

  const blocks = entries.map((entry, i) => (
    <div key={entry.item.id} className="stack">
      <ExerciseBlock
        entry={entry}
        previous={previousEntry(index, entry.exercise.id, workout)}
        defaultRest={settings.restTimerSec}
        isFirst={i === 0}
        isLast={i === entries.length - 1}
        onMove={(direction) => void moveExercise(entries, i, direction)}
        editable
        inProgress={inProgress}
        live={inProgress && i === currentIndex}
        recent={Object.fromEntries(
          COLUMNS[entry.exercise.trackingMode].map(({ field }) => [field, recentValues(index, entry.exercise.id, field, workout)]),
        )}
      />
      {inProgress && i === currentIndex && <NextUp entry={entries[i + 1] ?? null} />}
    </div>
  ));

  const addExercise = (
    <button type="button" className="btn block" onClick={() => setPicker(true)}>
      <Plus size={18} aria-hidden />
      Ajouter un exercice
    </button>
  );

  const sheets = (
    <>
      <ExercisePicker open={picker} onClose={() => setPicker(false)} onPick={(exerciseId) => void addExerciseToWorkout(workout.id, exerciseId)} />

      <Sheet open={finishing} onClose={() => setFinishing(false)} title="Terminer la séance">
        <EntityForm
          fields={[
            { name: 'durationMin', label: 'Durée', type: 'number', unit: 'min', integer: true },
            { name: 'rpe', label: 'Difficulté globale (RPE 1–10)', type: 'number' },
            { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Sensations, douleurs, ce qu’il faudra ajuster…' },
          ]}
          initial={{ durationMin: workout.durationMin ?? elapsedMinutes(workout), rpe: workout.rpe, notes: workout.notes }}
          submitLabel="Terminer"
          onCancel={() => setFinishing(false)}
          onSubmit={async (values) => {
            // Séries vides non cochées : supprimées sans demander. Séries remplies non cochées : on demande.
            const filled = countUncheckedFilled(entries);
            let uncheckedFilled: 'validate' | 'delete' = 'delete';
            if (filled > 0) {
              const choice = await askFilled(filled);
              if (!choice) return; // Annulé : on reste dans la séance.
              uncheckedFilled = choice;
            }
            await finishWorkout(workout, entries, {
              durationMin: (values.durationMin as number | null) ?? null,
              rpe: (values.rpe as number | null) ?? null,
              notes: (values.notes as string) ?? '',
              uncheckedFilled,
            });
            restTimer.stop();
            setFinishing(false);
            toast('Séance enregistrée.');
          }}
        >
          {() => (
            <p className="small muted">
              Les séries vides non cochées seront retirées. Les statistiques ne prennent en compte que les séries cochées hors échauffement.
            </p>
          )}
        </EntityForm>
      </Sheet>

      <Sheet
        open={filledPrompt !== null}
        onClose={() => answerFilled(null)}
        title={
          filledPrompt
            ? filledPrompt.count > 1
              ? `${filledPrompt.count} séries remplies ne sont pas cochées.`
              : '1 série remplie n’est pas cochée.'
            : ''
        }
      >
        <div className="stack">
          <p className="secondary">
            Les valider les compte dans vos statistiques. Les supprimer les retire de la séance, comme les séries vides.
          </p>
          <div className="stack tight">
            <button type="button" className="btn primary block" onClick={() => answerFilled('validate')}>
              <Check size={18} aria-hidden /> Les valider
            </button>
            <button type="button" className="btn danger block" onClick={() => answerFilled('delete')}>
              <Trash2 size={18} aria-hidden /> Les supprimer
            </button>
            <button type="button" className="btn subtle block" onClick={() => answerFilled(null)}>
              Annuler
            </button>
          </div>
        </div>
      </Sheet>

      <Sheet open={editing} onClose={() => setEditing(false)} title="Informations de la séance">
        <EntityForm
          fields={[
            { name: 'name', label: 'Nom', type: 'text', required: true, full: true },
            { name: 'category', label: 'Catégorie', type: 'select', required: true, options: WORKOUT_CATEGORIES.map((value) => ({ value, label: WORKOUT_CATEGORY_LABELS[value] })) },
            { name: 'date', label: 'Date', type: 'date', required: true },
            { name: 'durationMin', label: 'Durée', type: 'number', unit: 'min', integer: true, visible: () => !inProgress },
            { name: 'rpe', label: 'Difficulté (RPE 1–10)', type: 'number', visible: () => !inProgress },
            { name: 'notes', label: 'Notes', type: 'textarea' },
          ]}
          initial={{ ...workout }}
          onCancel={() => setEditing(false)}
          onSubmit={async (values) => {
            await saveRow('workouts', { ...workout, ...values } as LocalRow<'workouts'>);
            setEditing(false);
          }}
        />
      </Sheet>

      <Sheet open={templating} onClose={() => setTemplating(false)} title="Enregistrer comme modèle">
        <EntityForm
          fields={[{ name: 'name', label: 'Nom du modèle', type: 'text', required: true, full: true }]}
          initial={{ name: workout.name }}
          onCancel={() => setTemplating(false)}
          submitLabel="Créer le modèle"
          onSubmit={async (values) => {
            if (entries.length === 0) throw new Error('Ajoutez au moins un exercice avant de créer un modèle.');
            const templateId = await saveAsTemplate(workout, entries, String(values.name));
            setTemplating(false);
            toast('Modèle créé.', { action: { label: 'Voir', run: () => navigate(`/entrainement/modele/${templateId}`) } });
          }}
        />
      </Sheet>
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Séance">
        <div className="stack tight">
          <button type="button" className="btn block" onClick={() => { setMenuOpen(false); setEditing(true); }}>
            <Pencil size={18} aria-hidden /> Modifier les informations
          </button>
          <button type="button" className="btn block" onClick={() => { setMenuOpen(false); setTemplating(true); }}>
            <Save size={18} aria-hidden /> Enregistrer comme modèle
          </button>
          <button type="button" className="btn danger block" onClick={() => { setMenuOpen(false); void remove(); }}>
            <Trash2 size={18} aria-hidden /> Supprimer la séance
          </button>
        </div>
      </Sheet>
    </>
  );

  if (inProgress) {
    return (
      <div className="page workout-live">
        {/* Retour : la séance reste en cours (enregistrée au fil de l'eau) et se reprend depuis l'accueil ou Musculation. */}
        <header className="workout-header">
          <BackButton fallback="/entrainement" />
          <div className="workout-title">
            <h1 tabIndex={-1}>{workout.name}</h1>
            <p className="workout-meta num">
              <ElapsedClock startedAt={workout.startedAt} />
              <span aria-label={`${progress} % des séries validées`}>{progress} %</span>
            </p>
          </div>
          <button type="button" className="btn icon md workout-menu" aria-label="Menu de la séance" onClick={() => setMenuOpen(true)}>
            <Menu size={20} aria-hidden />
          </button>
          <button type="button" className="btn primary sm workout-finish" aria-label="Terminer la séance" onClick={() => setFinishing(true)}>
            Terminer
          </button>
        </header>

        {entries.length > 0 && (
          <div className="segments" role="progressbar" aria-label="Exercices terminés" aria-valuemin={0} aria-valuemax={entries.length} aria-valuenow={doneCount}>
            {entries.map((entry, i) => (
              <span key={entry.item.id} className={isEntryDone(entry) ? 'done' : i === currentIndex ? 'current' : ''} />
            ))}
          </div>
        )}

        {blocks}

        {entries.length === 0 && (
          <Empty title="Séance vide">Ajoutez un premier exercice pour commencer à enregistrer vos séries.</Empty>
        )}

        {addExercise}
        {sheets}
      </div>
    );
  }

  return (
    <Page
      title={workout.name}
      back="/entrainement"
      subtitle={
        <>
          {formatRelativeDay(workout.date)} · {WORKOUT_CATEGORY_LABELS[workout.category]}
          {metrics.durationMin != null ? ` · ${formatNumber(metrics.durationMin, 0)} min` : ''}
        </>
      }
      actions={
        <>
          <button type="button" className="btn icon" aria-label="Modifier les informations" onClick={() => setEditing(true)}>
            <Pencil size={18} aria-hidden />
          </button>
          <button type="button" className="btn icon" aria-label="Refaire cette séance aujourd'hui" title="Dupliquer" onClick={() => void duplicate()}>
            <Copy size={18} aria-hidden />
          </button>
          <button type="button" className="btn icon" aria-label="Enregistrer comme modèle" title="Enregistrer comme modèle" onClick={() => setTemplating(true)}>
            <Save size={18} aria-hidden />
          </button>
          <button type="button" className="btn icon" aria-label="Supprimer la séance" onClick={() => void remove()}>
            <Trash2 size={18} aria-hidden />
          </button>
        </>
      }
    >
      <p className="done-banner">
        <Flag size={16} aria-hidden /> Terminé
      </p>
      <Card>
        <StatGroup columns={3}>
          <div className="card stat">
            <span className="stat-label">Volume</span>
            <span className="stat-value num">
              {volume.value}
              <span className="unit">{volume.unit}</span>
            </span>
          </div>
          <div className="card stat">
            <span className="stat-label">Séries validées</span>
            <span className="stat-value num">{metrics.setCount}</span>
          </div>
          <div className="card stat">
            <span className="stat-label">Exercices</span>
            <span className="stat-value num">{metrics.exerciseCount}</span>
          </div>
        </StatGroup>
      </Card>

      {records.length > 0 && (
        <Card title="Records battus" action={<Trophy size={20} aria-hidden className="icon-good" />}>
          <div className="stack tight">
            {records.map((r) => (
              <div key={`${r.exerciseId}-${r.type}`} className="kv">
                <span>
                  {r.exerciseName} · {RECORD_LABELS[r.type]}
                </span>
                <span>
                  <strong>
                    {r.type === 'duration' ? formatClock(r.value) : formatNumber(r.value, 1)} {r.type === 'duration' ? '' : RECORD_UNITS[r.type]}
                  </strong>
                  {r.previous != null && (
                    <span className="secondary small"> (avant : {r.type === 'duration' ? formatClock(r.previous) : formatNumber(r.previous, 1)})</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {blocks}

      {entries.length === 0 && <Empty title="Séance vide">Aucun exercice n’a été enregistré.</Empty>}

      {addExercise}

      {workout.notes && (
        <Card title="Notes">
          <p className="secondary" style={{ whiteSpace: 'pre-wrap' }}>
            {workout.notes}
          </p>
        </Card>
      )}
      {sheets}
    </Page>
  );
}
