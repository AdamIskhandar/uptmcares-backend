// Phone push notifications through Expo's push service (works for iOS and Android).
// The mobile app sends its Expo push token to POST /api/auth/push-token after sign-in.
// https://docs.expo.dev/push-notifications/sending-notifications/
import User from '../models/User.js';

const EXPO_PUSH_URL = process.env.EXPO_PUSH_URL || 'https://exp.host/--/api/v2/push/send'; // override only for testing
const BATCH = 100; // Expo accepts up to 100 messages per request

// Forget tokens of phones that can no longer receive pushes
async function removeTokens(tokens) {
  const users = await User.find({ 'pushTokens.token': { $in: tokens } }).select('+pushTokens');
  for (const u of users) {
    u.pushTokens = u.pushTokens.filter((t) => !tokens.includes(t.token));
    await u.save();
  }
}

// Sends one push to every phone of the given users who have push turned on.
// Never throws: a failed push must not break the request that caused it.
export async function sendPush(userIds, { title, body, data = {} }) {
  try {
    if (!userIds?.length) return;
    const users = await User.find({
      _id: { $in: userIds },
      isActive: true,
      'notificationPrefs.push': { $ne: false },
      'pushTokens.0': { $exists: true },
    }).select('+pushTokens');

    const messages = [];
    users.forEach((u) =>
      u.pushTokens.forEach(({ token }) =>
        messages.push({
          to: token,
          title,
          body,
          data,
          sound: 'default',
          priority: 'high',
          channelId: 'complaints', // Android channel created by the app
        })
      )
    );
    if (!messages.length) return;

    const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
    // Only needed if you turn on "Enhanced security for push notifications" in your Expo account
    if (process.env.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;

    for (let i = 0; i < messages.length; i += BATCH) {
      const chunk = messages.slice(i, i + BATCH);
      const res = await fetch(EXPO_PUSH_URL, { method: 'POST', headers, body: JSON.stringify(chunk) });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        console.error(`[push] Expo push service answered ${res.status}: ${JSON.stringify(json?.errors || json)}`);
        continue;
      }

      // Each ticket matches the message at the same position.
      // Remove tokens of phones that uninstalled the app or turned notifications off.
      const dead = [];
      (json?.data || []).forEach((ticket, n) => {
        if (ticket.status === 'error') {
          if (ticket.details?.error === 'DeviceNotRegistered') dead.push(chunk[n].to);
          else console.error(`[push] ${ticket.message}`);
        }
      });
      if (dead.length) await removeTokens(dead);
    }
  } catch (err) {
    console.error(`[push] ${err.message}`);
  }
}

export default sendPush;
