import { Router } from 'express';
import * as c from '../controllers/notificationController.js';
import { protect } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import v from '../validators/index.js';

const router = Router();

router.use(protect);

router.get('/', c.listNotifications);
router.patch('/read-all', c.markAllRead);
router.patch('/:id/read', v.mongoId(), validate, c.markRead);
router.delete('/read', c.clearRead); // must come before '/:id'
router.delete('/:id', v.mongoId(), validate, c.deleteNotification);

export default router;
