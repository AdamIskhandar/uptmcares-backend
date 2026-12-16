// Sign in with Google (students and staff, mobile app). See src/utils/google.js for the flow.
import crypto from 'crypto';
import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import { sendSuccess } from '../utils/response.js';
import { signToken } from '../utils/token.js';
import { COMPLAINANT_ROLES, ROLES } from '../config/constants.js';
import {
  isGoogleConfigured, isAllowedRedirect, makeState, readState, googleAuthUrl,
  profileFromCode, profileFromIdToken, roleForEmail, issueAppCode, takeAppCode,
} from '../utils/google.js';

const STUDENT_DOMAIN = () => process.env.GOOGLE_STUDENT_DOMAIN || 'student.uptm.edu.my';
const STAFF_DOMAIN = () => process.env.GOOGLE_STAFF_DOMAIN || 'uptm.edu.my';

// A plain page, for problems where we can't send the user back to the app
function errorPage(res, status, message) {
  const safe = String(message).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
  res.status(status).type('html').send(
    `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>UPTMCares sign-in</title>
     <body style="font-family:system-ui,sans-serif;padding:32px;max-width:480px;margin:auto;color:#0F172A">
     <h1 style="font-size:22px">Sign-in problem</h1><p style="line-height:1.6">${safe}</p>
     <p style="color:#475569">Close this window and try again in the UPTMCares app.</p></body>`
  );
}

// Sends the sign-in window back to the app.
// A plain HTTP redirect to an app link (exp:// or uptmcares://) is often ignored by Chrome on Android,
// because the user didn't tap anything, so the window would just hang. Instead this page opens the
// app by itself AND shows an "Open UPTMCares" button, which Chrome always allows because it's a tap.
// (On iPhone the system catches the app link straight away, so the page is never really seen.)
const backToApp = (res, redirect, params) => {
  const sep = redirect.includes('?') ? '&' : '?';
  const url = `${redirect}${sep}${new URLSearchParams(params)}`;
  const ok = Boolean(params.code);
  const attr = url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const js = JSON.stringify(url).replace(/</g, '\\u003c');
  // Helmet's default security policy blocks inline scripts, so this page allows only its own one (nonce)
  const nonce = crypto.randomBytes(16).toString('base64');
  const text = ok ? 'You are signed in.' : String(params.error).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
  res.status(200).type('html')
    .set('Cache-Control', 'no-store')
    .set('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'`)
    .send(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
     <meta http-equiv="refresh" content="1;url=${attr}">
     <title>UPTMCares sign-in</title></head>
     <body style="margin:0;font-family:system-ui,-apple-system,sans-serif;background:#12233F;color:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center">
     <main style="padding:32px;max-width:420px;text-align:center">
       <div style="font-size:22px;font-weight:700;margin-bottom:8px">${ok ? 'Signed in' : 'Sign-in problem'}</div>
       <p style="line-height:1.6;color:#CBD5E1;margin:0 0 24px">${text}<br>Going back to the UPTMCares app...</p>
       <a id="open" href="${attr}" data-app-url="${attr}" style="display:inline-block;background:#14B8A6;color:#06201C;font-weight:700;text-decoration:none;padding:14px 28px;border-radius:12px">Open UPTMCares</a>
       <p style="font-size:13px;color:#94A3B8;margin-top:20px">If the app doesn't open by itself, tap the button.</p>
     </main>
     <script nonce="${nonce}">setTimeout(function(){ window.location.href = ${js}; }, 50);</script>
     </body></html>`
  );
};

// GET /api/auth/google/start?redirect=<app link>
export const googleStart = (req, res) => {
  const { redirect } = req.query;
  if (!isAllowedRedirect(redirect)) return errorPage(res, 400, 'This sign-in link is not valid.');
  if (!isGoogleConfigured()) {
    return backToApp(res, redirect, { error: 'Google sign-in is not set up on the server yet (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env).' });
  }
  const { state, nonce } = makeState(redirect);
  res.redirect(googleAuthUrl(state, nonce));
};

