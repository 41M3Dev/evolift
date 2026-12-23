import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { CalendarClock, Dumbbell, GitCompareArrows, Layers, Play, Plus, Search, Trophy } from 'lucide-react';
import {
  EQUIPMENT_LABELS,
  MUSCLE_GROUP_LABELS,
  WORKOUT_CATEGORIES,
  WORKOUT_CATEGORY_LABELS,
  type WorkoutCategory,
} from '@korvyxa/shared';
import { EntityForm } from '../../components/EntityForm.tsx';
import { Card, Chips, Delta, Empty, Field, Loading, Page, Sheet, useSessionState, useTabParam } from '../../components/ui.tsx';
import type { LocalRow } from '../../db/db.ts';
import { useRows, useTraining } from '../../db/hooks.ts';
import { saveRow } from '../../db/repo.ts';
import {
  RECORD_LABELS,
  RECORD_UNITS,
  TREND_LABELS,
  allExerciseTrends,
  allRecords,
  compareWorkouts,
  workoutMetrics,
  type TrainingIndex,
} from '../../domain/training.ts';
import { formatRelativeDay, today } from '../../lib/dates.ts';
import { formatClock, formatNumber, formatPercent, formatVolume } from '../../lib/format.ts';
import { ExerciseFormSheet, GROUP_FILTERS, filterExercises } from './ExercisePicker.tsx';
import { startWorkout } from './actions.ts';

const TABS = [
  { value: 'historique', label: 'Historique' },
  { value: 'programmes', label: 'Programmes' },
  { value: 'exercices', label: 'Exercices' },
  { value: 'progression', label: 'Progression' },
] as const;

const CATEGORY_OPTIONS = WORKOUT_CATEGORIES.map((value) => ({ value, label: WORKOUT_CATEGORY_LABELS[value] }));

function StartSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const templates = useRows('workout_templates');
  const programs = useRows('programs');
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const start = async (options: Parameters<typeof startWorkout>[0]) => {
    if (busy) return;
    setBusy(true);
    try {
      const id = await startWorkout(options);
      onClose();
      navigate(`/entrainement/seance/${id}`);
    } finally {
      setBusy(false);
    }
  };

  const programName = new Map((programs ?? []).map((p) => [p.id, p.name]));
  const sorted = [...(templates ?? [])].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'fr'));

  return (
    <Sheet open={open} onClose={onClose} title="Démarrer une séance">
      <div className="stack">
        {sorted.length > 0 && (
          <>
            <h3>Depuis un modèle</h3>
            <div className="card flush">
              <div className="list">
                {sorted.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="list-item"
                    disabled={busy}
                    onClick={() => void start({ name: t.name, category: t.category, templateId: t.id })}
                  >
                    <span className="list-icon accent">
                      <Play size={18} aria-hidden />
                    </span>
                    <span className="list-item-main">
                      <span className="list-item-title">{t.name}</span>
                      <span className="list-item-sub">
                        {WORKOUT_CATEGORY_LABELS[t.category]}
                        {t.programId && programName.get(t.programId) ? ` · ${programName.get(t.programId)}` : ''}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <h3>Séance libre</h3>
          </>
        )}
        <EntityForm
          fields={[
            { name: 'name', label: 'Nom', type: 'text', required: true, full: true },
            { name: 'category', label: 'Catégorie', type: 'select', required: true, options: CATEGORY_OPTIONS },
            { name: 'date', label: 'Date', type: 'date', required: true, hint: 'Une date passée permet de saisir une séance a posteriori.' },
          ]}
          initial={{ name: 'Séance', category: 'mixed', date: today() }}
          submitLabel="Démarrer"
          onSubmit={(values) =>
            start({ name: String(values.name), category: values.category as WorkoutCategory, date: String(values.date) })
          }
        />
      </div>
    </Sheet>
  );
}

