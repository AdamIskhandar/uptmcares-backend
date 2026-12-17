// Complaints: the full lifecycle.
// Submitted -> Assigned -> In Progress -> Resolved -> Closed, or Rejected by the admin.
// A Resolved complaint can go back to In Progress if the complainant says it is not fixed (reopen),
// until they rate it: rating closes it for good.
//
// Inside a department, one staff member claims a complaint (handledBy). After that only they can
// update it, so two people never work on the same complaint. The department's person in charge (PIC)
// or an admin can give it to someone else. Acting on a complaint nobody has claimed claims it.
import Complaint from '../models/Complaint.js';
import Category from '../models/Category.js';
import Department from '../models/Department.js';
import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import { sendSuccess, getPagination, buildMeta, escapeRegex } from '../utils/response.js';
import generateComplaintNo from '../utils/complaintNo.js';
import notify from '../utils/notify.js';
import { emailAdminsNewComplaint, emailDepartmentAssigned, emailComplainant } from '../utils/complaintEmails.js';
import { saveEvidence, deleteEvidence } from '../utils/evidenceStorage.js';
import { loadPic } from '../utils/departmentTeam.js';
import { ROLES, STATUS, STATUS_FLOW, NOTIFICATION_TYPES as N } from '../config/constants.js';

const LIST_FIELDS = 'complaintNo title status location category complainant department handledBy claimedAt createdAt updatedAt assignedAt resolvedAt';

const isAdmin = (u) => u.role === ROLES.ADMIN;
const isDept = (u) => u.role === ROLES.DEPARTMENT;
const isComplainant = (u) => u.role === ROLES.STUDENT || u.role === ROLES.STAFF;
const sameId = (a, b) => Boolean(a && b) && String(a._id || a) === String(b._id || b);

// Only open complaints that are with a department can be claimed
const CLAIMABLE = [STATUS.ASSIGNED, STATUS.IN_PROGRESS];

// Who at the department hears about a complaint: the staff member handling it,
// or the whole department while nobody has claimed it.
function deptRecipients(complaint) {
  if (complaint.handledBy) return complaint.handledBy._id || complaint.handledBy;
  return complaint.department ? { department: complaint.department._id || complaint.department } : null;
}

async function handlerName(complaint) {
  if (!complaint.handledBy) return null;
  if (complaint.handledBy.name) return complaint.handledBy.name;
  const u = await User.findById(complaint.handledBy).select('name');
  return u?.name || 'Another staff member';
}

// Department staff may work on a complaint that is theirs or that nobody has claimed yet.
// With picOverride the department's person in charge may too (used for chat and transfer).
// Admins can always act.
async function checkHandler(complaint, user, { picOverride = false } = {}) {
  if (!isDept(user) || !complaint.handledBy || sameId(complaint.handledBy, user._id)) return;
  if (picOverride && (await loadPic(user)).isPic) return;
  const name = await handlerName(complaint);
  throw ApiError.forbidden(
    `${name} is handling this complaint, so only they can update it. Your person in charge can give it to someone else.`
  );
}

// Claims the complaint for `user` in one database step, only if nobody has claimed it.
// Two staff pressing Claim at the same moment: the first wins, the second gets null.
async function claimAtomic(complaint, user) {
  const now = new Date();
  return Complaint.findOneAndUpdate(
    { _id: complaint._id, department: user.department, status: { $in: CLAIMABLE }, handledBy: null },
    {
      $set: { handledBy: user._id, claimedAt: now },
      $push: { timeline: { status: complaint.status, remark: `Claimed by ${user.name}`, by: user._id, at: now } },
    },
    { new: true }
  );
}

async function claimedFirstError(id) {
  const fresh = await Complaint.findById(id).populate('handledBy', 'name');
  return ApiError.conflict(`${fresh?.handledBy?.name || 'Another staff member'} claimed this complaint first`);
}

