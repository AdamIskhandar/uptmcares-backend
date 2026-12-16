import { Router } from 'express';
import * as c from '../controllers/dashboardController.js';
import { protect, authorize } from '../middleware/auth.js';
import { ROLES } from '../config/constants.js';

const router = Router();

router.use(protect);

router.get('/admin', authorize(ROLES.ADMIN), c.adminDashboard);
router.get('/department', authorize(ROLES.DEPARTMENT), c.departmentDashboard);
router.get('/me', authorize(ROLES.STUDENT, ROLES.STAFF), c.complainantDashboard);

export default router;
