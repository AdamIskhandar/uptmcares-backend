// Departments: everyone signed in can list them; only admins change them.
import Department from '../models/Department.js';
import Complaint from '../models/Complaint.js';
import ApiError from '../utils/ApiError.js';
import { sendSuccess } from '../utils/response.js';
import { OPEN_STATUSES, ROLES } from '../config/constants.js';

// GET /api/departments?includeInactive=true (admin)
export const listDepartments = async (req, res) => {
  const isAdmin = req.user.role === ROLES.ADMIN;
  const filter = isAdmin && req.query.includeInactive === 'true' ? {} : { isActive: true };
  const departments = await Department.find(filter).sort({ name: 1 }).lean();

  // Admins also see how many open complaints each department holds
  if (isAdmin) {
    const counts = await Complaint.aggregate([
      { $match: { status: { $in: OPEN_STATUSES }, department: { $ne: null } } },
      { $group: { _id: '$department', open: { $sum: 1 } } },
    ]);
    const byId = Object.fromEntries(counts.map((c) => [String(c._id), c.open]));
    departments.forEach((d) => { d.openComplaints = byId[String(d._id)] || 0; });
  }

  sendSuccess(res, { data: departments });
};

// GET /api/departments/:id
export const getDepartment = async (req, res) => {
  const dept = await Department.findById(req.params.id);
  if (!dept) throw ApiError.notFound('Department not found');
  sendSuccess(res, { data: dept });
};

// POST /api/departments
export const createDepartment = async (req, res) => {
  const { name, email, personInCharge, personInChargeEmail, phone } = req.body;
  const dept = await Department.create({ name, email, personInCharge, personInChargeEmail, phone });
  sendSuccess(res, { status: 201, message: 'Department created', data: dept });
};

// PUT /api/departments/:id
export const updateDepartment = async (req, res) => {
  const dept = await Department.findById(req.params.id);
  if (!dept) throw ApiError.notFound('Department not found');

  ['name', 'email', 'personInCharge', 'personInChargeEmail', 'phone'].forEach((f) => {
    if (req.body[f] !== undefined) dept[f] = req.body[f];
  });
  await dept.save();
  sendSuccess(res, { message: 'Department updated', data: dept });
};

// PATCH /api/departments/:id/status  { isActive }
// Deactivate instead of delete, so past complaints and reports keep their department.
export const setDepartmentStatus = async (req, res) => {
  const dept = await Department.findById(req.params.id);
  if (!dept) throw ApiError.notFound('Department not found');

  if (req.body.isActive === false) {
    const open = await Complaint.countDocuments({ department: dept._id, status: { $in: OPEN_STATUSES } });
    if (open > 0) {
      throw ApiError.badRequest(`${dept.name} still has ${open} open complaint(s). Reassign them first.`);
    }
  }

  dept.isActive = req.body.isActive;
  await dept.save();
  sendSuccess(res, { message: dept.isActive ? 'Department activated' : 'Department deactivated', data: dept });
};
