// Auth: login, profile and passwords. Students and staff sign in with Google (googleAuthController.js).
import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import { sendSuccess } from '../utils/response.js';
import { signToken, createResetToken, hashToken } from '../utils/token.js';
import sendEmail from '../utils/sendEmail.js';
import { COMPLAINANT_ROLES } from '../config/constants.js';
import { appPasswordLoginAllowed } from '../utils/google.js';
import { isPicOf } from '../utils/departmentTeam.js';

const RESET_MINUTES = 30;

// Students and staff sign in with their UPTM Google account, so password features are only
// for admin and department accounts (unless ALLOW_APP_PASSWORD_LOGIN=true in .env)
const GOOGLE_ONLY = 'Students and staff sign in to the UPTMCares mobile app with their UPTM Google account.';
const usesGoogle = (user) => COMPLAINANT_ROLES.includes(user.role) && !appPasswordLoginAllowed();

// Adds the department name, and isPic (is this account its department's person in charge?)
// so the web portal knows whether to show the "My team" page.
async function populateUser(user) {
  await user.populate('department', 'name personInChargeEmail');
  user.$locals.isPic = isPicOf(user, user.department);
  return user;
}

// POST /api/auth/register  (mobile app: student or staff)
export const register = async (req, res) => {
  if (!appPasswordLoginAllowed()) {
    throw ApiError.forbidden('Accounts are created by signing in with your UPTM Google account in the mobile app.');
  }
  const { name, email, password, role, idNumber, phone, staffType } = req.body;

  if (await User.exists({ email })) throw ApiError.conflict('An account with this email already exists');

  const user = await User.create({ name, email, password, role, idNumber, phone, staffType: role === 'staff' ? staffType : undefined });
  sendSuccess(res, {
    status: 201,
    message: 'Account created',
    data: { token: signToken(user), user },
  });
};

// POST /api/auth/login  (all roles)
export const login = async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select('+password');

  if (!user || !(await user.matchPassword(password))) {
    throw ApiError.unauthorized('Incorrect email or password');
  }
  if (!user.isActive) throw ApiError.forbidden('This account has been deactivated. Contact the administrator.');
  if (usesGoogle(user)) throw ApiError.forbidden(GOOGLE_ONLY);

  user.lastLoginAt = new Date();
  await user.save();
  await populateUser(user);

  sendSuccess(res, {
    message: 'Signed in',
    data: { token: signToken(user), user, mustChangePassword: user.mustChangePassword },
  });
};

// GET /api/auth/me
export const getMe = async (req, res) => {
  await populateUser(req.user);
  sendSuccess(res, { data: req.user });
};

// PUT /api/auth/me  (name, phone, notification settings. Email: PUT /auth/change-email)
export const updateMe = async (req, res) => {
  const { name, phone, notificationPrefs } = req.body;
  if (name !== undefined) req.user.name = name;
  if (phone !== undefined) req.user.phone = phone;
  if (notificationPrefs && notificationPrefs.email !== undefined) {
    req.user.notificationPrefs.email = notificationPrefs.email;
  }
  if (notificationPrefs && notificationPrefs.push !== undefined) {
    req.user.notificationPrefs.push = notificationPrefs.push;
  }
  await req.user.save();
  await populateUser(req.user);
  sendSuccess(res, { message: 'Profile updated', data: req.user });
};

// POST /api/auth/push-token  { token, platform }  (mobile app, after sign-in)
// Saves this phone's Expo push token so the backend can send push notifications to it.
export const savePushToken = async (req, res) => {
  const { token, platform } = req.body;

  // A phone belongs to one signed-in user at a time: remove the token from anyone else
  const others = await User.find({ _id: { $ne: req.user._id }, 'pushTokens.token': token }).select('+pushTokens');
  for (const other of others) {
    other.pushTokens = other.pushTokens.filter((t) => t.token !== token);
    await other.save();
  }

  // Keep one entry per phone, newest last, at most 5 phones per user
  const me = await User.findById(req.user._id).select('+pushTokens');
  me.pushTokens = [...me.pushTokens.filter((t) => t.token !== token), { token, platform, updatedAt: new Date() }].slice(-5);
  await me.save();
  sendSuccess(res, { message: 'Push notifications enabled on this phone' });
};

