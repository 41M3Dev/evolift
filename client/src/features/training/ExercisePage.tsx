import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Archive, Pencil, Trash2 } from 'lucide-react';
import { EQUIPMENT_LABELS, MUSCLE_GROUP_LABELS, TRACKING_MODE_LABELS } from '@korvyxa/shared';
import { ChartCard, SERIES_COLORS, TimeChart, type SeriesDef } from '../../components/charts.tsx';
import { PeriodPicker, usePeriodState } from '../../components/PeriodPicker.tsx';
import { useConfirm, useToast } from '../../components/Toast.tsx';
import { Card, Delta, Empty, Loading, Page } from '../../components/ui.tsx';
import { useRow, useTraining } from '../../db/hooks.ts';
import { RestrictedDeleteError, patchRow, removeRow } from '../../db/repo.ts';
import {
  RECORD_LABELS,
  RECORD_UNITS,
  TREND_LABELS,
  currentRecords,
  entryMetrics,
  exerciseTrend,
  performanceMetric,
  performanceScore,
} from '../../domain/training.ts';
import { formatDayYear, formatRelativeDay } from '../../lib/dates.ts';
import { formatClock, formatNumber } from '../../lib/format.ts';
import { inPeriod } from '../../lib/periods.ts';
import { ExerciseFormSheet } from './ExercisePicker.tsx';
import { describeSet } from './WorkoutPage.tsx';