// GET /api/auth/google/callback?code=&state=   (Google sends the browser here)
export const googleCallback = async (req, res) => {
  const st = readState(req.query.state);
  if (!st || !isAllowedRedirect(st.r)) return errorPage(res, 400, 'This sign-in has expired or is not valid.');
  const fail = (message) => backToApp(res, st.r, { error: message });

  // The user pressed Cancel on Google's page
  if (req.query.error) return fail('Google sign-in was cancelled.');
  if (!req.query.code) return fail('Google did not finish the sign-in. Please try again.');

  let profile;
  try {
    profile = await profileFromCode(String(req.query.code), st.n);
  } catch (err) {
    return fail(err.message);
  }

  const { user, error } = await userForGoogle(profile);
  if (error) return fail(error);
  backToApp(res, st.r, { code: issueAppCode(user._id) });
};

// Finds (or, the first time, creates) the student or staff account for a Google profile.
// Used by both ways of signing in. Returns { user } or { error: message for the user }.
async function userForGoogle(profile) {
  let user = await User.findOne({ email: profile.email });
  if (user && !COMPLAINANT_ROLES.includes(user.role)) {
    return { error: 'This is an administrator or department account. Sign in to the UPTMCares web portal with your password.' };
  }

  if (!user) {
    const role = roleForEmail(profile.email);
    if (!role) {
      return { error: `Use your UPTM Google account (@${STUDENT_DOMAIN()} for students, @${STAFF_DOMAIN()} for staff). ${profile.email} can't be used.` };
    }
    // New student or staff member: the account is created now, and the app asks for their ID next.
    // They never use a password, so a long random one is stored to satisfy the schema.
    user = await User.create({
      name: profile.name,
      email: profile.email,
      password: crypto.randomBytes(32).toString('hex'),
      role,
      googleId: profile.googleId,
      needsProfile: true,
    });
  }

  if (!user.isActive) return { error: 'This account has been deactivated. Contact the administrator.' };

  if (!user.googleId) user.googleId = profile.googleId;
  user.lastLoginAt = new Date();
  await user.save();
  return { user };
}

// The normal sign-in answer: { token, user, needsProfile }
async function signedIn(res, user) {
  await user.populate('department', 'name');
  sendSuccess(res, {
    message: 'Signed in',
    data: { token: signToken(user), user, needsProfile: user.needsProfile },
  });
}

// POST /api/auth/google/token  { idToken }   (native sign-in on Android)
// The app got the ID token from Android's Google account picker; we check it and sign the user in.
export const googleToken = async (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID) throw ApiError.badRequest('Google sign-in is not set up on the server yet (GOOGLE_CLIENT_ID in .env).');
  let profile;
  try {
    profile = await profileFromIdToken(req.body.idToken);
  } catch (err) {
    throw ApiError.unauthorized(err.message);
  }
  const { user, error } = await userForGoogle(profile);
  if (error) throw ApiError.forbidden(error);
  await signedIn(res, user);
};

// POST /api/auth/google/exchange  { code }   -> the normal sign-in response
export const googleExchange = async (req, res) => {
  const userId = takeAppCode(req.body.code);
  if (!userId) throw ApiError.badRequest('This sign-in has expired. Please sign in with Google again.');
  const user = await User.findById(userId);
  if (!user || !user.isActive) throw ApiError.unauthorized('This account is not available');
  await signedIn(res, user);
};

// PUT /api/auth/complete-profile  { idNumber, staffType?, phone? }
// First Google sign-in: students give their student ID, staff their staff ID and staff type.
export const completeProfile = async (req, res) => {
  const { idNumber, staffType, phone } = req.body;
  if (req.user.role === ROLES.STAFF && !staffType) {
    throw new ApiError(422, 'Choose your staff type', [{ field: 'staffType', message: 'Choose lecturer or administrative staff' }]);
  }
  req.user.idNumber = idNumber;
  if (req.user.role === ROLES.STAFF) req.user.staffType = staffType;
  if (phone !== undefined) req.user.phone = phone;
  req.user.needsProfile = false;
  await req.user.save();
  sendSuccess(res, { message: 'Profile completed', data: req.user });
};
