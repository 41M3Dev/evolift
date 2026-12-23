import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Activity, Flag, Plus } from 'lucide-react';
import {
  CARDIO_TYPES,
  CARDIO_TYPE_LABELS,
  EVENT_KINDS,
  EVENT_KIND_LABELS,
  EVENT_STATUS_LABELS,
  type CardioType,
} from '@korvyxa/shared';
import { BarsChart, ChartCard, SERIES_COLORS, TimeChart } from '../../components/charts.tsx';
import { EntityForm, type FieldDef, type Values } from '../../components/EntityForm.tsx';
import { PeriodPicker, usePeriodState } from '../../components/PeriodPicker.tsx';
import { useConfirm } from '../../components/Toast.tsx';
import { Card, Chips, Delta, Empty, Loading, Page, Sheet, useSessionState, useTabParam } from '../../components/ui.tsx';
import type { LocalRow } from '../../db/db.ts';
import { useRows, useSettings } from '../../db/hooks.ts';
import { removeRow, saveRow } from '../../db/repo.ts';
import {
  PACE_TYPES,
  activityKey,
  activityLabel,
  cardioBests,
  cardioSummary,
  pace,
  paceTrend,
  sortActivities,
  speed,
  type CardioActivity,
} from '../../domain/cardio.ts';
import { diffDays, formatDay, formatDayYear, formatRelativeDay, today } from '../../lib/dates.ts';
import { formatClock, formatDuration, formatNumber, formatPace, formatSpeed } from '../../lib/format.ts';
import { bucketFor, bucketStart, bucketsIn, inPeriod } from '../../lib/periods.ts';

const TABS = [
  { value: 'activites', label: 'Activités' },
  { value: 'statistiques', label: 'Statistiques' },
  { value: 'evenements', label: 'Événements' },
];

export function ActivitySheet(props: { open: boolean; onClose: () => void; row: CardioActivity | null; eventId?: string | null }) {
  const { settings, update: updateSettings } = useSettings();
  const events = useRows('events');
  const confirm = useConfirm();
  const fields: FieldDef[] = [
    { name: 'type', label: 'Activité', type: 'select', required: true, options: CARDIO_TYPES.map((t) => ({ value: t, label: CARDIO_TYPE_LABELS[t] })) },
    { name: 'date', label: 'Date', type: 'date', required: true },
    {
      name: 'customLabel',
      label: 'Nom de l’activité',
      type: 'text',
      required: true,
      full: true,
      hint: settings.customCardioTypes.length ? `Déjà utilisés : ${settings.customCardioTypes.join(', ')}` : undefined,
      visible: (v) => v.type === 'custom',
    },
    { name: 'durationSec', label: 'Durée', type: 'duration', required: true, placeholder: 'h:mm:ss' },
    { name: 'distanceKm', label: 'Distance', type: 'number', unit: 'km' },
    { name: 'avgHr', label: 'FC moyenne', type: 'number', unit: 'bpm', integer: true },
    { name: 'maxHr', label: 'FC max', type: 'number', unit: 'bpm', integer: true },
    { name: 'calories', label: 'Calories estimées', type: 'number', unit: 'kcal', integer: true, hint: 'Valeur de votre montre ou de la machine : une estimation.' },
    { name: 'elevationM', label: 'Dénivelé positif', type: 'number', unit: 'm', integer: true },
    { name: 'rpe', label: 'Ressenti de l’effort (RPE 1–10)', type: 'number' },
    {
      name: 'eventId',
      label: 'Préparation de',
      type: 'select',
      options: (events ?? []).filter((e) => e.status === 'upcoming' || e.id === props.row?.eventId).map((e) => ({ value: e.id, label: e.name })),
      visible: () => (events ?? []).length > 0,
    },
    { name: 'notes', label: 'Notes', type: 'textarea' },
  ];
  const initial: Values = props.row ? { ...props.row } : { type: 'run', date: today(), customLabel: '', notes: '', eventId: props.eventId ?? null };
  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.row ? 'Modifier l’activité' : 'Nouvelle activité'}>
      <EntityForm
        key={props.row?.id ?? 'new'}
        fields={fields}
        initial={initial}
        onCancel={props.onClose}
        onDelete={
          props.row
            ? async () => {
                if (await confirm({ title: 'Supprimer cette activité ?', confirmLabel: 'Supprimer', danger: true })) {
                  await removeRow('cardio_activities', props.row!.id);
                  props.onClose();
                }
              }
            : undefined
        }
        onSubmit={async (values) => {
          if (values.avgHr != null && values.maxHr != null && (values.avgHr as number) > (values.maxHr as number)) {
            throw new Error('La FC moyenne ne peut pas dépasser la FC max.');
          }
          const customLabel = values.type === 'custom' ? String(values.customLabel ?? '').trim() : '';
          const data = { ...values, customLabel };
          await saveRow('cardio_activities', { ...(props.row ? { id: props.row.id } : {}), ...data } as never);
          // Mémoriser les noms d'activités personnalisées pour les suggérer la prochaine fois.
          const known = settings.customCardioTypes;
          if (customLabel && !known.some((k) => k.toLowerCase() === customLabel.toLowerCase()) && known.length < 30) {
            await updateSettings({ customCardioTypes: [...known, customLabel.slice(0, 40)] });
          }
          props.onClose();
        }}
      >
        {(v) => {
          const s = typeof v.durationSec === 'number' ? v.durationSec : null;
          const d = typeof v.distanceKm === 'number' ? v.distanceKm : null;
          if (!s || !d) return null;
          return (
            <p className="small secondary">
              Allure : <strong>{formatPace(s / d)}</strong> · Vitesse : <strong>{formatSpeed(d / (s / 3600))}</strong>
            </p>
          );
        }}
      </EntityForm>
    </Sheet>
  );
}

