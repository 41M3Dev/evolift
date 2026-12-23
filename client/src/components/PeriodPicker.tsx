import { useMemo } from 'react';
import { PERIOD_KEYS, type PeriodKey } from '@korvyxa/shared';
import { today } from '../lib/dates.ts';
import { PERIOD_LABELS, resolvePeriod, type Period } from '../lib/periods.ts';
import { Segmented, useSessionState } from './ui.tsx';

export interface PeriodState {
  key: PeriodKey;
  period: Period;
  setKey: (key: PeriodKey) => void;
  custom: Period;
  setCustom: (period: Period) => void;
}

/** `storageKey` : la période choisie est conservée le temps de la session (retour sur l'écran compris). */
export function usePeriodState(initial: PeriodKey = '30d', storageKey?: string): PeriodState {
  const [key, setKey] = useSessionState<PeriodKey>(storageKey && `${storageKey}.periode`, initial);
  const [custom, setCustom] = useSessionState<Period>(storageKey && `${storageKey}.dates`, () => resolvePeriod('30d'));
  const period = useMemo(() => resolvePeriod(key, custom), [key, custom]);
  return { key, period, setKey, custom, setCustom };
}

const OPTIONS = PERIOD_KEYS.map((value) => ({ value, label: PERIOD_LABELS[value] }));

/** Filtre de plage de dates : préréglages d'abord, plage personnalisée affichée à la demande. */
export function PeriodPicker({ state, onKeyChange }: { state: PeriodState; onKeyChange?: (key: PeriodKey) => void }) {
  return (
    <div className="stack tight">
      <Segmented
        label="Période"
        options={OPTIONS}
        value={state.key}
        onChange={(key) => {
          state.setKey(key);
          onKeyChange?.(key);
        }}
      />
      {state.key === 'custom' && (
        <div className="row tight">
          <label className="field grow">
            <span className="field-label">Du</span>
            <input
              type="date"
              className="input"
              value={state.custom.from}
              max={state.custom.to}
              onChange={(e) => e.target.value && state.setCustom({ ...state.custom, from: e.target.value })}
            />
          </label>
          <label className="field grow">
            <span className="field-label">Au</span>
            <input
              type="date"
              className="input"
              value={state.custom.to}
              min={state.custom.from}
              max={today()}
              onChange={(e) => e.target.value && state.setCustom({ ...state.custom, to: e.target.value })}
            />
          </label>
        </div>
      )}
    </div>
  );
}
