import { tableDef, type TableName } from '@korvyxa/shared';
import BaseModel from './BaseModel.ts';

interface ListFilters {
    from?: string;
    to?: string;
    limit: number;
    offset: number;
}

/**
 * Lecture des tables appartenant à un utilisateur (workouts, foods, goals...).
 * Les écritures passent par services/sync.ts, qui gère versions, conflits et cascades.
 */
class ResourceModel extends BaseModel {
    dateColumn: string | null;

    constructor(tableName: TableName) {
        super(tableName);

        const { shape } = tableDef(tableName).schema as unknown as { shape: Record<string, unknown> };
        this.dateColumn = ['date', 'eventDate'].find((column) => column in shape) ?? null;
    }

    findAllByUser(userId: string, { from, to, limit, offset }: ListFilters) {
        const query = this.db(this.tableName).where({ userId }).whereNull('deletedAt');

        if (this.dateColumn && from) query.where(this.dateColumn, '>=', from);
        if (this.dateColumn && to) query.where(this.dateColumn, '<=', to);

        return query
            .orderBy(this.dateColumn ?? 'createdAt', 'desc')
            .orderBy('id')
            .limit(limit)
            .offset(offset);
    }

    findByIdForUser(id: string, userId: string) {
        return this.db(this.tableName).where({ id, userId }).whereNull('deletedAt').first();
    }
}

export default ResourceModel;