// DELETE /api/auth/push-token  { token }  (mobile app, when signing out)
export const removePushToken = async (req, res) => {
  const me = await User.findById(req.user._id).select('+pushTokens');
  me.pushTokens = me.pushTokens.filter((t) => t.token !== req.body.token);
  await me.save();
  sendSuccess(res, { message: 'Push notifications disabled on this phone' });
};

// PUT /api/auth/change-email  (students and staff) { email, currentPassword }
// The current password is required so someone holding an unlocked phone can't take over the account.
export const changeEmail = async (req, res) => {
  if (usesGoogle(req.user)) throw ApiError.forbidden('Your email is your UPTM Google account, so it cannot be changed here.');
  const { email, currentPassword } = req.body;
  const user = await User.findById(req.user._id).select('+password');

  if (!(await user.matchPassword(currentPassword))) {
    throw ApiError.badRequest('Current password is incorrect');
  }
  if (email === user.email) throw ApiError.badRequest('This is already your email address');
  if (await User.exists({ email, _id: { $ne: user._id } })) {
    throw ApiError.conflict('An account with this email already exists');
  }

  const oldEmail = user.email;
  user.email = email;
  await user.save();
  await populateUser(user);

  // Tell the old address, in case the change wasn't made by the account owner
  sendEmail({
    to: oldEmail,
    subject: 'Your UPTMCares email was changed',
    text: `Hi ${user.name},\n\nThe email for your UPTMCares account was changed from ${oldEmail} to ${email}.\n\nIf you did not do this, contact the UPTMCares administrator straight away.`,
  });

  sendSuccess(res, { message: 'Email updated', data: user });
};

// PUT /api/auth/change-password
export const changePassword = async (req, res) => {
  if (usesGoogle(req.user)) throw ApiError.forbidden(`${GOOGLE_ONLY} There is no UPTMCares password to change.`);
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+password');

  if (!(await user.matchPassword(currentPassword))) {
    throw ApiError.badRequest('Current password is incorrect');
  }
  if (currentPassword === newPassword) {
    throw ApiError.badRequest('The new password must be different from the current one');
  }

  user.password = newPassword;
  user.mustChangePassword = false;
  await user.save();

  sendSuccess(res, { message: 'Password updated', data: { token: signToken(user) } });
};

// POST /api/auth/forgot-password
export const forgotPassword = async (req, res) => {
  const user = await User.findOne({ email: req.body.email, isActive: true });
  const message = 'If an account exists for this email, a reset link has been sent';

  // Same answer whether or not the email exists, so accounts can't be discovered
  // Students and staff have no password (they use Google), so nothing is sent to them
  if (!user || usesGoogle(user)) return sendSuccess(res, { message });

  const { token, hashed } = createResetToken();
  user.resetPasswordToken = hashed;
  user.resetPasswordExpires = new Date(Date.now() + RESET_MINUTES * 60 * 1000);
  await user.save();

  // CLIENT_URL may list several origins (for CORS); the first one is the web app
  const webUrl = (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim();
  const link = `${webUrl}/reset-password/${token}`;
  await sendEmail({
    to: user.email,
    subject: 'UPTMCares password reset',
    text: `Hi ${user.name},\n\nUse this link to set a new password. It expires in ${RESET_MINUTES} minutes.\n${link}\n\nIf you did not ask for this, ignore this email.`,
  });

  // In development the token is returned so you can test the reset in Postman.
  const data = process.env.NODE_ENV === 'development' ? { resetToken: token } : null;
  sendSuccess(res, { message, data });
};

// POST /api/auth/reset-password/:token
export const resetPassword = async (req, res) => {
  const user = await User.findOne({
    resetPasswordToken: hashToken(req.params.token),
    resetPasswordExpires: { $gt: new Date() },
  }).select('+resetPasswordToken +resetPasswordExpires');

  if (!user) throw ApiError.badRequest('This reset link is invalid or has expired');

  user.password = req.body.password;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  user.mustChangePassword = false;
  await user.save();

  sendSuccess(res, { message: 'Password changed. You can now sign in.' });
};
