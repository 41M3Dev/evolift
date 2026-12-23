import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from '../lib/csv.ts';
import { ImportError, buildBackup, csvToRows, parseBackup, planImport, tableToCsv } from './transfer.ts';
import { measurement } from '../test/fixtures.ts';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('CSV', () => {
  it('fait l’aller-retour avec guillemets, retours ligne et virgule décimale', () => {
    const csv = toCsv(['a', 'b'], [{ a: 'Texte ; "cité"\nligne 2', b: 82.5 }]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(parseCsv(csv)).toEqual([{ a: 'Texte ; "cité"\nligne 2', b: '82,5' }]);
  });

  it('neutralise les formules de tableur', () => {
    expect(toCsv(['a'], [{ a: '=HYPERLINK("x")' }])).toContain(`'=HYPERLINK`);
  });

  it('déduit les types des colonnes depuis le schéma', () => {
    const rows = csvToRows('foods', 'name;calories;favorite\n10;120,5;true\n');
    expect(rows[0]).toEqual({ name: '10', calories: 120.5, favorite: true });
    const back = csvToRows('body_measurements', tableToCsv('body_measurements', [measurement('2026-01-01', { weightKg: 80.2, custom: { cou: 40 } })]));
    expect(back[0]).toMatchObject({ date: '2026-01-01', weightKg: 80.2, custom: { cou: 40 } });
  });
});

describe('sauvegarde et restauration', () => {
  const backup = {
    app: 'korvyxa' as const,
    formatVersion: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    tables: {
      settings: [{ id: ID(1), restTimerSec: 120, dashboardPeriod: '3m' }],
      workouts: [{ id: ID(2), name: 'Séance', date: '2026-01-02', category: 'upper' }],
      workout_exercises: [
        { id: ID(3), workoutId: ID(2), exerciseId: ID(9) },
        { id: ID(4), workoutId: ID(2), exerciseId: ID(10) },
      ],
      exercises: [{ id: ID(9), name: 'Squat', muscleGroup: 'quads' }],
      body_measurements: [{ id: ID(5), date: 'pas une date', weightKg: 80 }],
    },
  };

  it('rejette les fichiers qui ne sont pas des sauvegardes', () => {
    expect(() => parseBackup('pas du json')).toThrow(ImportError);
    expect(() => parseBackup('{"app":"autre","tables":{}}')).toThrow(ImportError);
    expect(() => parseBackup('{"app":"korvyxa","formatVersion":1,"tables":{"users":[]}}')).toThrow(/Table inconnue/);
  });

  it('attribue de nouveaux identifiants et réécrit les références', async () => {
    const plan = await planImport(parseBackup(JSON.stringify(backup)), () => new Set());
    const byTable = (t: string) => plan.rows.filter((r) => r.table === t).map((r) => r.row);
    const [workout] = byTable('workouts');
    const [exerciseRow] = byTable('exercises');
    expect(workout!.id).not.toBe(ID(2));
    const items = byTable('workout_exercises');
    // Le second élément pointe vers un exercice absent de la sauvegarde : il est ignoré, pas rattaché à rien.
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ workoutId: workout!.id, exerciseId: exerciseRow!.id });
    expect(plan.skipped.map((s) => s.table).sort()).toEqual(['body_measurements', 'workout_exercises']);
    expect(plan.settings).toMatchObject({ restTimerSec: 120, dashboardPeriod: '3m' });
    // Les parents passent avant les enfants pour qu'un enregistrement séquentiel ne casse jamais une référence.
    const order = plan.rows.map((r) => r.table);
    expect(order.indexOf('exercises')).toBeLessThan(order.indexOf('workout_exercises'));
  });

  it('conserve les identifiants déjà présents sur l’appareil (restauration de son propre compte)', async () => {
    const plan = await planImport(parseBackup(JSON.stringify(backup)), (t) => (t === 'workouts' ? new Set([ID(2)]) : new Set()));
    expect(plan.rows.find((r) => r.table === 'workouts')!.row.id).toBe(ID(2));
  });

  it('redonne les mêmes identifiants quand on réimporte le même fichier (pas de doublons)', async () => {
    const file = parseBackup(JSON.stringify(backup));
    const first = await planImport(file, () => new Set(), 'compte-a');
    const ids = (plan: typeof first) => plan.rows.map((r) => `${r.table}:${r.row.id}`);
    const existing = new Map<string, Set<string>>();
    for (const { table, row } of first.rows) existing.set(table, (existing.get(table) ?? new Set()).add(row.id));
    // Deuxième import, après le premier : les lignes existent déjà et sont mises à jour sur place.
    const second = await planImport(file, (t) => existing.get(t) ?? new Set(), 'compte-a');
    expect(ids(second)).toEqual(ids(first));
    const [workout] = second.rows.filter((r) => r.table === 'workouts');
    const [item] = second.rows.filter((r) => r.table === 'workout_exercises');
    expect(item!.row.workoutId).toBe(workout!.row.id);
    // Un autre compte qui importe le même fichier obtient d'autres identifiants (ids uniques sur tout le serveur).
    const other = await planImport(file, () => new Set(), 'compte-b');
    expect(other.rows.find((r) => r.table === 'workouts')!.row.id).not.toBe(workout!.row.id);
  });

  it('produit une sauvegarde sans métadonnées propres à l’appareil', () => {
    const b = buildBackup({ body_measurements: [measurement('2026-01-01', { weightKg: 80 }) as never] });
    expect(b.tables.body_measurements![0]).not.toHaveProperty('_v');
    expect(b.tables.workouts).toEqual([]);
  });
});
