import { randomUUID } from 'node:crypto';
import { DEFAULT_EXERCISES, settingsSchema } from '@korvyxa/shared';
import BaseModel from './BaseModel.ts';

interface NewAccount {
    email: string;
    passwordHash: string;
    displayName: string;
}

class UserModel extends BaseModel {
    constructor() {
        super('users');
    }

    /** GARDE le passwordHash (utilisé au login pour la comparaison). */
    findByEmail(email: string) {
        return this.db(this.tableName).where({ email }).first();
    }

    /**
     * Crée le compte avec ses réglages et sa bibliothèque d'exercices de départ.
     * Renvoie null si l'email est déjà utilisé.
     */
    createAccount(data: NewAccount) {
        return this.db.transaction(async (trx) => {
            const [user] = await trx(this.tableName).insert(data).onConflict('email').ignore().returning('*');

            if (!user) {
                return null;
            }

            const defaults = settingsSchema.parse({});

            await trx('settings').insert({
                id: randomUUID(),
                userId: user.id,
                nutritionTargets: JSON.stringify(defaults.nutritionTargets),
                dashboardWidgets: JSON.stringify(defaults.dashboardWidgets),
                dashboardPeriod: defaults.dashboardPeriod,
                customMeasurements: JSON.stringify(defaults.customMeasurements),
                customCardioTypes: JSON.stringify(defaults.customCardioTypes),
                restTimerSec: defaults.restTimerSec,
            });

            await trx('exercises').insert(
                DEFAULT_EXERCISES.map((exercise) => ({
                    id: randomUUID(),
                    userId: user.id,
                    ...exercise,
                    isCustom: false,
                })),
            );

            return user;
        });
    }

    /** Change le mot de passe et ferme les sessions de tous les autres appareils. */
    updatePassword(id: string, passwordHash: string, currentSessionId: string) {
        return this.db.transaction(async (trx) => {
            await trx(this.tableName).where({ id }).update({ passwordHash, updatedAt: new Date() });
            await trx('sessions').where({ userId: id }).whereNot({ id: currentSessionId }).del();
        });
    }
}

export default new UserModel();