// Department staff who start work on or resolve an unclaimed complaint take it on at the same time.
// Returns the complaint to carry on with (a fresh copy when it was just claimed).
async function claimForAction(complaint, user) {
  await checkHandler(complaint, user);
  if (!isDept(user) || complaint.handledBy) return complaint;
  const claimed = await claimAtomic(complaint, user);
  if (!claimed) throw await claimedFirstError(complaint._id);
  return claimed;
}

// Which complaints a user may see: admins all, departments their own, complainants their own.
function scopeFor(user) {
  if (isAdmin(user)) return {};
  if (isDept(user)) return { department: user.department };
  return { complainant: user._id };
}

// Loads a complaint the current user is allowed to see, or throws 404.
async function findVisible(id, user) {
  const complaint = await Complaint.findOne({ _id: id, ...scopeFor(user) });
  if (!complaint) throw ApiError.notFound('Complaint not found');
  return complaint;
}

async function populateDetail(complaint) {
  await complaint.populate([
    { path: 'category', select: 'name' },
    { path: 'department', select: 'name email' },
    { path: 'handledBy', select: 'name email' },
    { path: 'complainant', select: 'name email role staffType idNumber phone' },
    { path: 'timeline.by', select: 'name role' },
    { path: 'responses.by', select: 'name role' },
    { path: 'rejection.by', select: 'name' },
    { path: 'resolutions.by', select: 'name role' },
    { path: 'reopens.by', select: 'name role' },
  ]);
  return complaint;
}

// ---------------------------------------------------------------------------
// POST /api/complaints   (student, staff) multipart/form-data or JSON
// fields: title, description, category, location, evidence[] (up to 3 files)
//
// Automatic routing: if the category has an active default department, the complaint goes
// straight to that department (status Assigned). Otherwise it waits for the administrator.
export const createComplaint = async (req, res) => {
  const { title, description, category, location } = req.body;

  const cat = await Category.findOne({ _id: category, isActive: true });
  if (!cat) throw ApiError.badRequest('Choose an active category');

  const dept = cat.defaultDepartment
    ? await Department.findOne({ _id: cat.defaultDepartment, isActive: true })
    : null;

  // Files are saved only now, after validation and the category check have passed
  const evidence = await saveEvidence(req.files);

  const now = new Date();
  const timeline = [{ status: STATUS.SUBMITTED, remark: 'Complaint submitted', by: req.user._id, at: now }];
  if (dept) {
    // No `by`: done by the system, not a person
    timeline.push({ status: STATUS.ASSIGNED, remark: `Automatically assigned to ${dept.name} (${cat.name} category)`, at: now });
  }

  let complaint;
  try {
    complaint = await Complaint.create({
      complaintNo: await generateComplaintNo(),
      title,
      description,
      location,
      category: cat._id,
      complainant: req.user._id,
      evidence,
      ...(dept ? { department: dept._id, status: STATUS.ASSIGNED, assignedAt: now, autoAssigned: true } : {}),
      timeline,
    });
  } catch (err) {
    await deleteEvidence(evidence); // don't leave orphan files if saving fails
    throw err;
  }

  if (dept) {
    // Admins only see it in the portal: nothing for them to do
    await notify({ role: ROLES.ADMIN }, {
      type: N.NEW_COMPLAINT,
      title: 'New complaint (assigned automatically)',
      message: `${complaint.complaintNo}: ${title} → ${dept.name}`,
      complaint: complaint._id,
    });
    await notify({ department: dept._id }, {
      type: N.ASSIGNED,
      title: 'New complaint assigned to you',
      message: `${complaint.complaintNo}: ${title}`,
      complaint: complaint._id,
    });
    await notify(req.user._id, {
      type: N.ASSIGNED,
      title: 'Your complaint has been assigned',
      message: `${complaint.complaintNo} is now handled by ${dept.name}`,
      complaint: complaint._id,
    });
  } else {
    await notify({ role: ROLES.ADMIN }, {
      type: N.NEW_COMPLAINT,
      title: 'New complaint needs assigning',
      message: `${complaint.complaintNo}: ${title} (${cat.name})`,
      complaint: complaint._id,
    });
  }

  await populateDetail(complaint);
  // Emails run in the background
  if (dept) {
    emailDepartmentAssigned(complaint, {
      department: dept,
      category: complaint.category,
      complainant: complaint.complainant,
      automatic: true,
    });
    emailComplainant(complaint, { event: 'assigned', departmentName: dept.name });
  } else {
    // The administrator has to act, so they get an email
    emailAdminsNewComplaint(complaint, { category: complaint.category, complainant: complaint.complainant });
  }
  sendSuccess(res, {
    status: 201,
    message: dept ? `Complaint submitted and sent to ${dept.name}` : 'Complaint submitted',
    data: complaint,
  });
};

