import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bell,
  CalendarClock,
  Dumbbell,
  Flame,
  Moon,
  Play,
  Plus,
  Scale,
  SlidersHorizontal,
  Target,
  Timer,
  Trophy,
  Zap,
} from 'lucide-react';
import { DASHBOARD_WIDGETS, DASHBOARD_WIDGET_LABELS, type DashboardWidget, type PeriodKey } from '@korvyxa/shared';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Avatar, QuickAddSheet } from '../../components/AppShell.tsx';
import { BarsChart, ChartCard, SERIES_COLORS, Sparkline, TimeChart } from '../../components/charts.tsx';
import { PeriodPicker, usePeriodState } from '../../components/PeriodPicker.tsx';
import { Card, Delta, Empty, Loading, Progress, Sheet, Stat, StatGroup } from '../../components/ui.tsx';
import type { LocalRow } from '../../db/db.ts';
import { useRows, useSettings, useSync, useTraining } from '../../db/hooks.ts';
import { changeOver, compositionSeries, series as bodySeries, type Measurement } from '../../domain/body.ts';
import { cardioSummary, paceTrend, type CardioActivity } from '../../domain/cardio.ts';
import { goalProgress } from '../../domain/goals.ts';
import { dailyTotals, averages, targetRatio } from '../../domain/nutrition.ts';
import { recoverySummary, sortLogs } from '../../domain/recovery.ts';
import { RECORD_LABELS, RECORD_UNITS, allRecords, trainingSummary, workoutDurationMin, type TrainingIndex } from '../../domain/training.ts';
import { addDays, formatDay, formatDayLong, formatDayYear, formatRelativeDay, monthStart, today, weekStart } from '../../lib/dates.ts';
import { formatClock, formatDuration, formatNumber, formatPace, formatVolume } from '../../lib/format.ts';
import { bucketFor, bucketStart, bucketsIn, previousPeriod, type Period } from '../../lib/periods.ts';
import { useIsDesktop } from '../../lib/useIsDesktop.ts';
import { useGoalSources } from '../goals/GoalsPage.tsx';

type WorkoutTemplateRow = LocalRow<'workout_templates'>;
type TemplateExerciseRow = LocalRow<'template_exercises'>;
type ProgramRow = LocalRow<'programs'>;

function Tile(props: { label: string; icon: typeof Scale; value: ReactNode; unit?: string; foot?: ReactNode; to: string; spark?: number[] }) {
  return (
    <Link to={props.to} className="card">
      <div className="stat">
        <span className="stat-label">
          <props.icon size={15} aria-hidden />
          {props.label}
        </span>
        <div className="spread" style={{ alignItems: 'flex-end' }}>
          <span className="stat-value num">
            {props.value}
            {props.unit && <span className="unit">{props.unit}</span>}
          </span>
          {props.spark && <Sparkline values={props.spark} />}
        </div>
        <span className="stat-foot">{props.foot}</span>
      </div>
    </Link>
  );
}

function WeightWidget({ rows, period }: { rows: Measurement[]; period: Period }) {
  const points = bodySeries(rows, 'weightKg', period);
  const change = changeOver(rows, 'weightKg', period);
  return (
    <ChartCard
      title="Poids"
      subtitle={change ? `Dernière pesée : ${formatRelativeDay(change.current.date)}` : undefined}
      empty={points.length === 0}
      emptyText="Ajoutez une pesée pour suivre l’évolution de votre poids."
      action={
        change && (
          <span className="stat-value num">
            {formatNumber(change.current.value, 1)}
            <span className="unit">kg</span>
          </span>
        )
      }
      table={{ columns: ['Date', 'kg'], rows: [...points].reverse().map((p) => [formatDayYear(p.date), formatNumber(p.value, 1)]) }}
      footer={change?.delta != null && <Delta value={change.delta} unit="kg" label={`depuis le ${formatDayYear(change.reference!.date)}`} />}
    >
      <TimeChart data={points.map((p) => ({ date: p.date, v: p.value }))} series={[{ key: 'v', label: 'Poids', color: SERIES_COLORS[0]! }]} period={period} unit="kg" height={180} ariaLabel="Évolution du poids" />
    </ChartCard>
  );
}

