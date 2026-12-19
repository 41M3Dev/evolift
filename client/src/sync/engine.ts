// Moteur de synchronisation offline-first.
//
//   push : envoie l'outbox (une entrée par ligne modifiée) avec la version serveur sur laquelle
//          se base chaque modification. Le serveur répond par ligne : appliquée, conflit (modifiée ailleurs) ou rejetée.
//   pull : récupère chaque ligne modifiée sur le serveur depuis notre curseur et l'applique localement, sauf
//          les lignes qui ont encore des modifications locales non envoyées (le prochain push les règle).
//
// Les conflits ne sont jamais résolus en silence : ils sont mis de côté dans `conflicts` jusqu'à ce que l'utilisateur choisisse
// la version locale ou la version serveur.
import {
  TABLE_NAMES,
  type Mutation,
  type MutationResult,
  type PullResponse,
  type PushResponse,
  type TableName,
} from '@korvyxa/shared';
import {
  fromServer,
  outboxKey,
  rowData,
  type ConflictRecord,
  type KorvyxaDb,
  type OutboxEntry,
} from '../db/db.ts';
import { deleteLocalCascade } from '../db/repo.ts';
import { ApiError, NetworkError, api } from './api.ts';

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error' | 'auth';

export interface SyncStatus {
  state: SyncState;
  lastSyncAt: string | null;
  error: string | null;
  /** Vrai une fois le premier pull complet terminé sur cet appareil. */
  initialised: boolean;
}

type Transport = typeof api;

const TABLE_RANK = new Map(TABLE_NAMES.map((name, index) => [name, index]));
const MAX_BATCH = 200;
/** Garde un push largement sous la limite de taille du serveur, même avec des photos. */
const MAX_BATCH_BYTES = 6_000_000;
const DEBOUNCE_MS = 1200;
const PERIODIC_MS = 60_000;

/** Upserts parents d'abord, puis suppressions enfants d'abord : l'ordre dans lequel le serveur les applique. */
export function orderOutbox(entries: OutboxEntry[]): OutboxEntry[] {
  return [...entries].sort((a, b) => {
    const opA = a.op === 'upsert' ? 0 : 1;
    const opB = b.op === 'upsert' ? 0 : 1;
    if (opA !== opB) return opA - opB;
    const rank = TABLE_RANK.get(a.table)! - TABLE_RANK.get(b.table)!;
    if (rank !== 0) return opA === 0 ? rank : -rank;
    return a.queuedAt < b.queuedAt ? -1 : a.queuedAt > b.queuedAt ? 1 : 0;
  });
}

export class SyncEngine {
  private database: KorvyxaDb;
  private transport: Transport;
  private status: SyncStatus = { state: 'idle', lastSyncAt: null, error: null, initialised: false };
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  constructor(database: KorvyxaDb, transport: Transport = api) {
    this.database = database;
    this.transport = transport;
  }

  // ---- Store d'état (compatible useSyncExternalStore) ----

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getStatus = (): SyncStatus => this.status;

