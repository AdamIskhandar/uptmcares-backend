// Reports (admin): summary figures and PDF / Excel export, with the same filters.
import writeReportPdf from '../utils/reportPdf.js';
import writeReportExcel from '../utils/reportExcel.js';
import Complaint from '../models/Complaint.js';
import Category from '../models/Category.js';
import Department from '../models/Department.js';
import { sendSuccess } from '../utils/response.js';
import { STATUS } from '../config/constants.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const RESOLVED_SET = [STATUS.RESOLVED, STATUS.CLOSED];

const round1 = (n) => Math.round(n * 10) / 10;
const avg = (arr) => (arr.length ? round1(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
const days = (c) => (c.resolvedAt - c.createdAt) / 86400000;

// Builds every report figure from one query, so all numbers agree with each other.
async function buildReport(q) {
  const filter = {};
  if (q.category) filter.category = q.category;
  if (q.department) filter.department = q.department;
  if (q.from || q.to) {
    filter.createdAt = {};
    if (q.from) filter.createdAt.$gte = new Date(q.from);
    if (q.to) {
      const end = new Date(q.to);
      end.setHours(23, 59, 59, 999);
      filter.createdAt.$lte = end;
    }
  }

  const [rows, categories, departments] = await Promise.all([
    Complaint.find(filter)
      .select('complaintNo title status category department createdAt resolvedAt feedback')
      .sort({ createdAt: 1 })
      .lean(),
    Category.find().select('name').lean(),
    Department.find().select('name').lean(),
  ]);

  const catName = Object.fromEntries(categories.map((c) => [String(c._id), c.name]));
  const deptName = Object.fromEntries(departments.map((d) => [String(d._id), d.name]));

  const resolved = rows.filter((c) => RESOLVED_SET.includes(c.status) && c.resolvedAt);
  const rejected = rows.filter((c) => c.status === STATUS.REJECTED).length;
  const valid = rows.length - rejected;
  const ratings = rows.map((c) => c.feedback?.rating).filter(Boolean);

  // Per month
  const monthMap = new Map();
  rows.forEach((c) => {
    const d = new Date(c.createdAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!monthMap.has(key)) monthMap.set(key, { month: key, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, received: 0, resolved: 0 });
    const m = monthMap.get(key);
    m.received += 1;
    if (RESOLVED_SET.includes(c.status)) m.resolved += 1;
  });

  // Per category and per department
  const group = (keyFn, nameMap) => {
    const map = new Map();
    rows.forEach((c) => {
      const key = keyFn(c) ? String(keyFn(c)) : 'none';
      if (!map.has(key)) map.set(key, { id: key === 'none' ? null : key, name: nameMap[key] || 'Not assigned', list: [] });
      map.get(key).list.push(c);
    });
    return [...map.values()].map(({ id, name, list }) => {
      const r = list.filter((c) => RESOLVED_SET.includes(c.status) && c.resolvedAt);
      const x = list.filter((c) => c.status === STATUS.REJECTED).length;
      return {
        id,
        name,
        received: list.length,
        resolved: r.length,
        rejected: x,
        open: list.length - r.length - x,
        avgResolutionDays: avg(r.map(days)),
      };
    }).sort((a, b) => b.received - a.received);
  };

  return {
    filters: { from: q.from || null, to: q.to || null, category: q.category || null, department: q.department || null },
    summary: {
      total: rows.length,
      resolved: resolved.length,
      rejected,
      open: rows.length - resolved.length - rejected,
      resolutionRate: valid ? Math.round((resolved.length / valid) * 100) : null, // percent, rejected excluded
      avgResolutionDays: avg(resolved.map(days)),
      avgRating: avg(ratings),
    },
    byMonth: [...monthMap.values()],
    byCategory: group((c) => c.category, catName),
    byDepartment: group((c) => c.department, deptName),
    rows: rows.map((c) => ({
      complaintNo: c.complaintNo,
      title: c.title,
      category: catName[String(c.category)] || '',
      department: deptName[String(c.department)] || 'Not assigned',
      status: c.status,
      submitted: c.createdAt,
      resolved: c.resolvedAt || null,
      rating: c.feedback?.rating || null,
    })),
  };
}

function describeFilters(report) {
  const f = report.filters;
  const parts = [];
  parts.push(f.from || f.to ? `${f.from || 'start'} to ${f.to || 'today'}` : 'All dates');
  if (f.category) parts.push(`Category: ${report.byCategory[0]?.name || f.category}`);
  if (f.department) parts.push(`Department: ${report.byDepartment[0]?.name || f.department}`);
  return parts.join(' · ');
}

// GET /api/reports/summary?from=&to=&category=&department=
export const summary = async (req, res) => {
  const report = await buildReport(req.query);
  const { rows, ...data } = report; // the full list is only included in exports
  sendSuccess(res, { data });
};

// GET /api/reports/export?format=pdf|xlsx&from=&to=&category=&department=
export const exportReport = async (req, res) => {
  const report = await buildReport(req.query);
  const stamp = new Date().toISOString().slice(0, 10);

  // Excel (layout in src/utils/reportExcel.js)
  if (req.query.format === 'xlsx') {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="uptmcares-report-${stamp}.xlsx"`);
    return writeReportExcel(res, report, { generatedBy: req.user?.name });
  }

  // PDF (layout in src/utils/reportPdf.js)
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="uptmcares-report-${stamp}.pdf"`);
  writeReportPdf(res, report, { generatedBy: req.user?.name, filterText: describeFilters(report) });
};