// GET /api/complaints?status=&category=&department=&search=&from=&to=&page=&limit=&sort=
// Admin: all. Department: assigned to them. Student/staff: their own.
export const listComplaints = async (req, res) => {
  const { status, category, department, handler, search, from, to, sort } = req.query;
  const filter = { ...scopeFor(req.user) };

  if (status) filter.status = status;
  if (category) filter.category = category;
  if (department && isAdmin(req.user)) {
    filter.department = department === 'unassigned' ? null : department;
  }
  // handler=me: complaints I am handling. handler=none: nobody has claimed them yet.
  // handler=<staff id>: complaints that staff member is handling (still limited to what this user can see)
  if (handler === 'me') filter.handledBy = req.user._id;
  else if (handler === 'none') filter.handledBy = null;
  else if (handler) filter.handledBy = handler;
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ title: rx }, { complaintNo: rx }, { location: rx }];
  }
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      filter.createdAt.$lte = end;
    }
  }

  const sortBy = sort === 'oldest' ? { createdAt: 1 } : { createdAt: -1 };
  const pg = getPagination(req.query);

  // Per-status counts for the status tabs (same filters, ignoring the status filter)
  const { status: _ignored, ...tabFilter } = filter;
  const [items, total, statusGroups] = await Promise.all([
    Complaint.find(filter)
      .select(LIST_FIELDS)
      .populate('category', 'name')
      .populate('department', 'name')
      .populate('handledBy', 'name')
      .populate('complainant', 'name role staffType')
      .sort(sortBy)
      .skip(pg.skip)
      .limit(pg.limit),
    Complaint.countDocuments(filter),
    // countDocuments (not aggregate) so Mongoose converts id strings in the filter
    Promise.all(Object.values(STATUS).map((s) => Complaint.countDocuments({ ...tabFilter, status: s }))),
  ]);

  const statusCounts = Object.fromEntries(Object.values(STATUS).map((s, i) => [s, statusGroups[i]]));
  sendSuccess(res, { data: items, meta: { ...buildMeta(pg, total), statusCounts } });
};

// GET /api/complaints/:id
export const getComplaint = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user);
  await populateDetail(complaint);
  sendSuccess(res, { data: complaint });
};

// PATCH /api/complaints/:id/categorize  (admin) { category }
// Returns the category's default department as a suggestion for assigning.
export const categorize = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user);
  if (![STATUS.SUBMITTED, STATUS.ASSIGNED].includes(complaint.status)) {
    throw ApiError.badRequest(`A complaint that is ${complaint.status} cannot be recategorized`);
  }

  const cat = await Category.findOne({ _id: req.body.category, isActive: true }).populate('defaultDepartment', 'name');
  if (!cat) throw ApiError.badRequest('Choose an active category');

  complaint.category = cat._id;
  complaint.timeline.push({ status: complaint.status, remark: `Category set to ${cat.name}`, by: req.user._id });
  await complaint.save();
  await populateDetail(complaint);

  sendSuccess(res, {
    message: 'Category updated',
    data: { complaint, suggestedDepartment: cat.defaultDepartment || null },
  });
};

