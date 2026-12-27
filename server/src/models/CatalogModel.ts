import BaseModel from './BaseModel.ts';

interface CatalogFilters {
    q?: string;
    muscle?: string;
    equipment?: string;
    limit: number;
    offset: number;
}

class CatalogModel extends BaseModel {
    constructor() {
        super('exercise_catalog');
    }

    async search({ q, muscle, equipment, limit, offset }: CatalogFilters) {
        const query = this.db(this.tableName);

        if (muscle) query.where({ muscleGroup: muscle });
        if (equipment) query.where({ equipment });
        if (q) {
            // % et _ sont cherchés tels quels, pas comme des jokers SQL.
            const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
            query.where((qb) => qb.whereILike('nameFr', pattern).orWhereILike('nameEn', pattern));
        }

        const [{ total }] = await query.clone().count({ total: '*' });
        const items = await query
            .select('*')
            .orderByRaw('coalesce(name_fr, name_en), id')
            .limit(limit)
            .offset(offset);

        return { items, total };
    }

    /** Insère ou met à jour sur l'id. nameFr n'est rempli que s'il est vide en base. */
    upsertAll(rows: Array<{ id: string; nameEn: string; nameFr: string | null }>) {
        const updates = Object.fromEntries(
            Object.keys(rows[0]).map((column) => [column, this.db.raw('excluded.??', [column])]),
        );
        updates.nameFr = this.db.raw('coalesce(??.name_fr, excluded.name_fr)', [this.tableName]);

        return this.db(this.tableName).insert(rows).onConflict('id').merge(updates);
    }
}

export default new CatalogModel();
