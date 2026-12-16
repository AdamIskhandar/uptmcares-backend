import { Router } from 'express';
import * as c from '../controllers/userController.js';
import { protect, authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import v from '../validators/index.js';
import { ROLES } from '../config/constants.js';

const router = Router();

router.use(protect, authorize(ROLES.ADMIN));

router.get('/', c.listUsers);
router.post('/', v.createUser, validate, c.createUser);
router.get('/:id', v.mongoId(), validate, c.getUser);
router.put('/:id', v.updateUser, validate, c.updateUser);
router.patch('/:id/status', v.setStatus, validate, c.setUserStatus);

export default router;