// PATCH /api/complaints/:id/assign  (admin) { department, remark? }
// Also used to reassign an Assigned or In Progress complaint.
export const assign = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user);
  if (![STATUS.SUBMITTED, STATUS.ASSIGNED, STATUS.IN_PROGRESS].includes(complaint.status)) {
    throw ApiError.badRequest(`A complaint that is ${complaint.status} cannot be assigned`);
  }

  const dept = await Department.findOne({ _id: req.body.department, isActive: true });
  if (!dept) throw ApiError.badRequest('Choose an active department');
  if (complaint.department && complaint.department.equals(dept._id)) {
    throw ApiError.badRequest(`Already assigned to ${dept.name}`);
  }

  const reassigned = Boolean(complaint.department);
  complaint.department = dept._id;
  // The new department decides who handles it
  complaint.handledBy = null;
  complaint.claimedAt = undefined;
  complaint.assignedAt = new Date();
  complaint.autoAssigned = false;
  if (complaint.status === STATUS.SUBMITTED) complaint.status = STATUS.ASSIGNED;
  complaint.timeline.push({
    status: complaint.status,
    remark: req.body.remark || `${reassigned ? 'Reassigned' : 'Assigned'} to ${dept.name}`,
    by: req.user._id,
  });
  await complaint.save();

  await notify({ department: dept._id }, {
    type: N.ASSIGNED,
    title: 'New complaint assigned to you',
    message: `${complaint.complaintNo}: ${complaint.title}`,
    complaint: complaint._id,
  });
  await notify(complaint.complainant, {
    type: N.ASSIGNED,
    title: 'Your complaint has been assigned',
    message: `${complaint.complaintNo} is now handled by ${dept.name}`,
    complaint: complaint._id,
  });

  await populateDetail(complaint);
  // Email the department, its person in charge and its accounts (runs in the background)
  emailDepartmentAssigned(complaint, {
    department: dept,
    category: complaint.category,
    complainant: complaint.complainant,
    assignedBy: req.user,
    remark: req.body.remark,
    reassigned,
  });
  // Tell the student/staff member who complained (if their email notifications are on)
  emailComplainant(complaint, { event: 'assigned', departmentName: dept.name });
  sendSuccess(res, { message: `Assigned to ${dept.name}`, data: complaint });
};

// PATCH /api/complaints/:id/transfer  (department) { department, reason }
// A department that receives a complaint that isn't theirs passes it to the right department.
// The complaint goes back to Assigned, because the new department hasn't started on it yet.
export const transfer = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user); // departments only see their own
  if (![STATUS.ASSIGNED, STATUS.IN_PROGRESS].includes(complaint.status)) {
    throw ApiError.badRequest(`A complaint that is ${complaint.status} cannot be transferred`);
  }
  await checkHandler(complaint, req.user, { picOverride: true });

  const target = await Department.findOne({ _id: req.body.department, isActive: true });
  if (!target) throw ApiError.badRequest('Choose an active department');
  if (complaint.department.equals(target._id)) throw ApiError.badRequest('The complaint is already with this department');

  const from = await Department.findById(complaint.department).select('name');
  const reason = req.body.reason;

  complaint.department = target._id;
  complaint.handledBy = null; // the new department decides who handles it
  complaint.claimedAt = undefined;
  complaint.status = STATUS.ASSIGNED;
  complaint.assignedAt = new Date();
  complaint.autoAssigned = false;
  complaint.timeline.push({
    status: STATUS.ASSIGNED,
    remark: `Transferred from ${from?.name || 'another department'} to ${target.name}: ${reason}`,
    by: req.user._id,
  });
  await complaint.save();

  await notify({ department: target._id }, {
    type: N.ASSIGNED,
    title: 'Complaint transferred to you',
    message: `${complaint.complaintNo}: ${complaint.title} (from ${from?.name || 'another department'})`,
    complaint: complaint._id,
  });
  await notify(complaint.complainant, {
    type: N.ASSIGNED,
    title: 'Your complaint was passed to another department',
    message: `${complaint.complaintNo} is now handled by ${target.name}`,
    complaint: complaint._id,
  });
  // Admins are kept informed in the portal only
  await notify({ role: ROLES.ADMIN }, {
    type: N.ASSIGNED,
    title: 'Complaint transferred between departments',
    message: `${complaint.complaintNo}: ${from?.name || 'A department'} → ${target.name}`,
    complaint: complaint._id,
  });

  await populateDetail(complaint);
  emailDepartmentAssigned(complaint, {
    department: target,
    category: complaint.category,
    complainant: complaint.complainant,
    assignedBy: req.user,
    remark: reason,
    transferredFrom: from?.name,
  });
  emailComplainant(complaint, { event: 'assigned', departmentName: target.name });
  sendSuccess(res, { message: `Transferred to ${target.name}`, data: complaint });
};

