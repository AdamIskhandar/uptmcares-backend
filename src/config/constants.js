// Shared constants: roles, complaint statuses and the allowed status flow.

const ROLES = Object.freeze({
  STUDENT: 'student',
  STAFF: 'staff',
  ADMIN: 'admin',
  DEPARTMENT: 'department',
});

// Users who can submit complaints (they register themselves in the mobile app)
const COMPLAINANT_ROLES = [ROLES.STUDENT, ROLES.STAFF];

const STATUS = Object.freeze({
  SUBMITTED: 'Submitted',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In Progress',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
  REJECTED: 'Rejected',
});

// Which status can follow which, through PATCH /complaints/:id/status.
// Assigning (Submitted -> Assigned) and rejecting have their own endpoints.
const STATUS_FLOW = Object.freeze({
  [STATUS.ASSIGNED]: [STATUS.IN_PROGRESS],
  [STATUS.IN_PROGRESS]: [STATUS.RESOLVED],
  [STATUS.RESOLVED]: [STATUS.CLOSED],
});

const OPEN_STATUSES = [STATUS.SUBMITTED, STATUS.ASSIGNED, STATUS.IN_PROGRESS];

const REJECT_REASONS = [
  'Duplicate complaint',
  'Not enough information',
  "Outside the university's scope",
  'Other',
];

const NOTIFICATION_TYPES = Object.freeze({
  NEW_COMPLAINT: 'new_complaint',
  ASSIGNED: 'assigned',
  STATUS_CHANGED: 'status_changed',
  RESPONSE: 'response',
  REJECTED: 'rejected',
  FEEDBACK: 'feedback',
  REOPENED: 'reopened',
});

const STAFF_TYPES = ['lecturer', 'admin_staff']; // only for role = staff

export {
  STAFF_TYPES,
  ROLES,
  COMPLAINANT_ROLES,
  STATUS,
  STATUS_FLOW,
  OPEN_STATUSES,
  REJECT_REASONS,
  NOTIFICATION_TYPES,
};
