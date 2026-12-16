import multer from 'multer';

function notFound(req, res) {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
}

// Central error handler: every thrown error ends up here as one JSON shape
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = err.statusCode || 500;
  let message = err.message || 'Something went wrong';
  let errors = err.errors && Array.isArray(err.errors) ? err.errors : undefined;

  if (err.name === 'CastError') {
    status = 400;
    message = `Invalid ${err.path}: ${err.value}`;
  } else if (err.code === 11000) {
    status = 409;
    const field = Object.keys(err.keyValue || err.keyPattern || {})[0] || 'value';
    message = `That ${field} is already in use`;
  } else if (err.name === 'ValidationError') {
    status = 422;
    message = 'Please correct the highlighted fields';
    errors = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
  } else if (err instanceof multer.MulterError) {
    status = 400;
    const map = {
      LIMIT_FILE_SIZE: `Each file must be ${process.env.MAX_FILE_SIZE_MB || 5} MB or smaller`,
      LIMIT_FILE_COUNT: `You can attach up to ${process.env.MAX_FILES || 3} files`,
      // Also sent when too many files come in the right field
      LIMIT_UNEXPECTED_FILE: ['evidence', 'proof'].includes(err.field)
        ? `You can attach up to ${process.env.MAX_FILES || 3} files`
        : 'Upload files in the "evidence" field (complaints) or the "proof" field (proof of resolution)',
    };
    message = map[err.code] || err.message;
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'The request body is not valid JSON';
  }

  if (status >= 500) console.error(err);

  const body = { success: false, message };
  if (errors) body.errors = errors;
  if (process.env.NODE_ENV === 'development' && status >= 500) body.stack = err.stack;
  res.status(status).json(body);
}

export { notFound, errorHandler };
