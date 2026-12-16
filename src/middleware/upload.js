import multer from 'multer';
import ApiError from '../utils/ApiError.js';

// Accepted evidence types and the extension used when saving locally
const ALLOWED = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

// Files are kept in memory here and only saved (to Cloudinary or the local folder)
// by the controller, after validation passes. So rejected requests never leave files behind.
const makeUploader = (field) => multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: (Number(process.env.MAX_FILE_SIZE_MB) || 5) * 1024 * 1024,
    files: Number(process.env.MAX_FILES) || 3,
  },
  fileFilter: (req, file, cb) => {
    if (ALLOWED[file.mimetype]) return cb(null, true);
    cb(ApiError.badRequest('Files must be JPG, PNG, WEBP or PDF'));
  },
}).array(field, Number(process.env.MAX_FILES) || 3);

// Evidence from the complainant (field "evidence") and proof of resolution from the department (field "proof").
// Same types and limits for both.
const uploadEvidence = makeUploader('evidence');
const uploadProof = makeUploader('proof');

export { uploadEvidence, uploadProof, ALLOWED };
