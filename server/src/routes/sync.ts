import express from 'express';
import * as syncController from '../controllers/syncController.ts';
import { authenticate } from '../middlewares/auth.ts';
import validate from '../middlewares/validate.ts';
import { validatePull, validatePush } from '../middlewares/validators/syncValidator.ts';

const router = express.Router();

router.post('/push', authenticate, validate(validatePush), syncController.push);
router.get('/pull', authenticate, validate(validatePull, 'query'), syncController.pull);

export default router;
