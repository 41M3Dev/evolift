import { describe, expect, it } from 'vitest';
import { niceTicks } from './charts.tsx';

describe('graduations des graphiques', () => {
  it('produit des graduations rondes et régulières', () => {
    expect(niceTicks([82.4, 88.6], false)).toEqual([82, 84, 86, 88, 90]);
    expect(niceTicks([15.2, 33.1], false)).toEqual([15, 20, 25, 30, 35]);
    expect(niceTicks([120, 3480], true)).toEqual([0, 1000, 2000, 3000, 4000]);
    const ticks = niceTicks([0.31, 0.38], false);
    const steps = ticks.slice(1).map((t, i) => Math.round((t - ticks[i]!) * 1e6));
    expect(new Set(steps).size).toBe(1);
  });

  it('gère une valeur unique', () => {
    const ticks = niceTicks([80], false);
    expect(ticks[0]).toBeLessThan(80);
    expect(ticks[ticks.length - 1]).toBeGreaterThan(80);
  });
});
