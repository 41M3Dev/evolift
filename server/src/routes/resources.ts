// Une seule série de routes pour toutes les tables de l'utilisateur : /api/v1/workouts, /api/v1/foods, /api/v1/goals...
import express from 'express';
import * as resourceController from '../controllers/resourceController.ts';
import { authenticate } from '../middlewares/auth.ts';
import validate from '../middlewares/validate.ts';
import {
    validateId,
    validateList,
    validateRemove,
    validateSave,
    validateTable,
} from '../middlewares/validators/resourceValidator.ts';

const router = express.Router();

router.use(authenticate);

router.get('/:table', validateTable, validate(validateList, 'query'), resourceController.getAll);
router.get('/:table/:id', validateTable, validate(validateId, 'params'), resourceController.getById);
router.put('/:table/:id', validateTable, validate(validateId, 'params'), validate(validateSave), resourceController.save);
router.delete('/:table/:id', validateTable, validate(validateId, 'params'), validate(validateRemove, 'query'), resourceController.remove);

export default router;
