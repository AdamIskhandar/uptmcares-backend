// User accounts (admin only): list, create department/admin accounts, edit, activate/deactivate.
import User from '../models/User.js';
import Department from '../models/Department.js';
import ApiError from '../utils/ApiError.js';
import { sendSuccess, getPagination, buildMeta, escapeRegex } from '../utils/response.js';
import { generateTempPassword } from '../utils/token.js';
import sendEmail from '../utils/sendEmail.js';
import { ROLES } from '../config/constants.js';
import { releaseClaimsOf } from '../utils/departmentTeam.js';

async function checkDepartment(role, departmentId) {
  if (role !== ROLES.DEPARTMENT) return undefined;
  const dept = await Department.findById(departmentId);
  if (!dept) throw ApiError.badRequest('Department not found');
  if (!dept.isActive) throw ApiError.badRequest('That department is inactive');
  return dept._id;
}

// GET /api/users?role=&search=&isActive=&page=&limit=
export const listUsers = async (req, res) => {
  const { role, staffType, search, isActive, department } = req.query;
  const filter = {};
  if (role) filter.role = role;
  if (department && /^[a-f\d]{24}$/i.test(department)) filter.department = department;
  if (staffType) filter.staffType = staffType;
  if (isActive === 'true' || isActive === 'false') filter.isActive = isActive === 'true';
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { idNumber: rx }];
  }

  const pg = getPagination(req.query, 20);
  const [users, total] = await Promise.all([
    User.find(filter).populate('department', 'name').sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit),
    User.countDocuments(filter),
  ]);

  sendSuccess(res, { data: users, meta: buildMeta(pg, total) });
};

// GET /api/users/:id
export const getUser = async (req, res) => {
  const user = await User.findById(req.params.id).populate('department', 'name');
  if (!user) throw ApiError.notFound('User not found');
  sendSuccess(res, { data: user });
};

// POST /api/users  (admin creates department or admin accounts; students/staff normally self-register)
export const createUser = async (req, res) => {
  const { name, email, role, department, idNumber, phone, staffType } = req.body;
  if (await User.exists({ email })) throw ApiError.conflict('An account with this email already exists');

  const departmentId = await checkDepartment(role, department);
  const tempPassword = req.body.password || generateTempPassword();

  const user = await User.create({
    name,
    email,
    role,
    department: departmentId,
    idNumber,
    phone,
    staffType: role === ROLES.STAFF ? staffType : undefined,
    password: tempPassword,
    mustChangePassword: true,
  });
  await user.populate('department', 'name');

  await sendEmail({
    to: email,
    subject: 'Your UPTMCares account',
    text: `Hi ${name},\n\nAn administrator created a UPTMCares account for you.\nEmail: ${email}\nTemporary password: ${tempPassword}\n\nYou will be asked to change it after you sign in.`,
  });

  const data = { user };
  if (process.env.NODE_ENV === 'development') data.tempPassword = tempPassword;
  sendSuccess(res, { status: 201, message: 'Account created and login details emailed', data });
};

// PUT /api/users/:id
export const updateUser = async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('User not found');

  const { name, email, role, department, idNumber, phone, staffType } = req.body;

  if (email && email !== user.email && (await User.exists({ email }))) {
    throw ApiError.conflict('An account with this email already exists');
  }
  if (role && user._id.equals(req.user._id) && role !== ROLES.ADMIN) {
    throw ApiError.badRequest('You cannot remove your own administrator role');
  }

  const nextRole = role || user.role;
  const oldDepartment = user.department ? String(user.department) : null;
  if (nextRole === ROLES.DEPARTMENT) {
    user.department = await checkDepartment(nextRole, department || user.department);
  } else {
    user.department = undefined;
  }

  if (name !== undefined) user.name = name;
  if (email !== undefined) user.email = email;
  if (role !== undefined) user.role = role;
  if (idNumber !== undefined) user.idNumber = idNumber;
  if (phone !== undefined) user.phone = phone;
  user.staffType = user.role === ROLES.STAFF ? (staffType !== undefined ? staffType || undefined : user.staffType) : undefined;

  await user.save();
  // Moved to another department (or no longer a department account): their open complaints
  // go back to the old department's team to claim
  if (oldDepartment && oldDepartment !== String(user.department || '')) {
    await releaseClaimsOf(user._id, `Released: ${user.name} moved out of the department`);
  }
  await user.populate('department', 'name');
  sendSuccess(res, { message: 'User updated', data: user });
};

// PATCH /api/users/:id/status  { isActive: true|false }
export const setUserStatus = async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('User not found');
  if (user._id.equals(req.user._id)) throw ApiError.badRequest('You cannot deactivate your own account');

  user.isActive = req.body.isActive;
  await user.save();
  // A deactivated department account can't finish its complaints: give them back to the team
  if (!user.isActive && user.role === ROLES.DEPARTMENT) {
    await releaseClaimsOf(user._id, `Released: ${user.name}'s account was deactivated`);
  }
  sendSuccess(res, { message: user.isActive ? 'Account activated' : 'Account deactivated', data: user });
};
