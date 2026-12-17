import mongoose from 'mongoose';
import { STATUS } from '../config/constants.js';

const { ObjectId } = mongoose.Schema.Types;

const evidenceSchema = new mongoose.Schema(
  {
    storage: { type: String, enum: ['local', 'cloudinary'], default: 'local' },
    fileName: String, // saved file name (local) or Cloudinary public id
    originalName: String, // name on the user's device
    url: String, // full https URL (Cloudinary) or /uploads/evidence/... (local)
    mimeType: String,
    size: Number,
    publicId: String, // Cloudinary only: used to delete the file
    resourceType: String, // Cloudinary only: "image" or "raw" (PDF)
  },
  { _id: false }
);

// One entry per status change: the status timeline on the detail screen
const timelineSchema = new mongoose.Schema(
  {
    status: { type: String, enum: Object.values(STATUS), required: true },
    remark: String,
    by: { type: ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const responseSchema = new mongoose.Schema(
  {
    message: { type: String, required: true, maxlength: 2000 },
    by: { type: ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

// Proof of resolution: added by the department when it marks the complaint Resolved.
// Both the note and the files are optional. One entry each time the complaint is resolved,
// so if the complainant reopens it, the earlier proof stays in the history.
const resolutionSchema = new mongoose.Schema(
  {
    note: { type: String, maxlength: 1000 },
    proof: [evidenceSchema],
    by: { type: ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

// The complainant said the problem is not fixed: the complaint went back to In Progress
const reopenSchema = new mongoose.Schema(
  {
    reason: { type: String, required: true, maxlength: 1000 },
    by: { type: ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

const complaintSchema = new mongoose.Schema(
  {
    complaintNo: { type: String, unique: true, required: true }, // e.g. UC-2026-0148
    title: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, required: true, trim: true, maxlength: 3000 },
    location: { type: String, trim: true, maxlength: 150 },
    category: { type: ObjectId, ref: 'Category', required: true },
    complainant: { type: ObjectId, ref: 'User', required: true },
    department: { type: ObjectId, ref: 'Department' },
    // true when the complaint was routed automatically to its category's default department
    autoAssigned: { type: Boolean, default: false },
    // The department staff member who claimed the complaint. Only they (or their person in
    // charge, or an admin) can work on it, so two staff never handle the same complaint.
    // Empty = not claimed yet. Cleared when the complaint moves to another department.
    handledBy: { type: ObjectId, ref: 'User', default: null },
    claimedAt: Date,
    status: { type: String, enum: Object.values(STATUS), default: STATUS.SUBMITTED },
    evidence: [evidenceSchema],
    timeline: [timelineSchema],
    responses: [responseSchema],
    resolutions: [resolutionSchema], // newest last
    reopens: [reopenSchema], // newest last
    rejection: {
      reason: String,
      note: String,
      by: { type: ObjectId, ref: 'User' },
      at: Date,
    },
    feedback: {
      rating: { type: Number, min: 1, max: 5 },
      comment: { type: String, maxlength: 1000 },
      at: Date,
    },
    assignedAt: Date,
    resolvedAt: Date,
    closedAt: Date,
  },
  { timestamps: true, versionKey: false }
);

complaintSchema.index({ status: 1 });
complaintSchema.index({ department: 1, status: 1 });
complaintSchema.index({ handledBy: 1, status: 1 });
complaintSchema.index({ complainant: 1, createdAt: -1 });

// Days between submission and resolution (used by reports)
complaintSchema.virtual('resolutionDays').get(function resolutionDays() {
  if (!this.resolvedAt || !this.createdAt) return null;
  return Math.round(((this.resolvedAt - this.createdAt) / 86400000) * 10) / 10;
});

complaintSchema.set('toJSON', { virtuals: true });

export default mongoose.model('Complaint', complaintSchema);