function CompareSheet({ open, onClose, index }: { open: boolean; onClose: () => void; index: TrainingIndex }) {
  const completed = [...index.completed].reverse();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  useEffect(() => {
    if (open && completed.length >= 2) {
      setB(completed[0]!.id);
      // Référence par défaut : la séance précédente portant le même nom, sinon celle d'avant.
      setA((completed.find((w, i) => i > 0 && w.name === completed[0]!.name) ?? completed[1]!).id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const rows = a && b && a !== b ? compareWorkouts(index, a, b) : [];
  const label = (w: LocalRow<'workouts'>) => `${w.name} · ${formatRelativeDay(w.date)}`;
  const score = (value: number | null, mode: string) =>
    value == null ? '—' : mode === 'duration' ? formatClock(value) : formatNumber(value, 1);
  return (
    <Sheet open={open} onClose={onClose} title="Comparer deux séances" wide>
      {completed.length < 2 ? (
        <Empty compact title="Pas assez de séances">Il faut au moins deux séances terminées.</Empty>
      ) : (
        <div className="stack">
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Référence (A)</span>
              <select className="select" value={a} onChange={(e) => setA(e.target.value)}>
                {completed.map((w) => (
                  <option key={w.id} value={w.id}>
                    {label(w)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Comparée (B)</span>
              <select className="select" value={b} onChange={(e) => setB(e.target.value)}>
                {completed.map((w) => (
                  <option key={w.id} value={w.id}>
                    {label(w)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {a === b ? (
            <p className="muted small">Choisissez deux séances différentes.</p>
          ) : (
            <>
              <div className="grid two">
                {[a, b].map((id, i) => {
                  const m = workoutMetrics(index, id);
                  const v = formatVolume(m.volume);
                  return (
                    <div key={id} className="card stat">
                      <span className="stat-label">Volume {i === 0 ? 'A' : 'B'}</span>
                      <span className="stat-value num">
                        {v.value}
                        <span className="unit">{v.unit}</span>
                      </span>
                      <span className="stat-foot">{m.setCount} séries</span>
                    </div>
                  );
                })}
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Exercice</th>
                      <th scope="col">A</th>
                      <th scope="col">B</th>
                      <th scope="col">Écart</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.exercise.id}>
                        <td>{r.exercise.name}</td>
                        <td>{score(r.scoreA, r.exercise.trackingMode)}</td>
                        <td>{score(r.scoreB, r.exercise.trackingMode)}</td>
                        <td>{r.change == null ? '—' : <Delta value={r.change * 100} digits={1} unit="%" goodWhen="up" />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="small muted">
                Score comparé : 1RM estimé (formule d'Epley) pour les exercices charge × répétitions, sinon meilleure série
                (répétitions, durée ou charge selon l'exercice).
              </p>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

/**
 * Filtre « Programme » de l'historique : une séance est rattachée à sa séance type (`templateId`), elle-même rangée
 * dans un programme. Valeurs : `all`, `program:<id>`, `loose` (séance type hors programme), `none` (sans modèle).
 */
type ProgramFilter = 'all' | 'loose' | 'none' | `program:${string}`;

function programFilterOf(
  workout: LocalRow<'workouts'>,
  templateProgram: Map<string, string | null>,
  programIds: Set<string>,
): Exclude<ProgramFilter, 'all'> {
  // Séance type supprimée depuis : la séance n'a plus de modèle.
  if (!workout.templateId || !templateProgram.has(workout.templateId)) return 'none';
  const programId = templateProgram.get(workout.templateId);
  return programId && programIds.has(programId) ? `program:${programId}` : 'loose';
}

function HistoryTab({ index }: { index: TrainingIndex }) {
  const [category, setCategory] = useSessionState<'all' | WorkoutCategory>('musculation.historique.categorie', 'all');
  const [query, setQuery] = useSessionState('musculation.historique.recherche', '');
  const [storedProgram, setProgram] = useSessionState<ProgramFilter>('musculation.historique.programme', 'all');
  const programs = useRows('programs');
  const templates = useRows('workout_templates');
  const [limit, setLimit] = useState(30);
  const [comparing, setComparing] = useState(false);
  const inProgress = [...index.workoutById.values()].filter((w) => w.status === 'in_progress');
  const q = query.trim().toLowerCase();

  const programIds = new Set((programs ?? []).map((p) => p.id));
  const templateProgram = new Map((templates ?? []).map((t) => [t.id, t.programId ?? null] as const));
  const hasLoose = (templates ?? []).some((t) => !t.programId || !programIds.has(t.programId));
  const programOptions: Array<{ value: ProgramFilter; label: string }> = [
    { value: 'all', label: 'Tous les programmes' },
    ...[...(programs ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
      .map((p) => ({ value: `program:${p.id}` as ProgramFilter, label: p.name })),
    ...(hasLoose ? [{ value: 'loose' as ProgramFilter, label: 'Séances types hors programme' }] : []),
    { value: 'none', label: 'Sans modèle' },
  ];
  // Programme supprimé depuis la dernière visite : retour à « Tous ».
  const program = programs && templates && !programOptions.some((o) => o.value === storedProgram) ? 'all' : storedProgram;
  const filtersActive = category !== 'all' || q !== '' || program !== 'all';
  const resetFilters = () => {
    setCategory('all');
    setQuery('');
    setProgram('all');
  };

  const list = [...index.completed]
    .reverse()
    .filter(
      (w) =>
        (category === 'all' || w.category === category) &&
        (program === 'all' || programFilterOf(w, templateProgram, programIds) === program) &&
        (!q || w.name.toLowerCase().includes(q) || w.notes.toLowerCase().includes(q)),
    );

  return (
    <div className="stack">
      {inProgress.map((w) => (
        <Link key={w.id} to={`/entrainement/seance/${w.id}`} className="banner warn">
          <Play size={18} aria-hidden />
          <span>
            <strong>{w.name}</strong> en cours ({formatRelativeDay(w.date)}). Reprendre
          </span>
        </Link>
      ))}
      <div className="row tight field-row">
        <div className="input-unit grow">
          <input type="search" className="input" placeholder="Rechercher" aria-label="Rechercher une séance" value={query} onChange={(e) => setQuery(e.target.value)} />
          <span className="unit" aria-hidden>
            <Search size={16} />
          </span>
        </div>
        <button type="button" className="btn subtle icon" aria-label="Comparer deux séances" title="Comparer" onClick={() => setComparing(true)}>
          <GitCompareArrows size={18} aria-hidden />
        </button>
      </div>
      <Chips
        label="Catégorie"
        options={[{ value: 'all', label: 'Toutes' }, ...CATEGORY_OPTIONS]}
        value={category}
        onChange={(v) => setCategory(v as 'all' | WorkoutCategory)}
      />
      <div className="row tight history-program">
        <Field label="Programme" className="grow">
          {({ id }) => (
            <select id={id} className="select" value={program} onChange={(e) => setProgram(e.target.value as ProgramFilter)}>
              {programOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        {filtersActive && (
          <button type="button" className="btn ghost" onClick={resetFilters}>
            Réinitialiser
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <Empty
          icon={Dumbbell}
          title={index.completed.length ? 'Aucune séance ne correspond' : 'Aucune séance enregistrée'}
          action={
            index.completed.length > 0 && filtersActive ? (
              <button type="button" className="btn subtle" onClick={resetFilters}>
                Réinitialiser les filtres
              </button>
            ) : undefined
          }
        >
          {index.completed.length ? 'Modifiez la recherche ou les filtres.' : 'Démarrez votre première séance avec le bouton ci-dessus.'}
        </Empty>
      ) : (
        <div className="card flush">
          <div className="list">
            {list.slice(0, limit).map((w) => {
              const m = workoutMetrics(index, w.id);
              const v = formatVolume(m.volume);
              return (
                <Link key={w.id} to={`/entrainement/seance/${w.id}`} className="list-item">
                  <span className="list-icon good">
                    <Dumbbell size={18} aria-hidden />
                  </span>
                  <span className="list-item-main">
                    <span className="list-item-title">{w.name}</span>
                    <span className="list-item-sub">
                      {formatRelativeDay(w.date)} · {m.exerciseCount} exercices · {m.setCount} séries
                    </span>
                  </span>
                  <span className="list-item-end">
                    <strong>
                      {v.value} {v.unit}
                    </strong>
                    <br />
                    <span className="small muted">{m.durationMin != null ? `${formatNumber(m.durationMin, 0)} min` : ''}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      )}
      {list.length > limit && (
        <button type="button" className="btn subtle" onClick={() => setLimit((l) => l + 30)}>
          Afficher plus
        </button>
      )}
      <CompareSheet open={comparing} onClose={() => setComparing(false)} index={index} />
    </div>
  );
}

function ProgramsTab() {
  const programs = useRows('programs');
  const templates = useRows('workout_templates');
  const templateExercises = useRows('template_exercises');
  const navigate = useNavigate();
  const [editing, setEditing] = useState<LocalRow<'programs'> | 'new' | null>(null);
  if (!programs || !templates || !templateExercises) return <Loading />;

  const counts = new Map<string, number>();
  for (const te of templateExercises) counts.set(te.templateId, (counts.get(te.templateId) ?? 0) + 1);
  const groups: Array<{ program: LocalRow<'programs'> | null; items: LocalRow<'workout_templates'>[] }> = [
    ...[...programs]
      .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name, 'fr'))
      .map((program) => ({ program, items: templates.filter((t) => t.programId === program.id) })),
    { program: null, items: templates.filter((t) => !t.programId || !programs.some((p) => p.id === t.programId)) },
  ];

  const newTemplate = async (programId: string | null) => {
    const row = await saveRow('workout_templates', { name: 'Nouvelle séance type', category: 'mixed', programId });
    navigate(`/entrainement/modele/${row.id}`);
  };

  return (
    <div className="stack">
      <div className="btn-group">
        <button type="button" className="btn subtle" onClick={() => setEditing('new')}>
          <Plus size={18} aria-hidden /> Programme
        </button>
        <button type="button" className="btn subtle" onClick={() => void newTemplate(null)}>
          <Plus size={18} aria-hidden /> Séance type
        </button>
      </div>
      {programs.length === 0 && templates.length === 0 && (
        <Empty icon={Layers} title="Aucun programme">
          Un programme regroupe des séances types (par ex. « Haut A », « Bas B »). Démarrer une séance depuis un modèle
          pré-remplit les exercices et vos dernières charges.
        </Empty>
      )}
      {groups.map(({ program, items }) =>
        program === null && items.length === 0 ? null : (
          <Card
            key={program?.id ?? 'none'}
            title={program ? program.name : 'Séances types sans programme'}
            subtitle={program ? (program.isActive ? 'Programme actif' : program.description || undefined) : undefined}
            action={
              program && (
                <button type="button" className="btn ghost sm" onClick={() => setEditing(program)}>
                  Modifier
                </button>
              )
            }
            flush
          >
            <div className="list">
              {items
                .sort((a, b) => a.position - b.position)
                .map((t) => (
                  <Link key={t.id} to={`/entrainement/modele/${t.id}`} className="list-item">
                    <span className="list-icon info">
                      <CalendarClock size={18} aria-hidden />
                    </span>
                    <span className="list-item-main">
                      <span className="list-item-title">{t.name}</span>
                      <span className="list-item-sub">
                        {WORKOUT_CATEGORY_LABELS[t.category]} · {counts.get(t.id) ?? 0} exercices
                      </span>
                    </span>
                  </Link>
                ))}
              {program && (
                <button type="button" className="list-item" onClick={() => void newTemplate(program.id)}>
                  <span className="list-icon">
                    <Plus size={18} aria-hidden />
                  </span>
                  <span className="list-item-main secondary">Ajouter une séance type</span>
                </button>
              )}
            </div>
          </Card>
        ),
      )}
      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nouveau programme' : 'Programme'}>
        {editing !== null && (
          <EntityForm
            fields={[
              { name: 'name', label: 'Nom', type: 'text', required: true, full: true },
              { name: 'description', label: 'Description', type: 'textarea' },
              { name: 'isActive', label: 'Programme actif', type: 'switch' },
            ]}
            initial={editing === 'new' ? { name: '', description: '', isActive: programs.length === 0 } : { ...editing }}
            onCancel={() => setEditing(null)}
            onDelete={
              editing === 'new'
                ? undefined
                : async () => {
                    const { removeRow } = await import('../../db/repo.ts');
                    await removeRow('programs', editing.id);
                    setEditing(null);
                  }
            }
            onSubmit={async (values) => {
              await saveRow('programs', { ...(editing === 'new' ? {} : editing), ...values } as LocalRow<'programs'>);
              setEditing(null);
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function ExercisesTab({ index }: { index: TrainingIndex }) {
  const exercises = useRows('exercises');
  const [query, setQuery] = useSessionState('musculation.exercices.recherche', '');
  const [group, setGroup] = useSessionState('musculation.exercices.groupe', 'all');
  const [showArchived, setShowArchived] = useSessionState('musculation.exercices.archives', false);
  const [creating, setCreating] = useState(false);
  const list = useMemo(() => filterExercises(exercises ?? [], query, group, showArchived), [exercises, query, group, showArchived]);
  if (!exercises) return <Loading />;
  return (
    <div className="stack">
      <div className="row tight field-row">
        <div className="input-unit grow">
          <input type="search" className="input" placeholder="Rechercher un exercice" aria-label="Rechercher un exercice" value={query} onChange={(e) => setQuery(e.target.value)} />
          <span className="unit" aria-hidden>
            <Search size={16} />
          </span>
        </div>
        <button type="button" className="btn subtle icon" aria-label="Créer un exercice" onClick={() => setCreating(true)}>
          <Plus size={18} aria-hidden />
        </button>
      </div>
      <Chips label="Groupe musculaire" options={GROUP_FILTERS} value={group} onChange={setGroup} />
      <label className="switch">
        <span className="small secondary">Afficher les exercices archivés</span>
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
      </label>
      <div className="card flush">
        <div className="list">
          {list.map((e) => {
            const sessions = index.byExercise.get(e.id)?.length ?? 0;
            return (
              <Link key={e.id} to={`/entrainement/exercice/${e.id}`} className="list-item">
                <span className="list-item-main">
                  <span className="list-item-title">
                    {e.name} {e.archived && <span className="badge">Archivé</span>}
                  </span>
                  <span className="list-item-sub">
                    {MUSCLE_GROUP_LABELS[e.muscleGroup]} · {EQUIPMENT_LABELS[e.equipment]}
                  </span>
                </span>
                <span className="list-item-end small muted">{sessions ? `${sessions} séance${sessions > 1 ? 's' : ''}` : ''}</span>
              </Link>
            );
          })}
          {list.length === 0 && <Empty compact title="Aucun exercice" />}
        </div>
      </div>
      <ExerciseFormSheet open={creating} onClose={() => setCreating(false)} defaults={{ name: query.trim() }} />
    </div>
  );
}

function ProgressionTab({ index }: { index: TrainingIndex }) {
  const trends = allExerciseTrends(index);
  const records = allRecords(index).slice(0, 12);
  const groups = (['progress', 'plateau', 'regress', 'insufficient'] as const).map((trend) => ({
    trend,
    items: trends.filter((t) => t.trend === trend),
  }));
  if (index.completed.length === 0) {
    return (
      <Empty icon={Trophy} title="Rien à analyser pour l'instant">
        Les progressions, stagnations et records apparaîtront après vos premières séances.
      </Empty>
    );
  }
  const fmt = (value: number | null, key: string) => (value == null ? '—' : key === 'duration' ? formatClock(value) : formatNumber(value, 1));
  return (
    <div className="stack">
      <Card title="Derniers records battus" subtitle="Comparés à votre meilleure performance précédente sur le même exercice.">
        {records.length === 0 ? (
          <p className="small muted">Aucun record battu pour l'instant : la première séance d'un exercice sert de référence.</p>
        ) : (
          <div>
            {records.map((r, i) => (
              <div key={i} className="kv">
                <span>
                  <Link to={`/entrainement/exercice/${r.exerciseId}`}>{r.exerciseName}</Link>
                  <br />
                  <span className="small muted">
                    {RECORD_LABELS[r.type]} · {formatRelativeDay(r.date)}
                  </span>
                </span>
                <span>
                  <strong>
                    {fmt(r.value, r.type)} {r.type === 'duration' ? '' : RECORD_UNITS[r.type]}
                  </strong>
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
      <p className="small muted">
        Tendance : moyenne des 3 dernières séances comparée aux 3 précédentes (écart inférieur à 2,5 % = stagnation). Il faut
        au moins 4 séances mesurables par exercice.
      </p>
      {groups.map(({ trend, items }) =>
        items.length === 0 ? null : (
          <Card key={trend} title={`${TREND_LABELS[trend]} (${items.length})`} flush>
            <div className="list">
              {items.map((t) => (
                <Link key={t.exercise.id} to={`/entrainement/exercice/${t.exercise.id}`} className="list-item">
                  <span className="list-item-main">
                    <span className="list-item-title">{t.exercise.name}</span>
                    <span className="list-item-sub">
                      {t.metric.label} : {fmt(t.lastScore, t.metric.key)} {t.metric.key === 'duration' ? '' : t.metric.unit} ·{' '}
                      {t.sessions} séance{t.sessions > 1 ? 's' : ''}
                    </span>
                  </span>
                  <span className="list-item-end">
                    {t.change != null ? <Delta value={t.change * 100} digits={1} unit="%" goodWhen="up" /> : <span className="small muted">{formatPercent(null)}</span>}
                  </span>
                </Link>
              ))}
            </div>
          </Card>
        ),
      )}
    </div>
  );
}

export default function TrainingPage() {
  const index = useTraining();
  const [tab, setTab] = useTabParam([...TABS]);
  const [params, setParams] = useSearchParams();
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (params.get('nouveau') === '1') {
      setStarting(true);
      const copy = new URLSearchParams(params);
      copy.delete('nouveau');
      setParams(copy, { replace: true });
    }
  }, [params, setParams]);

  return (
    <Page
      title="Musculation"
      subtitle={index ? `${index.completed.length} séance${index.completed.length > 1 ? 's' : ''} enregistrée${index.completed.length > 1 ? 's' : ''}` : undefined}
      actions={
        <button type="button" className="btn primary" onClick={() => setStarting(true)}>
          <Play size={18} aria-hidden />
          Démarrer
        </button>
      }
    >
      <div role="tablist" aria-label="Sections musculation" className="tabs">
        {TABS.map((t) => (
          <button key={t.value} type="button" role="tab" className="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
      {!index ? (
        <Loading />
      ) : tab === 'historique' ? (
        <HistoryTab index={index} />
      ) : tab === 'programmes' ? (
        <ProgramsTab />
      ) : tab === 'exercices' ? (
        <ExercisesTab index={index} />
      ) : (
        <ProgressionTab index={index} />
      )}
      <StartSheet
        open={starting}
        onClose={() => setStarting(false)}
      />
    </Page>
  );
}
