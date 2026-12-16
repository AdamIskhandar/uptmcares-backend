import cloudinaryPkg from 'cloudinary';

const cloudinary = cloudinaryPkg.v2;

// Cloudinary is used when CLOUDINARY_URL, or all three CLOUDINARY_* keys, are set in .env.
// Otherwise uploads are saved to the local uploads/evidence folder.
function isCloudinaryEnabled() {
  const e = process.env;
  return Boolean(e.CLOUDINARY_URL || (e.CLOUDINARY_CLOUD_NAME && e.CLOUDINARY_API_KEY && e.CLOUDINARY_API_SECRET));
}

let configured = false;

function getCloudinary() {
  if (!configured) {
    // With CLOUDINARY_URL set, the SDK reads it automatically.
    if (!process.env.CLOUDINARY_URL) {
      cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
      });
    }
    cloudinary.config({ secure: true });
    configured = true;
  }
  return cloudinary;
}

export { isCloudinaryEnabled, getCloudinary };
