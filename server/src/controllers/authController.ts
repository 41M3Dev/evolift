import type { Request, Response } from 'express';
import type { UserProfile } from '@korvyxa/shared';
import { SESSION_COOKIE, clearSessionCookie, setSessionCookie } from '../middlewares/auth.ts';
import SessionModel from '../models/SessionModel.ts';
import UserModel from '../models/UserModel.ts';
import { exportUserData } from '../services/sync.ts';
import { hashPassword, verifyDummy, verifyPassword } from '../utils/password.ts';

/** Champs exposés au client : on exclut passwordHash. */
const toProfile = (user: any): UserProfile => ({
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    createdAt: new Date(user.createdAt).toISOString(),
});

const openSession = async (req: Request, res: Response, userId: string) => {
    const session = await SessionModel.createForUser(userId, req.get('user-agent') ?? '');
    setSessionCookie(res, session);
};

export const register = async (req: Request, res: Response) => {
    const { email, password, displayName } = req.body;

    const user = await UserModel.createAccount({
        email,
        passwordHash: await hashPassword(password),
        displayName,
    });

    if (!user) {
        return res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
    }

    await openSession(req, res, user.id);

    return res.status(201).json({ user: toProfile(user) });
};

export const login = async (req: Request, res: Response) => {
    const { email, password } = req.body;

    const user = await UserModel.findByEmail(email);

    // Même temps de réponse si l'email est inconnu, pour ne pas révéler quels comptes existent.
    if (!user) await verifyDummy(password);

    if (!user || !(await verifyPassword(password, user.passwordHash))) {
        return res.status(401).json({ error: 'E-mail ou mot de passe incorrect.' });
    }

    await openSession(req, res, user.id);

    return res.status(200).json({ user: toProfile(user) });
};

export const logout = async (req: Request, res: Response) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];

    if (typeof token === 'string' && token) {
        await SessionModel.deleteByToken(token);
    }

    clearSessionCookie(res);

    return res.status(204).end();
};

export const getMe = async (req: Request, res: Response) => {
    const user = await UserModel.findById(req.user.id);

    if (!user) {
        return res.status(401).json({ error: 'Compte introuvable.' });
    }

    return res.status(200).json({ user: toProfile(user) });
};

export const updateProfile = async (req: Request, res: Response) => {
    const [user] = await UserModel.update(req.user.id, {
        displayName: req.body.displayName,
        updatedAt: new Date(),
    });

    return res.status(200).json({ user: toProfile(user) });
};

export const updatePassword = async (req: Request, res: Response) => {
    const { currentPassword, newPassword } = req.body;

    const user = await UserModel.findById(req.user.id);

    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
        return res.status(403).json({ error: 'Mot de passe actuel incorrect.' });
    }

    await UserModel.updatePassword(user.id, await hashPassword(newPassword), req.user.sessionId);

    return res.status(204).end();
};

export const getSessions = async (req: Request, res: Response) => {
    const sessions = await SessionModel.findActiveByUser(req.user.id);

    return res.status(200).json({
        sessions: sessions.map((session) => ({
            ...session,
            current: session.id === req.user.sessionId,
        })),
    });
};

export const removeSession = async (req: Request, res: Response) => {
    const id = String(req.params.id);

    if (id === req.user.sessionId) {
        return res.status(400).json({ error: 'Utilisez la déconnexion pour fermer cette session.' });
    }

    if (!/^[0-9a-f-]{36}$/i.test(id)) {
        return res.status(404).json({ error: 'Session introuvable.' });
    }

    await SessionModel.deleteForUser(id, req.user.id);

    return res.status(204).end();
};

export const exportAccount = async (req: Request, res: Response) => {
    const user = await UserModel.findById(req.user.id);
    const tables = await exportUserData(req.user.id);

    res.setHeader('Content-Disposition', 'attachment; filename="korvyxa-export.json"');

    return res.status(200).json({
        app: 'korvyxa',
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        user: toProfile(user),
        tables,
    });
};

export const removeAccount = async (req: Request, res: Response) => {
    const user = await UserModel.findById(req.user.id);

    if (!user || !(await verifyPassword(req.body.password, user.passwordHash))) {
        return res.status(403).json({ error: 'Mot de passe incorrect.' });
    }

    // ON DELETE CASCADE supprime aussi les sessions et toutes les données de l'utilisateur.
    await UserModel.delete(user.id);
    clearSessionCookie(res);

    return res.status(204).end();
};
