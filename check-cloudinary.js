// Checks your Cloudinary settings and prints Cloudinary's real answer.
// Run from the backend folder:  node check-cloudinary.js
import './src/config/env.js';
import { isCloudinaryEnabled, getCloudinary } from './src/config/cloudinary.js';

if (!isCloudinaryEnabled()) {
  console.log('Cloudinary is NOT set in .env, so evidence files are saved in uploads/evidence on this computer.');
  process.exit(0);
}

const cloudinary = getCloudinary();
const { cloud_name: cloud, api_key: key, api_secret: secret } = cloudinary.config();
const hide = (s = '') => (s.length > 6 ? `${s.slice(0, 3)}...${s.slice(-3)}` : '(missing)');
console.log(`Cloud name : ${cloud || '(missing)'}`);
console.log(`API key    : ${hide(key)}`);
console.log(`API secret : ${hide(secret)}\n`);

// Network problems (no internet, firewall, antivirus) end the check with a clear message
async function call(url, options) {
  try {
    return await fetch(url, options);
  } catch (err) {
    console.log(`Could not reach Cloudinary: ${err.cause?.code || err.message}`);
    console.log('Check your internet connection, and any antivirus, VPN or firewall that blocks api.cloudinary.com.');
    process.exit(1);
  }
}

// 1. Can we sign in to Cloudinary at all?
const auth = Buffer.from(`${key}:${secret}`).toString('base64');
const ping = await call(`https://api.cloudinary.com/v1_1/${cloud}/ping`, { headers: { Authorization: `Basic ${auth}` } });
console.log(`1) Sign-in check: HTTP ${ping.status}`);
console.log(`   ${await ping.text()}\n`);

// 2. Try a tiny real upload (a 1x1 pixel image), exactly like the app does
const timestamp = Math.round(Date.now() / 1000);
const params = { folder: 'uptmcares/test', timestamp };
const signature = cloudinary.utils.api_sign_request(params, secret);
const form = new FormData();
form.append('file', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=');
form.append('folder', params.folder);
form.append('timestamp', String(timestamp));
form.append('api_key', key);
form.append('signature', signature);
const up = await call(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: 'POST', body: form });
const body = await up.text();
console.log(`2) Test upload: HTTP ${up.status}`);
console.log(`   ${body.slice(0, 600)}\n`);

if (up.ok) {
  const { public_id: id } = JSON.parse(body);
  await cloudinary.uploader.destroy(id).catch(() => {});
  console.log('Cloudinary works. The test image was deleted again.');
} else {
  console.log('Cloudinary refused the upload. Send this output to get help fixing it.');
}