  private setStatus(patch: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.listeners) listener();
  }

  // ---- Cycle de vie ----

  async start(): Promise<void> {
    const [lastSyncAt, cursor] = await Promise.all([
      this.database.getMeta<string | null>('lastSyncAt', null),
      this.database.getMeta<number | null>('cursor', null),
    ]);
    this.setStatus({ lastSyncAt, initialised: cursor !== null });
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
      document.addEventListener('visibilitychange', this.onVisible);
      this.interval = setInterval(() => {
        if (document.visibilityState === 'visible') void this.syncNow();
      }, PERIODIC_MS);
    }
    void this.syncNow();
  }

  stop(): void {
    this.stopped = true;
    if (this.debounce) clearTimeout(this.debounce);
    if (this.interval) clearInterval(this.interval);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
      window.removeEventListener('offline', this.onOffline);
      document.removeEventListener('visibilitychange', this.onVisible);
    }
    this.listeners.clear();
  }

  private onOnline = () => void this.syncNow();
  private onOffline = () => this.setStatus({ state: 'offline' });
  private onVisible = () => {
    if (document.visibilityState === 'visible') void this.syncNow();
  };

  /** Appelé après les écritures locales : regroupe les rafales de modifications en une seule synchro. */
  schedule = (): void => {
    if (this.stopped) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.syncNow(), DEBOUNCE_MS);
  };

  /** Lance un push + pull complet. Les appels concurrents partagent la même exécution et déclenchent une relance. */
  syncNow(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again && !this.stopped) {
        this.again = false;
        void this.syncNow();
      }
    });
    return this.running;
  }

  private async run(): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus({ state: 'offline' });
      return;
    }
    this.setStatus({ state: 'syncing', error: null });
    try {
      await this.push();
      await this.pull();
      const lastSyncAt = new Date().toISOString();
      await this.database.setMeta('lastSyncAt', lastSyncAt);
      this.setStatus({ state: 'idle', lastSyncAt, error: null, initialised: true });
    } catch (error) {
      if (this.stopped) return;
      if (error instanceof NetworkError) this.setStatus({ state: 'offline' });
      else if (error instanceof ApiError && error.status === 401) {
        this.setStatus({ state: 'auth', error: 'Session expirée.' });
      } else {
        this.setStatus({ state: 'error', error: error instanceof Error ? error.message : 'Erreur inconnue.' });
      }
    }
  }

  // ---- Push ----

  private async push(): Promise<void> {
    const pending = orderOutbox((await this.database.outbox.toArray()).filter((entry) => !entry.error));
    let index = 0;
    while (index < pending.length) {
      const sent: OutboxEntry[] = [];
      const mutations: Mutation[] = [];
      let bytes = 0;
      while (index < pending.length && mutations.length < MAX_BATCH) {
        const entry = pending[index]!;
        const mutation = await this.toMutation(entry);
        if (mutation === null) {
          // La ligne a disparu localement sans qu'une suppression soit en file : rien à envoyer.
          await this.database.outbox.delete(entry.key);
          index += 1;
          continue;
        }
        const size = JSON.stringify(mutation).length;
        if (mutations.length > 0 && bytes + size > MAX_BATCH_BYTES) break;
        bytes += size;
        mutations.push(mutation);
        sent.push(entry);
        index += 1;
      }
      if (mutations.length === 0) continue;
      const response = await this.transport<PushResponse>('/sync/push', { method: 'POST', body: { mutations } });
      await this.applyPushResults(sent, response.results);
    }
  }

  private async toMutation(entry: OutboxEntry): Promise<Mutation | null> {
    const base = { table: entry.table, id: entry.id, baseVersion: entry.baseVersion, force: entry.force || undefined };
    if (entry.op === 'delete') return { ...base, op: 'delete' };
    const row = await this.database.anyRows(entry.table).get(entry.id);
    if (!row) return null;
    return { ...base, op: 'upsert', data: rowData(row), createdAt: row.createdAt, updatedAt: row.updatedAt };
  }

  private async applyPushResults(sent: OutboxEntry[], results: MutationResult[]): Promise<void> {
    const database = this.database;
    await database.transaction('rw', database.tables, async () => {
      for (let i = 0; i < sent.length; i += 1) {
        const entry = sent[i]!;
        const result = results[i];
        if (!result) continue;
        const current = await database.outbox.get(entry.key);
        // La ligne a été modifiée à nouveau pendant que la requête était en cours.
        const movedOn = !current || current.rev !== entry.rev;

        if (result.status === 'applied') {
          if (movedOn) {
            // Garder en file la modification locale plus récente, désormais basée sur la version que le serveur vient d'attribuer.
            if (current && result.row) {
              await database.outbox.put({ ...current, baseVersion: result.row.version, force: undefined });
              const local = await database.anyRows(entry.table).get(entry.id);
              if (local) await database.anyRows(entry.table).put({ ...local, _v: result.row.version });
            }
            continue;
          }
          await database.outbox.delete(entry.key);
          if (entry.op === 'upsert' && result.row && !result.row.deletedAt) {
            await database.anyRows(entry.table).put(fromServer(result.row));
          }
        } else if (result.status === 'conflict') {
          const conflict: ConflictRecord = {
            key: entry.key,
            table: entry.table,
            id: entry.id,
            op: current?.op ?? entry.op,
            server: result.row,
            detectedAt: new Date().toISOString(),
          };
          await database.conflicts.put(conflict);
          await database.outbox.delete(entry.key);
        } else if (!movedOn && current) {
          await database.outbox.put({ ...current, error: result.error });
        }
      }
    });
  }

  // ---- Pull ----

  private async pull(): Promise<void> {
    const database = this.database;
    let cursor = await database.getMeta<number | null>('cursor', null);
    for (;;) {
      const page = await this.transport<PullResponse>(`/sync/pull?since=${cursor ?? 0}&limit=1000`);
      await database.transaction('rw', database.tables, async () => {
        for (const { table, row } of page.changes) {
          const key = outboxKey(table, row.id);
          const conflict = await database.conflicts.get(key);
          if (conflict) {
            await database.conflicts.put({ ...conflict, server: row });
            continue;
          }
          // Les modifications locales non envoyées l'emportent pour l'instant ; le prochain push détectera correctement le conflit.
          if (await database.outbox.get(key)) continue;
          if (row.deletedAt) await deleteLocalCascade(database, table, row.id);
          else await database.anyRows(table).put(fromServer(row));
        }
        await database.setMeta('cursor', page.cursor);
      });
      cursor = page.cursor;
      if (!page.hasMore) break;
    }
  }

  // ---- Conflits & modifications rejetées ----

  /** Règle un conflit en gardant soit la version de cet appareil, soit celle du serveur. */
  async resolveConflict(key: string, keep: 'local' | 'server'): Promise<void> {
    const database = this.database;
    await database.transaction('rw', database.tables, async () => {
      const conflict = await database.conflicts.get(key);
      if (!conflict) return;
      const { table, id, server } = conflict;
      if (keep === 'server') {
        if (!server || server.deletedAt) await deleteLocalCascade(database, table, id);
        else await database.anyRows(table).put(fromServer(server));
        await database.outbox.delete(key);
      } else {
        const local = await database.anyRows(table).get(id);
        const op = conflict.op === 'delete' || !local ? 'delete' : 'upsert';
        await database.outbox.put({
          key,
          table,
          id,
          op,
          baseVersion: server?.version ?? 0,
          rev: 1,
          force: true,
          queuedAt: new Date().toISOString(),
        });
      }
      await database.conflicts.delete(key);
    });
    this.schedule();
  }

  /** Remet en file une modification rejetée par le serveur (après que l'utilisateur a corrigé la cause). */
  async retryRejected(key: string): Promise<void> {
    const entry = await this.database.outbox.get(key);
    if (entry) await this.database.outbox.put({ ...entry, error: undefined, rev: entry.rev + 1 });
    this.schedule();
  }

  /**
   * Abandonne une modification rejetée. La ligne locale est aussi supprimée, pour que l'appareil revienne à
   * ce que contient le serveur (le curseur est rembobiné pour la récupérer à nouveau).
   */
  async discardRejected(key: string): Promise<void> {
    const database = this.database;
    await database.transaction('rw', database.tables, async () => {
      const entry = await database.outbox.get(key);
      if (!entry) return;
      await database.outbox.delete(key);
      if (entry.op === 'upsert') await deleteLocalCascade(database, entry.table, entry.id);
      await database.setMeta('cursor', 0);
    });
    void this.syncNow();
  }
}

export type { TableName };
