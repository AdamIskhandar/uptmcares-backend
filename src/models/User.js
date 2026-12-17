import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { ROLES, STAFF_TYPES } from '../config/constants.js';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: 8, select: false },
    role: { type: String, enum: Object.values(ROLES), required: true },
    // Student ID (matric number) or staff ID. Optional for admin and department accounts.
    idNumber: { type: String, trim: true },
    phone: { type: String, trim: true },
    // Only for role = staff: lecturer or admin_staff
    staffType: { type: String, enum: STAFF_TYPES },
    // Only for role = department: the department this account works for
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
    isActive: { type: Boolean, default: true },
    // Students and staff sign in with Google. googleId is Google's id for the account.
    googleId: { type: String, select: false },
    // true after the first Google sign-in until the user has given their student or staff ID
    needsProfile: { type: Boolean, default: false },
    mustChangePassword: { type: Boolean, default: false },
    lastLoginAt: Date,
    notificationPrefs: {
      email: { type: Boolean, default: true },
      push: { type: Boolean, default: true }, // phone push notifications (mobile app)
    },
    // Expo push tokens of the phones this user is signed in on (one per phone)
    pushTokens: {
      type: [{ token: String, platform: String, updatedAt: Date, _id: false }],
      default: [],
      select: false,
    },
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },
  },
  { timestamps: true }
);

userSchema.index({ role: 1 });

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.matchPassword = function matchPassword(plain) {
  return bcrypt.compare(plain, this.password);
};

// Never send secrets back to the client
userSchema.set('toJSON', {
  transform(doc, ret) {
    delete ret.password;
    delete ret.resetPasswordToken;
    delete ret.resetPasswordExpires;
    delete ret.pushTokens;
    delete ret.__v;
    // Set by the auth controller for department accounts (true = person in charge)
    if (doc.$locals?.isPic !== undefined) ret.isPic = doc.$locals.isPic;
    // Only used to work out isPic: not needed by the client
    if (ret.department && typeof ret.department === 'object') delete ret.department.personInChargeEmail;
    return ret;
  },
});

export default mongoose.model('User', userSchema);
