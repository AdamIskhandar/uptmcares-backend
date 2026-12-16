import { validationResult } from 'express-validator';

// Runs after express-validator rules. Responds 422 with a list of field errors.
function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  return res.status(422).json({
    success: false,
    message: 'Please correct the highlighted fields',
    errors: result.array().map((e) => ({ field: e.path, message: e.msg })),
  });
}

export default validate;
