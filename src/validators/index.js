// Request validation rules (express-validator). Each export is an array of
// rules to put in a route before the `validate` middleware.
import { body, param, query } from 'express-validator';
import { ROLES, STATUS, REJECT_REASONS, STAFF_TYPES } from '../config/constants.js';

const password = (field = 'password') =>
  body(field)
    .isString().withMessage('Password is required')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .matches(/[A-Z]/).withMessage('Password needs an uppercase letter')
    .matches(/[a-z]/).withMessage('Password needs a lowercase letter')
    .matches(/\d/).withMessage('Password needs a number')
    .matches(/[^A-Za-z0-9]/).withMessage('Password needs a symbol');

const email = (field = 'email') =>
  body(field).trim().isEmail().withMessage('Enter a valid email address').toLowerCase();

const name = body('name').trim().notEmpty().withMessage('Name is required').isLength({ max: 100 });
const phone = body('phone').optional({ values: 'falsy' }).trim().isLength({ max: 20 }).withMessage('Phone is too long');

const mongoId = (field = 'id') => param(field).isMongoId().withMessage(`Invalid ${field}`);
const bodyId = (field, label) => body(field).isMongoId().withMessage(`Choose a valid ${label}`);

const dateQuery = (field) =>
  query(field).optional({ values: 'falsy' }).isISO8601().withMessage(`${field} must be a date like 2026-10-31`);