// PATCH /api/complaints/:id/claim  (department staff)
// "I'll handle this one". Only works while nobody has claimed it, so two staff can't take the same complaint.
export const claim = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user); // departments only see their own
  if (!CLAIMABLE.includes(complaint.status)) {
    throw ApiError.badRequest(`A complaint that is ${complaint.status} cannot be claimed`);
  }
  if (complaint.handledBy) {
    if (sameId(complaint.handledBy, req.user._id)) throw ApiError.badRequest('You are already handling this complaint');
    throw ApiError.conflict(`${await handlerName(complaint)} is already handling this complaint`);
  }

  const claimed = await claimAtomic(complaint, req.user);
  if (!claimed) throw await claimedFirstError(complaint._id);

  await populateDetail(claimed);
  sendSuccess(res, { message: 'You are now handling this complaint', data: claimed });
};

// PATCH /api/complaints/:id/release  (the staff member handling it, their PIC, or an admin)
// Gives the complaint back to the department so someone else can claim it.
export const release = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user);
  if (!CLAIMABLE.includes(complaint.status)) {
    throw ApiError.badRequest(`A complaint that is ${complaint.status} cannot be released`);
  }
  if (!complaint.handledBy) throw ApiError.badRequest('Nobody is handling this complaint yet');

  const mine = sameId(complaint.handledBy, req.user._id);
  if (!mine && isDept(req.user) && !(await loadPic(req.user)).isPic) {
    throw ApiError.forbidden('Only the staff member handling it or your person in charge can release this complaint');
  }

  const previous = complaint.handledBy;
  const previousName = await handlerName(complaint);
  complaint.handledBy = null;
  complaint.claimedAt = undefined;
  complaint.timeline.push({
    status: complaint.status,
    remark: mine ? `${req.user.name} released it for someone else to take` : `Taken off ${previousName} by ${req.user.name}`,
    by: req.user._id,
  });
  await complaint.save();

  // Everyone in the department can see it is free to claim
  await notify({ department: complaint.department }, {
    type: N.ASSIGNED,
    title: 'Complaint available to claim',
    message: `${complaint.complaintNo}: ${complaint.title}`,
    complaint: complaint._id,
  });
  if (!mine) {
    await notify(previous, {
      type: N.ASSIGNED,
      title: 'A complaint was taken off you',
      message: `${complaint.complaintNo} was released by ${req.user.name}`,
      complaint: complaint._id,
    });
  }

  await populateDetail(complaint);
  sendSuccess(res, { message: 'Released. Anyone in the department can claim it now.', data: complaint });
};

// PATCH /api/complaints/:id/handler  (the department's person in charge, or an admin) { user }
// Gives the complaint to a staff member of its department, e.g. when the handler is on leave.
export const setHandler = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user);
  if (!CLAIMABLE.includes(complaint.status)) {
    throw ApiError.badRequest(`A complaint that is ${complaint.status} cannot be given to someone else`);
  }
  if (!complaint.department) throw ApiError.badRequest('Assign the complaint to a department first');
  if (isDept(req.user) && !(await loadPic(req.user)).isPic) {
    throw ApiError.forbidden("Only your department's person in charge can give a complaint to someone");
  }

  const target = await User.findOne({
    _id: req.body.user,
    role: ROLES.DEPARTMENT,
    department: complaint.department,
    isActive: true,
  });
  if (!target) throw ApiError.badRequest('Choose an active staff member of this department');
  if (sameId(complaint.handledBy, target._id)) throw ApiError.badRequest(`${target.name} is already handling it`);

  const previous = complaint.handledBy;
  const previousName = await handlerName(complaint);
  complaint.handledBy = target._id;
  complaint.claimedAt = new Date();
  complaint.timeline.push({
    status: complaint.status,
    remark: `Given to ${target.name} by ${req.user.name}${previousName ? ` (was ${previousName})` : ''}`,
    by: req.user._id,
  });
  await complaint.save();

  if (!sameId(target._id, req.user._id)) {
    await notify(target._id, {
      type: N.ASSIGNED,
      title: 'A complaint was given to you',
      message: `${complaint.complaintNo}: ${complaint.title}`,
      complaint: complaint._id,
    });
  }
  if (previous && !sameId(previous, req.user._id)) {
    await notify(previous, {
      type: N.ASSIGNED,
      title: 'A complaint was moved to someone else',
      message: `${complaint.complaintNo} is now handled by ${target.name}`,
      complaint: complaint._id,
    });
  }

  await populateDetail(complaint);
  sendSuccess(res, { message: `${target.name} is now handling this complaint`, data: complaint });
};

