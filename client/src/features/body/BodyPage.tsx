import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Camera, Info, Plus, Ruler, Scale } from 'lucide-react';
import { BODY_FIELDS, BODY_FIELD_META, PHOTO_POSES, PHOTO_POSE_LABELS, type PhotoPose } from '@korvyxa/shared';
import { ChartCard, SERIES_COLORS, TimeChart } from '../../components/charts.tsx';
import { EntityForm, type FieldDef, type Values } from '../../components/EntityForm.tsx';
import { PeriodPicker, usePeriodState } from '../../components/PeriodPicker.tsx';
import { useConfirm, useToast } from '../../components/Toast.tsx';
import { Card, Chips, Delta, Empty, Loading, Page, Sheet, useSessionState, useTabParam } from '../../components/ui.tsx';
import type { LocalRow } from '../../db/db.ts';
import { useRows, useSettings } from '../../db/hooks.ts';
import { removeRow, saveRow } from '../../db/repo.ts';
import {
  changeOver,
  compareMeasurements,
  compositionSeries,
  fieldValue,
  series,
  sortMeasurements,
  weeklyRate,
  type Measurement,
} from '../../domain/body.ts';
import { formatDayYear, formatRelativeDay, today } from '../../lib/dates.ts';
import { formatNumber } from '../../lib/format.ts';
import { prepareImage } from '../../lib/image.ts';

const TABS = [
  { value: 'mesures', label: 'Mesures' },
  { value: 'evolution', label: 'Évolution' },
  { value: 'comparer', label: 'Comparer' },
  { value: 'photos', label: 'Photos' },
];

interface FieldInfo {
  key: string;
  label: string;
  unit: string;
  estimated?: boolean;
}

function useFieldInfos(): FieldInfo[] {
  const { settings } = useSettings();
  return useMemo(
    () => [
      ...BODY_FIELDS.map((key) => ({ key, ...BODY_FIELD_META[key] })),
      ...settings.customMeasurements.map((m) => ({ key: m.key, label: m.label, unit: m.unit })),
    ],
    [settings.customMeasurements],
  );
}

export const ESTIMATE_NOTE =
  'Les pourcentages de masse grasse, musculaire et hydrique issus d’une balance à impédancemétrie sont des estimations, utiles pour suivre une tendance mais pas des mesures médicales.';

function MeasurementSheet(props: { open: boolean; onClose: () => void; row: Measurement | null }) {
  const { settings } = useSettings();
  const confirm = useConfirm();
  const custom = settings.customMeasurements;
  const fields: FieldDef[] = [
    { name: 'date', label: 'Date', type: 'date', required: true },
    ...BODY_FIELDS.map((key): FieldDef => ({
      name: key,
      label: BODY_FIELD_META[key].estimated ? `${BODY_FIELD_META[key].label} (est.)` : BODY_FIELD_META[key].label,
      type: 'number',
      unit: BODY_FIELD_META[key].unit,
    })),
    ...custom.map((m): FieldDef => ({ name: `custom.${m.key}`, label: m.label, type: 'number', unit: m.unit })),
    { name: 'note', label: 'Commentaire', type: 'textarea', placeholder: 'Conditions de la mesure, ressenti…' },
  ];
  const initial: Values = props.row
    ? { ...props.row, ...Object.fromEntries(custom.map((m) => [`custom.${m.key}`, props.row!.custom?.[m.key] ?? null])) }
    : { date: today(), note: '' };

  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.row ? 'Modifier la mesure' : 'Nouvelle mesure'}>
      <EntityForm
        key={props.row?.id ?? 'new'}
        fields={fields}
        initial={initial}
        onCancel={props.onClose}
        onDelete={
          props.row
            ? async () => {
                if (await confirm({ title: 'Supprimer cette mesure ?', confirmLabel: 'Supprimer', danger: true })) {
                  await removeRow('body_measurements', props.row!.id);
                  props.onClose();
                }
              }
            : undefined
        }
        onSubmit={async (values) => {
          const customValues: Record<string, number> = { ...(props.row?.custom ?? {}) };
          for (const m of custom) {
            const v = values[`custom.${m.key}`];
            if (typeof v === 'number') customValues[m.key] = v;
            else delete customValues[m.key];
          }
          const data: Record<string, unknown> = { date: values.date, note: values.note ?? '', custom: customValues };
          for (const key of BODY_FIELDS) data[key] = values[key] ?? null;
          const hasValue = BODY_FIELDS.some((k) => data[k] != null) || Object.keys(customValues).length > 0;
          if (!hasValue) throw new Error('Renseignez au moins une valeur.');
          await saveRow('body_measurements', { ...(props.row ? { id: props.row.id } : {}), ...data } as never);
          props.onClose();
        }}
      >
        {() => <p className="small muted">{ESTIMATE_NOTE}</p>}
      </EntityForm>
    </Sheet>
  );
}

