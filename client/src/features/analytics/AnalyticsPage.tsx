import { useMemo } from 'react';
import { Link } from 'react-router';
import { ChartColumn, Check, CircleHelp, Info, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { MUSCLE_GROUP_LABELS, type MuscleGroup } from '@korvyxa/shared';
import { BarsChart, ChartCard, SERIES_COLORS, TimeChart } from '../../components/charts.tsx';
import { PeriodPicker, usePeriodState } from '../../components/PeriodPicker.tsx';
import { Card, Delta, Empty, Loading, Page, useSessionState, useTabParam } from '../../components/ui.tsx';
import { useRows, useTraining } from '../../db/hooks.ts';
import { series as bodySeries } from '../../domain/body.ts';
import { GAP_THRESHOLD_DAYS, comparePeriods, regularity, type AllData, type ComparisonRow } from '../../domain/insights.ts';
import { TREND_LABELS, allExerciseTrends, entryMetrics, performanceScore, workoutMetrics } from '../../domain/training.ts';
import { formatDay, formatDayYear, today } from '../../lib/dates.ts';
import { formatClock, formatDuration, formatNumber, formatPace } from '../../lib/format.ts';
import { bucketFor, bucketStart, bucketsIn, inPeriod, periodLength, previousPeriod, type Period } from '../../lib/periods.ts';
import { groupBy } from '../../lib/stats.ts';

const TABS = [
  { value: 'periodes', label: 'Comparer des périodes' },
  { value: 'entrainement', label: 'Entraînement' },
  { value: 'regularite', label: 'Régularité' },
  { value: 'physique', label: 'Physique vs performance' },
];

function useAllData(): AllData | undefined {
  const training = useTraining();
  const cardio = useRows('cardio_activities');
  const measurements = useRows('body_measurements');
  const meals = useRows('meal_entries');
  const water = useRows('water_logs');
  const recovery = useRows('recovery_logs');
  return useMemo(() => {
    if (!training || !cardio || !measurements || !meals || !water || !recovery) return undefined;
    return { training, cardio, measurements, meals, water, recovery };
  }, [training, cardio, measurements, meals, water, recovery]);
}

function formatValue(row: ComparisonRow, value: number | null): string {
  if (value == null) return '—';
  if (row.format === 'pace') return formatPace(value);
  if (row.format === 'duration') return formatDuration(value * (row.key === 'sleepMin' ? 60 : 1));
  return `${formatNumber(value, row.digits)}${row.unit ? ` ${row.unit}` : ''}`;
}

function PeriodsTab({ data }: { data: AllData }) {
  const current = usePeriodState('30d', 'analyses.periodes');
  const [mode, setMode] = useSessionState<'previous' | 'custom'>('analyses.periodes.reference', 'previous');
  const [other, setOther] = useSessionState<Period>('analyses.periodes.dates', () => previousPeriod(current.period));
  const reference = mode === 'previous' ? previousPeriod(current.period) : other;
  const rows = comparePeriods(data, reference, current.period);
  const groups = groupBy(rows, (r) => r.group);
  return (
    <div className="stack">
      <div className="stack tight">
        <span className="field-label">Période analysée (B)</span>
        <PeriodPicker state={current} />
      </div>
      <div className="stack tight">
        <span className="field-label">Période de référence (A)</span>
        <div className="seg" role="group" aria-label="Période de référence">
          <button type="button" aria-pressed={mode === 'previous'} onClick={() => setMode('previous')}>
            Période précédente
          </button>
          <button type="button" aria-pressed={mode === 'custom'} onClick={() => setMode('custom')}>
            Dates choisies
          </button>
        </div>
        {mode === 'custom' && (
          <div className="row tight">
            <input type="date" className="input" aria-label="Début de la période de référence" value={other.from} max={other.to} onChange={(e) => e.target.value && setOther({ ...other, from: e.target.value })} />
            <input type="date" className="input" aria-label="Fin de la période de référence" value={other.to} min={other.from} onChange={(e) => e.target.value && setOther({ ...other, to: e.target.value })} />
          </div>
        )}
      </div>
      <p className="small muted">
        A : {formatDayYear(reference.from)} → {formatDayYear(reference.to)} ({periodLength(reference)} j) · B : {formatDayYear(current.period.from)} →{' '}
        {formatDayYear(current.period.to)} ({periodLength(current.period)} j). Les moyennes ne portent que sur les jours où la donnée a été saisie ; un
        tiret signifie qu’il n’y a pas de donnée, jamais zéro par défaut.
      </p>
      {[...groups.entries()].map(([group, items]) => (
        <Card key={group} title={group} flush>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Indicateur</th>
                  <th scope="col">A</th>
                  <th scope="col">B</th>
                  <th scope="col">Écart</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.key}>
                    <td>{r.label}</td>
                    <td>{formatValue(r, r.a)}</td>
                    <td>{formatValue(r, r.b)}</td>
                    <td>
                      {r.delta == null ? (
                        '—'
                      ) : r.format === 'pace' ? (
                        <Delta value={r.delta} digits={0} unit="s/km" goodWhen="down" />
                      ) : r.format === 'duration' ? (
                        <Delta value={r.key === 'sleepMin' ? r.delta : r.delta / 60} digits={0} unit="min" goodWhen={r.higherIsBetter ? 'up' : undefined} />
                      ) : (
                        <Delta value={r.delta} digits={r.digits} unit={r.unit} goodWhen={r.higherIsBetter === undefined ? undefined : r.higherIsBetter ? 'up' : 'down'} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
    </div>
  );
}

function TrainingTab({ data }: { data: AllData }) {
  const period = usePeriodState('3m', 'analyses.entrainement');
  const index = data.training;
  const workouts = index.completed.filter((w) => inPeriod(w.date, period.period));
  const bucket = bucketFor(period.period);
  const buckets = bucketsIn(period.period, bucket);
  const perBucket = new Map(buckets.map((b) => [b, { volume: 0, sessions: 0, sets: 0 }]));
  const perGroup = new Map<MuscleGroup, { sets: number; volume: number }>();
  for (const w of workouts) {
    const m = workoutMetrics(index, w.id);
    const slot = perBucket.get(bucketStart(w.date, bucket));
    if (slot) {
      slot.volume += m.volume;
      slot.sessions += 1;
      slot.sets += m.setCount;
    }
    for (const entry of index.byWorkout.get(w.id) ?? []) {
      const em = entryMetrics(entry);
      const g = perGroup.get(entry.exercise.muscleGroup) ?? { sets: 0, volume: 0 };
      g.sets += em.setCount;
      g.volume += em.volume;
      perGroup.set(entry.exercise.muscleGroup, g);
    }
  }
  const bucketLabel = bucket === 'day' ? 'jour' : bucket === 'week' ? 'semaine' : 'mois';
  const barData = buckets.map((b) => ({ label: formatDay(b), volume: Math.round(perBucket.get(b)!.volume), sessions: perBucket.get(b)!.sessions, sets: perBucket.get(b)!.sets }));
  const groups = [...perGroup.entries()].sort((a, b) => b[1].sets - a[1].sets);
  const maxSets = Math.max(1, ...groups.map(([, g]) => g.sets));
  const trends = allExerciseTrends(index);
  const counts = { progress: 0, plateau: 0, regress: 0, insufficient: 0 };
  for (const t of trends) counts[t.trend] += 1;

  if (index.completed.length === 0) return <Empty icon={ChartColumn} title="Aucune séance terminée">Les analyses d’entraînement apparaîtront après vos premières séances.</Empty>;
  return (
    <div className="stack">
      <PeriodPicker state={period} />
      <ChartCard
        title={`Volume soulevé par ${bucketLabel}`}
        subtitle="Somme charge × répétitions des séries validées, hors échauffement. Les exercices au poids du corps n’y contribuent pas."
        empty={workouts.length === 0}
        table={{ columns: ['Période', 'Volume (kg)', 'Séances', 'Séries'], rows: barData.map((d) => [d.label, formatNumber(d.volume, 0), d.sessions, d.sets]) }}
      >
        <BarsChart data={barData} series={[{ key: 'volume', label: 'Volume', color: SERIES_COLORS[0]! }]} unit="kg" ariaLabel="Volume soulevé par période" />
      </ChartCard>
      <ChartCard
        title={`Séries validées par ${bucketLabel}`}
        empty={workouts.length === 0}
        table={{ columns: ['Période', 'Séries'], rows: barData.map((d) => [d.label, d.sets]) }}
      >
        <BarsChart data={barData} series={[{ key: 'sets', label: 'Séries', color: SERIES_COLORS[2]! }]} unit="séries" ariaLabel="Séries par période" />
      </ChartCard>
      <Card title="Répartition par groupe musculaire" subtitle="Nombre de séries validées sur la période.">
        {groups.length === 0 ? (
          <p className="small muted">Aucune série sur la période.</p>
        ) : (
          <div className="stack tight">
            {groups.map(([group, g]) => (
              <div key={group} className="stack" style={{ gap: 4 }}>
                <div className="spread small">
                  <span>{MUSCLE_GROUP_LABELS[group]}</span>
                  <span className="num secondary">
                    {g.sets} séries{g.volume > 0 ? ` · ${formatNumber(g.volume, 0)} kg` : ''}
                  </span>
                </div>
                <div className="progress series-1">
                  <span style={{ width: `${(g.sets / maxSets) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card
        title="Progression par exercice"
        subtitle="Moyenne des 3 dernières séances comparée aux 3 précédentes."
        action={
          <Link to="/entrainement?onglet=progression" className="btn ghost sm">
            Détail
          </Link>
        }
      >
        <div className="stat-group">
          {(['progress', 'plateau', 'regress', 'insufficient'] as const).map((t) => (
            <div key={t} className={`stat tile trend-${t}`}>
              <span className="stat-label">
                {(() => {
                  const TrendIcon = TREND_ICONS[t];
                  return <TrendIcon size={15} aria-hidden />;
                })()}
                {TREND_LABELS[t]}
              </span>
              <span className="stat-value num">{counts[t]}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

/** Icône de chaque tendance : le sens ne passe jamais par la couleur seule. */
const TREND_ICONS = { progress: TrendingUp, plateau: Minus, regress: TrendingDown, insufficient: CircleHelp } as const;

function RegularityTab({ data }: { data: AllData }) {
  const period = usePeriodState('6m', 'analyses.regularite');
  const reg = regularity(data, period.period, today());
  const weeks = reg.weeks.map((w) => ({ label: formatDay(w.start), sessions: w.sessions }));
  return (
    <div className="stack">
      <PeriodPicker state={period} />
      <div className="card">
        <div className="stat-group auto">
        <div className="card stat">
          <span className="stat-label">Séances / semaine</span>
          <span className="stat-value num">{reg.averagePerWeek != null ? formatNumber(reg.averagePerWeek, 1) : '—'}</span>
          <span className="stat-foot">musculation + cardio</span>
        </div>
        <div className="card stat">
          <span className="stat-label">Semaines actives</span>
          <span className="stat-value num">
            {reg.activeWeeks}
            <span className="unit">/ {reg.totalWeeks}</span>
          </span>
        </div>
        <div className="card stat">
          <span className="stat-label">Dernière séance</span>
          <span className="stat-value num">{reg.daysSinceLast == null ? '—' : reg.daysSinceLast === 0 ? "Auj." : `${reg.daysSinceLast} j`}</span>
        </div>
        </div>
      </div>
      <Card title="Suivi de régularité" subtitle="Une case par semaine, cochée en vert dès qu’une séance a été faite.">
        <ul className="regularity" aria-label="Semaines de la période">
          {reg.weeks.map((w) => (
            <li key={w.start} className={w.sessions > 0 ? 'on' : ''} title={`Semaine du ${formatDay(w.start)} : ${w.sessions} séance${w.sessions > 1 ? 's' : ''}`}>
              {w.sessions > 0 && <Check size={12} strokeWidth={3} aria-hidden />}
              <span className="sr-only">
                Semaine du {formatDay(w.start)} : {w.sessions} séance{w.sessions > 1 ? 's' : ''}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <ChartCard title="Séances par semaine" empty={reg.weeks.every((w) => w.sessions === 0)} table={{ columns: ['Semaine du', 'Séances'], rows: weeks.map((w) => [w.label, w.sessions]) }}>
        <BarsChart data={weeks} series={[{ key: 'sessions', label: 'Séances', color: SERIES_COLORS[2]! }]} ariaLabel="Séances par semaine" />
      </ChartCard>
      <Card title="Interruptions" subtitle={`Périodes d’au moins ${GAP_THRESHOLD_DAYS} jours sans séance de musculation ni de cardio.`}>
        {reg.gaps.length === 0 ? (
          <p className="small secondary">Aucune interruption de cette durée sur la période.</p>
        ) : (
          reg.gaps.map((g) => (
            <div key={g.from} className="kv">
              <span>
                {formatDayYear(g.from)} → {formatDayYear(g.to)}
              </span>
              <strong>{g.days} jours</strong>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}

function PhysicalTab({ data }: { data: AllData }) {
  const period = usePeriodState('6m', 'analyses.physique');
  const weight = bodySeries(data.measurements, 'weightKg', period.period);
  const fat = bodySeries(data.measurements, 'bodyFatPct', period.period);
  const index = data.training;
  // Indicateur de force : somme du meilleur score de chaque mouvement principal, pour que la courbe ne dépende pas du choix des exercices.
  const topExercises = [...index.byExercise.entries()]
    .filter(([id]) => index.exerciseById.get(id)?.trackingMode === 'weight_reps')
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 3);
  const strength = topExercises.map(([id, history]) => ({
    name: index.exerciseById.get(id)!.name,
    points: history.filter((e) => inPeriod(e.workout.date, period.period)).map((e) => ({ date: e.workout.date, v: performanceScore(e) })).filter((p) => p.v != null),
  }));
  const strengthSeries = strength.map((s, i) => ({ key: `s${i}`, label: s.name, color: SERIES_COLORS[i]! }));
  const strengthData = strength.flatMap((s, i) => s.points.map((p) => ({ date: p.date, [`s${i}`]: p.v }))).sort((a, b) => (a.date < b.date ? -1 : 1));
  const cardioPace = data.cardio
    .filter((c) => inPeriod(c.date, period.period) && c.distanceKm && (c.type === 'run' || c.type === 'treadmill'))
    .map((c) => ({ date: c.date, v: c.durationSec / c.distanceKm! }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));

  return (
    <div className="stack">
      <div className="banner">
        <Info size={16} aria-hidden />
        <span>
          Mettre ces courbes côte à côte permet de vérifier qu’une perte de poids s’accompagne d’une force préservée. Chaque
          graphique garde sa propre échelle : aucune double échelle trompeuse.
        </span>
      </div>
      <PeriodPicker state={period} />
      <ChartCard title="Poids" empty={weight.length === 0} table={{ columns: ['Date', 'kg'], rows: [...weight].reverse().map((p) => [formatDayYear(p.date), formatNumber(p.value, 1)]) }}>
        <TimeChart data={weight.map((p) => ({ date: p.date, v: p.value }))} series={[{ key: 'v', label: 'Poids', color: SERIES_COLORS[0]! }]} period={period.period} unit="kg" height={180} ariaLabel="Poids" />
      </ChartCard>
      {fat.length > 0 && (
        <ChartCard title="Masse grasse (estimée)" table={{ columns: ['Date', '%'], rows: [...fat].reverse().map((p) => [formatDayYear(p.date), formatNumber(p.value, 1)]) }}>
          <TimeChart data={fat.map((p) => ({ date: p.date, v: p.value }))} series={[{ key: 'v', label: 'Masse grasse', color: SERIES_COLORS[1]! }]} period={period.period} unit="%" height={180} ariaLabel="Masse grasse estimée" />
        </ChartCard>
      )}
      <ChartCard
        title="Force sur vos exercices principaux"
        subtitle="1RM estimé (Epley) des 3 exercices les plus pratiqués."
        series={strengthSeries}
        empty={strengthData.length === 0}
        table={{
          columns: ['Date', ...strength.map((s) => s.name)],
          rows: [...strengthData].reverse().map((row) => [formatDayYear(row.date), ...strength.map((_, i) => (row[`s${i}` as keyof typeof row] != null ? formatNumber(row[`s${i}` as keyof typeof row] as number, 1) : '—'))]),
        }}
      >
        <TimeChart data={strengthData} series={strengthSeries} period={period.period} unit="kg" height={200} ariaLabel="Force estimée sur les exercices principaux" />
      </ChartCard>
      {cardioPace.length > 0 && (
        <ChartCard title="Allure en course" subtitle="Plus bas = plus rapide." table={{ columns: ['Date', 'Allure'], rows: [...cardioPace].reverse().map((p) => [formatDayYear(p.date), formatPace(p.v)]) }}>
          <TimeChart data={cardioPace} series={[{ key: 'v', label: 'Allure', color: SERIES_COLORS[2]! }]} period={period.period} unit="/km" format={(v) => formatClock(v)} height={180} ariaLabel="Allure en course" />
        </ChartCard>
      )}
    </div>
  );
}

export default function AnalyticsPage() {
  const data = useAllData();
  const [tab, setTab] = useTabParam(TABS);
  return (
    <Page title="Analyses" subtitle={`Calculées uniquement à partir de vos données enregistrées · aujourd’hui ${formatDay(today())}`}>
      <div className="tabs" role="tablist" aria-label="Sections analyses">
        {TABS.map((t) => (
          <button key={t.value} type="button" role="tab" className="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
      {!data ? (
        <Loading />
      ) : tab === 'periodes' ? (
        <PeriodsTab data={data} />
      ) : tab === 'entrainement' ? (
        <TrainingTab data={data} />
      ) : tab === 'regularite' ? (
        <RegularityTab data={data} />
      ) : (
        <PhysicalTab data={data} />
      )}
    </Page>
  );
}