// PATCH /api/complaints/:id/status  (admin, department) { status, remark }
// Allowed: Assigned -> In Progress -> Resolved -> Closed (Closed: admin only)
// To resolve with proof files use PATCH /:id/resolve instead.
export const updateStatus = async (req, res) => {
  let complaint = await findVisible(req.params.id, req.user);
  const next = req.body.status;
  const allowed = STATUS_FLOW[complaint.status] || [];

  if (!allowed.includes(next)) {
    throw ApiError.badRequest(
      allowed.length
        ? `A complaint that is ${complaint.status} can only move to ${allowed.join(' or ')}`
        : `A complaint that is ${complaint.status} cannot change status here`
    );
  }
  if (next === STATUS.CLOSED && !isAdmin(req.user)) {
    throw ApiError.forbidden('Only an administrator or the complainant (by giving feedback) can close a complaint');
  }
  // Department staff: only the person handling it. Starting work on an unclaimed complaint claims it.
  complaint = await claimForAction(complaint, req.user);

  // Resolving through this endpoint works too (no proof files): the remark becomes the note
  if (next === STATUS.RESOLVED) {
    await markResolved(complaint, req.user, { note: req.body.remark, proof: [] });
    return sendSuccess(res, { message: 'Status updated to Resolved', data: complaint });
  }

  complaint.status = next;
  if (next === STATUS.CLOSED) complaint.closedAt = new Date();
  complaint.timeline.push({ status: next, remark: req.body.remark, by: req.user._id });
  await complaint.save();

  await notify(complaint.complainant, {
    type: N.STATUS_CHANGED,
    title: `Your complaint is ${next}`,
    message: `${complaint.complaintNo} is now ${next}${req.body.remark ? `: ${req.body.remark}` : ''}`,
    complaint: complaint._id,
  });
  if (isDept(req.user)) {
    await notify({ role: ROLES.ADMIN }, {
      type: N.STATUS_CHANGED,
      title: 'A department updated a complaint',
      message: `${complaint.complaintNo} is now ${next}`,
      complaint: complaint._id,
    });
  }

  await populateDetail(complaint);
  emailComplainant(complaint, { event: 'status', status: next, remark: req.body.remark });
  sendSuccess(res, { message: `Status updated to ${next}`, data: complaint });
};

