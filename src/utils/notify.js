import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { ROLES } from '../config/constants.js';
import { sendPush } from './push.js';

// Creates one in-app notification per recipient, and sends a phone push notification
// to recipients who use the mobile app and have push turned on.
// `recipients` can be user ids, or { role } / { department } selectors.
async function notify(recipients, { type, title, message, complaint }) {
  const ids = new Set();

  for (const r of [].concat(recipients)) {
    if (!r) continue;
    if (r.role || r.department) {
      const filter = { isActive: true };
      if (r.role) filter.role = r.role;
      if (r.department) {
        filter.role = ROLES.DEPARTMENT;
        filter.department = r.department;
      }
      const users = await User.find(filter).select('_id');
      users.forEach((u) => ids.add(u._id.toString()));
    } else {
      ids.add(r.toString());
    }
  }

  if (!ids.size) return;
  const docs = [...ids].map((user) => ({ user, type, title, message, complaint }));
  try {
    await Notification.insertMany(docs);
  } catch (err) {
    // Notifications are a side effect; never fail the main request because of them.
    console.error(`[notify] ${err.message}`);
  }

  // Push runs in the background so the API answers straight away.
  // Tapping the push opens this complaint in the app.
  sendPush([...ids], {
    title,
    body: message,
    data: { type, complaintId: complaint ? String(complaint) : undefined },
  });
}

export default notify;
