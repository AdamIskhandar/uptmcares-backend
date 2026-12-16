// Google sign-in for students and staff (mobile app). Two ways in, both ending in the same account:
//  A. Native (Android builds): Android's own account picker gives the app a Google ID token, which
//     the app sends to   POST /api/auth/google/token   (checked by profileFromIdToken below).
//  B. Browser (iPhone in Expo Go, and any phone without native sign-in), done by the backend:
//
// Why the backend and not the app: Expo Go can't receive Google's redirect itself, but the
// backend can (through your ngrok https address). The flow is:
//   1. The app opens   GET /api/auth/google/start?redirect=<the app's own link>
//   2. The backend sends the browser to Google's sign-in page
//   3. Google sends the browser back to   GET /api/auth/google/callback
//   4. The backend checks the account is a UPTM one, signs the user in and sends the browser
//      back to the app with a one-time code (never the real token)
//   5. The app swaps that code for the normal UPTMCares token:   POST /api/auth/google/exchange
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { ROLES } from '../config/constants.js';

const AUTH_URL = () =>
	process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = () =>
	process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';

export const isGoogleConfigured = () =>
	Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

// Students and staff may also sign in with a password only when this is "true" in .env
// (useful for Postman tests, or as a backup during a demo). Default: Google only.
export const appPasswordLoginAllowed = () =>
	process.env.ALLOW_APP_PASSWORD_LOGIN === 'true';

// The address Google sends the user back to. It must be listed in Google Cloud Console
// under "Authorized redirect URIs", exactly as printed.
export function callbackUrl() {
	const base = (
		process.env.PUBLIC_API_URL ||
		`http://localhost:${process.env.PORT || 5000}/api`
	).replace(/\/+$/, '');
	return `${base}/auth/google/callback`;
}

// Which email domains may sign in, and the role each one gets
export function roleForEmail(email) {
	const domain = String(email).toLowerCase().split('@')[1];
	const student = (
		process.env.GOOGLE_STUDENT_DOMAIN || 'student.uptm.edu.my'
	).toLowerCase();
	const staff = (
		process.env.GOOGLE_STAFF_DOMAIN || 'uptm.edu.my'
	).toLowerCase();
	if (domain === student) return ROLES.STUDENT;
	if (domain === staff) return ROLES.STAFF;
	return null;
}

// Only send users back to the app. Expo Go (exp://) and localhost links are allowed only
// outside production, so a real deployment only ever redirects to uptmcares://
// ALLOW_EXPO_GO_LOGIN=true in .env also allows Expo Go (exp://) in production, e.g. to test on an
// iPhone with Expo Go during user testing. Turn it off again afterwards.
export const expoGoLoginAllowed = () =>
	process.env.ALLOW_EXPO_GO_LOGIN === 'true';

export function isAllowedRedirect(url) {
	if (typeof url !== 'string' || url.length > 500) return false;
	if (/^uptmcares:\/\//i.test(url)) return true;
	const isExpoGo = /^exps?:\/\//i.test(url);
	if (process.env.NODE_ENV === 'production')
		return isExpoGo && expoGoLoginAllowed();
	return isExpoGo || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(url);
}

// The "state" sent to Google: remembers where to return and protects against forged callbacks
export function makeState(redirect) {
	const nonce = crypto.randomBytes(16).toString('hex');
	const state = jwt.sign({ r: redirect, n: nonce }, process.env.JWT_SECRET, {
		expiresIn: '10m',
		audience: 'google-state',
	});
	return { state, nonce };
}

export function readState(state) {
	try {
		return jwt.verify(String(state || ''), process.env.JWT_SECRET, {
			audience: 'google-state',
		});
	} catch {
		return null;
	}
}

export function googleAuthUrl(state, nonce) {
	const params = new URLSearchParams({
		client_id: process.env.GOOGLE_CLIENT_ID,
		redirect_uri: callbackUrl(),
		response_type: 'code',
		scope: 'openid email profile',
		state,
		nonce,
		prompt: 'select_account', // always let the user pick which Google account
	});
	return `${AUTH_URL()}?${params}`;
}

// Swaps Google's code for the user's Google profile (email, name).
// The ID token comes straight from Google over HTTPS, so its contents can be trusted;
// we still check who it was issued for, that it hasn't expired and that the nonce matches.
export async function profileFromCode(code, nonce) {
	const res = await fetch(TOKEN_URL(), {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			code,
			client_id: process.env.GOOGLE_CLIENT_ID,
			client_secret: process.env.GOOGLE_CLIENT_SECRET,
			redirect_uri: callbackUrl(),
			grant_type: 'authorization_code',
		}),
	});
	const json = await res.json().catch(() => ({}));
	if (!res.ok || !json.id_token) {
		throw new Error(
			`Google refused the sign-in (${json.error_description || json.error || res.status})`,
		);
	}

	const payload = JSON.parse(
		Buffer.from(json.id_token.split('.')[1], 'base64url').toString('utf8'),
	);
	const issuers = [
		'https://accounts.google.com',
		'accounts.google.com',
		process.env.GOOGLE_ISSUER,
	].filter(Boolean);
	if (!issuers.includes(payload.iss))
		throw new Error('The sign-in did not come from Google');
	if (payload.aud !== process.env.GOOGLE_CLIENT_ID)
		throw new Error('The sign-in was for a different app');
	if (payload.exp * 1000 < Date.now())
		throw new Error('The sign-in expired. Please try again.');
	if (payload.nonce !== nonce)
		throw new Error('The sign-in could not be verified. Please try again.');
	if (!payload.email || payload.email_verified !== true)
		throw new Error('Your Google email address is not verified');

	return {
		googleId: payload.sub,
		email: payload.email.toLowerCase(),
		name: payload.name || payload.email.split('@')[0],
	};
}