// Marks a complaint Resolved, saves the optional note and proof, then tells the complainant
// (and the admins when a department did it). Used by PATCH /:id/resolve and PATCH /:id/status.
async function markResolved(complaint, user, { note, proof }) {
  const now = new Date();
  const text = note?.trim() || undefined;
  complaint.status = STATUS.RESOLVED;
  complaint.resolvedAt = now;
  complaint.resolutions.push({ note: text, proof, by: user._id, at: now });
  complaint.timeline.push({
    status: STATUS.RESOLVED,
    remark: text || (proof.length ? `Marked as resolved with ${proof.length} proof file${proof.length > 1 ? 's' : ''}` : undefined),
    by: user._id,
    at: now,
  });
  try {
    await complaint.save();
  } catch (err) {
    await deleteEvidence(proof); // don't leave orphan files if saving fails
    throw err;
  }

  const withProof = proof.length ? ' Proof of the work is attached.' : '';
  await notify(complaint.complainant, {
    type: N.STATUS_CHANGED,
    title: 'Your complaint is Resolved',
    message: `${complaint.complaintNo} has been resolved.${withProof} Rate how it was handled, or tell us if it is not fixed.`,
    complaint: complaint._id,
  });
  if (isDept(user)) {
    await notify({ role: ROLES.ADMIN }, {
      type: N.STATUS_CHANGED,
      title: 'A department resolved a complaint',
      message: `${complaint.complaintNo} is now Resolved${proof.length ? ` (${proof.length} proof file${proof.length > 1 ? 's' : ''})` : ' (no proof attached)'}`,
      complaint: complaint._id,
    });
  }

  await populateDetail(complaint);
  emailComplainant(complaint, { event: 'status', status: STATUS.RESOLVED, remark: text, proofCount: proof.length });
}

// PATCH /api/complaints/:id/resolve  (admin, department) multipart/form-data
// fields: note? (what was done), proof[]? (up to 3 photos/PDFs of the finished work). Both optional.
export const resolve = async (req, res) => {
  let complaint = await findVisible(req.params.id, req.user);
  if (complaint.status !== STATUS.IN_PROGRESS) {
    throw ApiError.badRequest(
      complaint.status === STATUS.ASSIGNED
        ? 'Start work on the complaint (In Progress) before marking it resolved'
        : `A complaint that is ${complaint.status} cannot be marked resolved`
    );
  }
  complaint = await claimForAction(complaint, req.user);

  // Files are saved only now, after validation and the status check have passed
  const proof = await saveEvidence(req.files);
  await markResolved(complaint, req.user, { note: req.body?.note, proof });
  sendSuccess(res, {
    message: proof.length ? 'Marked as resolved with proof' : 'Marked as resolved',
    data: complaint,
  });
};

// POST /api/complaints/:id/reopen  (complainant who owns it) { reason }
// "Problem not fixed": a Resolved complaint goes back to In Progress with the same department.
// Not possible once the complainant has rated it (rating closes the complaint).
export const reopen = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user); // complainants only reach their own
  if (complaint.status !== STATUS.RESOLVED) {
    throw ApiError.badRequest(
      complaint.status === STATUS.CLOSED
        ? 'This complaint is closed and cannot be reopened. Submit a new complaint if the problem is back.'
        : 'Only a resolved complaint can be reopened'
    );
  }

  const reason = req.body.reason;
  const now = new Date();
  complaint.status = STATUS.IN_PROGRESS;
  complaint.resolvedAt = undefined; // set again when it is resolved next time
  complaint.reopens.push({ reason, by: req.user._id, at: now });
  complaint.timeline.push({ status: STATUS.IN_PROGRESS, remark: `Reopened by the complainant: ${reason}`, by: req.user._id, at: now });
  await complaint.save();

  const preview = reason.length > 120 ? `${reason.slice(0, 117)}...` : reason;
  // The staff member who handled it gets it back (or the whole department if nobody claimed it)
  await notify([deptRecipients(complaint), { role: ROLES.ADMIN }], {
    type: N.REOPENED,
    title: 'Complaint reopened: not fixed yet',
    message: `${complaint.complaintNo}: ${preview}`,
    complaint: complaint._id,
  });

  await populateDetail(complaint);
  sendSuccess(res, { message: 'Complaint reopened. The department has been told it is not fixed yet.', data: complaint });
};

