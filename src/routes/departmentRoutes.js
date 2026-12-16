import { Router } from 'express';
import * as c from '../controllers/departmentController.js';
import { protect, authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import v from '../validators/index.js';
import { ROLES } from '../config/constants.js';

const router = Router();

const admin = authorize(ROLES.ADMIN);

router.use(protect);

router.get('/', c.listDepartments);
router.get('/:id', v.mongoId(), validate, c.getDepartment);
router.post('/', admin, v.department, validate, c.createDepartment);
router.put('/:id', admin, v.departmentUpdate, validate, c.updateDepartment);
router.patch('/:id/status', admin, v.setStatus, validate, c.setDepartmentStatus);

export default router;
