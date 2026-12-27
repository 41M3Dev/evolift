import db from '../config/database.ts';

type Row = Record<string, unknown>;

class BaseModel {
    tableName: string;
    db: typeof db;

    constructor(tableName: string) {
        this.tableName = tableName;
        this.db = db;
    }

    findAll() {
        return this.db(this.tableName).select('*');
    }

    findById(id: string) {
        return this.db(this.tableName).where({ id }).first();
    }

    create(data: Row) {
        return this.db(this.tableName).insert(data).returning('*');
    }

    update(id: string, data: Row) {
        return this.db(this.tableName).where({ id }).update(data).returning('*');
    }

    delete(id: string) {
        return this.db(this.tableName).where({ id }).del();
    }
}

export default BaseModel;
