// "My team": a department's person in charge (PIC) manages the staff accounts of their own department.
// They can list the team, add staff, edit their details, reset their password, and deactivate or
// reactivate them. They can't touch any other department, can't create admins, and can't deactivate
// themselves or change their own email here (their email is what makes them the PIC).
import User from '../models/User.js';
import Complaint from '../models/Complaint.js';
import ApiError from '../utils/ApiError.js';
import { sendSuccess } from '../utils/response.js';
import { generateTempPassword } from '../utils/token.js';
import sendEmail from '../utils/sendEmail.js';
import { isPicOf, loadPic, releaseClaimsOf } from '../utils/departmentTeam.js';
import { ROLES, OPEN_STATUSES } from '../config/constants.js';

// Route guard: only the PIC of an active department. Puts the department on req.dept.
export const requirePic = async (req, res, next) => {
  const { dept, isPic } = await loadPic(req.user);
  if (!dept) throw ApiError.badRequest('This account is not linked to a department');
  if (!isPic) {
    throw ApiError.forbidden("Only your department's person in charge can manage the team");
  }
  if (!dept.isActive) throw ApiError.badRequest('This department is inactive');
  req.dept = dept;
  next();
};

async function findMember(req) {
  const member = await User.findOne({ _id: req.params.id, role: ROLES.DEPARTMENT, department: req.dept._id });
  if (!member) throw ApiError.notFound('Staff member not found in your department');
  return member;
}

// GET /api/team  → { department, members: [{ ...user, isPic, openCount }] }
export const listTeam = async (req, res) => {
  const members = await User.find({ role: ROLES.DEPARTMENT, department: req.dept._id }).sort({ isActive: -1, name: 1 });

  // How many open complaints each person is handling right now
  const counts = await Promise.all(
    members.map((m) => Complaint.countDocuments({ handledBy: m._id, status: { $in: OPEN_STATUSES } }))
  );
  const unclaimed = await Complaint.countDocuments({
    department: req.dept._id,
    status: { $in: OPEN_STATUSES },
    handledBy: null,
  });

  sendSuccess(res, {
    data: {
      department: { _id: req.dept._id, name: req.dept.name, personInCharge: req.dept.personInCharge },
      unclaimed,
      members: members.map((m, i) => ({ ...m.toJSON(), isPic: isPicOf(m, req.dept), openCount: counts[i] })),
    },
  });
};

// POST /api/team  { name, email, phone? }
// Creates a department account in the PIC's own department. A temporary password is emailed.
export const addMember = async (req, res) => {
  const { name, email, phone } = req.body;
  if (await User.exists({ email })) throw ApiError.conflict('An account with this email already exists');

  const tempPassword = generateTempPassword();
  const user = await User.create({
    name,
    email,
    phone,
    role: ROLES.DEPARTMENT,
    department: req.dept._id,
    password: tempPassword,
    mustChangePassword: true,
  });

  await sendEmail({
    to: email,
    subject: `You've been added to ${req.dept.name} on UPTMCares`,
    text: `Hi ${name},\n\n${req.user.name} added you to the ${req.dept.name} team on UPTMCares, the UPTM complaint system.\n\nSign in to the UPTMCares portal with:\nEmail: ${email}\nTemporary password: ${tempPassword}\n\nYou will be asked to change it after you sign in. Then claim a complaint to start working on it.`,
  });

  const data = { user };
  if (process.env.NODE_ENV === 'development') data.tempPassword = tempPassword;
  sendSuccess(res, { status: 201, message: 'Staff member added and login details emailed', data });
};

// PATCH /api/team/:id/status  { isActive }
// Deactivating someone gives their open complaints back to the team to claim.
export const setMemberStatus = async (req, res) => {
  const member = await findMember(req);
  if (member._id.equals(req.user._id)) throw ApiError.badRequest('You cannot deactivate your own account');

  const isActive = req.body.isActive;
  member.isActive = isActive;
  await member.save();

  let released = 0;
  if (!isActive) {
    released = await releaseClaimsOf(member._id, `Released: ${member.name}'s account was deactivated by ${req.user.name}`);
  }

  const message = isActive
    ? `${member.name} can sign in again`
    : `${member.name} deactivated${released ? `. ${released} open complaint${released > 1 ? 's are' : ' is'} back for the team to claim` : ''}`;
  sendSuccess(res, { message, data: { user: member, released } });
};

// PUT /api/team/:id  { name?, email?, phone? }
export const updateMember = async (req, res) => {
  const member = await findMember(req);
  const { name, email, phone } = req.body;
  const isSelf = member._id.equals(req.user._id);

  if (email !== undefined && email !== member.email) {
    // The PIC's email is what makes them the PIC, so it is changed by the admin (or in Profile), not here
    if (isSelf) throw ApiError.badRequest('Change your own email in Profile, or ask the administrator');
    if (await User.exists({ email, _id: { $ne: member._id } })) {
      throw ApiError.conflict('An account with this email already exists');
    }
    member.email = email;
  }
  if (name !== undefined) member.name = name;
  if (phone !== undefined) member.phone = phone || undefined;
  await member.save();

  sendSuccess(res, { message: 'Changes saved', data: { ...member.toJSON(), isPic: isPicOf(member, req.dept) } });
};

// POST /api/team/:id/reset-password
// For staff who forgot their password: a new temporary password is emailed, to change at next sign-in.
export const resetMemberPassword = async (req, res) => {
  const member = await findMember(req);
  if (member._id.equals(req.user._id)) throw ApiError.badRequest('Change your own password in Profile');
  if (!member.isActive) throw ApiError.badRequest('Activate the account first');

  const tempPassword = generateTempPassword();
  member.password = tempPassword;
  member.mustChangePassword = true;
  await member.save();

  await sendEmail({
    to: member.email,
    subject: 'Your UPTMCares password was reset',
    text: `Hi ${member.name},\n\n${req.user.name} reset your UPTMCares password.\n\nSign in to the UPTMCares portal with:\nEmail: ${member.email}\nTemporary password: ${tempPassword}\n\nYou will be asked to choose a new password after you sign in.`,
  });

  const data = {};
  if (process.env.NODE_ENV === 'development') data.tempPassword = tempPassword;
  sendSuccess(res, { message: `A new temporary password was emailed to ${member.email}`, data });
};
