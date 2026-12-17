import { Router } from 'express';
import * as c from '../controllers/teamController.js';
import { protect, authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import v from '../validators/index.js';
import { ROLES } from '../config/constants.js';

// "My team": only a department's person in charge, and only for their own department
const router = Router();

router.use(protect, authorize(ROLES.DEPARTMENT), c.requirePic);

router.get('/', c.listTeam);
router.post('/', v.addTeamMember, validate, c.addMember);
router.put('/:id', v.updateTeamMember, validate, c.updateMember);
router.post('/:id/reset-password', v.mongoId(), validate, c.resetMemberPassword);
router.patch('/:id/status', v.setStatus, validate, c.setMemberStatus);

export default router;