function MeasuresTab({ rows, fields, onEdit }: { rows: Measurement[]; fields: FieldInfo[]; onEdit: (row: Measurement) => void }) {
  const sorted = sortMeasurements(rows).reverse();
  const [limit, setLimit] = useState(40);
  if (sorted.length === 0) {
    return (
      <Empty icon={Scale} title="Aucune mesure">
        Enregistrez votre poids, vos mensurations ou votre composition corporelle. Toutes les valeurs sont facultatives.
      </Empty>
    );
  }
  const describe = (row: Measurement) =>
    fields
      .filter((f) => f.key !== 'weightKg')
      .map((f) => ({ f, v: fieldValue(row, f.key) }))
      .filter((x) => x.v != null)
      .map((x) => `${x.f.label} ${formatNumber(x.v, 1)} ${x.f.unit}`)
      .join(' · ');
  return (
    <div className="stack">
      <div className="card flush">
        <div className="list">
          {sorted.slice(0, limit).map((row) => (
            <button key={row.id} type="button" className="list-item" onClick={() => onEdit(row)}>
              <span className="list-item-main">
                <span className="list-item-title">{formatRelativeDay(row.date)}</span>
                <span className="list-item-sub">{describe(row) || row.note || '—'}</span>
              </span>
              <span className="list-item-end">
                <strong>{row.weightKg != null ? `${formatNumber(row.weightKg, 1)} kg` : ''}</strong>
              </span>
            </button>
          ))}
        </div>
      </div>
      {sorted.length > limit && (
        <button type="button" className="btn subtle" onClick={() => setLimit((l) => l + 40)}>
          Afficher plus
        </button>
      )}
    </div>
  );
}