function CompositionWidget({ rows, period }: { rows: Measurement[]; period: Period }) {
  const fat = changeOver(rows, 'bodyFatPct', period);
  const muscle = changeOver(rows, 'musclePct', period);
  const comp = compositionSeries(rows).filter((c) => c.fatMassKg != null || c.muscleMassKg != null);
  const last = comp[comp.length - 1];
  return (
    <Card
      title="Composition corporelle"
      subtitle="Estimations (balance à impédancemétrie ou autre méthode indirecte)."
      action={
        <Link to="/corps?onglet=evolution" className="btn subtle sm">
          Détail
        </Link>
      }
    >
      {!fat && !muscle ? (
        <Empty compact icon={Scale} title="Pas encore de mesure">Saisissez votre % de masse grasse ou musculaire lors d’une pesée.</Empty>
      ) : (
        <div className="stat-group">
          <div className="stat tile">
            <span className="stat-label">Masse grasse</span>
            <span className="stat-value num">
              {fat ? formatNumber(fat.current.value, 1) : '—'}
              <span className="unit">%</span>
            </span>
            <span className="stat-foot">
              {last?.fatMassKg != null && `≈ ${formatNumber(last.fatMassKg, 1)} kg · `}
              {fat?.delta != null && <Delta value={fat.delta} unit="pt" goodWhen="down" />}
            </span>
          </div>
          <div className="stat tile">
            <span className="stat-label">Masse musculaire</span>
            <span className="stat-value num">
              {muscle ? formatNumber(muscle.current.value, 1) : '—'}
              <span className="unit">%</span>
            </span>
            <span className="stat-foot">
              {last?.muscleMassKg != null && `≈ ${formatNumber(last.muscleMassKg, 1)} kg · `}
              {muscle?.delta != null && <Delta value={muscle.delta} unit="pt" goodWhen="up" />}
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}

function TrainingWidget({ index, cardio, period }: { index: TrainingIndex; cardio: CardioActivity[]; period: Period }) {
  const summary = trainingSummary(index, period);
  const before = trainingSummary(index, previousPeriod(period));
  const cardioNow = cardioSummary(cardio, period);
  const volume = formatVolume(summary.volume);
  const bucket = bucketFor(period);
  const buckets = bucketsIn(period, bucket);
  const vols = new Map(buckets.map((b) => [b, 0]));
  for (const w of index.completed) {
    const key = bucketStart(w.date, bucket);
    if (!vols.has(key)) continue;
    let v = 0;
    for (const e of index.byWorkout.get(w.id) ?? []) for (const s of e.workSets) v += (s.weightKg ?? 0) * (s.reps ?? 0);
    vols.set(key, vols.get(key)! + v);
  }
  const data = buckets.map((b) => ({ label: formatDay(b), volume: Math.round(vols.get(b)!) }));
  const totalMin = summary.durationMin + cardioNow.durationSec / 60;
  return (
    <>
      <Card title="Musculation sur la période">
        <StatGroup columns={3}>
        <Tile
          label="Séances muscu"
          icon={Dumbbell}
          value={summary.workouts}
          to="/entrainement"
          foot={<Delta value={summary.workouts - before.workouts} digits={0} goodWhen="up" label="vs période préc." />}
        />
        <Tile
          label="Volume soulevé"
          icon={Flame}
          value={volume.value}
          unit={volume.unit}
          to="/analyses?onglet=entrainement"
          foot={before.volume > 0 ? <Delta value={((summary.volume - before.volume) / before.volume) * 100} digits={0} unit="%" goodWhen="up" label="vs période préc." /> : 'Séries validées'}
        />
        <Tile
          label="Temps d’activité"
          icon={Timer}
          value={formatDuration(totalMin * 60)}
          to="/analyses?onglet=regularite"
          foot={summary.missingDuration > 0 ? `${summary.missingDuration} séance(s) sans durée` : 'Muscu + cardio'}
        />
        </StatGroup>
      </Card>
      {summary.workouts > 0 && (
        <ChartCard title={`Volume par ${bucket === 'day' ? 'jour' : bucket === 'week' ? 'semaine' : 'mois'}`} table={{ columns: ['Période', 'kg'], rows: data.map((d) => [d.label, d.volume]) }}>
          <BarsChart data={data} series={[{ key: 'volume', label: 'Volume', color: SERIES_COLORS[0]! }]} unit="kg" height={160} ariaLabel="Volume soulevé par période" />
        </ChartCard>
      )}
    </>
  );
}

function RecordsWidget({ index, period }: { index: TrainingIndex; period: Period }) {
  const records = allRecords(index, period).slice(0, 5);
  return (
    <Card
      title="Records personnels"
      subtitle="Battus sur la période"
      action={
        <Link to="/entrainement?onglet=progression" className="btn subtle sm">
          Tout voir
        </Link>
      }
    >
      {records.length === 0 ? (
        <Empty compact icon={Trophy} title="Aucun record sur la période" />
      ) : (
        records.map((r, i) => (
          <div key={i} className="kv">
            <span>
              {r.exerciseName}
              <br />
              <span className="small secondary">
                {RECORD_LABELS[r.type]} · {formatRelativeDay(r.date)}
              </span>
            </span>
            <strong>
              {r.type === 'duration' ? formatClock(r.value) : `${formatNumber(r.value, 1)} ${RECORD_UNITS[r.type]}`}
            </strong>
          </div>
        ))
      )}
    </Card>
  );
}

function CardioWidget({ cardio, period }: { cardio: CardioActivity[]; period: Period }) {
  const now = cardioSummary(cardio, period);
  const before = cardioSummary(cardio, previousPeriod(period));
  const trend = paceTrend(cardio.filter((c) => c.date >= period.from && c.date <= period.to && (c.type === 'run' || c.type === 'treadmill')));
  return (
    <Card title="Cardio sur la période">
      <StatGroup columns={3}>
      <Tile
        label="Distance cardio"
        icon={Activity}
        value={formatNumber(now.distanceKm, 1)}
        unit="km"
        to="/cardio?onglet=statistiques"
        foot={<Delta value={now.distanceKm - before.distanceKm} digits={1} unit="km" goodWhen="up" label="vs période préc." />}
      />
      <Tile label="Activités cardio" icon={Activity} value={now.count} to="/cardio" foot={formatDuration(now.durationSec)} />
      <Tile
        label="Allure moyenne"
        icon={Timer}
        value={now.avgPace != null ? formatClock(now.avgPace) : '—'}
        unit={now.avgPace != null ? '/km' : undefined}
        to="/cardio?onglet=statistiques"
        foot={trend ? <Delta value={-trend.change * 100} digits={1} unit="%" goodWhen="up" label="vitesse en course" /> : 'Activités avec distance'}
      />
      </StatGroup>
    </Card>
  );
}

function GoalsWidget() {
  const goals = useRows('goals');
  const sources = useGoalSources();
  if (!goals || !sources) return <Loading />;
  const active = goals.filter((g) => g.status === 'active').slice(0, 4);
  return (
    <Card
      title="Objectifs en cours"
      action={
        <Link to="/objectifs" className="btn subtle sm">
          Gérer
        </Link>
      }
    >
      {active.length === 0 ? (
        <Empty compact icon={Target} title="Aucun objectif en cours" action={<Link to="/objectifs" className="btn subtle sm">Créer un objectif</Link>} />
      ) : (
        <div className="stack">
          {active.map((g) => {
            const p = goalProgress(g, sources);
            return (
              <div key={g.id} className="stack" style={{ gap: 4 }}>
                <div className="spread small">
                  <span>{g.title}</span>
                  <span className="num secondary">
                    {p.current != null ? formatNumber(p.current, 1) : '—'} / {formatNumber(g.targetValue, 1)} {g.unit}
                  </span>
                </div>
                <Progress ratio={p.ratio} label={g.title} />
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function NutritionWidget() {
  const meals = useRows('meal_entries');
  const water = useRows('water_logs');
  const { settings } = useSettings();
  if (!meals || !water) return <Loading />;
  const day = dailyTotals(meals, water, { from: today(), to: today() })[0]!;
  const week = averages(dailyTotals(meals, water, { from: addDays(today(), -6), to: today() }));
  const t = settings.nutritionTargets;
  const rows: Array<[string, number, number | null, string]> = [
    ['Calories', day.calories, t.calories, 'kcal'],
    ['Protéines', day.proteinG, t.proteinG, 'g'],
    ['Eau', day.waterMl, t.waterMl, 'ml'],
  ];
  return (
    <Card
      title="Nutrition du jour"
      subtitle={week.loggedDays ? `Moyenne 7 j : ${formatNumber(week.calories, 0)} kcal · ${formatNumber(week.proteinG, 0)} g de protéines (${week.loggedDays} j renseignés)` : undefined}
      action={
        <Link to="/nutrition?nouveau=1" className="btn subtle sm">
          Ajouter
        </Link>
      }
    >
      <div className="stack tight">
        {rows.map(([label, value, target, unit]) => (
          <div key={label} className="stack" style={{ gap: 4 }}>
            <div className="spread small">
              <span className="secondary">{label}</span>
              <span className="num">
                <strong>{formatNumber(value, 0)}</strong>
                {target != null ? ` / ${formatNumber(target, 0)}` : ''} {unit}
              </span>
            </div>
            {target != null && <Progress ratio={targetRatio(value, target) ?? 0} className={(targetRatio(value, target) ?? 0) > 1.05 ? 'over' : ''} label={label} />}
          </div>
        ))}
      </div>
    </Card>
  );
}

function RecoveryWidget({ period }: { period: Period }) {
  const logs = useRows('recovery_logs');
  if (!logs) return <Loading />;
  const last = sortLogs(logs).pop();
  const summary = recoverySummary(logs, period);
  return (
    <Card
      title="Sommeil et récupération"
      action={
        <Link to="/recuperation?nouveau=1" className="btn subtle sm">
          Noter
        </Link>
      }
    >
      {!last ? (
        <Empty compact icon={Moon} title="Aucune entrée" />
      ) : (
        <div className="stat-group">
          <div className="stat tile">
            <span className="stat-label">Dernière nuit ({formatRelativeDay(last.date)})</span>
            <span className="stat-value num">
              {last.sleepMin != null ? formatDuration(last.sleepMin * 60) : '—'}
            </span>
            <span className="stat-foot">{last.energy != null ? `Énergie ${last.energy}/5` : ''}</span>
          </div>
          <div className="stat tile">
            <span className="stat-label">Moyenne période</span>
            <span className="stat-value num">
              {summary.sleepMin != null ? formatDuration(summary.sleepMin * 60) : '—'}
            </span>
            <span className="stat-foot">{summary.scores.recovery != null ? `Récupération ${formatNumber(summary.scores.recovery, 1)}/5` : ''}</span>
          </div>
        </div>
      )}
    </Card>
  );
}

function firstName(name: string | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? '';
}

/** Cloche : ouvre l'état de synchro ; une pastille signale un conflit, un refus ou des saisies en attente. */
function NotificationsButton() {
  const sync = useSync();
  const problems = sync.conflicts.length + sync.rejected.length;
  const pending = sync.pending > 0 || !sync.online;
  const label = problems
    ? `Alertes : ${problems} modification${problems > 1 ? 's' : ''} à vérifier`
    : pending
      ? 'Alertes : saisies en attente de synchronisation'
      : 'Alertes : tout est synchronisé';
  return (
    <Link to="/donnees?onglet=sync" className="btn icon md bell" aria-label={label}>
      <Bell size={22} aria-hidden />
      {(problems > 0 || pending) && <span className={`bell-dot ${problems ? 'bad' : ''}`} aria-hidden />}
    </Link>
  );
}

/** Carte « Stats du jour » : semaine en cours, dernière séance et records du mois. */
function TodayStats({ index }: { index: TrainingIndex }) {
  const now = today();
  const week = trainingSummary(index, { from: weekStart(now), to: now });
  const volume = formatVolume(week.volume);
  const last = index.completed[index.completed.length - 1];
  const lastDuration = last ? workoutDurationMin(last) : null;
  const monthRecords = allRecords(index, { from: monthStart(now), to: now });
  return (
    <Card title="Stats du jour" xl>
      <StatGroup>
        <Stat label="Séances cette semaine" icon={Dumbbell} value={week.workouts} to="/entrainement?onglet=historique" />
        <Stat label="Volume soulevé" icon={Flame} value={volume.value} unit={volume.unit} foot="Cette semaine" to="/analyses?onglet=entrainement" />
        <Stat
          label="Dernière séance"
          icon={Timer}
          value={lastDuration != null ? formatDuration(lastDuration * 60) : '—'}
          foot={last ? formatRelativeDay(last.date) : 'Aucune séance'}
          to={last ? `/entrainement/seance/${last.id}` : undefined}
        />
        <Stat
          label="Records du mois"
          icon={Trophy}
          value={monthRecords.length}
          foot={monthRecords[0]?.exerciseName}
          to="/entrainement?onglet=progression"
        />
      </StatGroup>
    </Card>
  );
}

/** Carte « Séance du jour » (violet : à venir, ambre : en cours) avec son bouton lecture rond. */
function TodaySession(props: { eyebrow: string; title: string; detail: string; to: string; action: string; live?: boolean }) {
  const EyebrowIcon = props.live ? Zap : CalendarClock;
  return (
    <section className={`today-session ${props.live ? 'live' : ''}`} aria-label={props.eyebrow}>
      <div className="grow">
        <p className="today-session-eyebrow">
          <EyebrowIcon size={15} aria-hidden />
          {props.eyebrow}
        </p>
        <h2>{props.title}</h2>
        <p className="today-session-detail">{props.detail}</p>
      </div>
      <Link to={props.to} className="today-session-play" aria-label={props.action}>
        <Play size={26} fill="currentColor" aria-hidden />
      </Link>
    </section>
  );
}

/**
 * Programme suggéré pour aujourd'hui : parmi les séances types du programme actif (ou de toutes s'il n'y en a pas),
 * celle qui n'a pas été faite depuis le plus longtemps. Lecture seule, rien n'est enregistré.
 */
function nextTemplate(index: TrainingIndex, templates: WorkoutTemplateRow[], templateExercises: TemplateExerciseRow[], programs: ProgramRow[]) {
  const active = programs.find((p) => p.isActive);
  const pool = templates.filter((t) => (active ? t.programId === active.id : true));
  const candidates = pool.length ? pool : templates;
  if (!candidates.length) return null;
  const lastDone = new Map<string, string>();
  for (const w of index.completed) if (w.templateId) lastDone.set(w.templateId, w.date);
  const sorted = [...candidates].sort((a, b) => {
    const da = lastDone.get(a.id) ?? '';
    const db = lastDone.get(b.id) ?? '';
    return da === db ? a.position - b.position : da < db ? -1 : 1;
  });
  const template = sorted[0]!;
  return {
    template,
    lastDate: lastDone.get(template.id) ?? null,
    exerciseCount: templateExercises.filter((e) => e.templateId === template.id).length,
  };
}

function CustomizeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, update } = useSettings();
  const enabled = settings.dashboardWidgets;
  const order = [...enabled, ...DASHBOARD_WIDGETS.filter((w) => !enabled.includes(w))];
  const toggle = (w: DashboardWidget) => void update({ dashboardWidgets: enabled.includes(w) ? enabled.filter((x) => x !== w) : [...enabled, w] });
  const move = (w: DashboardWidget, dir: -1 | 1) => {
    const i = enabled.indexOf(w);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= enabled.length) return;
    const next = [...enabled];
    [next[i], next[j]] = [next[j]!, next[i]!];
    void update({ dashboardWidgets: next });
  };
  return (
    <Sheet open={open} onClose={onClose} title="Personnaliser le tableau de bord">
      <div className="stack tight">
        {order.map((w) => {
          const on = enabled.includes(w);
          const i = enabled.indexOf(w);
          return (
            <div key={w} className="row">
              <label className="switch grow">
                <span>{DASHBOARD_WIDGET_LABELS[w]}</span>
                <input type="checkbox" checked={on} onChange={() => toggle(w)} />
              </label>
              <button type="button" className="btn ghost icon sm" aria-label={`Monter ${DASHBOARD_WIDGET_LABELS[w]}`} disabled={!on || i === 0} onClick={() => move(w, -1)}>
                <ArrowUp size={16} aria-hidden />
              </button>
              <button type="button" className="btn ghost icon sm" aria-label={`Descendre ${DASHBOARD_WIDGET_LABELS[w]}`} disabled={!on || i === enabled.length - 1} onClick={() => move(w, 1)}>
                <ArrowDown size={16} aria-hidden />
              </button>
            </div>
          );
        })}
        <p className="small muted">Ces préférences sont synchronisées entre vos appareils.</p>
      </div>
    </Sheet>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { settings, update } = useSettings();
  const index = useTraining();
  const measurements = useRows('body_measurements');
  const cardio = useRows('cardio_activities');
  const period = usePeriodState(settings.dashboardPeriod);
  const templates = useRows('workout_templates');
  const templateExercises = useRows('template_exercises');
  const programs = useRows('programs');
  const [customizing, setCustomizing] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const isDesktop = useIsDesktop();
  const navigate = useNavigate();

  const inProgress = useMemo(() => (index ? [...index.workoutById.values()].filter((w) => w.status === 'in_progress') : []), [index]);
  const next = useMemo(
    () => (!isDesktop && index && templates && templateExercises && programs ? nextTemplate(index, templates, templateExercises, programs) : null),
    [isDesktop, index, templates, templateExercises, programs],
  );

  if (!index || !measurements || !cardio) return <Loading />;

  const nothingYet = index.completed.length === 0 && measurements.length === 0 && cardio.length === 0;
  const widgets: Record<DashboardWidget, ReactNode> = {
    weight: <WeightWidget rows={measurements} period={period.period} />,
    bodyComposition: <CompositionWidget rows={measurements} period={period.period} />,
    training: <TrainingWidget index={index} cardio={cardio} period={period.period} />,
    records: <RecordsWidget index={index} period={period.period} />,
    cardio: <CardioWidget cardio={cardio} period={period.period} />,
    goals: <GoalsWidget />,
    nutrition: <NutritionWidget />,
    recovery: <RecoveryWidget period={period.period} />,
  };

  return (
    <div className="page">
      {isDesktop ? (
        <>
          {/* Ordinateur : organisation du tableau de bord d'origine. */}
          <header className="page-header">
            <div>
              <h1 tabIndex={-1}>Bonjour, {firstName(user?.displayName)}</h1>
              <p className="page-sub" style={{ textTransform: 'capitalize' }}>
                {formatDayLong(today())}
              </p>
            </div>
            <button type="button" className="btn icon md" aria-label="Personnaliser le tableau de bord" onClick={() => setCustomizing(true)}>
              <SlidersHorizontal size={20} aria-hidden />
            </button>
          </header>
          {inProgress.map((w) => (
            <Link key={w.id} to={`/entrainement/seance/${w.id}`} className="banner warn">
              <Zap size={18} aria-hidden />
              <span>
                Séance <strong>{w.name}</strong> en cours. Reprendre
              </span>
            </Link>
          ))}
        </>
      ) : (
        <>
        <header className="home-header">
          <Link to="/profil" aria-label="Profil">
            <Avatar name={user?.displayName} size={48} />
          </Link>
          <div className="grow">
            <h1 tabIndex={-1}>Bonjour, {firstName(user?.displayName)}</h1>
            <p className="page-sub" style={{ textTransform: 'capitalize' }}>
              {formatDayLong(today())}
            </p>
          </div>
          <NotificationsButton />
        </header>

        <TodayStats index={index} />

        {inProgress[0] ? (
          <TodaySession
            title={inProgress[0].name}
            eyebrow="En cours"
            live
            detail="Reprenez là où vous en étiez."
            to={`/entrainement/seance/${inProgress[0].id}`}
            action="Reprendre la séance"
          />
        ) : next ? (
          <TodaySession
            title={next.template.name}
            eyebrow="Séance du jour"
            detail={`${next.exerciseCount} exercice${next.exerciseCount > 1 ? 's' : ''}${next.lastDate ? ` · dernière fois ${formatRelativeDay(next.lastDate).toLowerCase()}` : ' · jamais faite'}`}
            to={`/entrainement/modele/${next.template.id}`}
            action={`Voir la séance ${next.template.name}`}
          />
        ) : (
          <TodaySession
            title="Séance libre"
            eyebrow="Séance du jour"
            detail="Aucun programme : démarrez une séance vide."
            to="/entrainement?nouveau=1"
            action="Démarrer une séance libre"
          />
        )}

        <button type="button" className="btn block" onClick={() => setQuickOpen(true)}>
          <Plus size={18} aria-hidden />
          Ajouter une saisie
        </button>
        </>
      )}

      {nothingYet ? (
        <Card>
          <Empty icon={Dumbbell} title="Bienvenue sur KORVYXA">
            Commencez par enregistrer une pesée, une séance de musculation ou une activité cardio. Votre tableau de bord se
            construira uniquement à partir de vos propres données.
          </Empty>
          <div className="quick-grid">
            <button type="button" className="btn subtle" onClick={() => navigate('/corps?nouveau=1')}>
              <Scale size={18} aria-hidden /> Pesée
            </button>
            <button type="button" className="btn subtle" onClick={() => navigate('/entrainement?nouveau=1')}>
              <Dumbbell size={18} aria-hidden /> Séance
            </button>
            <button type="button" className="btn subtle" onClick={() => navigate('/cardio?nouveau=1')}>
              <Activity size={18} aria-hidden /> Cardio
            </button>
            <button type="button" className="btn subtle" onClick={() => navigate('/objectifs')}>
              <Target size={18} aria-hidden /> Objectif
            </button>
          </div>
        </Card>
      ) : (
        <>
          {!isDesktop && (
            <div className="section-title">
              <h2>Tendances</h2>
              <button type="button" className="btn icon" aria-label="Personnaliser l’accueil" onClick={() => setCustomizing(true)}>
                <SlidersHorizontal size={20} aria-hidden />
              </button>
            </div>
          )}
          <PeriodPicker state={period} onKeyChange={(key: PeriodKey) => void update({ dashboardPeriod: key })} />
          {settings.dashboardWidgets.length === 0 && (
            <Empty title="Tableau de bord vide" action={<button type="button" className="btn subtle" onClick={() => setCustomizing(true)}>Choisir des blocs</button>} />
          )}
          <div className="grid wide" style={{ alignItems: 'start' }}>
            {settings.dashboardWidgets.map((w) => (
              <div key={w} className="stack" style={{ gridColumn: w === 'training' || w === 'cardio' ? '1 / -1' : undefined }}>
                {widgets[w]}
              </div>
            ))}
          </div>
          <p className="small secondary" style={{ textAlign: 'center' }}>
            Les valeurs « estimées » (composition corporelle, calories, 1RM) sont indicatives et ne remplacent pas un avis médical.
          </p>
        </>
      )}
      <CustomizeSheet open={customizing} onClose={() => setCustomizing(false)} />
      <QuickAddSheet open={quickOpen} onClose={() => setQuickOpen(false)} />
    </div>
  );
}