export default {
  mongoId,

  // ---------- auth ----------
  register: [
    name,
    email(),
    password(),
    body('role')
      .isIn([ROLES.STUDENT, ROLES.STAFF])
      .withMessage('Role must be student or staff'),
    body('idNumber').trim().notEmpty().withMessage('Student ID or staff ID is required').isLength({ max: 30 }),
    body('staffType')
      .if(body('role').equals(ROLES.STAFF))
      .isIn(STAFF_TYPES).withMessage('Staff type must be lecturer or admin_staff'),
    phone,
  ],
  googleExchange: [body('code').isString().notEmpty().withMessage('code is required')],
  googleToken: [body('idToken').isString().isLength({ min: 20, max: 5000 }).withMessage('idToken is required')],
  completeProfile: [
    body('idNumber').trim().notEmpty().withMessage('Enter your student ID or staff ID').isLength({ max: 30 }).withMessage('ID is too long'),
    body('staffType').optional({ values: 'falsy' }).isIn(STAFF_TYPES).withMessage('Staff type must be lecturer or admin_staff'),
    phone,
  ],
  login: [
    email(),
    body('password').notEmpty().withMessage('Password is required'),
  ],
  updateMe: [
    body('name').optional().trim().notEmpty().withMessage('Name cannot be empty').isLength({ max: 100 }),
    phone,
    body('notificationPrefs.email').optional().isBoolean().withMessage('notificationPrefs.email must be true or false'),
    body('notificationPrefs.push').optional().isBoolean().withMessage('notificationPrefs.push must be true or false'),
  ],
  pushToken: [
    body('token')
      .isString()
      .matches(/^Expo(nent)?PushToken\[.+\]$/)
      .withMessage('token must be an Expo push token like ExponentPushToken[...]'),
    body('platform').optional().isIn(['ios', 'android']).withMessage('platform must be ios or android'),
  ],
  changeEmail: [
    email(),
    body('currentPassword').notEmpty().withMessage('Enter your current password'),
  ],
  changePassword: [
    body('currentPassword').notEmpty().withMessage('Current password is required'),
    password('newPassword'),
  ],
  forgotPassword: [email()],
  resetPassword: [
    param('token').isHexadecimal().isLength({ min: 64, max: 64 }).withMessage('Invalid reset link'),
    password(),
  ],

  // ---------- users (admin) ----------
  createUser: [
    name,
    email(),
    body('role').isIn(Object.values(ROLES)).withMessage('Choose a valid role'),
    body('department')
      .if(body('role').equals(ROLES.DEPARTMENT))
      .isMongoId().withMessage('Department accounts need a department'),
    body('password').optional({ values: 'falsy' }).isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
    body('staffType').optional({ values: 'falsy' }).isIn(STAFF_TYPES).withMessage('Staff type must be lecturer or admin_staff'),
    body('idNumber').optional().trim().isLength({ max: 30 }),
    phone,
  ],
  updateUser: [
    mongoId(),
    body('name').optional().trim().notEmpty().isLength({ max: 100 }),
    body('email').optional().trim().isEmail().withMessage('Enter a valid email address'),
    body('role').optional().isIn(Object.values(ROLES)).withMessage('Choose a valid role'),
    body('department').optional({ values: 'null' }).isMongoId().withMessage('Choose a valid department'),
    body('staffType').optional({ values: 'null' }).isIn(STAFF_TYPES).withMessage('Staff type must be lecturer or admin_staff'),
    body('idNumber').optional().trim().isLength({ max: 30 }),
    phone,
  ],
  setStatus: [mongoId(), body('isActive').isBoolean().withMessage('isActive must be true or false')],

  // ---------- my team (department person in charge) ----------
  addTeamMember: [name, email(), phone],
  updateTeamMember: [
    mongoId(),
    body('name').optional().trim().notEmpty().withMessage('Name is required').isLength({ max: 100 }),
    body('email').optional().trim().isEmail().withMessage('Enter a valid email address').toLowerCase(),
    phone,
  ],

  // ---------- departments & categories ----------
  department: [
    body('name').trim().notEmpty().withMessage('Department name is required').isLength({ max: 100 }),
    body('email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Enter a valid email address'),
    body('personInCharge').optional().trim().isLength({ max: 100 }),
    body('personInChargeEmail').optional({ values: 'falsy' }).trim().isEmail().withMessage('Enter a valid email address').toLowerCase(),
    phone,
  ],
  departmentUpdate: [
    mongoId(),
    body('name').optional().trim().notEmpty().withMessage('Department name cannot be empty').isLength({ max: 100 }),
    body('email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Enter a valid email address'),
    body('personInCharge').optional().trim().isLength({ max: 100 }),
    body('personInChargeEmail').optional({ values: 'falsy' }).trim().isEmail().withMessage('Enter a valid email address').toLowerCase(),
    phone,
  ],
  category: [
    body('name').trim().notEmpty().withMessage('Category name is required').isLength({ max: 60 }),
    body('description').optional().trim().isLength({ max: 300 }),
    body('defaultDepartment').optional({ values: 'falsy' }).isMongoId().withMessage('Choose a valid department'),
  ],
  categoryUpdate: [
    mongoId(),
    body('name').optional().trim().notEmpty().withMessage('Category name cannot be empty').isLength({ max: 60 }),
    body('description').optional().trim().isLength({ max: 300 }),
    body('defaultDepartment').optional({ values: 'null' }).isMongoId().withMessage('Choose a valid department'),
  ],

  // ---------- complaints ----------
  createComplaint: [
    body('title').trim().notEmpty().withMessage('Title is required').isLength({ max: 150 }).withMessage('Title must be 150 characters or fewer'),
    body('description').trim().notEmpty().withMessage('Description is required').isLength({ min: 10, max: 3000 }).withMessage('Description must be 10 to 3000 characters'),
    bodyId('category', 'category'),
    body('location').optional().trim().isLength({ max: 150 }),
  ],
  listComplaints: [
    query('status').optional().isIn(Object.values(STATUS)).withMessage('Unknown status'),
    query('category').optional().isMongoId().withMessage('Invalid category'),
    query('department')
      .optional()
      .custom((v) => v === 'unassigned' || /^[a-f\d]{24}$/i.test(v))
      .withMessage('department must be an id or "unassigned"'),
    query('handler')
      .optional()
      .custom((v) => ['me', 'none'].includes(v) || /^[a-f\d]{24}$/i.test(v))
      .withMessage('handler must be "me", "none" or a staff id'),
    dateQuery('from'),
    dateQuery('to'),
  ],
  categorize: [mongoId(), bodyId('category', 'category')],
  setHandler: [mongoId(), bodyId('user', 'staff member')],
  assign: [mongoId(), bodyId('department', 'department'), body('remark').optional().trim().isLength({ max: 500 })],
  transfer: [
    mongoId(),
    bodyId('department', 'department'),
    body('reason').trim().notEmpty().withMessage('Say why it belongs to the other department').isLength({ max: 500 }),
  ],
  updateStatus: [
    mongoId(),
    body('status')
      .isIn([STATUS.IN_PROGRESS, STATUS.RESOLVED, STATUS.CLOSED])
      .withMessage('Status must be In Progress, Resolved or Closed'),
    body('remark').optional().trim().isLength({ max: 1000 }).withMessage('Remark must be 1000 characters or fewer'),
  ],
  // Mark as resolved with optional proof (multipart/form-data): note and files are both optional
  resolve: [
    mongoId(),
    body('note').optional().trim().isLength({ max: 1000 }).withMessage('Note must be 1000 characters or fewer'),
  ],
  reopen: [
    mongoId(),
    body('reason')
      .trim().notEmpty().withMessage('Tell the department what is still not fixed')
      .isLength({ max: 1000 }).withMessage('Reason must be 1000 characters or fewer'),
  ],
  reject: [
    mongoId(),
    body('reason').isIn(REJECT_REASONS).withMessage(`Reason must be one of: ${REJECT_REASONS.join(', ')}`),
    body('note').trim().notEmpty().withMessage('Add a note so the complainant knows why').isLength({ max: 1000 }),
  ],
  addResponse: [
    mongoId(),
    body('message').trim().notEmpty().withMessage('Message is required').isLength({ max: 2000 }),
  ],
  feedback: [
    mongoId(),
    body('rating').isInt({ min: 1, max: 5 }).withMessage('Rating must be a whole number from 1 to 5').toInt(),
    body('comment').optional().trim().isLength({ max: 1000 }),
  ],

  // ---------- reports ----------
  report: [
    dateQuery('from'),
    dateQuery('to'),
    query('category').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid category'),
    query('department').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid department'),
  ],
  exportReport: [query('format').isIn(['pdf', 'xlsx']).withMessage('format must be pdf or xlsx')],
};
