// Saves and deletes complaint evidence files.
// Cloudinary when it is configured in .env, otherwise the local uploads/evidence folder.
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';
import crypto from 'crypto';
import { isCloudinaryEnabled, getCloudinary } from '../config/cloudinary.js';
import { ALLOWED } from '../middleware/upload.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_DIR = path.join(__dirname, '..', '..', 'uploads', 'evidence');
const CLOUD_FOLDER = () => process.env.CLOUDINARY_FOLDER || 'uptmcares/evidence';

const uniqueName = () => `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;

function storageMode() {
  return isCloudinaryEnabled() ? 'cloudinary' : 'local';
}

// ---------- Cloudinary ----------
function uploadToCloudinary(file) {
  // Photos are "image" resources (Cloudinary can resize them later).
  // PDFs are "raw" so they can always be downloaded, even on free accounts.
  const resourceType = file.mimetype === 'application/pdf' ? 'raw' : 'image';
  const publicId = resourceType === 'raw' ? `${uniqueName()}.pdf` : uniqueName();

  return new Promise((resolve, reject) => {
    const stream = getCloudinary().uploader.upload_stream(
      { folder: CLOUD_FOLDER(), public_id: publicId, resource_type: resourceType },
      (err, result) => {
        if (err) return reject(err);
        resolve({
          storage: 'cloudinary',
          fileName: result.public_id,
          publicId: result.public_id,
          resourceType,
          originalName: file.originalname,
          url: result.secure_url,
          mimeType: file.mimetype,
          size: file.size,
        });
      }
    );
    stream.end(file.buffer);
  });
}

// ---------- Local folder ----------
async function saveLocally(file) {
  await fs.mkdir(LOCAL_DIR, { recursive: true });
  const fileName = `${uniqueName()}${ALLOWED[file.mimetype]}`;
  await fs.writeFile(path.join(LOCAL_DIR, fileName), file.buffer);
  return {
    storage: 'local',
    fileName,
    originalName: file.originalname,
    url: `/uploads/evidence/${fileName}`,
    mimeType: file.mimetype,
    size: file.size,
  };
}

// Deletes saved files. Used to clean up when saving the complaint fails.
// Errors are logged, never thrown, because this only runs during cleanup.
async function deleteEvidence(items = []) {
  await Promise.all(items.map(async (item) => {
    try {
      if (item.storage === 'cloudinary') {
        await getCloudinary().uploader.destroy(item.publicId, { resource_type: item.resourceType || 'image' });
      } else {
        await fs.unlink(path.join(LOCAL_DIR, path.basename(item.fileName)));
      }
    } catch (err) {
      console.error(`[evidence] Could not delete ${item.fileName}: ${err.message}`);
    }
  }));
}

// Saves all uploaded files. If any one fails, the ones already saved are removed again.
async function saveEvidence(files = []) {
  if (!files.length) return [];
  const save = storageMode() === 'cloudinary' ? uploadToCloudinary : saveLocally;

  const results = await Promise.allSettled(files.map(save));
  const saved = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failed = results.find((r) => r.status === 'rejected');

  if (failed) {
    await deleteEvidence(saved);
    const reason = failed.reason || {};
    console.error(`[evidence] Upload failed: ${reason.message || reason}`);
    if (storageMode() === 'cloudinary' && [401, 403].includes(reason.http_code)) {
      console.error('[evidence] Cloudinary refused the upload. Check the CLOUDINARY_* keys in .env and run "node check-cloudinary.js" to see why.');
    }
    const err = new Error('Could not upload the evidence files. Please try again.');
    err.statusCode = 502;
    throw err;
  }
  return saved;
}

export { saveEvidence, deleteEvidence, storageMode };
