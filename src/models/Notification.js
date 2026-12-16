import mongoose from 'mongoose';
import { NOTIFICATION_TYPES } from '../config/constants.js';

const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: Object.values(NOTIFICATION_TYPES), required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    complaint: { type: mongoose.Schema.Types.ObjectId, ref: 'Complaint' },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true, versionKey: false }
);

notificationSchema.index({ user: 1, createdAt: -1 });

// Automatic cleanup of notifications older than 90 days, done two ways:
// 1. A TTL index: MongoDB (including Atlas) deletes old notifications by itself, checking about once a minute.
// 2. cleanupOldNotifications() below, run by server.js at start-up and every 6 hours.
//    This also covers databases that don't support TTL indexes.
export const NOTIFICATION_KEEP_DAYS = 90;
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: NOTIFICATION_KEEP_DAYS * 24 * 60 * 60 });

const Notification = mongoose.model('Notification', notificationSchema);

// Deletes notifications older than NOTIFICATION_KEEP_DAYS. Returns how many were deleted.
export async function cleanupOldNotifications() {
  const cutoff = new Date(Date.now() - NOTIFICATION_KEEP_DAYS * 24 * 60 * 60 * 1000);
  const { deletedCount } = await Notification.deleteMany({ createdAt: { $lt: cutoff } });
  return deletedCount;
}

export default Notification;