// PATCH /api/complaints/:id/reject  (admin) { reason, note }
export const reject = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user);
  if (![STATUS.SUBMITTED, STATUS.ASSIGNED].includes(complaint.status)) {
    throw ApiError.badRequest(`A complaint that is ${complaint.status} cannot be rejected`);
  }

  const { reason, note } = req.body;
  complaint.status = STATUS.REJECTED;
  complaint.rejection = { reason, note, by: req.user._id, at: new Date() };
  complaint.closedAt = new Date();
  complaint.timeline.push({ status: STATUS.REJECTED, remark: `${reason}: ${note}`, by: req.user._id });
  await complaint.save();

  await notify(complaint.complainant, {
    type: N.REJECTED,
    title: 'Your complaint was not accepted',
    message: `${complaint.complaintNo}: ${reason}. ${note}`,
    complaint: complaint._id,
  });

  await populateDetail(complaint);
  emailComplainant(complaint, { event: 'rejected', reason, note });
  sendSuccess(res, { message: 'Complaint rejected', data: complaint });
};

// POST /api/complaints/:id/responses  { message }
// The chat inside a complaint: the department/admin and the complainant write to each other.
export const addResponse = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user); // complainants only reach their own
  if ([STATUS.CLOSED, STATUS.REJECTED].includes(complaint.status)) {
    throw ApiError.badRequest(`The chat is closed because this complaint is ${complaint.status}`);
  }
  if (isDept(req.user) && complaint.status === STATUS.SUBMITTED) {
    throw ApiError.badRequest('This complaint has not been assigned yet');
  }
  // Department: the person handling it, the person in charge, or anyone while it is unclaimed
  await checkHandler(complaint, req.user, { picOverride: true });

  const { message } = req.body;
  const preview = message.length > 120 ? `${message.slice(0, 117)}...` : message;
  complaint.responses.push({ message, by: req.user._id });
  await complaint.save();
  await populateDetail(complaint);

  if (isComplainant(req.user)) {
    // Student/staff replied: tell whoever is handling it (department, or the admin if not assigned yet)
    await notify(deptRecipients(complaint) || { role: ROLES.ADMIN }, {
      type: N.RESPONSE,
      title: `New message from ${req.user.name}`,
      message: `${complaint.complaintNo}: ${preview}`,
      complaint: complaint._id,
    });
    return sendSuccess(res, { status: 201, message: 'Message sent', data: complaint });
  }

  // Department or admin wrote: the complainant gets an in-app notification, a phone push and an email
  const sender = isAdmin(req.user) ? 'the UPTMCares administrator' : complaint.department?.name || req.user.name;
  await notify(complaint.complainant._id, {
    type: N.RESPONSE,
    title: `New message from ${isAdmin(req.user) ? 'the administrator' : sender}`,
    message: `${complaint.complaintNo}: ${preview}`,
    complaint: complaint._id,
  });
  // The admin wrote on a complaint a department is handling: keep the department in the loop
  if (isAdmin(req.user) && complaint.department) {
    await notify(deptRecipients(complaint), {
      type: N.RESPONSE,
      title: 'The administrator wrote to the complainant',
      message: `${complaint.complaintNo}: ${preview}`,
      complaint: complaint._id,
    });
  }
  emailComplainant(complaint, { event: 'response', message, by: sender });
  sendSuccess(res, { status: 201, message: 'Message sent', data: complaint });
};

// POST /api/complaints/:id/feedback  (complainant who owns it) { rating 1-5, comment? }
// Giving feedback on a resolved complaint closes it.
export const giveFeedback = async (req, res) => {
  const complaint = await findVisible(req.params.id, req.user);
  if (complaint.status !== STATUS.RESOLVED) {
    throw ApiError.badRequest('You can rate a complaint only after it is resolved');
  }

  const { rating, comment } = req.body;
  complaint.feedback = { rating, comment, at: new Date() };
  complaint.status = STATUS.CLOSED;
  complaint.closedAt = new Date();
  complaint.timeline.push({ status: STATUS.CLOSED, remark: `Closed with a rating of ${rating}/5`, by: req.user._id });
  await complaint.save();

  await notify([{ role: ROLES.ADMIN }, deptRecipients(complaint)], {
    type: N.FEEDBACK,
    title: 'Feedback received',
    message: `${complaint.complaintNo} rated ${rating} of 5`,
    complaint: complaint._id,
  });

  await populateDetail(complaint);
  sendSuccess(res, { message: 'Thank you for your feedback', data: complaint });
};