function EvolutionTab({ rows, fields }: { rows: Measurement[]; fields: FieldInfo[] }) {
  const period = usePeriodState('3m', 'corps.evolution');
  const available = fields.filter((f) => series(rows, f.key).length > 0);
  const [field, setField] = useSessionState<string>('corps.evolution.mesure', available[0]?.key ?? 'weightKg');
  const info = fields.find((f) => f.key === field) ?? fields[0]!;
  const points = series(rows, field, period.period);
  const change = changeOver(rows, field, period.period);
  const rate = weeklyRate(points);
  const comp = compositionSeries(rows, period.period).filter((c) => c.fatMassKg != null || c.muscleMassKg != null);

  if (available.length === 0) return <Empty icon={Ruler} title="Pas encore de données" />;
  return (
    <div className="stack">
      <PeriodPicker state={period} />
      <Chips label="Mesure" options={available.map((f) => ({ value: f.key, label: f.label }))} value={field} onChange={setField} />
      <ChartCard
        title={info.label}
        subtitle={info.estimated ? 'Estimation (impédancemétrie ou autre méthode indirecte).' : undefined}
        empty={points.length === 0}
        table={{ columns: ['Date', `${info.label} (${info.unit})`], rows: [...points].reverse().map((p) => [formatDayYear(p.date), formatNumber(p.value, 1)]) }}
        footer={
          <div className="row wrap" style={{ gap: 16 }}>
            {change && (
              <span className="small secondary">
                Dernière valeur : <strong>{formatNumber(change.current.value, 1)} {info.unit}</strong>
                {change.delta != null && (
                  <>
                    {' '}
                    (<Delta value={change.delta} unit={info.unit} /> depuis le {formatDayYear(change.reference!.date)})
                  </>
                )}
              </span>
            )}
            {rate != null && (
              <span className="small secondary">
                Rythme moyen : <strong>{formatNumber(rate, 2)} {info.unit}/semaine</strong>
              </span>
            )}
          </div>
        }
      >
        <TimeChart
          data={points.map((p) => ({ date: p.date, v: p.value }))}
          series={[{ key: 'v', label: info.label, color: SERIES_COLORS[0]! }]}
          period={period.period}
          unit={info.unit}
          ariaLabel={`Évolution : ${info.label}`}
        />
      </ChartCard>
      {comp.length > 0 && (
        <ChartCard
          title="Masse grasse et masse musculaire estimées"
          subtitle="Calculées à partir du poids et des pourcentages saisis le même jour. Ce sont des estimations."
          series={[
            { key: 'fat', label: 'Masse grasse', color: SERIES_COLORS[1]! },
            { key: 'muscle', label: 'Masse musculaire', color: SERIES_COLORS[0]! },
          ]}
          table={{
            columns: ['Date', 'Masse grasse (kg)', 'Masse musculaire (kg)'],
            rows: [...comp].reverse().map((c) => [formatDayYear(c.date), formatNumber(c.fatMassKg, 1), formatNumber(c.muscleMassKg, 1)]),
          }}
        >
          <TimeChart
            data={comp.map((c) => ({ date: c.date, fat: c.fatMassKg, muscle: c.muscleMassKg }))}
            series={[
              { key: 'fat', label: 'Masse grasse', color: SERIES_COLORS[1]! },
              { key: 'muscle', label: 'Masse musculaire', color: SERIES_COLORS[0]! },
            ]}
            period={period.period}
            unit="kg"
            ariaLabel="Masse grasse et masse musculaire estimées"
          />
        </ChartCard>
      )}
    </div>
  );
}

