// Complaint categories: the mobile app lists active ones; admins manage them.
import Category from '../models/Category.js';
import Department from '../models/Department.js';
import Complaint from '../models/Complaint.js';
import ApiError from '../utils/ApiError.js';
import { sendSuccess } from '../utils/response.js';
import { ROLES } from '../config/constants.js';

async function checkDepartment(id) {
  if (!id) return undefined;
  if (!(await Department.exists({ _id: id }))) throw ApiError.badRequest('Department not found');
  return id;
}

// GET /api/categories?includeInactive=true (admin)
export const listCategories = async (req, res) => {
  const isAdmin = req.user?.role === ROLES.ADMIN;
  const filter = isAdmin && req.query.includeInactive === 'true' ? {} : { isActive: true };
  const categories = await Category.find(filter).populate('defaultDepartment', 'name').sort({ name: 1 }).lean();

  if (isAdmin) {
    const counts = await Complaint.aggregate([{ $group: { _id: '$category', total: { $sum: 1 } } }]);
    const byId = Object.fromEntries(counts.map((c) => [String(c._id), c.total]));
    categories.forEach((c) => { c.complaintCount = byId[String(c._id)] || 0; });
  }

  sendSuccess(res, { data: categories });
};

// GET /api/categories/:id
export const getCategory = async (req, res) => {
  const category = await Category.findById(req.params.id).populate('defaultDepartment', 'name');
  if (!category) throw ApiError.notFound('Category not found');
  sendSuccess(res, { data: category });
};

// POST /api/categories
export const createCategory = async (req, res) => {
  const { name, description, defaultDepartment } = req.body;
  const category = await Category.create({
    name,
    description,
    defaultDepartment: await checkDepartment(defaultDepartment),
  });
  await category.populate('defaultDepartment', 'name');
  sendSuccess(res, { status: 201, message: 'Category created', data: category });
};

// PUT /api/categories/:id
export const updateCategory = async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) throw ApiError.notFound('Category not found');

  const { name, description, defaultDepartment } = req.body;
  if (name !== undefined) category.name = name;
  if (description !== undefined) category.description = description;
  if (defaultDepartment !== undefined) category.defaultDepartment = await checkDepartment(defaultDepartment);

  await category.save();
  await category.populate('defaultDepartment', 'name');
  sendSuccess(res, { message: 'Category updated', data: category });
};

// PATCH /api/categories/:id/status  { isActive }
// Inactive categories disappear from the mobile app; existing complaints keep them.
export const setCategoryStatus = async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) throw ApiError.notFound('Category not found');

  category.isActive = req.body.isActive;
  await category.save();
  sendSuccess(res, { message: category.isActive ? 'Category activated' : 'Category deactivated', data: category });
};