function ActivitiesTab({ rows, onEdit }: { rows: CardioActivity[]; onEdit: (row: CardioActivity) => void }) {
  const [type, setType] = useSessionState<'all' | CardioType>('cardio.activites.type', 'all');
  const [limit, setLimit] = useState(40);
  const list = sortActivities(rows)
    .reverse()
    .filter((r) => type === 'all' || r.type === type);
  return (
    <div className="stack">
      <Chips
        label="Type d’activité"
        options={[{ value: 'all', label: 'Toutes' }, ...CARDIO_TYPES.map((t) => ({ value: t, label: CARDIO_TYPE_LABELS[t] }))]}
        value={type}
        onChange={(v) => setType(v as 'all' | CardioType)}
      />
      {list.length === 0 ? (
        <Empty icon={Activity} title="Aucune activité">Enregistrez une course, une sortie vélo, une séance de rameur…</Empty>
      ) : (
        <div className="card flush">
          <div className="list">
            {list.slice(0, limit).map((r) => {
              const p = pace(r);
              return (
                <button key={r.id} type="button" className="list-item" onClick={() => onEdit(r)}>
                  <span className="list-icon good">
                    <Activity size={18} aria-hidden />
                  </span>
                  <span className="list-item-main">
                    <span className="list-item-title">{activityLabel(r)}</span>
                    <span className="list-item-sub">
                      {formatRelativeDay(r.date)}
                      {r.avgHr != null && ` · ${r.avgHr} bpm`}
                      {r.rpe != null && ` · RPE ${formatNumber(r.rpe, 1)}`}
                    </span>
                  </span>
                  <span className="list-item-end">
                    <strong>{r.distanceKm != null ? `${formatNumber(r.distanceKm, 2)} km` : formatClock(r.durationSec)}</strong>
                    <br />
                    <span className="small muted">
                      {r.distanceKm != null ? formatClock(r.durationSec) : ''}
                      {p != null && ` · ${PACE_TYPES.includes(r.type) ? formatPace(p) : formatSpeed(speed(r))}`}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {list.length > limit && (
        <button type="button" className="btn subtle" onClick={() => setLimit((l) => l + 40)}>
          Afficher plus
        </button>
      )}
    </div>
  );
}

function StatsTab({ rows }: { rows: CardioActivity[] }) {
  const period = usePeriodState('3m', 'cardio.statistiques');
  const keys = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rows) seen.set(activityKey(r), activityLabel(r));
    return [...seen.entries()].map(([value, label]) => ({ value, label }));
  }, [rows]);
  const [key, setKey] = useSessionState('cardio.statistiques.activite', 'all');
  const selected = rows.filter((r) => key === 'all' || activityKey(r) === key);
  const inRange = sortActivities(selected).filter((r) => inPeriod(r.date, period.period));
  const summary = cardioSummary(inRange);
  const bests = cardioBests(selected);
  const trend = paceTrend(inRange);
  const usesPace = key === 'all' ? true : PACE_TYPES.includes(key as CardioType);

  const bucket = bucketFor(period.period);
  const buckets = bucketsIn(period.period, bucket);
  const totals = new Map(buckets.map((b) => [b, { km: 0, min: 0 }]));
  for (const r of inRange) {
    const t = totals.get(bucketStart(r.date, bucket));
    if (!t) continue;
    t.km += r.distanceKm ?? 0;
    t.min += r.durationSec / 60;
  }
  const label = (b: string) => (bucket === 'month' ? formatDay(b).split(' ')[1] ?? b : formatDay(b));
  const barData = buckets.map((b) => ({ label: label(b), km: Math.round(totals.get(b)!.km * 10) / 10, min: Math.round(totals.get(b)!.min) }));
  const paced = inRange.filter((r) => pace(r) != null);

  if (rows.length === 0) return <Empty icon={Activity} title="Pas encore de statistiques" />;
  return (
    <div className="stack">
      <PeriodPicker state={period} />
      <Chips label="Activité" options={[{ value: 'all', label: 'Toutes' }, ...keys]} value={key} onChange={setKey} />
      <div className="card">
        <div className="stat-group auto">
        <div className="card stat">
          <span className="stat-label">Activités</span>
          <span className="stat-value num">{summary.count}</span>
        </div>
        <div className="card stat">
          <span className="stat-label">Distance</span>
          <span className="stat-value num">
            {formatNumber(summary.distanceKm, 1)}
            <span className="unit">km</span>
          </span>
        </div>
        <div className="card stat">
          <span className="stat-label">Durée totale</span>
          <span className="stat-value num" style={{ fontSize: '1.5rem' }}>
            {formatDuration(summary.durationSec)}
          </span>
        </div>
        <div className="card stat">
          <span className="stat-label">{usesPace ? 'Allure moyenne' : 'Vitesse moyenne'}</span>
          <span className="stat-value num" style={{ fontSize: '1.5rem' }}>
            {usesPace ? formatPace(summary.avgPace) : formatSpeed(summary.avgPace ? 3600 / summary.avgPace : null)}
          </span>
          <span className="stat-foot">
            {trend && <Delta value={-trend.change * 100} unit="%" goodWhen="up" label="vitesse, 2ᵉ moitié vs 1ʳᵉ" />}
          </span>
        </div>
        </div>
      </div>

      <ChartCard
        title={bucket === 'day' ? 'Distance par jour' : bucket === 'week' ? 'Distance par semaine' : 'Distance par mois'}
        empty={summary.distanceKm === 0}
        table={{ columns: ['Période', 'km', 'min'], rows: barData.map((d) => [d.label, formatNumber(d.km, 1), d.min]) }}
      >
        <BarsChart data={barData} series={[{ key: 'km', label: 'Distance', color: SERIES_COLORS[0]! }]} unit="km" format={(v) => formatNumber(v, 1)} ariaLabel="Distance par période" />
      </ChartCard>

      <ChartCard
        title={bucket === 'day' ? 'Temps d’activité par jour' : bucket === 'week' ? 'Temps d’activité par semaine' : 'Temps d’activité par mois'}
        empty={summary.count === 0}
        table={{ columns: ['Période', 'min'], rows: barData.map((d) => [d.label, d.min]) }}
      >
        <BarsChart data={barData} series={[{ key: 'min', label: 'Durée', color: SERIES_COLORS[2]! }]} unit="min" ariaLabel="Durée par période" />
      </ChartCard>

      <ChartCard
        title={usesPace ? 'Allure par activité' : 'Vitesse par activité'}
        subtitle={usesPace ? 'Plus la courbe descend, plus vous êtes rapide.' : undefined}
        empty={paced.length === 0}
        emptyText="Renseignez la distance de vos activités pour suivre l’allure."
        table={{
          columns: ['Date', 'Activité', usesPace ? 'Allure' : 'Vitesse'],
          rows: [...paced].reverse().map((r) => [formatDayYear(r.date), activityLabel(r), usesPace ? formatPace(pace(r)) : formatSpeed(speed(r))]),
        }}
      >
        <TimeChart
          data={paced.map((r) => ({ date: r.date, v: usesPace ? pace(r) : speed(r) }))}
          series={[{ key: 'v', label: usesPace ? 'Allure' : 'Vitesse', color: SERIES_COLORS[1]! }]}
          period={period.period}
          format={usesPace ? (v) => formatClock(v) : (v) => formatNumber(v, 1)}
          unit={usesPace ? '/km' : 'km/h'}
          ariaLabel={usesPace ? 'Évolution de l’allure' : 'Évolution de la vitesse'}
        />
      </ChartCard>

      <Card title="Meilleures performances" subtitle="Toutes périodes confondues, pour la sélection.">
        <div>
          <div className="kv">
            <span>Plus longue distance</span>
            <span>
              {bests.longestDistance ? `${formatNumber(bests.longestDistance.distanceKm, 2)} km · ${formatDayYear(bests.longestDistance.date)}` : '—'}
            </span>
          </div>
          <div className="kv">
            <span>Plus longue durée</span>
            <span>{bests.longestDuration ? `${formatClock(bests.longestDuration.durationSec)} · ${formatDayYear(bests.longestDuration.date)}` : '—'}</span>
          </div>
          <div className="kv">
            <span>Meilleure allure (≥ 1 km)</span>
            <span>{bests.bestPace ? `${formatPace(pace(bests.bestPace))} · ${formatDayYear(bests.bestPace.date)}` : '—'}</span>
          </div>
        </div>
      </Card>
    </div>
  );
}

function EventsTab() {
  const events = useRows('events');
  const [editing, setEditing] = useState(false);
  if (!events) return <Loading />;
  const sorted = [...events].sort((a, b) => (a.eventDate < b.eventDate ? -1 : 1));
  const upcoming = sorted.filter((e) => e.status === 'upcoming');
  const past = sorted.filter((e) => e.status !== 'upcoming').reverse();
  const row = (e: LocalRow<'events'>) => {
    const days = diffDays(today(), e.eventDate);
    return (
      <Link key={e.id} to={`/cardio/evenement/${e.id}`} className="list-item">
        <span className={`list-icon ${e.status === 'upcoming' ? 'info' : e.status === 'done' ? 'good' : ''}`}>
          <Flag size={18} aria-hidden />
        </span>
        <span className="list-item-main">
          <span className="list-item-title">{e.name}</span>
          <span className="list-item-sub">
            {EVENT_KIND_LABELS[e.kind]} · {formatDayYear(e.eventDate)}
            {e.location && ` · ${e.location}`}
          </span>
        </span>
        <span className="list-item-end small">
          {e.status === 'upcoming' ? (days >= 0 ? <span className="badge info">J-{days}</span> : <span className="badge bad">Date passée</span>) : <span className={`badge ${e.status === 'done' ? 'good' : ''}`}>{EVENT_STATUS_LABELS[e.status]}</span>}
        </span>
      </Link>
    );
  };
  return (
    <div className="stack">
      <button type="button" className="btn subtle" onClick={() => setEditing(true)}>
        <Plus size={18} aria-hidden /> Nouvel événement
      </button>
      {sorted.length === 0 && (
        <Empty icon={Flag} title="Aucun événement">
          Préparez un HYROX, un 10 km, un semi-marathon… : suivez le compte à rebours, vos étapes de préparation et les
          séances qui y sont rattachées.
        </Empty>
      )}
      {upcoming.length > 0 && (
        <Card title="À venir" flush>
          <div className="list">{upcoming.map(row)}</div>
        </Card>
      )}
      {past.length > 0 && (
        <Card title="Passés" flush>
          <div className="list">{past.map(row)}</div>
        </Card>
      )}
      <EventSheet open={editing} onClose={() => setEditing(false)} row={null} />
    </div>
  );
}

export const EVENT_FIELDS: FieldDef[] = [
  { name: 'name', label: 'Nom', type: 'text', required: true, full: true, placeholder: 'HYROX Paris, Semi de Lyon…' },
  { name: 'kind', label: 'Type', type: 'select', required: true, options: EVENT_KINDS.map((k) => ({ value: k, label: EVENT_KIND_LABELS[k] })) },
  { name: 'eventDate', label: 'Date de l’événement', type: 'date', required: true },
  { name: 'prepStartDate', label: 'Début de la préparation', type: 'date' },
  { name: 'distanceKm', label: 'Distance', type: 'number', unit: 'km' },
  { name: 'targetTimeSec', label: 'Temps visé', type: 'duration', placeholder: 'h:mm:ss' },
  { name: 'location', label: 'Lieu', type: 'text' },
  { name: 'status', label: 'Statut', type: 'select', required: true, options: Object.entries(EVENT_STATUS_LABELS).map(([value, label]) => ({ value, label })) },
  { name: 'resultTimeSec', label: 'Temps réalisé', type: 'duration', placeholder: 'h:mm:ss', visible: (v) => v.status === 'done' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

export function EventSheet(props: { open: boolean; onClose: () => void; row: LocalRow<'events'> | null; onDeleted?: () => void }) {
  const confirm = useConfirm();
  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.row ? 'Modifier l’événement' : 'Nouvel événement'}>
      <EntityForm
        key={props.row?.id ?? 'new'}
        fields={EVENT_FIELDS}
        initial={props.row ? { ...props.row } : { kind: 'run', status: 'upcoming', prepStartDate: today(), location: '', notes: '' }}
        onCancel={props.onClose}
        onDelete={
          props.row
            ? async () => {
                if (await confirm({ title: 'Supprimer cet événement ?', message: 'Les activités rattachées sont conservées.', confirmLabel: 'Supprimer', danger: true })) {
                  await removeRow('events', props.row!.id);
                  props.onClose();
                  props.onDeleted?.();
                }
              }
            : undefined
        }
        onSubmit={async (values) => {
          if (values.prepStartDate && values.eventDate && String(values.prepStartDate) > String(values.eventDate)) {
            throw new Error('La préparation doit commencer avant l’événement.');
          }
          await saveRow('events', { ...(props.row ? { id: props.row.id } : {}), ...values } as never);
          props.onClose();
        }}
      />
    </Sheet>
  );
}

export default function CardioPage() {
  const rows = useRows('cardio_activities');
  const [tab, setTab] = useTabParam(TABS);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<CardioActivity | 'new' | null>(null);

  useEffect(() => {
    if (params.get('nouveau') === '1') {
      setEditing('new');
      const copy = new URLSearchParams(params);
      copy.delete('nouveau');
      setParams(copy, { replace: true });
    }
  }, [params, setParams]);

  return (
    <Page
      title="Cardio"
      back="/profil"
      backOn="mobile"
      subtitle="Course, vélo, rameur, marche… et préparation d’événements"
      actions={
        <button type="button" className="btn primary" onClick={() => setEditing('new')}>
          <Plus size={18} aria-hidden /> Activité
        </button>
      }
    >
      <div className="tabs" role="tablist" aria-label="Sections cardio">
        {TABS.map((t) => (
          <button key={t.value} type="button" role="tab" className="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
      {!rows ? (
        <Loading />
      ) : tab === 'activites' ? (
        <ActivitiesTab rows={rows} onEdit={setEditing} />
      ) : tab === 'statistiques' ? (
        <StatsTab rows={rows} />
      ) : (
        <EventsTab />
      )}
      <ActivitySheet open={editing !== null} onClose={() => setEditing(null)} row={editing === 'new' ? null : editing} />
    </Page>
  );
}
