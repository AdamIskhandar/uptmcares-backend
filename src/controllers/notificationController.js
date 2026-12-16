// In-app notifications for the signed-in user (the bell icon).
import Notification from '../models/Notification.js';
import ApiError from '../utils/ApiError.js';
import { sendSuccess, getPagination, buildMeta } from '../utils/response.js';

// GET /api/notifications?unread=true&page=&limit=
export const listNotifications = async (req, res) => {
  const filter = { user: req.user._id };
  if (req.query.unread === 'true') filter.isRead = false;

  const pg = getPagination(req.query, 20);
  const [items, total, unreadCount, readCount] = await Promise.all([
    Notification.find(filter)
      .populate('complaint', 'complaintNo title status')
      .sort({ createdAt: -1 })
      .skip(pg.skip)
      .limit(pg.limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: req.user._id, isRead: false }),
    Notification.countDocuments({ user: req.user._id, isRead: true }),
  ]);

  sendSuccess(res, { data: items, meta: { ...buildMeta(pg, total), unreadCount, readCount } });
};

// PATCH /api/notifications/:id/read
export const markRead = async (req, res) => {
  const n = await Notification.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    { isRead: true },
    { returnDocument: 'after' }
  );
  if (!n) throw ApiError.notFound('Notification not found');
  sendSuccess(res, { message: 'Marked as read', data: n });
};

// PATCH /api/notifications/read-all
export const markAllRead = async (req, res) => {
  const result = await Notification.updateMany({ user: req.user._id, isRead: false }, { isRead: true });
  sendSuccess(res, { message: 'All notifications marked as read', data: { updated: result.modifiedCount } });
};

// DELETE /api/notifications/:id   (users can only delete their own)
export const deleteNotification = async (req, res) => {
  const n = await Notification.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  if (!n) throw ApiError.notFound('Notification not found');
  sendSuccess(res, { message: 'Notification deleted', data: { _id: n._id } });
};

// DELETE /api/notifications/read   (clears every notification the user has already read)
export const clearRead = async (req, res) => {
  const result = await Notification.deleteMany({ user: req.user._id, isRead: true });
  sendSuccess(res, {
    message: result.deletedCount ? `${result.deletedCount} read notification${result.deletedCount === 1 ? '' : 's'} cleared` : 'No read notifications to clear',
    data: { deleted: result.deletedCount },
  });
};
