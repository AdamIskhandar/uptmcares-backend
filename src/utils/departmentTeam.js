// Department teams: who is the person in charge (PIC), and releasing claimed complaints.
//
// The PIC is the department account whose email matches the department's
// "Person in charge email" (set by the admin in Categories and departments).
// No extra field is needed: change that email and the PIC rights move with it.
import Department from '../models/Department.js';
import Complaint from '../models/Complaint.js';
import { ROLES, OPEN_STATUSES } from '../config/constants.js';

const idOf = (v) => (v && v._id ? v._id : v);

// true when `user` is the person in charge of `dept` (a Department document)
export function isPicOf(user, dept) {
  if (!user || !dept || user.role !== ROLES.DEPARTMENT || !user.department) return false;
  if (String(idOf(user.department)) !== String(dept._id)) return false;
  const picEmail = (dept.personInChargeEmail || '').trim().toLowerCase();
  return Boolean(picEmail) && picEmail === String(user.email).toLowerCase();
}

// Loads the user's department and says whether they are its PIC
export async function loadPic(user) {
  if (!user || user.role !== ROLES.DEPARTMENT || !user.department) return { dept: null, isPic: false };
  const dept = await Department.findById(idOf(user.department));
  return { dept, isPic: isPicOf(user, dept) };
}

// Un-claims every open complaint a user is handling, so nothing gets stuck with someone who
// can no longer work on it (account deactivated or moved to another department).
// The complaints go back to "Not claimed" for the rest of the team.
export async function releaseClaimsOf(userId, reason = 'Released automatically: the staff member is no longer available') {
  const now = new Date();
  const complaints = await Complaint.find({ handledBy: userId, status: { $in: OPEN_STATUSES } });
  for (const c of complaints) {
    c.handledBy = null;
    c.claimedAt = undefined;
    c.timeline.push({ status: c.status, remark: reason, at: now });
    await c.save();
  }
  return complaints.length;
}