export default function ExercisePage() {
  const { id } = useParams();
  const exercise = useRow('exercises', id);
  const index = useTraining();
  const period = usePeriodState('6m');
  const [editing, setEditing] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();

  const history = useMemo(() => (index && id ? (index.byExercise.get(id) ?? []) : []), [index, id]);

  if (exercise === undefined || !index) return <Loading />;
  if (exercise === null) {
    return (
      <Page title="Exercice introuvable" back="/entrainement?onglet=exercices">
        <Empty title="Cet exercice n'existe plus" />
      </Page>
    );
  }

  const mode = exercise.trackingMode;
  const metric = performanceMetric(mode);
  const trend = exerciseTrend(history, exercise);
  const records = currentRecords(history);
  const inRange = history.filter((e) => inPeriod(e.workout.date, period.period));
  const fmt = (value: number | null, key: string) => (value == null ? '—' : key === 'duration' ? formatClock(value) : formatNumber(value, 1));

  const scoreData = inRange
    .map((e) => ({ date: e.workout.date, score: performanceScore(e) }))
    .filter((p) => p.score != null);

  const detailSeries: SeriesDef[] = [];
  const detailData = inRange.map((e) => {
    const m = entryMetrics(e);
    return { date: e.workout.date, weight: m.topWeight, reps: m.bestReps, volume: m.volume || null, duration: m.bestDuration };
  });
  if (mode !== 'reps' && mode !== 'duration') detailSeries.push({ key: 'weight', label: 'Charge max', color: SERIES_COLORS[0]! });

  const remove = async () => {
    const ok = await confirm({
      title: `Supprimer « ${exercise.name} » ?`,
      message: history.length
        ? 'Cet exercice figure dans des séances : archivez-le plutôt pour le masquer en gardant votre historique.'
        : 'Il sera retiré de la bibliothèque et des séances types.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await removeRow('exercises', exercise.id);
      toast('Exercice supprimé.');
      navigate('/entrainement?onglet=exercices', { replace: true });
    } catch (error) {
      if (error instanceof RestrictedDeleteError) toast(error.message, { kind: 'error' });
      else throw error;
    }
  };

  return (
    <Page
      title={exercise.name}
      back="/entrainement?onglet=exercices"
      subtitle={`${MUSCLE_GROUP_LABELS[exercise.muscleGroup]} · ${EQUIPMENT_LABELS[exercise.equipment]} · ${TRACKING_MODE_LABELS[mode]}`}
      actions={
        <>
          <button type="button" className="btn ghost icon" aria-label="Modifier l'exercice" onClick={() => setEditing(true)}>
            <Pencil size={18} aria-hidden />
          </button>
          <button
            type="button"
            className="btn ghost icon"
            aria-label={exercise.archived ? 'Désarchiver' : 'Archiver'}
            title={exercise.archived ? 'Désarchiver' : 'Archiver'}
            onClick={() => void patchRow('exercises', exercise.id, { archived: !exercise.archived })}
          >
            <Archive size={18} aria-hidden />
          </button>
          <button type="button" className="btn ghost icon" aria-label="Supprimer l'exercice" onClick={() => void remove()}>
            <Trash2 size={18} aria-hidden />
          </button>
        </>
      }
    >
      {exercise.archived && <div className="banner">Exercice archivé : il n'est plus proposé dans les listes, son historique est conservé.</div>}
      {exercise.notes && <p className="secondary" style={{ whiteSpace: 'pre-wrap' }}>{exercise.notes}</p>}

      {history.length === 0 ? (
        <Empty title="Jamais réalisé">Ajoutez cet exercice à une séance : son historique et ses records apparaîtront ici.</Empty>
      ) : (
        <>
          <div className="card">
            <div className="stat-group auto">
            {records.map((r) => (
              <div key={r.type} className="card stat">
                <span className="stat-label">{RECORD_LABELS[r.type]}</span>
                <span className="stat-value num">
                  {fmt(r.value, r.type)}
                  {r.type !== 'duration' && <span className="unit">{RECORD_UNITS[r.type]}</span>}
                </span>
                <span className="stat-foot">{formatDayYear(r.date)}</span>
              </div>
            ))}
            <div className="card stat">
              <span className="stat-label">Tendance</span>
              <span className="stat-value" style={{ fontSize: '1.125rem' }}>
                {TREND_LABELS[trend.trend]}
              </span>
              <span className="stat-foot">
                {trend.change != null ? <Delta value={trend.change * 100} unit="%" goodWhen="up" label="3 dern. vs 3 préc." /> : `${trend.sessions} séance(s) mesurable(s)`}
              </span>
            </div>
            </div>
          </div>

          <PeriodPicker state={period} />

          <ChartCard
            title={metric.label}
            subtitle={mode === 'weight_reps' ? 'Estimation Epley sur la meilleure série (≤ 15 reps), sinon charge max.' : 'Meilleure série de chaque séance.'}
            empty={scoreData.length === 0}
            table={{
              columns: ['Date', metric.label],
              rows: [...scoreData].reverse().map((p) => [formatDayYear(p.date), fmt(p.score, metric.key)]),
            }}
          >
            <TimeChart
              data={scoreData.map((p) => ({ date: p.date, score: p.score }))}
              series={[{ key: 'score', label: metric.label, color: SERIES_COLORS[0]! }]}
              period={period.period}
              unit={metric.key === 'duration' ? 's' : metric.unit}
              ariaLabel={`Évolution : ${metric.label}`}
            />
          </ChartCard>

          {(mode === 'weight_reps' || mode === 'reps') && (
            <ChartCard
              title="Répétitions de la meilleure série"
              empty={detailData.every((d) => d.reps == null)}
              table={{ columns: ['Date', 'Reps'], rows: [...detailData].reverse().map((d) => [formatDayYear(d.date), d.reps ?? '—']) }}
            >
              <TimeChart
                data={detailData.map((d) => ({ date: d.date, reps: d.reps }))}
                series={[{ key: 'reps', label: 'Répétitions', color: SERIES_COLORS[1]! }]}
                period={period.period}
                unit="reps"
                format={(v) => formatNumber(v, 0)}
                ariaLabel="Évolution des répétitions"
              />
            </ChartCard>
          )}

          {mode === 'weight_reps' && (
            <>
              <ChartCard
                title="Charge maximale"
                empty={detailData.every((d) => d.weight == null)}
                table={{ columns: ['Date', 'kg'], rows: [...detailData].reverse().map((d) => [formatDayYear(d.date), d.weight ?? '—']) }}
              >
                <TimeChart
                  data={detailData.map((d) => ({ date: d.date, weight: d.weight }))}
                  series={detailSeries}
                  period={period.period}
                  unit="kg"
                  ariaLabel="Évolution de la charge maximale"
                />
              </ChartCard>
              <ChartCard
                title="Volume par séance"
                subtitle="Charge × répétitions des séries validées (hors échauffement)."
                empty={detailData.every((d) => d.volume == null)}
                table={{ columns: ['Date', 'kg'], rows: [...detailData].reverse().map((d) => [formatDayYear(d.date), d.volume ?? '—']) }}
              >
                <TimeChart
                  data={detailData.map((d) => ({ date: d.date, volume: d.volume }))}
                  series={[{ key: 'volume', label: 'Volume', color: SERIES_COLORS[2]! }]}
                  period={period.period}
                  unit="kg"
                  fromZero
                  kind="area"
                  format={(v) => formatNumber(v, 0)}
                  ariaLabel="Évolution du volume"
                />
              </ChartCard>
            </>
          )}

          <Card title="Historique" flush>
            <div className="list">
              {[...history].reverse().map((e) => (
                <Link key={e.item.id} to={`/entrainement/seance/${e.workout.id}`} className="list-item">
                  <span className="list-item-main">
                    <span className="list-item-title">{formatRelativeDay(e.workout.date)}</span>
                    <span className="list-item-sub" style={{ whiteSpace: 'normal' }}>
                      {e.workSets.map((s) => describeSet(s, mode)).join(' · ') || 'Aucune série validée'}
                    </span>
                  </span>
                  <span className="list-item-end small muted">{fmt(performanceScore(e), metric.key)}</span>
                </Link>
              ))}
            </div>
          </Card>
        </>
      )}

      <ExerciseFormSheet open={editing} onClose={() => setEditing(false)} exercise={exercise} />
    </Page>
  );
}
