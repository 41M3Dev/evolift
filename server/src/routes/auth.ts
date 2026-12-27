import express from 'express';
import * as authController from '../controllers/authController.ts';
import { authenticate, registrationOpen } from '../middlewares/auth.ts';
import limiter from '../middlewares/limiter.ts';
import validate from '../middlewares/validate.ts';
import {
    validateDeleteAccount,
    validateLogin,
    validatePassword,
    validateProfile,
    validateRegister,
} from '../middlewares/validators/authValidator.ts';

const router = express.Router();

const TOO_MANY = 'Trop de tentatives. Réessayez dans quelques minutes.';

router.post('/register', limiter(10, 60, TOO_MANY), registrationOpen, validate(validateRegister), authController.register);
router.post('/login', limiter(15, 15, TOO_MANY), validate(validateLogin), authController.login);
router.post('/logout', authController.logout);

router.get('/me', authenticate, authController.getMe);
router.patch('/profile', authenticate, validate(validateProfile), authController.updateProfile);
router.post('/password', authenticate, limiter(10, 15, TOO_MANY), validate(validatePassword), authController.updatePassword);

router.get('/sessions', authenticate, authController.getSessions);
router.delete('/sessions/:id', authenticate, authController.removeSession);

router.get('/export', authenticate, authController.exportAccount);
router.delete('/account', authenticate, limiter(10, 15, TOO_MANY), validate(validateDeleteAccount), authController.removeAccount);

export default router;
