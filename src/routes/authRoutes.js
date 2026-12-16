import { Router } from 'express';
import * as c from '../controllers/authController.js';
import * as g from '../controllers/googleAuthController.js';
import { protect, authorize } from '../middleware/auth.js';
import { ROLES } from '../config/constants.js';
import validate from '../middleware/validate.js';
import v from '../validators/index.js';

const router = Router();

router.post('/register', v.register, validate, c.register);
router.post('/login', v.login, validate, c.login);
// Sign in with Google (students and staff, mobile app)
// These two pages open in a sign-in window. Helmet's Cross-Origin-Opener-Policy would cut that
// window off from the app that opened it (matters for the web version), so it is relaxed here.
const allowOpener = (req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
  next();
};
router.get('/google/start', allowOpener, g.googleStart);
router.get('/google/callback', allowOpener, g.googleCallback);
router.post('/google/exchange', v.googleExchange, validate, g.googleExchange);
router.post('/google/token', v.googleToken, validate, g.googleToken); // native sign-in (Android)
router.put('/complete-profile', protect, authorize(ROLES.STUDENT, ROLES.STAFF), v.completeProfile, validate, g.completeProfile);

router.post('/forgot-password', v.forgotPassword, validate, c.forgotPassword);
router.post('/reset-password/:token', v.resetPassword, validate, c.resetPassword);

router.get('/me', protect, c.getMe);
router.put('/me', protect, v.updateMe, validate, c.updateMe);
router.put('/change-password', protect, v.changePassword, validate, c.changePassword);
// Phone push notification tokens (mobile app)
router.post('/push-token', protect, v.pushToken, validate, c.savePushToken);
router.delete('/push-token', protect, v.pushToken, validate, c.removePushToken);
// Students and staff change their own email; admin and department emails are managed by the admin
router.put('/change-email', protect, authorize(ROLES.STUDENT, ROLES.STAFF), v.changeEmail, validate, c.changeEmail);

export default router;
