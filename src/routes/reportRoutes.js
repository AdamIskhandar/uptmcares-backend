import { Router } from 'express';
import * as c from '../controllers/reportController.js';
import { protect, authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import v from '../validators/index.js';
import { ROLES } from '../config/constants.js';

const router = Router();

router.use(protect, authorize(ROLES.ADMIN));

router.get('/summary', v.report, validate, c.summary);
router.get('/export', v.report, v.exportReport, validate, c.exportReport);

export default router;
