// Sessions côté serveur : le navigateur détient un jeton aléatoire opaque dans un cookie httpOnly,
// la base ne stocke que son SHA-256.
import { createHash, randomBytes } from 'node:crypto';
import config from '../config/env.ts';
import BaseModel from './BaseModel.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

class SessionModel extends BaseModel {
    constructor() {
        super('sessions');
    }

    async createForUser(userId: string, userAgent: string) {
        const token = randomBytes(32).toString('base64url');
        const expiresAt = new Date(Date.now() + config.sessionTtlDays * DAY_MS);

        await this.create({
            userId,
            tokenHash: hashToken(token),
            userAgent: userAgent.slice(0, 300),
            expiresAt,
        });

        return { token, expiresAt };
    }

    /** Session valide associée au jeton, ou null. Repousse l'expiration au plus une fois par jour. */
    async findByToken(token: string) {
        const session = await this.db(this.tableName).where({ tokenHash: hashToken(token) }).first();

        if (!session) {
            return null;
        }

        const now = Date.now();

        if (new Date(session.expiresAt).getTime() <= now) {
            await this.delete(session.id);
            return null;
        }

        if (now - new Date(session.lastSeenAt).getTime() > DAY_MS) {
            await this.update(session.id, {
                lastSeenAt: new Date(now),
                expiresAt: new Date(now + config.sessionTtlDays * DAY_MS),
            });
        }

        return session;
    }

    findActiveByUser(userId: string) {
        return this.db(this.tableName)
            .where({ userId })
            .where('expiresAt', '>', new Date())
            .orderBy('lastSeenAt', 'desc')
            .select('id', 'userAgent', 'createdAt', 'lastSeenAt');
    }

    deleteByToken(token: string) {
        return this.db(this.tableName).where({ tokenHash: hashToken(token) }).del();
    }

    deleteForUser(id: string, userId: string) {
        return this.db(this.tableName).where({ id, userId }).del();
    }

    deleteExpired() {
        return this.db(this.tableName).where('expiresAt', '<=', new Date()).del();
    }
}

export default new SessionModel();