function CompareTab({ rows, fields }: { rows: Measurement[]; fields: FieldInfo[] }) {
  const sorted = sortMeasurements(rows);
  const [a, setA] = useState(sorted[0]?.id ?? '');
  const [b, setB] = useState(sorted[sorted.length - 1]?.id ?? '');
  if (sorted.length < 2) return <Empty icon={Ruler} title="Il faut au moins deux mesures pour comparer" />;
  const ra = sorted.find((r) => r.id === a) ?? sorted[0]!;
  const rb = sorted.find((r) => r.id === b) ?? sorted[sorted.length - 1]!;
  const diff = compareMeasurements(ra, rb, fields.map((f) => f.key)).filter((d) => d.a != null || d.b != null);
  const option = (r: Measurement) => (
    <option key={r.id} value={r.id}>
      {formatDayYear(r.date)}
      {r.weightKg != null ? ` · ${formatNumber(r.weightKg, 1)} kg` : ''}
    </option>
  );
  return (
    <div className="stack">
      <div className="form-grid">
        <label className="field">
          <span className="field-label">Date de départ</span>
          <select className="select" value={ra.id} onChange={(e) => setA(e.target.value)}>
            {sorted.map(option)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Date d’arrivée</span>
          <select className="select" value={rb.id} onChange={(e) => setB(e.target.value)}>
            {sorted.map(option)}
          </select>
        </label>
      </div>
      <Card flush>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Mesure</th>
                <th scope="col">{formatDayYear(ra.date)}</th>
                <th scope="col">{formatDayYear(rb.date)}</th>
                <th scope="col">Écart</th>
              </tr>
            </thead>
            <tbody>
              {diff.map((d) => {
                const f = fields.find((x) => x.key === d.field)!;
                return (
                  <tr key={d.field}>
                    <td>
                      {f.label}
                      {f.estimated ? ' (est.)' : ''}
                    </td>
                    <td>{d.a != null ? `${formatNumber(d.a, 1)} ${f.unit}` : '—'}</td>
                    <td>{d.b != null ? `${formatNumber(d.b, 1)} ${f.unit}` : '—'}</td>
                    <td>{d.delta != null ? <Delta value={d.delta} unit={f.unit} /> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="small muted">Une valeur absente à l’une des deux dates n’est pas extrapolée : l’écart reste vide.</p>
    </div>
  );
}

function PhotosTab() {
  const photos = useRows('progress_photos');
  const toast = useToast();
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [pose, setPose] = useState<PhotoPose>('front');
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useSessionState<'all' | PhotoPose>('corps.photos.pose', 'all');
  const [selected, setSelected] = useState<string[]>([]);
  const [split, setSplit] = useState(50);
  const [viewing, setViewing] = useState<LocalRow<'progress_photos'> | null>(null);

  if (!photos) return <Loading />;
  const sorted = [...photos].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  const visible = sorted.filter((p) => filter === 'all' || p.pose === filter);
  const chosen = selected.map((id) => sorted.find((p) => p.id === id)).filter(Boolean) as LocalRow<'progress_photos'>[];
  const [before, after] = [...chosen].sort((x, y) => (x.date < y.date ? -1 : 1));

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        const image = await prepareImage(file);
        await saveRow('progress_photos', { date, pose, note: '', ...image });
      }
      toast(files.length > 1 ? `${files.length} photos ajoutées.` : 'Photo ajoutée.');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Import impossible.', { kind: 'error' });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const toggle = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current.slice(-1), id]));

  return (
    <div className="stack">
      <Card title="Ajouter une photo" subtitle="Les photos sont réduites et débarrassées de leurs métadonnées (position GPS, appareil) avant d’être enregistrées.">
        <div className="form-grid">
          <label className="field">
            <span className="field-label">Date</span>
            <input type="date" className="input" value={date} max={today()} onChange={(e) => setDate(e.target.value || today())} />
          </label>
          <label className="field">
            <span className="field-label">Angle</span>
            <select className="select" value={pose} onChange={(e) => setPose(e.target.value as PhotoPose)}>
              {PHOTO_POSES.map((p) => (
                <option key={p} value={p}>
                  {PHOTO_POSE_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <div className="full">
            <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => void upload(e.target.files)} />
            <button type="button" className="btn subtle block" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? <span className="spinner" aria-hidden /> : <Camera size={18} aria-hidden />}
              Choisir ou prendre une photo
            </button>
          </div>
        </div>
      </Card>

      {sorted.length === 0 ? (
        <Empty icon={Camera} title="Aucune photo">Prenez des photos dans les mêmes conditions (lumière, heure, tenue) pour des comparaisons fiables.</Empty>
      ) : (
        <>
          <Chips
            wrap
            label="Angle"
            options={[{ value: 'all', label: 'Tous' }, ...PHOTO_POSES.map((p) => ({ value: p, label: PHOTO_POSE_LABELS[p] }))]}
            value={filter}
            onChange={(v) => setFilter(v as 'all' | PhotoPose)}
          />
          <p className="small muted">Touchez deux photos pour les comparer en vue avant / après. Appui long ou double clic pour l’agrandir.</p>
          <div className="photo-grid">
            {[...visible].reverse().map((p) => (
              <button
                key={p.id}
                type="button"
                className="photo-tile"
                aria-pressed={selected.includes(p.id)}
                aria-label={`Photo ${PHOTO_POSE_LABELS[p.pose]} du ${formatDayYear(p.date)}`}
                onClick={() => toggle(p.id)}
                onDoubleClick={() => setViewing(p)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setViewing(p);
                }}
              >
                <img src={p.imageData} alt="" loading="lazy" width={p.width} height={p.height} />
                <span className="photo-caption">
                  {formatDayYear(p.date)} · {PHOTO_POSE_LABELS[p.pose]}
                </span>
              </button>
            ))}
          </div>
          {before && after && (
            <Card title="Avant / après" subtitle={`${formatDayYear(before.date)} → ${formatDayYear(after.date)}`}>
              <div className="stack">
                <div className="slider-compare" style={{ ['--split' as string]: `${split}%` }}>
                  <img src={before.imageData} alt={`Avant, ${formatDayYear(before.date)}`} />
                  <img className="after" src={after.imageData} alt={`Après, ${formatDayYear(after.date)}`} />
                  <span className="handle" />
                  <input type="range" min={0} max={100} value={split} aria-label="Position du curseur avant / après" onChange={(e) => setSplit(Number(e.target.value))} />
                </div>
                <div className="before-after">
                  <figure>
                    <img src={before.imageData} alt="" />
                    <figcaption>Avant · {formatDayYear(before.date)}</figcaption>
                  </figure>
                  <figure>
                    <img src={after.imageData} alt="" />
                    <figcaption>Après · {formatDayYear(after.date)}</figcaption>
                  </figure>
                </div>
              </div>
            </Card>
          )}
        </>
      )}

      <Sheet open={viewing !== null} onClose={() => setViewing(null)} title={viewing ? `${formatDayYear(viewing.date)} · ${PHOTO_POSE_LABELS[viewing.pose]}` : ''} wide>
        {viewing && (
          <div className="stack">
            <img src={viewing.imageData} alt="" style={{ borderRadius: 12, maxHeight: '60dvh', margin: '0 auto' }} />
            <EntityForm
              key={viewing.id}
              fields={[
                { name: 'date', label: 'Date', type: 'date', required: true },
                { name: 'pose', label: 'Angle', type: 'select', required: true, options: PHOTO_POSES.map((p) => ({ value: p, label: PHOTO_POSE_LABELS[p] })) },
                { name: 'note', label: 'Commentaire', type: 'textarea' },
              ]}
              initial={{ ...viewing }}
              onDelete={async () => {
                if (await confirm({ title: 'Supprimer cette photo ?', confirmLabel: 'Supprimer', danger: true })) {
                  await removeRow('progress_photos', viewing.id);
                  setSelected((s) => s.filter((x) => x !== viewing.id));
                  setViewing(null);
                }
              }}
              onSubmit={async (values) => {
                await saveRow('progress_photos', { ...viewing, ...values } as LocalRow<'progress_photos'>);
                setViewing(null);
              }}
            />
          </div>
        )}
      </Sheet>
    </div>
  );
}

export default function BodyPage() {
  const rows = useRows('body_measurements');
  const fields = useFieldInfos();
  const [tab, setTab] = useTabParam(TABS);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<Measurement | 'new' | null>(null);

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
      title="Corps"
      back="/profil"
      backOn="mobile"
      subtitle="Poids, composition corporelle, mensurations et photos"
      actions={
        <button type="button" className="btn primary" onClick={() => setEditing('new')}>
          <Plus size={18} aria-hidden /> Mesure
        </button>
      }
    >
      <div className="tabs" role="tablist" aria-label="Sections corps">
        {TABS.map((t) => (
          <button key={t.value} type="button" role="tab" className="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
      {!rows ? (
        <Loading />
      ) : tab === 'mesures' ? (
        <MeasuresTab rows={rows} fields={fields} onEdit={setEditing} />
      ) : tab === 'evolution' ? (
        <EvolutionTab rows={rows} fields={fields} />
      ) : tab === 'comparer' ? (
        <CompareTab rows={rows} fields={fields} />
      ) : (
        <PhotosTab />
      )}
      {tab !== 'photos' && (
        <div className="banner">
          <Info size={16} aria-hidden />
          <span>{ESTIMATE_NOTE}</span>
        </div>
      )}
      <MeasurementSheet open={editing !== null} onClose={() => setEditing(null)} row={editing === 'new' ? null : editing} />
    </Page>
  );
}
