import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import routes from './routes/index.js';
import { notFound, errorHandler } from './middleware/error.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();

// Security headers. Uploaded evidence is loaded by the web and mobile apps from another origin.
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// CORS: list your React web app URL(s) in CLIENT_URL, comma separated. Mobile apps don't need CORS.
const origins = (process.env.CLIENT_URL || '')
	.split(',')
	.map((s) => s.trim())
	.filter(Boolean);
// exposedHeaders lets the web app read the file name of exported reports
app.use(
	cors({
		origin: origins.length ? origins : true,
		exposedHeaders: ['Content-Disposition'],
	}),
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));
app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);

export default app;
