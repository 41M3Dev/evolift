import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { EVENT_KIND_LABELS, EVENT_STATUS_LABELS } from '@korvyxa/shared';
import { BarsChart, ChartCard, SERIES_COLORS } from '../../components/charts.tsx';
import { Card, Empty, Loading, Page, Progress } from '../../components/ui.tsx';
import { useRow, useRows, useRowsWhere } from '../../db/hooks.ts';
import { patchRow, removeRow, saveRow } from '../../db/repo.ts';
import { activityLabel, cardioSummary, sortActivities, type CardioActivity } from '../../domain/cardio.ts';
import { diffDays, formatDay, formatDayYear, formatRelativeDay, today, weekStart } from '../../lib/dates.ts';
import { formatClock, formatDuration, formatNumber, formatPace } from '../../lib/format.ts';
import { bucketsIn } from '../../lib/periods.ts';
import { ActivitySheet, EventSheet } from './CardioPage.tsx';

export default function EventPage() {
  const { id } = useParams();
  const event = useRow('events', id);
  const milestones = useRowsWhere('event_milestones', 'eventId', id);
  const activities = useRows('cardio_activities');
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [activity, setActivity] = useState<CardioActivity | 'new' | null>(null);
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');

  if (event === undefined || !milestones || !activities) return <Loading />;
  if (event === null) {
    return (
      <Page title="Événement introuvable" back="/cardio?onglet=evenements">
        <Empty title="Cet événement n'existe plus" />
      </Page>
    );
  }

  const linked = sortActivities(activities.filter((a) => a.eventId === event.id));
  const summary = cardioSummary(linked);
  const days = diffDays(today(), event.eventDate);
  const prepStart = event.prepStartDate ?? linked[0]?.date ?? null;
  const prepRatio = prepStart ? Math.min(1, Math.max(0, diffDays(prepStart, today()) / Math.max(1, diffDays(prepStart, event.eventDate)))) : null;
  const sortedMilestones = [...milestones].sort((a, b) => Number(a.done) - Number(b.done) || (a.dueDate ?? '9') .localeCompare(b.dueDate ?? '9') || a.position - b.position);
  const done = milestones.filter((m) => m.done).length;

  const weeks = prepStart ? bucketsIn({ from: prepStart, to: event.eventDate < today() ? event.eventDate : today() }, 'week') : [];
  const weekData = weeks.map((w) => {
    const inWeek = linked.filter((a) => weekStart(a.date) === w);
    return { label: formatDay(w), km: Math.round(inWeek.reduce((t, a) => t + (a.distanceKm ?? 0), 0) * 10) / 10, sessions: inWeek.length };
  });

  const addMilestone = async () => {
    if (!title.trim()) return;
    await saveRow('event_milestones', { eventId: event.id, title: title.trim(), dueDate: due || null, position: milestones.length });
    setTitle('');
    setDue('');
  };

  return (
    <Page
      title={event.name}
      back="/cardio?onglet=evenements"
      subtitle={`${EVENT_KIND_LABELS[event.kind]} · ${formatDayYear(event.eventDate)}${event.location ? ` · ${event.location}` : ''}`}
      actions={
        <>
          <button type="button" className="btn ghost icon" aria-label="Modifier l'événement" onClick={() => setEditing(true)}>
            <Pencil size={18} aria-hidden />
          </button>
          <button type="button" className="btn primary" onClick={() => setActivity('new')}>
            <Plus size={18} aria-hidden /> Séance de préparation
          </button>
        </>
      }
    >
      <div className="card">
        <div className="stat-group auto">
        <div className="card stat">
          <span className="stat-label">{event.status === 'upcoming' ? 'Compte à rebours' : 'Statut'}</span>
          <span className="stat-value num">
            {event.status === 'upcoming' ? (days >= 0 ? `J-${days}` : 'Passé') : EVENT_STATUS_LABELS[event.status]}
          </span>
          {prepRatio != null && event.status === 'upcoming' && <Progress ratio={prepRatio} label="Avancement de la préparation" />}
        </div>
        <div className="card stat">
          <span className="stat-label">Objectif</span>
          <span className="stat-value num">{event.targetTimeSec != null ? formatClock(event.targetTimeSec) : '—'}</span>
          <span className="stat-foot">
            {event.targetTimeSec != null && event.distanceKm ? `soit ${formatPace(event.targetTimeSec / event.distanceKm)}` : event.distanceKm ? `${formatNumber(event.distanceKm, 1)} km` : ''}
          </span>
        </div>
        {event.status === 'done' && (
          <div className="card stat">
            <span className="stat-label">Résultat</span>
            <span className="stat-value num">{event.resultTimeSec != null ? formatClock(event.resultTimeSec) : '—'}</span>
            <span className="stat-foot">
              {event.resultTimeSec != null && event.targetTimeSec != null &&
                (event.resultTimeSec <= event.targetTimeSec ? 'Objectif atteint' : `${formatClock(event.resultTimeSec - event.targetTimeSec)} au-dessus de l’objectif`)}
            </span>
          </div>
        )}
        <div className="card stat">
          <span className="stat-label">Préparation</span>
          <span className="stat-value num">{summary.count}</span>
          <span className="stat-foot">
            séances · {formatNumber(summary.distanceKm, 1)} km · {formatDuration(summary.durationSec)}
          </span>
        </div>
        </div>
      </div>

      <Card title="Étapes de préparation" subtitle={milestones.length ? `${done}/${milestones.length} réalisées` : undefined}>
        <div className="stack tight">
          {sortedMilestones.map((m) => (
            <div key={m.id} className="row">
              <button
                type="button"
                className="set-check"
                aria-pressed={m.done}
                aria-label={m.done ? `Marquer « ${m.title} » comme non faite` : `Marquer « ${m.title} » comme faite`}
                onClick={() => void patchRow('event_milestones', m.id, { done: !m.done })}
              >
                <Check size={18} aria-hidden />
              </button>
              <span className="grow" style={{ textDecoration: m.done ? 'line-through' : undefined, color: m.done ? 'var(--text-3)' : undefined }}>
                {m.title}
                {m.dueDate && <span className="small muted"> · {formatDayYear(m.dueDate)}</span>}
              </span>
              <button type="button" className="btn ghost icon sm" aria-label={`Supprimer « ${m.title} »`} onClick={() => void removeRow('event_milestones', m.id)}>
                <Trash2 size={16} aria-hidden />
              </button>
            </div>
          ))}
          <form
            className="row tight wrap field-row"
            onSubmit={(e) => {
              e.preventDefault();
              void addMilestone();
            }}
          >
            <input className="input grow" style={{ minWidth: 180 }} placeholder="Ex. sortie longue 18 km, test 1 km sled push…" aria-label="Nouvelle étape" value={title} onChange={(e) => setTitle(e.target.value)} />
            <input type="date" className="input" style={{ width: 'auto' }} aria-label="Échéance" value={due} onChange={(e) => setDue(e.target.value)} />
            <button type="submit" className="btn subtle" disabled={!title.trim()}>
              <Plus size={18} aria-hidden /> Ajouter
            </button>
          </form>
        </div>
      </Card>

      {weekData.length > 0 && (
        <ChartCard
          title="Volume de préparation par semaine"
          empty={linked.length === 0}
          emptyText="Rattachez vos activités cardio à cet événement pour suivre la charge de préparation."
          table={{ columns: ['Semaine du', 'km', 'Séances'], rows: weekData.map((w) => [w.label, formatNumber(w.km, 1), w.sessions]) }}
        >
          <BarsChart data={weekData} series={[{ key: 'km', label: 'Distance', color: SERIES_COLORS[0]! }]} unit="km" format={(v) => formatNumber(v, 1)} ariaLabel="Distance par semaine de préparation" />
        </ChartCard>
      )}

      <Card title="Séances rattachées" flush>
        {linked.length === 0 ? (
          <Empty compact title="Aucune séance rattachée">Choisissez cet événement dans le champ « Préparation de » d’une activité cardio.</Empty>
        ) : (
          <div className="list">
            {[...linked].reverse().map((a) => (
              <button key={a.id} type="button" className="list-item" onClick={() => setActivity(a)}>
                <span className="list-item-main">
                  <span className="list-item-title">{activityLabel(a)}</span>
                  <span className="list-item-sub">{formatRelativeDay(a.date)}</span>
                </span>
                <span className="list-item-end">
                  {a.distanceKm != null ? `${formatNumber(a.distanceKm, 2)} km · ` : ''}
                  {formatClock(a.durationSec)}
                </span>
              </button>
            ))}
          </div>
        )}
      </Card>

      {event.notes && (
        <Card title="Notes">
          <p className="secondary" style={{ whiteSpace: 'pre-wrap' }}>
            {event.notes}
          </p>
        </Card>
      )}

      <EventSheet open={editing} onClose={() => setEditing(false)} row={event} onDeleted={() => navigate('/cardio?onglet=evenements', { replace: true })} />
      <ActivitySheet open={activity !== null} onClose={() => setActivity(null)} row={activity === 'new' ? null : activity} eventId={event.id} />
    </Page>
  );
}
