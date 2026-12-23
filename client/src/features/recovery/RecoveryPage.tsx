import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Info, Moon, Plus } from 'lucide-react';
import { ChartCard, SERIES_COLORS, ScatterPlot, TimeChart } from '../../components/charts.tsx';
import { EntityForm, type FieldDef } from '../../components/EntityForm.tsx';
import { PeriodPicker, usePeriodState } from '../../components/PeriodPicker.tsx';
import { useConfirm } from '../../components/Toast.tsx';
import { Card, Chips, Empty, Loading, Page, Sheet, useSessionState, useTabParam } from '../../components/ui.tsx';
import { useRows, useTraining } from '../../db/hooks.ts';
import { removeRow, saveRow } from '../../db/repo.ts';
import {
  MIN_CORRELATION_POINTS,
  RECOVERY_FIELDS,
  RECOVERY_META,
  describeCorrelation,
  recoverySummary,
  recoveryVsVolume,
  sortLogs,
  type RecoveryLog,
} from '../../domain/recovery.ts';
import { formatDayYear, formatRelativeDay, today } from '../../lib/dates.ts';
import { formatDuration, formatNumber } from '../../lib/format.ts';
import { inPeriod } from '../../lib/periods.ts';

const TABS = [
  { value: 'journal', label: 'Journal' },
  { value: 'tendances', label: 'Tendances' },
  { value: 'performances', label: 'Lien avec l’entraînement' },
];

const FIELDS: FieldDef[] = [
  { name: 'date', label: 'Date (matin)', type: 'date', required: true, hint: 'Le sommeil saisi est celui de la nuit précédente.' },
  { name: 'sleepMin', label: 'Durée de sommeil', type: 'duration', placeholder: 'h:mm' },
  ...RECOVERY_FIELDS.map((f): FieldDef => ({ name: f, label: RECOVERY_META[f].label, type: 'score', low: RECOVERY_META[f].low, high: RECOVERY_META[f].high })),
  { name: 'restingHr', label: 'Fréquence cardiaque au repos', type: 'number', unit: 'bpm', integer: true, hint: 'Facultatif, si votre montre ou une mesure au réveil la fournit.' },
  { name: 'note', label: 'Notes', type: 'textarea' },
];

/**
 * Le sommeil est saisi en « h:mm » dans un champ de durée. Ce champ lit « a:b » comme a×60+b et un nombre
 * seul n comme n×60, ce qui correspond exactement au nombre de minutes pour « h:mm » / des heures, donc la valeur est
 * stockée telle quelle (en minutes) et réaffichée avec le même format horaire « h:mm ».
 */
function RecoverySheet({ open, onClose, row }: { open: boolean; onClose: () => void; row: RecoveryLog | null }) {
  const confirm = useConfirm();
  const logs = useRows('recovery_logs');
  return (
    <Sheet open={open} onClose={onClose} title={row ? 'Modifier l’entrée' : 'Sommeil et récupération'}>
      <EntityForm
        key={row?.id ?? 'new'}
        fields={FIELDS}
        initial={row ? { ...row } : { date: today(), note: '' }}
        onCancel={onClose}
        onDelete={
          row
            ? async () => {
                if (await confirm({ title: 'Supprimer cette entrée ?', confirmLabel: 'Supprimer', danger: true })) {
                  await removeRow('recovery_logs', row.id);
                  onClose();
                }
              }
            : undefined
        }
        onSubmit={async (values) => {
          const sleepMin = typeof values.sleepMin === 'number' ? Math.round(values.sleepMin) : null;
          if (sleepMin != null && sleepMin > 1440) throw new Error('Durée de sommeil invalide : utilisez le format h:mm (ex. 7:30).');
          const existing = !row ? logs?.find((l) => l.date === values.date) : undefined;
          await saveRow('recovery_logs', {
            ...(row ? { id: row.id } : existing ? { id: existing.id } : {}),
            ...values,
            sleepMin,
          } as never);
          onClose();
        }}
      >
        {() => <p className="small muted">Ces informations sont votre ressenti personnel : elles servent à repérer des tendances, pas à établir un diagnostic.</p>}
      </EntityForm>
    </Sheet>
  );
}

