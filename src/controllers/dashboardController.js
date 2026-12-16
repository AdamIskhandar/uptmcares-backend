// Dashboard figures for each role's home screen.
import Complaint from '../models/Complaint.js';
import Category from '../models/Category.js';
import ApiError from '../utils/ApiError.js';
import { sendSuccess } from '../utils/response.js';
import { STATUS } from '../config/constants.js';

const OVERDUE_DAYS = () => Number(process.env.OVERDUE_DAYS) || 7;

async function countByStatus(filter) {
  const statuses = Object.values(STATUS);
  const counts = await Promise.all(statuses.map((s) => Complaint.countDocuments({ ...filter, status: s })));
  return Object.fromEntries(statuses.map((s, i) => [s, counts[i]]));
}

function recent(filter, limit = 5, sort = { createdAt: -1 }) {
  return Complaint.find(filter)
    .select('complaintNo title status category department location createdAt assignedAt')
    .populate('category', 'name')
    .populate('department', 'name')
    .sort(sort)
    .limit(limit);
}

// GET /api/dashboard/admin
export const adminDashboard = async (req, res) => {
  const [byStatus, grouped, categories, recentComplaints] = await Promise.all([
    countByStatus({}),
    Complaint.aggregate([{ $group: { _id: '$category', total: { $sum: 1 } } }]),
    Category.find().select('name').lean(),
    recent({}),
  ]);

  const names = Object.fromEntries(categories.map((c) => [String(c._id), c.name]));
  const byCategory = grouped
    .map((g) => ({ category: names[String(g._id)] || 'Unknown', total: g.total }))
    .sort((a, b) => b.total - a.total);

  sendSuccess(res, {
    data: {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      pendingAssignment: byStatus[STATUS.SUBMITTED],
      byStatus,
      byCategory,
      recent: recentComplaints,
    },
  });
};

// GET /api/dashboard/department
export const departmentDashboard = async (req, res) => {
  if (!req.user.department) throw ApiError.badRequest('This account is not linked to a department');
  const dept = req.user.department;
  const overdueBefore = new Date(Date.now() - OVERDUE_DAYS() * 86400000);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const open = [STATUS.ASSIGNED, STATUS.IN_PROGRESS];

  const [notStarted, inProgress, overdue, resolvedThisMonth, needsAction, recentlyResolved] = await Promise.all([
    Complaint.countDocuments({ department: dept, status: STATUS.ASSIGNED }),
    Complaint.countDocuments({ department: dept, status: STATUS.IN_PROGRESS }),
    Complaint.countDocuments({ department: dept, status: { $in: open }, assignedAt: { $lt: overdueBefore } }),
    Complaint.countDocuments({ department: dept, resolvedAt: { $gte: monthStart } }),
    recent({ department: dept, status: { $in: open } }, 50, { assignedAt: 1 }),
    Complaint.find({ department: dept, status: { $in: [STATUS.RESOLVED, STATUS.CLOSED] } })
      .select('complaintNo title status createdAt resolvedAt feedback.rating')
      .sort({ resolvedAt: -1 })
      .limit(5),
  ]);

  const now = Date.now();
  const list = needsAction.map((c) => {
    const ageDays = c.assignedAt ? Math.floor((now - c.assignedAt) / 86400000) : 0;
    return { ...c.toJSON(), ageDays, overdue: ageDays > OVERDUE_DAYS() };
  });

  sendSuccess(res, {
    data: { notStarted, inProgress, overdue, resolvedThisMonth, overdueAfterDays: OVERDUE_DAYS(), needsAction: list, recentlyResolved },
  });
};

// GET /api/dashboard/me  (student, staff)
export const complainantDashboard = async (req, res) => {
  const filter = { complainant: req.user._id };
  const [byStatus, recentComplaints] = await Promise.all([countByStatus(filter), recent(filter)]);

  sendSuccess(res, {
    data: {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      active: byStatus[STATUS.SUBMITTED] + byStatus[STATUS.ASSIGNED] + byStatus[STATUS.IN_PROGRESS],
      awaitingFeedback: byStatus[STATUS.RESOLVED],
      byStatus,
      recent: recentComplaints,
    },
  });
};
