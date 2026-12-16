import mongoose from 'mongoose';

const departmentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 100 },
    email: { type: String, lowercase: true, trim: true },
    personInCharge: { type: String, trim: true },
    // Gets an email, together with the department email, when a complaint is assigned
    personInChargeEmail: { type: String, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false }
);

export default mongoose.model('Department', departmentSchema);
