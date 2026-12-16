import './src/config/env.js'; // must be first: loads .env before other files read it
import app from './src/app.js';
import connectDB from './src/config/db.js';
import {
	cleanupOldNotifications,
	NOTIFICATION_KEEP_DAYS,
} from './src/models/Notification.js';

const PORT = process.env.PORT || 5000;

(async () => {
	try {
		if (!process.env.JWT_SECRET)
			throw new Error(
				'JWT_SECRET is not set. Copy .env.example to .env and fill it in.',
			);
		await connectDB(process.env.MONGO_URI);
		app.listen(PORT, () =>
			console.log(`UPTMCares API listening on http://localhost:${PORT}/api`),
		);

		// Delete notifications older than 90 days now, then every 6 hours
		const cleanup = () =>
			cleanupOldNotifications()
				.then(
					(n) =>
						n &&
						console.log(
							`Deleted ${n} notification${n === 1 ? '' : 's'} older than ${NOTIFICATION_KEEP_DAYS} days`,
						),
				)
				.catch((err) =>
					console.error(`Notification cleanup failed: ${err.message}`),
				);
		cleanup();
		setInterval(cleanup, 6 * 60 * 60 * 1000).unref();
	} catch (err) {
		console.error(`Failed to start: ${err.message}`);
		process.exit(1);
	}
})();
