import { Router } from 'express';
import * as c from '../controllers/categoryController.js';
import { protect, authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import v from '../validators/index.js';
import { ROLES } from '../config/constants.js';

const router = Router();

const admin = authorize(ROLES.ADMIN);

router.use(protect);

router.get('/', c.listCategories);
router.get('/:id', v.mongoId(), validate, c.getCategory);
router.post('/', admin, v.category, validate, c.createCategory);
router.put('/:id', admin, v.categoryUpdate, validate, c.updateCategory);
router.patch('/:id/status', admin, v.setStatus, validate, c.setCategoryStatus);

export default router;
