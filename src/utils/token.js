import crypto from 'crypto';
import jwt from 'jsonwebtoken';

function signToken(user) {
	const isPortal = ['admin', 'department'].includes(user.role);
	return jwt.sign(
		{ id: user._id.toString(), role: user.role },
		process.env.JWT_SECRET,
		{
			expiresIn: isPortal
				? process.env.JWT_PORTAL_EXPIRES_IN || '8h'
				: process.env.JWT_EXPIRES_IN || '7d',
		},
	);
}

// Reset tokens are stored hashed, so a leaked database cannot be used to reset passwords.
function createResetToken() {
	const token = crypto.randomBytes(32).toString('hex');
	return { token, hashed: hashToken(token) };
}

function hashToken(token) {
	return crypto.createHash('sha256').update(token).digest('hex');
}

function generateTempPassword() {
	// 12 chars with upper, lower, digit and symbol
	const pick = (set) => set[crypto.randomInt(set.length)];
	const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
	const lower = 'abcdefghijkmnpqrstuvwxyz';
	const digits = '23456789';
	const symbols = '@#$%&*!';
	const all = upper + lower + digits + symbols;
	const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
	while (chars.length < 12) chars.push(pick(all));
	return chars.sort(() => crypto.randomInt(3) - 1).join('');
}

export { signToken, createResetToken, hashToken, generateTempPassword };