function JournalTab({ logs, onEdit }: { logs: RecoveryLog[]; onEdit: (row: RecoveryLog) => void }) {
  const sorted = sortLogs(logs).reverse();
  if (sorted.length === 0) {
    return (
      <Empty icon={Moon} title="Aucune entrée">
        Notez chaque matin votre sommeil, votre énergie et vos courbatures pour suivre votre récupération.
      </Empty>
    );
  }
  return (
    <div className="card flush">
      <div className="list">
        {sorted.map((l) => (
          <button key={l.id} type="button" className="list-item" onClick={() => onEdit(l)}>
            <span className="list-icon info">
              <Moon size={18} aria-hidden />
            </span>
            <span className="list-item-main">
              <span className="list-item-title">{formatRelativeDay(l.date)}</span>
              <span className="list-item-sub">
                {RECOVERY_FIELDS.filter((f) => l[f] != null)
                  .map((f) => `${RECOVERY_META[f].label.split(' ')[0]} ${l[f]}/5`)
                  .join(' · ') || l.note || '—'}
              </span>
            </span>
            <span className="list-item-end">
              <strong>{l.sleepMin != null ? formatDuration(l.sleepMin * 60) : ''}</strong>
              {l.restingHr != null && (
                <>
                  <br />
                  <span className="small muted">{l.restingHr} bpm</span>
                </>
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function TrendsTab({ logs }: { logs: RecoveryLog[] }) {
  const period = usePeriodState('30d', 'recuperation.tendances');
  const inRange = sortLogs(logs).filter((l) => inPeriod(l.date, period.period));
  const summary = recoverySummary(logs, period.period);
  const sleep = inRange.filter((l) => l.sleepMin != null);
  const hr = inRange.filter((l) => l.restingHr != null);
  const scoreSeries = [
    { key: 'energy', label: 'Énergie', color: SERIES_COLORS[0]! },
    { key: 'recovery', label: 'Récupération', color: SERIES_COLORS[2]! },
    { key: 'fatigue', label: 'Fatigue', color: SERIES_COLORS[1]! },
  ];
  return (
    <div className="stack">
      <PeriodPicker state={period} />
      <div className="card">
        <div className="stat-group auto">
        <div className="card stat">
          <span className="stat-label">Sommeil moyen</span>
          <span className="stat-value num" style={{ fontSize: '1.5rem' }}>
            {summary.sleepMin != null ? formatDuration(summary.sleepMin * 60) : '—'}
          </span>
          <span className="stat-foot">{sleep.length} nuit(s) renseignée(s)</span>
        </div>
        {RECOVERY_FIELDS.map((f) => (
          <div key={f} className="card stat">
            <span className="stat-label">{RECOVERY_META[f].label}</span>
            <span className="stat-value num">
              {summary.scores[f] != null ? formatNumber(summary.scores[f], 1) : '—'}
              <span className="unit">/5</span>
            </span>
          </div>
        ))}
        <div className="card stat">
          <span className="stat-label">FC au repos</span>
          <span className="stat-value num">
            {summary.restingHr != null ? formatNumber(summary.restingHr, 0) : '—'}
            <span className="unit">bpm</span>
          </span>
        </div>
        </div>
      </div>
      <ChartCard
        title="Durée de sommeil"
        empty={sleep.length === 0}
        table={{ columns: ['Date', 'Sommeil'], rows: [...sleep].reverse().map((l) => [formatDayYear(l.date), formatDuration(l.sleepMin! * 60)]) }}
      >
        <TimeChart
          data={sleep.map((l) => ({ date: l.date, h: Math.round((l.sleepMin! / 60) * 100) / 100 }))}
          series={[{ key: 'h', label: 'Sommeil', color: SERIES_COLORS[6]! }]}
          period={period.period}
          unit="h"
          ariaLabel="Durée de sommeil"
        />
      </ChartCard>
      <ChartCard
        title="Ressenti (1 à 5)"
        series={scoreSeries}
        empty={inRange.every((l) => l.energy == null && l.recovery == null && l.fatigue == null)}
        table={{
          columns: ['Date', 'Énergie', 'Récupération', 'Fatigue'],
          rows: [...inRange].reverse().map((l) => [formatDayYear(l.date), l.energy ?? '—', l.recovery ?? '—', l.fatigue ?? '—']),
        }}
      >
        <TimeChart
          data={inRange.map((l) => ({ date: l.date, energy: l.energy, recovery: l.recovery, fatigue: l.fatigue }))}
          series={scoreSeries}
          period={period.period}
          format={(v) => formatNumber(v, 0)}
          ariaLabel="Énergie, récupération et fatigue ressenties"
        />
      </ChartCard>
      {hr.length > 0 && (
        <ChartCard title="Fréquence cardiaque au repos" table={{ columns: ['Date', 'bpm'], rows: [...hr].reverse().map((l) => [formatDayYear(l.date), l.restingHr!]) }}>
          <TimeChart
            data={hr.map((l) => ({ date: l.date, v: l.restingHr }))}
            series={[{ key: 'v', label: 'FC repos', color: SERIES_COLORS[7]! }]}
            period={period.period}
            unit="bpm"
            format={(v) => formatNumber(v, 0)}
            ariaLabel="Fréquence cardiaque au repos"
          />
        </ChartCard>
      )}
    </div>
  );
}

const CORRELATION_OPTIONS = [
  { value: 'sleep', label: 'Sommeil' },
  { value: 'energy', label: 'Énergie' },
  { value: 'recovery', label: 'Récupération' },
  { value: 'soreness', label: 'Courbatures' },
];

function PerformanceTab({ logs }: { logs: RecoveryLog[] }) {
  const index = useTraining();
  const [measure, setMeasure] = useSessionState('recuperation.lien.mesure', 'sleep');
  const correlation = useMemo(() => {
    if (!index) return null;
    const pick = (l: RecoveryLog) =>
      measure === 'sleep' ? (l.sleepMin != null ? l.sleepMin / 60 : null) : (l[measure as 'energy' | 'recovery' | 'soreness'] ?? null);
    return recoveryVsVolume(logs, index, pick);
  }, [index, logs, measure]);
  if (!index) return <Loading />;
  const label = CORRELATION_OPTIONS.find((o) => o.value === measure)!.label;
  return (
    <div className="stack">
      <div className="banner">
        <Info size={16} aria-hidden />
        <span>
          Chaque point associe une séance de musculation au ressenti noté le matin même. Il s’agit d’une tendance observée dans
          vos propres données, pas d’une relation de cause à effet ni d’un avis médical.
        </span>
      </div>
      <Chips label="Mesure de récupération" options={CORRELATION_OPTIONS} value={measure} onChange={setMeasure} />
      {correlation ? (
        <ChartCard
          title={`${label} et volume de la séance`}
          subtitle={`${describeCorrelation(correlation.r)} (coefficient de Pearson r = ${formatNumber(correlation.r, 2)}, ${correlation.n} séances).`}
          table={{
            columns: ['Date', label, 'Volume (kg)'],
            rows: [...correlation.points].reverse().map((p) => [formatDayYear(p.date), formatNumber(p.x, 1), formatNumber(p.y, 0)]),
          }}
        >
          <ScatterPlot
            points={correlation.points}
            xLabel={measure === 'sleep' ? 'Sommeil (h)' : `${label} (1–5)`}
            yLabel="Volume (kg)"
            ariaLabel={`Nuage de points : ${label} et volume d’entraînement`}
          />
        </ChartCard>
      ) : (
        <Empty compact title="Pas assez de données">
          Il faut au moins {MIN_CORRELATION_POINTS} séances de musculation avec une entrée de récupération le même jour pour
          afficher une tendance.
        </Empty>
      )}
    </div>
  );
}

export default function RecoveryPage() {
  const logs = useRows('recovery_logs');
  const [tab, setTab] = useTabParam(TABS);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<RecoveryLog | 'new' | null>(null);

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
      title="Récupération"
      back="/profil"
      backOn="mobile"
      subtitle="Sommeil, énergie, fatigue et courbatures"
      actions={
        <button type="button" className="btn primary" onClick={() => setEditing('new')}>
          <Plus size={18} aria-hidden /> Entrée
        </button>
      }
    >
      <div className="tabs" role="tablist" aria-label="Sections récupération">
        {TABS.map((t) => (
          <button key={t.value} type="button" role="tab" className="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
      {!logs ? (
        <Loading />
      ) : tab === 'journal' ? (
        <JournalTab logs={logs} onEdit={setEditing} />
      ) : tab === 'tendances' ? (
        <TrendsTab logs={logs} />
      ) : (
        <PerformanceTab logs={logs} />
      )}
      <RecoverySheet open={editing !== null} onClose={() => setEditing(null)} row={editing === 'new' ? null : editing} />
      <Card>
        <p className="small secondary">Astuce : ajoutez l’entrée chaque matin depuis le bouton « Ajouter » de l’accueil.</p>
      </Card>
    </Page>
  );
}