// ---------- Native sign-in: checking an ID token the app got from Google ----------
// Google signs ID tokens with keys it publishes; we download them (cached) and check the signature,
// who the token is for (our client ID), who issued it and that it hasn't expired.
const CERTS_URL = () =>
	process.env.GOOGLE_CERTS_URL || 'https://www.googleapis.com/oauth2/v3/certs';
let certCache = { keys: null, until: 0 };

async function googleKeys() {
	if (certCache.keys && certCache.until > Date.now()) return certCache.keys;
	const res = await fetch(CERTS_URL());
	if (!res.ok)
		throw new Error(
			'Could not reach Google to check the sign-in. Please try again.',
		);
	const { keys } = await res.json();
	const maxAge =
		Number(
			(res.headers.get('cache-control') || '').match(/max-age=(\d+)/)?.[1],
		) || 3600;
	certCache = { keys, until: Date.now() + maxAge * 1000 };
	return keys;
}

export async function profileFromIdToken(idToken) {
	const decoded = jwt.decode(String(idToken || ''), { complete: true });
	if (!decoded?.header?.kid)
		throw new Error('This is not a valid Google sign-in.');
	let jwk = (await googleKeys()).find((k) => k.kid === decoded.header.kid);
	if (!jwk) {
		certCache.until = 0; // Google may have changed its keys: fetch them again once
		jwk = (await googleKeys()).find((k) => k.kid === decoded.header.kid);
	}
	if (!jwk)
		throw new Error(
			'This Google sign-in could not be checked. Please try again.',
		);

	let payload;
	try {
		payload = jwt.verify(
			idToken,
			crypto.createPublicKey({ key: jwk, format: 'jwk' }),
			{
				algorithms: ['RS256'],
				audience: process.env.GOOGLE_CLIENT_ID,
				issuer: [
					'https://accounts.google.com',
					'accounts.google.com',
					process.env.GOOGLE_ISSUER,
				].filter(Boolean),
			},
		);
	} catch (err) {
		if (err.name === 'TokenExpiredError')
			throw new Error('The sign-in expired. Please try again.');
		throw new Error('This Google sign-in is not valid for UPTMCares.');
	}
	if (!payload.email || payload.email_verified !== true)
		throw new Error('Your Google email address is not verified');
	return {
		googleId: payload.sub,
		email: payload.email.toLowerCase(),
		name: payload.name || payload.email.split('@')[0],
	};
}

// One-time codes handed to the app (valid 2 minutes, usable once)
const codes = new Map();

export function issueAppCode(userId) {
	const code = crypto.randomBytes(24).toString('hex');
	codes.set(code, {
		userId: String(userId),
		expires: Date.now() + 2 * 60 * 1000,
	});
	for (const [k, v] of codes) if (v.expires < Date.now()) codes.delete(k); // tidy up old ones
	return code;
}

export function takeAppCode(code) {
	const entry = codes.get(String(code || ''));
	codes.delete(String(code || ''));
	return entry && entry.expires > Date.now() ? entry.userId : null;
}
