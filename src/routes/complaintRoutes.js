import { Router } from 'express';
import * as c from '../controllers/complaintController.js';
import { protect, authorize } from '../middleware/auth.js';
import { uploadEvidence, uploadProof } from '../middleware/upload.js';
import validate from '../middleware/validate.js';
import v from '../validators/index.js';
import { ROLES } from '../config/constants.js';

const router = Router();

const admin = authorize(ROLES.ADMIN);
const handlers = authorize(ROLES.ADMIN, ROLES.DEPARTMENT);
const complainant = authorize(ROLES.STUDENT, ROLES.STAFF);

router.use(protect);

// Student / staff
router.post('/', complainant, uploadEvidence, v.createComplaint, validate, c.createComplaint);
router.post('/:id/feedback', complainant, v.feedback, validate, c.giveFeedback);
// "Problem not fixed": a Resolved complaint goes back to In Progress (not possible after rating)
router.post('/:id/reopen', complainant, v.reopen, validate, c.reopen);

// Everyone (results depend on the role)
router.get('/', v.listComplaints, validate, c.listComplaints);
router.get('/:id', v.mongoId(), validate, c.getComplaint);

// Admin
router.patch('/:id/categorize', admin, v.categorize, validate, c.categorize);
router.patch('/:id/assign', admin, v.assign, validate, c.assign);
router.patch('/:id/reject', admin, v.reject, validate, c.reject);

// Admin and responsible department
router.patch('/:id/status', handlers, v.updateStatus, validate, c.updateStatus);
// Mark as resolved with an optional note and optional proof files (multipart/form-data, field "proof")
router.patch('/:id/resolve', handlers, uploadProof, v.resolve, validate, c.resolve);

// Department staff: claim a complaint ("I'll handle this one") so nobody else works on it
router.patch('/:id/claim', authorize(ROLES.DEPARTMENT), v.mongoId(), validate, c.claim);
// Give it back to the department (the person handling it, their person in charge, or an admin)
router.patch('/:id/release', handlers, v.mongoId(), validate, c.release);
// Give it to a particular staff member (the department's person in charge, or an admin)
router.patch('/:id/handler', handlers, v.setHandler, validate, c.setHandler);

// Responsible department: pass a complaint that isn't theirs to the right department
router.patch('/:id/transfer', authorize(ROLES.DEPARTMENT), v.transfer, validate, c.transfer);
// Chat on a complaint: department/admin and the student/staff member who submitted it
router.post('/:id/responses', v.addResponse, validate, c.addResponse);

export default router;
