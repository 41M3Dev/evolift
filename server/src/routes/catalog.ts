import express from 'express';
import * as catalogController from '../controllers/catalogController.ts';
import { authenticate } from '../middlewares/auth.ts';
import validate from '../middlewares/validate.ts';
import { validateCatalogId, validateCatalogList } from '../middlewares/validators/catalogValidator.ts';

const router = express.Router();

router.get('/', authenticate, validate(validateCatalogList, 'query'), catalogController.getAll);
router.get('/:id', authenticate, validate(validateCatalogId, 'params'), catalogController.getById);

export default router;
